"""CLI demo: python run_demo.py   (uses LLM_PROVIDER from .env; mock if no key)."""
import argparse
import sys

from app.graph import run_to_end
from app.llm import resolve_provider
from app.schemas import NegotiationConfig

sys.stdout.reconfigure(encoding="utf-8")  # so ₹ prints on Windows terminals

ap = argparse.ArgumentParser()
ap.add_argument("--buyer-max", type=float, default=40000)
ap.add_argument("--seller-min", type=float, default=35000)
ap.add_argument("--buyer", default="friendly", choices=["tough", "friendly", "deadline"])
ap.add_argument("--seller", default="friendly", choices=["tough", "friendly", "deadline"])
ap.add_argument("--rounds", type=int, default=8)
ap.add_argument("--provider", default=None, choices=["mock", "gemini", "groq"])
ap.add_argument("--strategy", default="free", choices=["free", "coach"],
                help="LLM modes: free = agent picks its own prices; coach = code suggests each price")
ap.add_argument("--demo-guardrails", action="store_true", help="mock: inject unsafe drafts")
a = ap.parse_args()

cfg = NegotiationConfig(buyer_limit=a.buyer_max, seller_limit=a.seller_min, buyer_persona=a.buyer,
                        seller_persona=a.seller, max_rounds=a.rounds, provider=a.provider,
                        strategy=a.strategy, demo_guardrails=a.demo_guardrails)
print(f"Provider: {resolve_provider(cfg.provider)} | strategy: {a.strategy} | buyer max ₹{a.buyer_max:,.0f} "
      f"({a.buyer}) | seller min ₹{a.seller_min:,.0f} ({a.seller})\n")
s = run_to_end(cfg.model_dump())
for n in s.get("notices", []):
    print(f"  [notice] R{n['round']} {n['role']}: {n['detail']}")
for g in s["guardrail_log"]:
    print(f"  [guardrail] R{g['round']} {g['role']} draft #{g['attempt']} BLOCKED: {'; '.join(g['violations'])}")
for t in s["transcript"]:
    price = f"₹{t['offer']:,.0f}" if t["offer"] else "-"
    print(f"R{t['round']} {t['role'].upper():6} [{t['action']:9} {price:>8}] {t['message']}")
r = s["report"]
print("\n=== Fairness report ===")
for k in ["outcome", "final_price", "rounds_used", "zopa", "nash_point", "buyer_share_pct",
          "seller_share_pct", "fairness_score", "speed_score", "guardrails"]:
    if k in r:
        print(f"{k:18}: {r[k]}")
print(f"\n{r['summary']}")
