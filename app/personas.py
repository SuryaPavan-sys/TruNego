"""Personas + time-based concession tactics (Faratin et al. style).

Each agent's "planned" offer at round t follows:
    alpha(t) = (t / (T-1)) ** (1 / beta)        # 0 at start -> 1 at deadline
    buyer:  anchor + alpha * (limit - anchor)   # climbs from a low anchor to its max
    seller: anchor - alpha * (anchor - limit)   # drops from a high anchor to its min

beta < 1  -> Boulware: holds firm, concedes late       (tough, deadline-driven)
beta > 1  -> Conceder: concedes early, closes quickly  (friendly)
"""
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Persona:
    key: str
    label: str
    tactic: str
    beta: float
    buyer_anchor: float  # buyer opens at limit * this
    seller_anchor: float  # seller opens at limit * this
    style: str  # tone instructions for the LLM


PERSONAS: dict[str, Persona] = {
    "tough": Persona(
        key="tough",
        label="Tough",
        tactic="Boulware (concede slowly, mostly late)",
        beta=0.5,
        buyer_anchor=0.70,
        seller_anchor=1.35,
        style="Firm, confident and businesslike. Point out flaws/strengths, "
        "justify every number, make small concessions only.",
    ),
    "friendly": Persona(
        key="friendly",
        label="Friendly",
        tactic="Conceder (concede early, aim for a quick win-win)",
        beta=2.0,
        buyer_anchor=0.85,
        seller_anchor=1.15,
        style="Warm, polite and cooperative. Build rapport, look for a fair "
        "middle ground, keep things positive.",
    ),
    "deadline": Persona(
        key="deadline",
        label="Deadline-driven",
        tactic="Boulware with a deadline rush (hold firm, then concede fast near the end)",
        beta=0.25,
        buyer_anchor=0.75,
        seller_anchor=1.25,
        style="Time-conscious and direct. Mention that time is running out, "
        "create urgency, push to close before the last round.",
    ),
}


def round_price(x: float, step: int = 100) -> float:
    return float(int(round(x / step)) * step)


def target_offer(role: str, persona_key: str, limit: float, t: int, total: int,
                 opening: Optional[float] = None, list_price: Optional[float] = None) -> float:
    """Planned offer for round index t (0-based) out of `total` rounds.

    opening    - the owner's preferred starting offer (replaces the persona's anchor)
    list_price - the public asking price: the buyer never offers above it and the
                 seller never asks above it (the paper's "overpayment" risk)
    """
    p = PERSONAS[persona_key]
    frac = min(1.0, max(0.0, t / max(1, total - 1)))
    alpha = frac ** (1.0 / p.beta)
    if role == "buyer":
        end = min(limit, list_price) if list_price else limit
        anchor = opening if opening else limit * p.buyer_anchor
        if list_price and not opening:
            anchor = min(anchor, list_price * p.buyer_anchor)  # e.g. open at 85% of the asking price
        anchor = min(anchor, end)
        return min(end, round_price(anchor + alpha * (end - anchor)))
    anchor = opening if opening else limit * p.seller_anchor
    if list_price:
        anchor = min(anchor, list_price)
    anchor = max(anchor, limit)
    return max(limit, round_price(anchor - alpha * (anchor - limit)))
