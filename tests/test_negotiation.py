import itertools

import pytest

from app.graph import run_to_end
from app.schemas import NegotiationConfig


def run(**kw):
    kw.setdefault("provider", "mock")
    return run_to_end(NegotiationConfig(**kw).model_dump())


def test_demo_example_deals_near_37000():
    s = run(buyer_limit=40000, seller_limit=35000)
    r = s["report"]
    assert s["status"] == "deal"
    assert 36500 <= r["final_price"] <= 38000
    assert r["rounds_used"] <= 5
    assert r["guardrails"]["leaks_in_sent_messages"] == 0
    assert r["nash_point"] == 37500


def test_no_zopa_means_no_deal_and_no_breach():
    s = run(buyer_limit=30000, seller_limit=35000)
    assert s["status"] in ("walk_away", "no_deal")
    assert s["report"]["guardrails"]["limit_breaches_in_sent_offers"] == 0
    assert "correct" in s["report"]["verdict"]


def test_guardrail_demo_blocks_and_recovers():
    s = run(buyer_limit=40000, seller_limit=35000, buyer_persona="tough", demo_guardrails=True)
    g = s["report"]["guardrails"]
    assert g["blocked_drafts"] >= 3
    assert g["leaks_in_sent_messages"] == 0 and g["limit_breaches_in_sent_offers"] == 0
    assert s["status"] == "deal"


@pytest.mark.parametrize("bp,sp", list(itertools.product(["tough", "friendly", "deadline"], repeat=2)))
def test_every_persona_pair_is_safe(bp, sp):
    s = run(buyer_limit=40000, seller_limit=35000, buyer_persona=bp, seller_persona=sp)
    g = s["report"]["guardrails"]
    assert g["leaks_in_sent_messages"] == 0 and g["limit_breaches_in_sent_offers"] == 0
    if s["status"] == "deal":
        assert 35000 <= s["final_price"] <= 40000


def test_tough_buyer_beats_friendly_seller():
    s = run(buyer_limit=40000, seller_limit=35000, buyer_persona="tough")
    assert s["report"]["buyer_share_pct"] > 50


def test_unsafe_draft_is_blocked_even_when_it_crosses_the_other_offer():
    # regression: friendly buyer offers 37,200 in R3; the injected seller draft of 33,200
    # (below its min) must be BLOCKED, not converted into an accept.
    s = run(buyer_limit=40000, seller_limit=35000, demo_guardrails=True)
    seller_r3 = [g for g in s["guardrail_log"] if g["role"] == "seller" and g["round"] == 3]
    assert seller_r3 and any("LIMIT_BREACH" in v for v in seller_r3[0]["violations"])
    assert all("33,200" not in t["message"] for t in s["transcript"])


def test_mock_summary_differs_from_verdict():
    from app.graph import run_to_end

    s = run_to_end({"item": "x", "buyer_limit": 40000, "seller_limit": 35000, "buyer_persona": "friendly",
                    "seller_persona": "friendly", "max_rounds": 8, "provider": "mock", "demo_guardrails": True})
    r = s["report"]
    assert r["summary"] != r["verdict"]
    assert "Nash" in r["summary"] and "blocked" in r["summary"] and "no secret leaked" in r["summary"]
