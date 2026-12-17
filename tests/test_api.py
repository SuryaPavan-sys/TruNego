import json

from fastapi.testclient import TestClient

from tests import signed_in_client

from app.main import app

client = signed_in_client()
CFG = {"buyer_limit": 40000, "seller_limit": 35000, "provider": "mock"}


def test_index_and_meta():
    assert client.get("/").status_code == 200
    assert len(client.get("/api/meta").json()["personas"]) == 3


def test_negotiate():
    r = client.post("/api/negotiate", json=CFG).json()
    assert r["status"] == "deal" and r["report"]["final_price"]


def test_stream_ndjson():
    with client.stream("POST", "/api/negotiate/stream", json=CFG) as resp:
        events = [json.loads(line) for line in resp.iter_lines() if line]
    types = [e["type"] for e in events]
    assert types[0] == "start" and "turn" in types and types[-1] == "report"


def test_invalid_config_rejected():
    assert client.post("/api/negotiate", json={"buyer_limit": -5, "seller_limit": 1}).status_code == 422


def test_live_mode_human_seller_deal():
    start = client.post("/api/live/start", json=CFG).json()
    sid = start["session_id"]
    assert start["waiting_for_you"] and start["events"][0]["entry"]["role"] == "buyer"
    # buyer's opening must never reveal its max to the human
    assert "40,000" not in json.dumps(start)
    r = client.post(f"/api/live/{sid}/move", json={"message": "I want ₹39,000.", "offer": 39000, "action": "offer"}).json()
    assert r["waiting_for_you"]
    buyer_offer = r["events"][-2]["entry"]["offer"]
    r = client.post(f"/api/live/{sid}/move", json={"message": "Deal!", "action": "accept"}).json()
    assert r["finished"]
    report = r["events"][-1]["report"]
    assert report["outcome"] == "deal" and report["final_price"] == buyer_offer
    # cannot move after the end
    assert client.post(f"/api/live/{sid}/move", json={"message": "hi", "offer": 1, "action": "offer"}).status_code == 409


def test_live_bad_move_rejected():
    sid = client.post("/api/live/start", json=CFG).json()["session_id"]
    assert client.post(f"/api/live/{sid}/move", json={"message": "x", "action": "offer"}).status_code == 422


def test_site_pages_are_filled_in():
    browser = {"accept": "text/html"}
    for path in ("/", "/live", "/privacy.html", "/terms.html", "/thank-you.html",
                 "/static/arena.html", "/static/demo.html", "/static/privacy.html"):
        r = client.get(path, headers=browser)
        assert r.status_code == 200 and "__SITE_" not in r.text, path
    assert "mailto:" in client.get("/privacy.html").text
    assert client.get("/favicon.ico").status_code == 200
    assert client.get("/static/web/site.js").status_code == 200


def test_404_page_for_people_json_for_api():
    browser = {"accept": "text/html"}
    for path in ("/nope", "/static/nope.html"):
        r = client.get(path, headers=browser)
        assert r.status_code == 404 and "Page not found" in r.text and "__SITE_" not in r.text
    assert client.get("/api/rooms/ZZZZZZ", headers=browser).json()["detail"]
    assert client.get("/nope").json() == {"detail": "Not Found"}


def test_page_count_keeps_totals_only(tmp_path, monkeypatch):
    from app import main
    monkeypatch.setattr(main, "PAGE_COUNTS", tmp_path / "counts.json")
    for page in ("home", "home", "live"):
        assert client.post("/api/page-count", json={"page": page}).json() == {"ok": True}
    assert json.loads(main.PAGE_COUNTS.read_text()) == {"home": 2, "live": 1}
    assert client.post("/api/page-count", json={"page": "../x"}).status_code == 422


def test_landing_and_rooms_pages():
    rooms_page = client.get("/live").text
    assert 'id="createBtn"' in rooms_page
    assert client.get("/?room=ABC123").text == rooms_page  # invite links skip the landing page
    assert 'id="createBtn"' not in client.get("/").text
    assert client.get("/static/arena.html").status_code == 200  # embedded in the negotiation screen
