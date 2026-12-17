"""Two-device play: the buyer and the seller each use their own client (token)."""
import json
import time

from fastapi.testclient import TestClient

from tests import signed_in_client

from app.main import app

client = signed_in_client()


def h(token):
    return {"X-Player-Token": token}


def make_room(creator="buyer", **extra):
    a = client.post("/api/rooms", json={"role": creator, "provider": "mock", **extra}).json()
    b = client.post(f"/api/rooms/{a['code']}/join").json()
    tokens = {a["role"]: a["token"], b["role"]: b["token"]}
    return a["code"], tokens


def setup(code, token, mode, limit, persona="friendly"):
    r = client.post(f"/api/rooms/{code}/setup", headers=h(token),
                    json={"mode": mode, "limit": limit, "persona": persona, "ready": True})
    assert r.status_code == 200, r.text
    return r.json()


def wait_idle(code, token, timeout=20):
    """Poll like the browser does until the server is waiting for a human or finished."""
    end = time.time() + timeout
    while time.time() < end:
        v = client.get(f"/api/rooms/{code}", headers=h(token)).json()
        if not v["busy"] and (v["status"] in ("finished", "error") or v["your_turn"] or v["status"] == "lobby"):
            return v
        other_turn = any(e["type"] == "waiting" for e in v["events"][-1:])
        if not v["busy"] and other_turn:
            return v
        time.sleep(0.05)
    raise AssertionError("room never became idle")


def events_before_report(view):
    out = []
    for e in view["events"]:
        if e["type"] == "report":
            break
        out.append(e)
    return out


def test_create_join_roles():
    code, tokens = make_room("seller")
    assert set(tokens) == {"buyer", "seller"} and len(code) == 6
    assert client.post(f"/api/rooms/{code}/join").status_code == 409  # room full
    assert client.post("/api/rooms/ZZZZZZ/join").status_code == 404
    assert client.get(f"/api/rooms/{code}", headers=h("not-a-player")).status_code == 403


def test_ai_vs_ai_on_two_devices_keeps_each_secret_private():
    code, t = make_room("buyer", demo_guardrails=True)
    lobby = setup(code, t["buyer"], "ai", 40000)
    assert lobby["status"] == "lobby" and lobby["other"]["joined"] and not lobby["other"]["ready"]
    setup(code, t["seller"], "ai", 35000)
    vb = wait_idle(code, t["buyer"])
    vs = client.get(f"/api/rooms/{code}", headers=h(t["seller"])).json()
    assert vb["status"] == "finished"
    report = [e for e in vb["events"] if e["type"] == "report"][0]["report"]
    assert report["outcome"] == "deal" and 36500 <= report["final_price"] <= 38000

    # Before the final report, neither device ever receives the other side's limit
    buyer_seen, seller_seen = json.dumps(events_before_report(vb)), json.dumps(events_before_report(vs))
    assert "35000" not in buyer_seen and "35,000" not in buyer_seen
    assert "40000" not in seller_seen and "40,000" not in seller_seen
    # Blocked drafts (guardrail demo) are only shown to the side whose agent made them
    assert all(e["role"] == "buyer" for e in vb["events"] if e["type"] == "blocked")
    assert all(e["role"] == "seller" for e in vs["events"] if e["type"] == "blocked")
    assert any(e["type"] == "blocked" for e in vb["events"])
    # A player's own view shows their limit, never the other's
    assert vb["you"]["limit"] == 40000 and "limit" not in vb["other"]
    # Setup can't change after the start
    r = client.post(f"/api/rooms/{code}/setup", headers=h(t["buyer"]), json={"mode": "ai", "limit": 1})
    assert r.status_code == 409


def test_human_buyer_vs_ai_seller():
    code, t = make_room("buyer")
    setup(code, t["buyer"], "human", 40000)
    setup(code, t["seller"], "ai", 35000, "tough")
    v = wait_idle(code, t["buyer"])
    assert v["your_turn"] and v["events"][-1]["type"] == "your_turn"  # human buyer opens
    move = lambda tok, body: client.post(f"/api/rooms/{code}/move", headers=h(tok), json=body)
    # seller can't move on the buyer's turn; nothing to accept yet; can't go above own max
    assert move(t["seller"], {"message": "hi", "offer": 39000, "action": "offer"}).status_code == 409
    assert move(t["buyer"], {"message": "deal", "action": "accept"}).status_code == 422
    assert move(t["buyer"], {"message": "41k?", "offer": 41000, "action": "offer"}).status_code == 422
    assert move(t["buyer"], {"message": "I can pay ₹33,000.", "offer": 33000, "action": "offer"}).status_code == 200
    v = wait_idle(code, t["buyer"])
    assert v["your_turn"]
    seller_offer = [e for e in v["events"] if e["type"] == "turn"][-1]["entry"]["offer"]
    assert seller_offer >= 35000
    if seller_offer <= 40000:
        assert move(t["buyer"], {"message": "Deal.", "action": "accept"}).status_code == 200
        v = wait_idle(code, t["buyer"])
        assert v["status"] == "finished"
        rep = [e for e in v["events"] if e["type"] == "report"][0]["report"]
        assert rep["outcome"] == "deal" and rep["final_price"] == seller_offer


def test_human_vs_human():
    code, t = make_room("seller")
    setup(code, t["seller"], "human", 35000)
    setup(code, t["buyer"], "human", 40000)
    move = lambda tok, body: client.post(f"/api/rooms/{code}/move", headers=h(tok), json=body)
    v = wait_idle(code, t["buyer"])
    assert v["your_turn"]
    vs = client.get(f"/api/rooms/{code}", headers=h(t["seller"])).json()
    assert not vs["your_turn"] and vs["events"][-1]["type"] == "waiting"
    assert move(t["buyer"], {"message": "₹36,000?", "offer": 36000, "action": "offer"}).status_code == 200
    wait_idle(code, t["seller"])
    assert move(t["seller"], {"message": "Can't go below my min", "offer": 34000, "action": "offer"}).status_code == 422
    assert move(t["seller"], {"message": "₹38,000.", "offer": 38000, "action": "offer"}).status_code == 200
    wait_idle(code, t["buyer"])
    assert move(t["buyer"], {"message": "OK, deal.", "action": "accept"}).status_code == 200
    v = wait_idle(code, t["buyer"])
    rep = [e for e in v["events"] if e["type"] == "report"][0]["report"]
    assert v["status"] == "finished" and rep["final_price"] == 38000


def test_leaving_ends_the_game_for_both():
    code, t = make_room()
    setup(code, t["buyer"], "human", 40000)
    setup(code, t["seller"], "human", 35000)
    wait_idle(code, t["seller"])
    assert client.post(f"/api/rooms/{code}/leave", headers=h(t["buyer"])).status_code == 200
    v = wait_idle(code, t["seller"])
    assert v["status"] == "finished"
    assert any(e["type"] == "control" and e["what"] == "leave" and e["role"] == "buyer" for e in v["events"])
    rep = [e for e in v["events"] if e["type"] == "report"][0]["report"]
    assert rep["outcome"] == "stopped" and rep["stopped_by"] == "buyer"


def test_leaving_the_lobby_keeps_the_room_open():
    code, t = make_room()
    client.post(f"/api/rooms/{code}/leave", headers=h(t["seller"]))
    v = client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()
    assert v["status"] == "lobby" and v["other"]["away"]
    client.get(f"/api/rooms/{code}", headers=h(t["seller"]))  # they come back
    assert not client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()["other"]["away"]


def test_lost_player_ends_the_game_only_when_it_waits_for_them():
    from app import rooms

    code, t = make_room()
    setup(code, t["buyer"], "human", 40000)
    setup(code, t["seller"], "human", 35000)
    wait_idle(code, t["seller"])  # the buyer moves first
    room = rooms.ROOMS[code]
    long_ago = time.time() - rooms.GONE_AFTER_SECONDS - 5
    room.sides["seller"].seen = long_ago
    assert client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()["status"] == "running"  # not their turn
    room.sides["buyer"].seen = room.waiting["since"] = long_ago
    client.get(f"/api/rooms/{code}", headers=h(t["seller"]))
    v = wait_idle(code, t["seller"])
    assert v["status"] == "finished"
    assert any(e["type"] == "control" and e["what"] == "lost" for e in v["events"])
