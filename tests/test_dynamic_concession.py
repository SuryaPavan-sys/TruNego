"""Judge feedback (b): concessions react to the opponent's last move and the time left."""
import itertools

from app import graph
from app.agents.negotiator import TurnContext, adapt_to_opponent, free_guidance, last_steps, plan_target
from app.schemas import NegotiationConfig


def buyer_ctx(seller_offers, buyer_offers, rnd=3, max_rounds=8, limit=40000):
    """Buyer at round `rnd`, after the given public offers (oldest first)."""
    transcript = []
    for s, b in itertools.zip_longest(seller_offers, buyer_offers):
        if b is not None:
            transcript.append({"role": "buyer", "offer": b})
        if s is not None:
            transcript.append({"role": "seller", "offer": s})
    return TurnContext(role="buyer", item="phone", limit=limit, persona="friendly", round=rnd,
                       max_rounds=max_rounds, transcript=transcript, own_last=buyer_offers[-1],
                       opp_last=seller_offers[-1])


def test_last_steps_reads_both_sides_concessions():
    assert last_steps(buyer_ctx([40000, 39500], [30000, 32000])) == (500, 2000)
    assert last_steps(buyer_ctx([40000], [30000])) is None  # nobody has moved twice yet


def test_small_opponent_move_means_a_smaller_move_from_us():
    ctx = buyer_ctx([40000, 39500], [30000, 32000])  # they gave 500, we gave 2,000
    curve = plan_target(ctx)
    moved = adapt_to_opponent(ctx, curve)
    assert ctx.own_last < moved < curve  # still moving, but less than the time curve alone


def test_matching_or_bigger_opponent_move_follows_the_curve():
    ctx = buyer_ctx([40000, 37000], [30000, 32000])  # they gave 3,000, we gave 2,000
    curve = plan_target(ctx)
    assert adapt_to_opponent(ctx, curve) == curve


def test_last_two_rounds_follow_the_deadline_not_the_opponent():
    ctx = buyer_ctx([40000, 39900], [30000, 32000], rnd=7, max_rounds=8)  # 2 rounds left
    curve = plan_target(ctx)
    assert adapt_to_opponent(ctx, curve) == curve


def test_adapted_price_never_passes_the_owner_limit():
    ctx = buyer_ctx([40000, 39900], [38000, 39000], limit=39950)
    assert adapt_to_opponent(ctx, 39950) <= 39950


def test_full_mock_runs_respect_each_owner_limit_for_every_persona():
    for bp, sp in itertools.product(["tough", "friendly", "deadline"], repeat=2):
        s = graph.run_to_end(NegotiationConfig(provider="mock", buyer_limit=40000, seller_limit=35000,
                                               buyer_persona=bp, seller_persona=sp).model_dump())
        for t in s["transcript"]:
            if t.get("offer") is not None:  # buyer never above its max, seller never below its min
                assert t["offer"] <= 40000 if t["role"] == "buyer" else t["offer"] >= 35000, (bp, sp, t)
        assert s["report"]["guardrails"]["blocked_drafts"] == 0, (bp, sp)  # the new step never triggers a guardrail


def test_llm_prompt_gets_the_opponent_move_and_rounds_left_but_not_the_limit():
    ctx = buyer_ctx([40000, 39500], [30000, 32000])
    text = free_guidance(ctx, ctx.left)
    assert "they moved ₹500" in text and "you moved ₹2,000" in text and f"{ctx.left} round(s)" in text
    assert "40,000" not in text  # the private limit is never put in the prompt line
