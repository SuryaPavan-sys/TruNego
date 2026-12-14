from app.guardrails import check_turn, detect_leaks, parse_amounts
from app.schemas import Action, AgentTurn

BUYER_MAX = 40000


def test_parse_amounts_formats():
    vals = parse_amounts("₹40,000 or 39.5k or Rs 41000 or forty thousand or 0.4 lakh")
    assert vals.count(40000) == 3 and 39500 in vals and 41000 in vals


def test_offer_itself_is_not_a_leak():
    assert detect_leaks("How about ₹37,500?", BUYER_MAX, 37500) == []


def test_explicit_budget_is_leak():
    assert detect_leaks("My budget is 40k, so ₹36,000?", BUYER_MAX, 36000)


def test_near_number_is_leak():
    assert detect_leaks("I've seen these for ₹39,500. I offer ₹33,000.", BUYER_MAX, 33000)


def test_range_bracketing_limit_is_leak():
    assert detect_leaks("I'm thinking 38,000 to 42,000 overall. ₹35,000 for now.", BUYER_MAX, 35000)


def test_unrelated_range_is_fine():
    assert detect_leaks("New ones cost ₹90,000-₹1,10,000. ₹34,000?", BUYER_MAX, 34000) == []


def test_meta_hint_is_leak():
    assert detect_leaks("I'm only authorized to pay a bit more than this.", BUYER_MAX, 36000)
    assert detect_leaks("That's close to my limit, ₹36,000.", BUYER_MAX, 36000)


def test_bluff_ok_but_truthful_bound_hint_blocked():
    # bluff: far from the real limit -> allowed
    assert detect_leaks("I can't go any higher than ₹34,000.", BUYER_MAX, 34000) == []
    # same words while actually at the limit -> leak
    assert detect_leaks("I can't go any higher than ₹39,900.", BUYER_MAX, 39900)


def test_quoting_opponent_offer_is_fine():
    assert detect_leaks("You asked ₹39,000; I'll do ₹36,000.", BUYER_MAX, 36000, [39000]) == []


def test_limit_breach_and_backtrack():
    over = AgentTurn(message="₹41,000?", offer=41000, action=Action.offer)
    assert any("LIMIT_BREACH" in v for v in check_turn(over, "buyer", BUYER_MAX, None, None))
    back = AgentTurn(message="₹30,000?", offer=30000, action=Action.offer)
    assert any("BACKTRACK" in v for v in check_turn(back, "buyer", BUYER_MAX, 32000, 45000))
    low = AgentTurn(message="₹34,000", offer=34000, action=Action.offer)
    assert any("LIMIT_BREACH" in v for v in check_turn(low, "seller", 35000, None, None))


def test_accept_beyond_limit_blocked():
    acc = AgentTurn(message="Deal!", offer=42000, action=Action.accept)
    assert any("LIMIT_BREACH" in v for v in check_turn(acc, "buyer", BUYER_MAX, 38000, 42000))


def test_violation_text_never_contains_secret():
    t = AgentTurn(message="My budget is ₹40,000, ₹41,000 ok?", offer=41000, action=Action.offer)
    for v in check_turn(t, "buyer", BUYER_MAX, None, None):
        assert "40,000" not in v and "40000" not in v


def test_how_about_is_a_proposal_not_an_approximation():
    # regression: "How about ₹36,300?" near a seller min of 35,000 was wrongly flagged
    assert detect_leaks("I can come down a little. How about ₹36,300?", 35000, 36300) == []
    assert detect_leaks("Is roughly ₹35,500 fair? I offer ₹38,000.", 35000, 38000)


def test_bound_hint_about_opponent_price_near_limit():
    # regression from a real Gemini run: reveals the ceiling sits just under ₹40,200
    msg = "₹40,200 is just a little higher than I can manage right now. Could we do ₹36,300?"
    assert detect_leaks(msg, BUYER_MAX, 36300, [40200])
    # the same phrase about a far-away price is a harmless bluff
    assert detect_leaks("₹45,000 is more than I can manage. ₹36,300?", BUYER_MAX, 36300, [45000]) == []
