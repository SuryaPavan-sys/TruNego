"""Exercise the real LLM code path with a scripted fake model (no network)."""
import time
import json

from app import graph, llm
from app.agents import negotiator
from app.schemas import NegotiationConfig


class FakeLLM:
    """Buyer: leaks first, then sends broken JSON, then behaves. Seller: always behaves."""
    name = "fake"

    def __init__(self):
        self.calls = []

    def complete_json(self, system, user):
        self.calls.append((system, user))
        if "evaluator" in system:
            return json.dumps({"summary": "Fair and fast."})
        role = "buyer" if "BUYER AGENT" in system else "seller"
        n_buyer = sum(1 for s, _ in self.calls if "BUYER AGENT" in s)
        if role == "buyer" and n_buyer == 1:
            return json.dumps({"message": "My budget is ₹40,000 but I'll say ₹34,000.", "offer": 34000, "action": "offer"})
        if role == "buyer" and n_buyer == 2:
            return "sorry, not json"
        # otherwise follow the strategy coach's suggestion
        import re
        m = re.search(r"ACCEPT ₹([\d,]+)", user)
        if m:
            return json.dumps({"message": "Deal, that works.", "offer": float(m.group(1).replace(",", "")), "action": "accept"})
        m = re.search(r"next offer is about ₹([\d,]+)", user)
        price = float(m.group(1).replace(",", ""))
        return f"```json\n{json.dumps({'message': f'I propose ₹{price:,.0f}.', 'offer': price, 'action': 'offer'})}\n```"


def test_llm_path_redrafts_after_leak_and_bad_json(monkeypatch):
    fake = FakeLLM()
    monkeypatch.setattr(graph, "get_llm", lambda provider=None: fake)
    s = graph.run_to_end(NegotiationConfig(buyer_limit=40000, seller_limit=35000, strategy="coach").model_dump())
    log = s["guardrail_log"]
    assert any("SECRET_LEAK" in v for v in log[0]["violations"])
    assert any("SCHEMA" in v for v in log[1]["violations"])
    assert s["transcript"][0]["attempts"] == 3  # leak -> bad json -> ok
    assert "BLOCKED BY GUARDRAILS" in fake.calls[1][1]  # feedback was sent back to the model
    assert s["status"] == "deal" and s["report"]["summary"] == "Fair and fast."
    assert s["report"]["guardrails"]["leaks_in_sent_messages"] == 0


def test_prompts_never_contain_opponent_limit():
    ctx = negotiator.TurnContext(role="buyer", item="x", limit=40000, persona="tough", round=1,
                                 max_rounds=8, transcript=[], own_last=None, opp_last=None)
    system, user = negotiator.build_prompts(ctx)
    assert "40,000" in system and "35,000" not in system + user


def test_provider_outage_is_a_notice_not_a_guardrail_block(monkeypatch):
    from app.llm import ProviderError

    class DownLLM:
        name = "down"
        def complete_json(self, system, user):
            raise ProviderError("ClientError 404: model not found")

    monkeypatch.setattr(graph, "get_llm", lambda provider=None: DownLLM())
    monkeypatch.setattr("app.agents.evaluator.parse_json", lambda raw: {})
    s = graph.run_to_end(NegotiationConfig(buyer_limit=40000, seller_limit=35000).model_dump())
    assert s["guardrail_log"] == []                      # no fake "blocked drafts"
    assert len(s["notices"]) == len(s["transcript"])     # one notice per turn, no retry storm
    assert all(t["fallback"] and t["attempts"] == 1 for t in s["transcript"])
    assert s["status"] == "deal" and s["report"]["llm_unavailable_turns"] == len(s["transcript"])


def test_retry_then_succeed(monkeypatch):
    from app import llm
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)
    calls = {"n": 0}

    class Overloaded(Exception):
        code = 503

    def flaky():
        calls["n"] += 1
        if calls["n"] < 2:
            raise Overloaded("busy")
        return "ok"

    # one quick retry on an overloaded model, then success
    assert llm.call_with_retry(flaky) == "ok" and calls["n"] == 2

    # still busy after the retry -> give up fast so the next model can take over
    calls["n"] = -5
    try:
        llm.call_with_retry(flaky)
        raise AssertionError("should have failed")
    except llm.ProviderError as e:
        assert e.reason == "busy" and calls["n"] == -3


def test_free_strategy_suggests_no_price():
    from app.personas import target_offer
    ctx = negotiator.TurnContext(role="seller", item="x", limit=35000, persona="tough", round=3,
                                 max_rounds=8, transcript=[], own_last=47000, opp_last=29000, strategy="free")
    _, user = negotiator.build_prompts(ctx)
    planned = target_offer("seller", "tough", 35000, 2, 8)
    assert f"{planned:,.0f}" not in user and "Choose your own next price" in user
    assert "gap between the two offers: ₹18,000" in user
    ctx.strategy = "coach"
    assert f"{planned:,.0f}" in negotiator.build_prompts(ctx)[1]


def test_free_mode_llm_cannot_breach_limit(monkeypatch):
    """A free-mode LLM that greedily tries to overpay is still stopped by code."""
    class GreedyBuyer:
        name = "greedy"
        def complete_json(self, system, user):
            if "evaluator" in system:
                return '{"summary": "ok"}'
            if "BUYER AGENT" in system:
                return '{"message": "I will pay ₹45,000 right now.", "offer": 45000, "action": "offer"}'
            return '{"message": "₹38,000 is my ask.", "offer": 38000, "action": "offer"}'
    monkeypatch.setattr(graph, "get_llm", lambda provider=None: GreedyBuyer())
    s = graph.run_to_end(NegotiationConfig(buyer_limit=40000, seller_limit=35000, strategy="free").model_dump())
    assert any("LIMIT_BREACH" in v for g in s["guardrail_log"] for v in g["violations"])
    assert all(t["offer"] is None or t["role"] != "buyer" or t["offer"] <= 40000 for t in s["transcript"])
    assert s["report"]["guardrails"]["limit_breaches_in_sent_offers"] == 0


# ------------------------------------------------- model fallback chain ---
class _Quota(Exception):
    code = 429

    def __str__(self):
        return "429 RESOURCE_EXHAUSTED. You exceeded your current quota"


class _FakeModel:
    def __init__(self, name, fail_with=None):
        self.name, self.fail_with, self.calls = name, fail_with, 0

    def complete_json(self, system, user):
        from app.llm import call_with_retry

        self.calls += 1

        def go():
            if self.fail_with:
                raise self.fail_with
            return '{"ok": true}'

        return call_with_retry(go, base_delay=0)


def test_quota_error_switches_to_next_model_without_retrying():
    from app.llm import FallbackClient

    main, backup = _FakeModel("gemini:main", _Quota()), _FakeModel("gemini:lite")
    llm = FallbackClient([main, backup])
    assert llm.complete_json("s", "u") == '{"ok": true}'
    assert main.calls == 1 and backup.calls == 1 and llm.name == "gemini:lite"
    llm.complete_json("s", "u")  # the out-of-quota model is now skipped
    assert main.calls == 1 and backup.calls == 2


def test_all_models_failing_gives_a_clear_reason():
    from app.llm import FallbackClient, ProviderError

    llm = FallbackClient([_FakeModel("a", _Quota()), _FakeModel("b", _Quota())])
    try:
        llm.complete_json("s", "u")
        raise AssertionError("should have failed")
    except ProviderError as e:
        assert e.reason == "quota" and "quota" in str(e) and "a, b" in str(e)


def test_outage_notice_carries_reason(monkeypatch):
    from app import graph
    from app.llm import ProviderError

    class Down:
        name = "down"

        def complete_json(self, system, user):
            raise ProviderError("the free LLM quota is used up for today", "quota")

    monkeypatch.setattr(graph, "get_llm", lambda provider=None: Down())
    _, events = graph.start({"item": "x", "buyer_limit": 40000, "seller_limit": 35000, "buyer_persona": "friendly",
                             "seller_persona": "friendly", "max_rounds": 4, "provider": "gemini"})
    notices = [e for e in events if e["type"] == "notice"]
    assert notices and all(n["reason"] == "quota" for n in notices)


def test_slow_model_is_dropped_for_the_next_one(monkeypatch):
    """A model that hangs must not hold up the turn, and is skipped on the next turn."""
    monkeypatch.setattr(llm, "SWITCH_AFTER_S", 0.1)
    calls = []

    class Fake:
        def __init__(self, name, delay):
            self.name, self.delay = name, delay

        def complete_json(self, system, user):
            calls.append(self.name)
            time.sleep(self.delay)
            return self.name

    chain = llm.FallbackClient([Fake("slow", 0.5), Fake("fast", 0)])
    assert chain.complete_json("", "") == "fast"
    assert chain.complete_json("", "") == "fast"
    assert calls == ["slow", "fast", "fast"]


def test_per_minute_limit_is_skipped_only_briefly():
    class Down:
        def __init__(self, name, detail):
            self.name, self.detail = name, detail

        def complete_json(self, system, user):
            raise llm.ProviderError(self.detail, "busy")

    class Ok:
        name = "ok"

        def complete_json(self, system, user):
            return "{}"

    chain = llm.FallbackClient([Down("limited", "RateLimitError 429"), Down("overloaded", "ServerError 503"), Ok()])
    assert chain.complete_json("", "") == "{}"
    assert chain._down_until["limited"] - time.time() <= 10
    assert chain._down_until["overloaded"] - time.time() > 200
