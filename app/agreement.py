"""The written agreement after a deal: built from what both sides agreed, signed by both, as a PDF.

The clauses are written by code from the agreed price and terms only, so nothing is invented.
When an AI provider is set, the AI adds a short plain-language summary of those same facts.
Each signature records the typed name, the time and the document fingerprint (SHA-256 of the
agreement text) that was signed, so any later change to the text would show.
"""
import hashlib
import io
import json
import time
from datetime import datetime, timezone
from typing import Optional

from .llm import get_llm, parse_json


def _inr(x: float) -> str:
    return f"₹{x:,.0f}"


def _clauses(item: str, labels: dict, price_label: str, price: float, terms: dict, code: str, date: str) -> list[str]:
    B, S = labels.get("buyer", "Buyer"), labels.get("seller", "Seller")
    out = [
        f"Subject: {item}.",
        f"{price_label}: the {B} will pay the {S} {_inr(price)}.",
    ]
    out += [f"{name}: {value}." for name, value in terms.items() if str(value).strip()]
    out += [
        f"Both parties reached these terms through TruNego (room {code}) on {date}, and each party "
        "approved the outcome.",
        "Anything not written above was not agreed in this negotiation.",
        "This document records what both parties agreed. It is not legal advice. For large or legally "
        "binding deals, have it reviewed before relying on it.",
    ]
    return out


def fingerprint(a: dict) -> str:
    """SHA-256 of the agreement's content (not the signatures)."""
    body = {k: a[k] for k in ("title", "code", "date", "parties", "item", "price_label", "price", "terms", "clauses", "summary")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _ai_summary(facts: dict, provider: Optional[str]) -> Optional[str]:
    llm = get_llm(provider)
    if llm is None:
        return None
    system = ("You write a plain-language summary of an agreement between two parties. Use ONLY the facts "
              "given; never add obligations, dates or amounts that are not in them. 2 or 3 short sentences. "
              'Reply as JSON: {"summary": "..."}')
    try:
        text = str(parse_json(llm.complete_json(system, json.dumps(facts, ensure_ascii=False))).get("summary") or "")
        return text.strip()[:600] or None
    except Exception:
        return None


def build(code: str, item: str, labels: dict, price_label: str, price: float, terms: dict,
          provider: Optional[str] = None) -> dict:
    date = datetime.now(timezone.utc).strftime("%d %b %Y")
    B, S = labels.get("buyer", "Buyer"), labels.get("seller", "Seller")
    terms = {k: str(v) for k, v in (terms or {}).items() if str(v).strip()}
    facts = {"item": item, "paying_party": B, "paid_party": S, "price_label": price_label,
             "price_inr": price, "terms": terms}
    ai = _ai_summary(facts, provider)
    summary = ai or (f"The {B} and the {S} agreed on {item} for {_inr(price)}"
                     + (f", with {len(terms)} other term{'s' if len(terms) != 1 else ''} agreed." if terms else "."))
    a = {
        "title": f"Agreement: {item}",
        "code": code, "date": date,
        "parties": {"buyer": B, "seller": S},
        "item": item, "price_label": price_label, "price": price, "terms": terms,
        "clauses": _clauses(item, labels, price_label, price, terms, code, date),
        "summary": summary, "summary_by_ai": ai is not None,
        "signatures": {}, "status": "awaiting",
    }
    a["hash"] = fingerprint(a)
    return a


def sign(a: dict, role: str, name: str) -> dict:
    """Add one party's signature. Returns the updated agreement."""
    name = " ".join(name.split())
    if not 2 <= len(name) <= 80:
        raise ValueError("Type your full name to sign (2 to 80 characters).")
    if role in a["signatures"]:
        raise ValueError("You have already signed this agreement.")
    if fingerprint(a) != a["hash"]:
        raise ValueError("The agreement text changed, so it can't be signed.")
    sigs = {**a["signatures"], role: {"name": name, "at": time.time(), "hash": a["hash"]}}
    return {**a, "signatures": sigs, "status": "signed" if len(sigs) == 2 else "awaiting"}


# ------------------------------------------------------------------ PDF ---
def _latin(text: str) -> str:
    """The PDF's built-in fonts only cover Latin-1: spell out the rupee sign and smart punctuation."""
    for a, b in (("₹", "INR "), ("–", "-"), ("—", "-"), ("‘", "'"), ("’", "'"), ("“", '"'), ("”", '"'), ("…", "...")):
        text = text.replace(a, b)
    return text.encode("latin-1", "replace").decode("latin-1")


def pdf(a: dict) -> bytes:
    from html import escape
    from reportlab.lib.colors import HexColor
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    t = lambda s: escape(_latin(str(s)))
    grey = HexColor("#555555")
    st = {
        "title": ParagraphStyle("t", fontName="Helvetica-Bold", fontSize=20, leading=25, spaceAfter=4),
        "sub": ParagraphStyle("s", fontName="Helvetica", fontSize=10, leading=14, textColor=grey, spaceAfter=14),
        "h": ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=12, leading=16, spaceBefore=12, spaceAfter=6),
        "p": ParagraphStyle("p", fontName="Helvetica", fontSize=10.5, leading=15, spaceAfter=5),
        "sig": ParagraphStyle("g", fontName="Helvetica-Oblique", fontSize=15, leading=19),
        "small": ParagraphStyle("m", fontName="Helvetica", fontSize=8.5, leading=12, textColor=grey),
    }
    B, S = a["parties"]["buyer"], a["parties"]["seller"]
    story = [Paragraph(t(a["title"]), st["title"]),
             Paragraph(t(f"Room {a['code']} · {a['date']} · " + ("Signed by both parties" if a["status"] == "signed"
                                                                  else "Awaiting signatures")), st["sub"]),
             Paragraph("Summary", st["h"]), Paragraph(t(a["summary"]), st["p"]),
             Paragraph("Agreed terms", st["h"])]
    story += [Paragraph(f"{i}. {t(c)}", st["p"]) for i, c in enumerate(a["clauses"], 1)]
    story.append(Paragraph("Signatures", st["h"]))
    cells = []
    for role, label in (("buyer", B), ("seller", S)):
        sig = a["signatures"].get(role)
        when = datetime.fromtimestamp(sig["at"], timezone.utc).strftime("%d %b %Y, %H:%M UTC") if sig else ""
        cells.append([Paragraph(t(sig["name"]) if sig else "&nbsp;", st["sig"]),
                      Paragraph(t(f"{label}: " + (f"signed electronically on {when}" if sig else "not signed yet")), st["small"])])
    table = Table([[cells[0], cells[1]]], colWidths=[240, 240])
    table.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0, grey), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    story += [table, Spacer(1, 18),
              Paragraph(t(f"Document fingerprint (SHA-256): {a['hash']}"), st["small"]),
              Paragraph("Each signature above was typed by that party in TruNego and records the fingerprint "
                        "of the text they signed. "
                        + ("The summary was written by an AI from the agreed facts. " if a.get("summary_by_ai") else ""),
                        st["small"])]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=56, rightMargin=56, topMargin=56, bottomMargin=56,
                      title=_latin(a["title"]), author="TruNego").build(story)
    return buf.getvalue()
