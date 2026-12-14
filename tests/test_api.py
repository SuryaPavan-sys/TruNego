import json

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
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
