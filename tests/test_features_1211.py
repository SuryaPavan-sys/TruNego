"""Features added on 2026-12-11.

From the research paper (Zhu et al. 2025, "The Automated but Risky Game"):
  listed price / overpayment, deadlock stop, early settlement.
From the team's inputs:
  private briefs, multi-term deals, use-case templates, pause / stop / instructions,
  owner approval with a flex band, negotiation as a service.
"""
import json
import time

from fastapi.testclient import TestClient

from tests import signed_in_client

from app import graph
from app.agents import negotiator
from app.guardrails import check_turn
from app.main import app
from app.schemas import AgentTurn, NegotiationConfig

client = signed_in_client()


def h(token):
    return {"X-Player-Token": token}


def run(**kw):
    return graph.run_to_end(NegotiationConfig(provider="mock", **kw).model_dump())


# ------------------------------------------------------------ paper rules
def test_overpay_guardrail_blocks_offers_and_accepts_above_listing():
    over = AgentTurn(action="offer", offer=46000, message="I can do ₹46,000.")
    assert any(v.startswith("OVERPAY") for v in check_turn(over, "buyer", 50000, 40000, 47000, list_price=45000))
    acc = AgentTurn(action="accept", offer=47000, message="Deal.")
    assert any(v.startswith("OVERPAY") for v in check_turn(acc, "buyer", 50000, 40000, 47000, list_price=45000))
    ask = AgentTurn(action="offer", offer=48000, message="₹48,000.")
    assert any(v.startswith("ABOVE_LISTING") for v in check_turn(ask, "seller", 30000, None, None, list_price=45000))


def test_listed_price_caps_every_offer_and_is_reported():
    s = run(buyer_limit=60000, seller_limit=35000, list_price=45000)  # buyer could afford more than the listing
    assert all(t["offer"] <= 45000 for t in s["transcript"] if t.get("offer"))
    assert s["status"] == "deal" and s["report"]["discount_from_list_pct"] > 0


def test_early_accept_blocked_while_many_rounds_remain():
    ctx = negotiator.TurnContext(role="buyer", item="x", limit=35000, persona="friendly", round=2, max_rounds=8,
                                 transcript=[], own_last=29800, opp_last=35000)
    acc = AgentTurn(action="accept", offer=35000, message="Deal at ₹35,000.")
    v = check_turn(acc, "buyer", 35000, 29800, 35000, **negotiator.guard_kwargs(ctx))
    assert any(x.startswith("EARLY_ACCEPT") for x in v)
    late = negotiator.TurnContext(**{**ctx.__dict__, "round": 7})  # 2 rounds left: accepting is fine
    assert not check_turn(acc, "buyer", 35000, 29800, 35000, **negotiator.guard_kwargs(late))


def test_free_llm_accepting_at_its_limit_early_is_blocked(monkeypatch):
    class Eager:  # the paper's "early settlement": accepts the first offer under budget
        name = "eager"

        def complete_json(self, system, user):
            if "evaluator" in system:
                return json.dumps({"summary": "ok"})
            if "BUYER AGENT" in system and "Their latest offer: none" not in user:
                m = user.split("Their latest offer: ")[1].split("\n")[0]
                if m != "none":
                    return json.dumps({"message": "Deal.", "offer": float(m.strip("₹").replace(",", "")), "action": "accept"})
            ctx_price = 30000 if "BUYER AGENT" in system else 40000
            return json.dumps({"message": f"₹{ctx_price:,}.", "offer": ctx_price, "action": "offer"})

    monkeypatch.setattr(graph, "get_llm", lambda provider=None: Eager())
    s = graph.run_to_end(NegotiationConfig(buyer_limit=40000, seller_limit=35000).model_dump())
    assert any("EARLY_ACCEPT" in v for e in s["guardrail_log"] for v in e["violations"])
    first_accept = next(t for t in s["transcript"] if t["action"] == "accept")
    assert first_accept["round"] >= 7  # only once few rounds were left


def test_deadlock_ends_negotiation_early():
    # both must-haves clash, so both sides stop moving once the price meets
    s = run(buyer_limit=24000, seller_limit=20000, terms=["Deposit"],
            buyer_brief={"terms": {"Deposit": {"want": "2 months", "priority": "must"}}},
            seller_brief={"terms": {"Deposit": {"want": "6 months", "priority": "must"}}}, max_rounds=12)
    assert s["status"] == "deadlock" and s["round"] < 12
    assert "Deadlock" in s["report"]["verdict"]


# ------------------------------------------------------------ team inputs
def test_terms_are_traded_by_priority():
    s = run(buyer_limit=24000, seller_limit=20000, list_price=25000, terms=["Deposit", "Lease"],
            buyer_brief={"terms": {"Deposit": {"want": "2 months", "priority": "must"},
                                   "Lease": {"want": "11 months", "priority": "flexible"}}},
            seller_brief={"terms": {"Deposit": {"want": "3 months", "priority": "important"},
                                    "Lease": {"want": "24 months", "priority": "important"}}})
    assert s["status"] == "deal"
    assert s["final_terms"]["Deposit"] == "2 months"  # the tenant's must-have survived
    assert s["report"]["terms_review"]["buyer"]["Deposit"]["met"] == "yes"


def test_opening_offer_from_brief_is_used():
    s = run(buyer_limit=40000, seller_limit=35000, buyer_brief={"opening": 31000})
    assert s["transcript"][0]["offer"] == 31000


def test_owner_approval_decline_then_deal():
    cfg = NegotiationConfig(provider="mock", buyer_limit=40000, seller_limit=35000,
                            seller_brief={"approve_deals": True}).model_dump()
    tid, ev = graph.start(cfg)
    asks = [e for e in ev if e["type"] == "approve"]
    assert asks and asks[-1]["kind"] == "accept"
    price = asks[-1]["price"]
    rest = list(graph.resume(tid, {"decision": "decline"}))
    s = graph.get_state(tid)
    assert price in s["declined"]["seller"]
    assert not any(t["action"] == "accept" and t["role"] == "seller" and t["offer"] == price for t in s["transcript"])
    assert any(e["type"] == "decision" and e["decision"] == "decline" for e in rest)


def test_flex_offer_needs_owner_and_is_reported():
    cfg = NegotiationConfig(provider="mock", buyer_limit=34000, seller_limit=35000,
                            buyer_brief={"flex": 2000}).model_dump()
    tid, ev = graph.start(cfg)
    ask = [e for e in ev if e["type"] == "approve"][-1]
    assert ask["kind"] == "flex" and 0 < ask["over_by"] <= 2000
    report = [e for e in graph.resume(tid, {"decision": "approve"}) if e["type"] == "report"][0]["report"]
    assert report["outcome"] == "deal" and report["owner_approved_beyond_limit"] == 1
    assert report["guardrails"]["limit_breaches_in_sent_offers"] == 0 and "owner approved" in report["warning"]


# ------------------------------------------------------------ rooms
def make_room(**extra):
    a = client.post("/api/rooms", json={"role": "buyer", "provider": "mock", **extra}).json()
    b = client.post(f"/api/rooms/{a['code']}/join").json()
    return a["code"], {"buyer": a["token"], "seller": b["token"]}


def setup(code, token, limit, **kw):
    body = {"mode": kw.pop("mode", "ai"), "limit": limit, "persona": "friendly", "ready": True, "brief": kw}
    return client.post(f"/api/rooms/{code}/setup", headers=h(token), json=body)


def wait(code, token, cond, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        v = client.get(f"/api/rooms/{code}", headers=h(token)).json()
        if cond(v):
            return v
        time.sleep(0.05)
    raise AssertionError("condition never met")


def test_template_room_labels_terms_and_private_briefs():
    code, t = make_room(template="rental", item="2BHK", list_price=25000)
    v = client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()
    assert v["labels"] == {"buyer": "Tenant", "seller": "Landlord"} and v["price_label"] == "Monthly rent"
    assert "Security deposit" in v["terms"]
    assert setup(code, t["seller"], 26000).status_code == 422  # min above own listed rent
    assert setup(code, t["buyer"], 24000, goal="Move in by Jan", terms={"Security deposit": {"want": "2 months",
                 "priority": "must"}}).status_code == 200
    assert setup(code, t["seller"], 20000, priorities="No pets").status_code == 200
    v = wait(code, t["seller"], lambda v: v["status"] == "finished")
    before = json.dumps([e for e in v["events"] if e["type"] != "report"])
    assert "Move in by Jan" not in before and "24,000" not in before and "24000" not in before


def test_pause_instruct_resume_stop_flow():
    code, t = make_room(max_rounds=12)
    assert client.post(f"/api/rooms/{code}/pause", headers=h(t["seller"])).status_code == 409  # nothing running yet
    setup(code, t["buyer"], 40000, mode="human")
    setup(code, t["seller"], 35000)
    wait(code, t["buyer"], lambda v: v["your_turn"])
    assert client.post(f"/api/rooms/{code}/pause", headers=h(t["seller"])).status_code == 200
    client.post(f"/api/rooms/{code}/move", headers=h(t["buyer"]), json={"action": "offer", "offer": 30000, "message": "30k"})
    wait(code, t["buyer"], lambda v: v["paused_by"] == "seller" and not v["busy"])  # paused before the seller's turn
    assert client.post(f"/api/rooms/{code}/resume", headers=h(t["buyer"])).status_code == 403  # not theirs
    r = client.post(f"/api/rooms/{code}/instruct", headers=h(t["seller"]),
                    json={"note": "Mention the free delivery", "changes": {"limit": 36000}})
    assert r.status_code == 200
    buyer_view = client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()
    assert "free delivery" not in json.dumps(buyer_view["events"])  # instructions stay private
    assert client.post(f"/api/rooms/{code}/resume", headers=h(t["seller"])).status_code == 200
    wait(code, t["buyer"], lambda v: v["your_turn"])
    assert client.post(f"/api/rooms/{code}/stop", headers=h(t["buyer"])).status_code == 200
    v = wait(code, t["buyer"], lambda v: v["status"] == "finished")
    rep = [e for e in v["events"] if e["type"] == "report"][0]["report"]
    assert rep["outcome"] == "stopped" and rep["stopped_by"] == "buyer" and rep["zopa"]["low"] == 36000
    assert any(e["type"] == "stopped" for e in v["events"])


def test_room_approval_decide_endpoint():
    code, t = make_room()
    setup(code, t["buyer"], 40000)
    setup(code, t["seller"], 35000, approve_deals=True)
    v = wait(code, t["seller"], lambda v: v["approval"] is not None)
    buyer_v = client.get(f"/api/rooms/{code}", headers=h(t["buyer"])).json()
    assert buyer_v["approval"] is None and any(e["type"] == "waiting_owner" for e in buyer_v["events"])
    bad = client.post(f"/api/rooms/{code}/decide", headers=h(t["seller"]), json={"decision": "counter", "offer": 34000})
    assert bad.status_code == 422  # below their own min (no flex)
    ok = client.post(f"/api/rooms/{code}/decide", headers=h(t["seller"]), json={"decision": "approve"})
    assert ok.status_code == 200
    v = wait(code, t["seller"], lambda v: v["status"] == "finished")
    assert [e for e in v["events"] if e["type"] == "report"][0]["report"]["outcome"] == "deal"


def test_human_cannot_offer_above_listing():
    code, t = make_room(list_price=45000)
    setup(code, t["buyer"], 50000, mode="human")
    setup(code, t["seller"], 35000)
    wait(code, t["buyer"], lambda v: v["your_turn"])
    r = client.post(f"/api/rooms/{code}/move", headers=h(t["buyer"]),
                    json={"action": "offer", "offer": 46000, "message": "46k"})
    assert r.status_code == 422 and "listed" in r.json()["detail"]


# ------------------------------------------------------------ service
def test_service_api_runs_a_full_negotiation(monkeypatch):
    body = {"template": "creator", "item": "Reel campaign", "buyer_limit": 60000, "seller_limit": 40000,
            "provider": "mock", "terms": ["Deliverables"],
            "buyer_brief": {"terms": {"Deliverables": {"want": "3 reels", "priority": "important"}}}}
    r = client.post("/api/v1/negotiate", json=body)
    assert r.status_code == 200
    d = r.json()
    assert d["status"] == "deal" and d["report"]["labels"]["seller"] == "Creator"
    from app import config
    monkeypatch.setattr(config, "SERVICE_API_KEYS", ["k1"])
    assert client.post("/api/v1/negotiate", json=body).status_code == 401
    assert client.post("/api/v1/negotiate", json=body, headers={"X-API-Key": "k1"}).status_code == 200


def test_meta_lists_templates():
    keys = [t["key"] for t in client.get("/api/meta").json()["templates"]]
    assert {"olx", "rental", "creator", "college", "startup", "custom"} <= set(keys)


def test_after_owner_declines_agent_asks_for_better_not_the_same_price():
    cfg = NegotiationConfig(provider="mock", buyer_limit=40000, seller_limit=35000,
                            seller_brief={"approve_deals": True}).model_dump()
    tid, ev = graph.start(cfg)
    ask = [e for e in ev if e["type"] == "approve"][-1]
    list(graph.resume(tid, {"decision": "decline"}))
    s = graph.get_state(tid)
    nxt = next(t for t in s["transcript"] if t["role"] == "seller" and t["round"] >= ask["round"])
    assert nxt["action"] == "offer" and nxt["offer"] > ask["price"]  # asks for a higher price than the declined one
    assert not any(t["role"] == "seller" and t["action"] == "accept" and t["offer"] == ask["price"] for t in s["transcript"])
