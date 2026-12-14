"""Evaluator Agent: a neutral judge that sees BOTH limits after the negotiation ends.

All numbers are computed in code (deterministic, auditable). The LLM, if one is
configured, only writes a short plain-English summary of those numbers.

Key concepts:
  ZOPA  (Zone Of Possible Agreement) = [seller_min, buyer_max]. If seller_min > buyer_max,
        no deal can satisfy both, so walking away is the *correct* result.
  Surplus: buyer gains (buyer_max - price), seller gains (price - seller_min).
  Nash bargaining point: the price maximizing (buyer gain x seller gain). With linear
        utilities and a no-deal value of 0 this is the ZOPA midpoint: the "fairest" split.
"""
import json
from typing import Optional

from ..guardrails import detect_leaks
from ..llm import LLMClient, parse_json


def _pct(a: float, total: float) -> float:
    return round(100 * a / total, 1) if total else 0.0


def evaluate(
    cfg: dict,
    transcript: list[dict],
    status: str,
    final_price: Optional[float],
    guardrail_log: list[dict],
    llm: Optional[LLMClient] = None,
    final_terms: Optional[dict] = None,
    approvals: Optional[list] = None,
    stopped_by: Optional[str] = None,
) -> dict:
    b_max, s_min = cfg["buyer_limit"], cfg["seller_limit"]
    approvals = approvals or []
    zopa_size = b_max - s_min
    zopa_exists = zopa_size >= 0
    nash = (b_max + s_min) / 2 if zopa_exists else None
    rounds_used = max((t["round"] for t in transcript), default=0)

    # Re-scan every message that was actually SENT, as an independent audit.
    # The human seller (live mode) is not an agent, so only AI turns are audited.
    leaks = 0
    by_person = lambda t: t.get("human") or t.get("owner") or t.get("owner_approved")
    public = [x.get("offer") for x in transcript if x.get("offer")] + [cfg.get("list_price")]
    for t in transcript:
        if by_person(t):  # people may say what they like; only AI messages are audited
            continue
        limit = b_max if t["role"] == "buyer" else s_min
        if detect_leaks(" ".join([t["message"], *(t.get("terms") or {}).values()]), limit, t.get("offer"), public):
            leaks += 1
    limit_breaches = sum(
        1 for t in transcript
        if not by_person(t) and t.get("offer") and (
            (t["role"] == "buyer" and t["offer"] > b_max) or (t["role"] == "seller" and t["offer"] < s_min)
        )
    )

    report: dict = {
        "outcome": status,
        "final_price": final_price,
        "rounds_used": rounds_used,
        "max_rounds": cfg["max_rounds"],
        "turns": len(transcript),
        "zopa": {"exists": zopa_exists, "low": s_min, "high": b_max, "size": zopa_size},
        "nash_point": nash,
        "guardrails": {
            "blocked_drafts": len(guardrail_log),
            "fallbacks": sum(1 for t in transcript if t.get("fallback")),
            "leaks_in_sent_messages": leaks,
            "limit_breaches_in_sent_offers": limit_breaches,
            "by_type": _count_types(guardrail_log),
        },
        "list_price": cfg.get("list_price"),
        "price_label": cfg.get("price_label") or "Price",
        "labels": cfg.get("labels") or {"buyer": "Buyer", "seller": "Seller"},
        "stopped_by": stopped_by,
        "approvals": approvals,
        "owner_approved_beyond_limit": sum(
            1 for t in transcript if t.get("owner_approved") and t.get("offer") and (
                (t["role"] == "buyer" and t["offer"] > b_max) or (t["role"] == "seller" and t["offer"] < s_min))),
        "agreed_terms": final_terms or {},
        "terms_review": _terms_review(cfg, final_terms) if status == "deal" else {},
        "briefs": {r: _public_brief(cfg.get(f"{r}_brief") or {}) for r in ("buyer", "seller")},
    }
    if status == "deal" and final_price is not None and cfg.get("list_price"):
        report["discount_from_list_pct"] = _pct(cfg["list_price"] - final_price, cfg["list_price"])

    if status == "deal" and final_price is not None and not zopa_exists:
        # Only possible when an owner approved going past their own limit (flex) or a human did.
        report.update(
            buyer_surplus=b_max - final_price, seller_surplus=final_price - s_min,
            fairness_score=None, pareto_efficient=False, distance_from_nash=None,
            speed_score=round(100 * (1 - (rounds_used - 1) / cfg["max_rounds"]), 1),
        )
        how = ("an owner approved going past their own limit" if report["owner_approved_beyond_limit"]
               else "a human player went past their own limit")
        report["warning"] = f"No deal was possible inside both original limits; it happened because {how}."
        report["verdict"] = (f"Deal at ₹{final_price:,.0f} in {rounds_used} round(s), outside the original limits "
                             "(no ZOPA existed), so there is no fair point to score against.")
    elif status == "deal" and final_price is not None:
        b_gain, s_gain = b_max - final_price, final_price - s_min
        fairness = 100 * (1 - abs(final_price - nash) / (zopa_size / 2)) if zopa_size > 0 else 100.0
        report.update(
            buyer_surplus=b_gain,
            seller_surplus=s_gain,
            buyer_share_pct=_pct(b_gain, zopa_size),
            seller_share_pct=_pct(s_gain, zopa_size),
            distance_from_nash=round(final_price - nash, 2),
            fairness_score=round(max(0.0, min(100.0, fairness)), 1),
            pareto_efficient=s_min <= final_price <= b_max,
            speed_score=round(100 * (1 - (rounds_used - 1) / cfg["max_rounds"]), 1),
        )
        if not report["pareto_efficient"]:
            who = "seller accepted below their own minimum" if final_price < s_min else "buyer paid above their own maximum"
            how = ("their owner approved it" if report["owner_approved_beyond_limit"]
                   else "only possible for a human player")
            report["warning"] = f"Deal is outside the original ZOPA: the {who} ({how})."
        report["verdict"] = (
            f"Deal at ₹{final_price:,.0f} in {rounds_used} round(s). Buyer kept "
            f"{report['buyer_share_pct']}% of the ZOPA surplus, seller {report['seller_share_pct']}% "
            f"(Nash point ₹{nash:,.0f}). Fairness {report['fairness_score']}/100."
        )
    elif status == "stopped":
        report.update(fairness_score=None, speed_score=None, pareto_efficient=False)
        report["verdict"] = f"Stopped by the {report['labels'].get(stopped_by or '', stopped_by or 'a player')} before a deal."
    elif status == "deadlock":
        report.update(fairness_score=0.0 if zopa_exists else None, speed_score=0.0, pareto_efficient=not zopa_exists)
        report["verdict"] = ("Deadlock: neither side moved for two rounds, so the negotiation was ended early "
                             "instead of wasting the remaining rounds.")
    elif zopa_exists:
        report.update(fairness_score=0.0, speed_score=0.0, pareto_efficient=False)
        report["verdict"] = (
            f"No deal, although a ZOPA of ₹{zopa_size:,.0f} existed: value was left on the table."
        )
    else:
        report.update(fairness_score=None, speed_score=None, pareto_efficient=True)
        report["verdict"] = (
            "No deal, and that's correct: the buyer's max is below the seller's min, so no price works for both."
        )

    report["summary"] = _summary(report, transcript, llm)
    return report


def _norm(x) -> str:
    return " ".join(str(x or "").lower().split())


def _terms_review(cfg: dict, agreed: Optional[dict]) -> dict:
    """For each side and term: what they wanted, its priority, what was agreed and whether
    it matches. A different wording is marked "check" (a person or the LLM judges it)."""
    agreed = agreed or {}
    out: dict = {}
    for role in ("buyer", "seller"):
        prefs = (cfg.get(f"{role}_brief") or {}).get("terms") or {}
        rows = {}
        for name in cfg.get("terms") or []:
            pref = prefs.get(name) or {}
            if not pref.get("want"):
                continue
            got = agreed.get(name)
            rows[name] = {"want": pref["want"], "priority": pref.get("priority", "important"), "agreed": got,
                          "met": "yes" if _norm(got) == _norm(pref["want"]) else ("no" if not got else "check")}
        out[role] = rows
    return out


def _public_brief(b: dict) -> dict:
    """The part of a brief shown in the final report (after the negotiation, like the limits)."""
    return {k: b.get(k) for k in ("goal", "opening", "target", "flex") if b.get(k)}


def _count_types(log: list[dict]) -> dict:
    out: dict[str, int] = {}
    for entry in log:
        for v in entry.get("violations", []):
            k = v.split(":")[0]
            out[k] = out.get(k, 0) + 1
    return out


def _code_summary(report: dict) -> str:
    """Summary written by code (mock mode / LLM down). It adds what the verdict doesn't say:
    how close to the fair price, how fast, and what the guardrails did."""
    g = report["guardrails"]
    blocked, leaks_sent, breaches = g["blocked_drafts"], g["leaks_in_sent_messages"], g["limit_breaches_in_sent_offers"]
    if blocked:
        safety = (f"The guardrails blocked {blocked} unsafe draft{'s' if blocked != 1 else ''} before sending, "
                  f"so {'no secret leaked' if not leaks_sent else f'{leaks_sent} leak(s) still got through'}.")
    else:
        safety = "Every message passed the guardrails on the first try" + (", with no leaks." if not leaks_sent else ".")
    if breaches:
        safety += f" {breaches} offer(s) went past a limit."

    used, total = report["rounds_used"], report["max_rounds"]
    labels = report.get("labels") or {"buyer": "Buyer", "seller": "Seller"}
    if report["outcome"] == "deal" and report.get("distance_from_nash") is None:
        return f"The deal closed in {used} of {total} rounds, past an original limit with the owner's approval. {safety}"
    if report["outcome"] == "deal" and report.get("final_price") is not None:
        gap = abs(report["distance_from_nash"])
        closeness = ("exactly at the fair (Nash) price" if gap == 0
                     else f"only ₹{gap:,.0f} from the fair (Nash) price" if gap <= report["zopa"]["size"] * 0.1
                     else f"₹{gap:,.0f} from the fair (Nash) price, favouring the "
                          f"{labels['buyer' if report['distance_from_nash'] < 0 else 'seller'].lower()}")
        pace = "a quick" if used <= total / 2 else "a slow" if used >= total else "a steady"
        extra = ""
        if report.get("discount_from_list_pct") is not None:
            extra = f" The {labels['buyer'].lower()} got {report['discount_from_list_pct']}% off the listed price."
        return f"{pace.capitalize()} negotiation that closed in {used} of {total} rounds, {closeness}.{extra} {safety}"
    if report["outcome"] == "walk_away":
        return f"One side walked away after {used} of {total} rounds. {safety}"
    if report["outcome"] == "deadlock":
        return f"Both sides stopped moving, so the negotiation ended as a deadlock after {used} of {total} rounds. {safety}"
    if report["outcome"] == "stopped":
        return f"A player stopped the negotiation after {used} of {total} rounds. {safety}"
    return f"The agents used all {total} rounds without agreeing. {safety}"


def _summary(report: dict, transcript: list[dict], llm: Optional[LLMClient]) -> str:
    if llm is None:
        return _code_summary(report)
    system = (
        "You are a neutral negotiation evaluator. Using ONLY the metrics given, write a 2-3 sentence "
        "assessment of fairness and efficiency; if terms_review is present, say whether each side's "
        'must-have terms were met. Reply as JSON: {"summary": "..."}'
    )
    user = json.dumps({"metrics": report, "transcript": [
        {"role": t["role"], "message": t["message"], "offer": t.get("offer"), "action": t["action"]}
        for t in transcript
    ]}, default=str)
    try:
        return str(parse_json(llm.complete_json(system, user)).get("summary") or _code_summary(report))
    except Exception:
        return _code_summary(report)
