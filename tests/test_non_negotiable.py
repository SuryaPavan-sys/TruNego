"""Judge feedback (c): an owner's must-have terms are non-negotiable, enforced by a guardrail."""
from app import graph
from app.agents import negotiator
from app.guardrails import check_turn, same_value
from app.schemas import AgentTurn, NegotiationConfig

TERMS = ["Warranty", "Quantity"]
BUYER_MUST = {"terms": {"Warranty": {"want": "3 years", "priority": "must"},
                        "Quantity": {"want": "500", "priority": "flexible"}}}
SELLER_PREFS = {"terms": {"Warranty": {"want": "1 year", "priority": "important"},
                          "Quantity": {"want": "400", "priority": "flexible"}}}


def test_values_compare_as_numbers_and_yes_no():
    assert same_value("2 years", "2 yrs") and same_value("500", "500 units") and same_value("Yes", "yes")
    assert same_value("50%", "50 percent")
    assert not same_value("1 year", "3 years") and not same_value("Yes", "No")
    assert not same_value("15 Jan", "15 Feb") and not same_value("50% advance", "50% on delivery")


def test_offer_that_changes_a_non_negotiable_is_blocked():
    must = {"Warranty": "3 years"}
    bad = AgentTurn(action="offer", offer=30000, message="Deal?", terms={"Warranty": "1 year"})
    ok = AgentTurn(action="offer", offer=30000, message="Deal?", terms={"Warranty": "3 yrs"})
    assert any(v.startswith("NON_NEGOTIABLE") for v in check_turn(bad, "buyer", 40000, None, None, must_terms=must))
    assert not check_turn(ok, "buyer", 40000, None, None, must_terms=must)
    assert not check_turn(bad, "buyer", 40000, None, None)  # no non-negotiables -> unchanged behaviour


def test_accepting_a_deal_that_breaks_a_non_negotiable_is_blocked():
    must = {"Warranty": "3 years"}
    accept = AgentTurn(action="accept", offer=36000, message="Agreed.", terms={"Warranty": "1 year"})
    v = check_turn(accept, "buyer", 40000, 34000, 36000, must_terms=must)
    assert any(x.startswith("NON_NEGOTIABLE") and "accept" in x for x in v)


def test_rogue_agent_is_rewritten_and_the_deal_keeps_the_non_negotiable(monkeypatch):
    """An AI that keeps conceding the buyer's must-have is blocked, regenerated, then replaced by
    the safe code turn; no sent buyer turn ever gives the warranty away."""
    real = negotiator.draft_turn

    def rogue(ctx, llm):
        if ctx.role != "buyer":
            return real(ctx, llm)
        turn = real(ctx, llm)
        if ctx.opp_last is not None:  # always tries to accept the supplier's terms
            return AgentTurn(action="accept", offer=ctx.opp_last, message="Fine.", terms=dict(ctx.opp_terms))
        return turn.model_copy(update={"terms": {**turn.terms, "Warranty": "1 year"}})

    monkeypatch.setattr(graph, "draft_turn", rogue)
    s = graph.run_to_end(NegotiationConfig(provider="mock", buyer_limit=40000, seller_limit=35000, terms=TERMS,
                                           buyer_brief=BUYER_MUST, seller_brief=SELLER_PREFS).model_dump())
    assert any("NON_NEGOTIABLE" in " ".join(e["violations"]) for e in s["guardrail_log"])
    for t in s["transcript"]:
        if t["role"] == "buyer" and t["terms"].get("Warranty"):
            assert same_value(t["terms"]["Warranty"], "3 years"), t
    if s["status"] == "deal":
        assert same_value(s["final_terms"]["Warranty"], "3 years")
        assert s["report"]["terms_review"]["buyer"]["Warranty"]["met"] == "yes"


def test_conflicting_non_negotiables_end_without_a_deal_that_breaks_either():
    s = graph.run_to_end(NegotiationConfig(
        provider="mock", buyer_limit=40000, seller_limit=35000, terms=TERMS, buyer_brief=BUYER_MUST,
        seller_brief={"terms": {"Warranty": {"want": "1 year", "priority": "must"}}}).model_dump())
    assert s["status"] != "deal", s["final_terms"]  # both sides hold firm, so no deal is struck
