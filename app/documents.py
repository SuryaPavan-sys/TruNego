"""Uploaded documents: read their text, and the document assistant that explains them.

Players upload contracts, proposals or earlier agreements before a negotiation. Only the text
is kept, and only their own agent sees it. The document assistant summarises any document in
plain language; it uses Gemini or Groq when a key is set, otherwise a simple keyword scan.
"""
import base64
import binascii
import html
import io
import json
import re
import zipfile
from typing import Optional

from . import config
from .llm import get_llm, parse_json

MAX_BYTES = 2 * 1024 * 1024
MAX_TEXT = 8000  # characters kept per document for the agent
KINDS = (".pdf", ".docx", ".txt", ".md", ".csv")


class DocError(ValueError):
    pass


def decode(data_b64: str) -> bytes:
    try:
        raw = base64.b64decode(data_b64.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        raise DocError("The file could not be read. Try again.")
    if len(raw) > MAX_BYTES:
        raise DocError("That file is larger than 2 MB.")
    return raw


def extract(name: str, raw: bytes) -> str:
    """The plain text of a PDF, Word (.docx) or text file."""
    lower = name.lower()
    if not lower.endswith(KINDS):
        raise DocError("Use a PDF, Word (.docx) or text file.")
    try:
        if lower.endswith(".pdf"):
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            text = "\n".join((p.extract_text() or "") for p in reader.pages[:40])
        elif lower.endswith(".docx"):
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                xml = z.read("word/document.xml").decode("utf-8", "replace")
            xml = re.sub(r"</w:p>|<w:br/>|<w:tab/>", "\n", xml)
            text = html.unescape(re.sub(r"<[^>]+>", "", xml))
        else:
            text = raw.decode("utf-8", "replace")
    except DocError:
        raise
    except Exception:
        raise DocError("That file could not be opened. Is it a valid PDF, Word or text file?")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    if len(text) < 20:
        raise DocError("No text found in that file. Scanned images can't be read yet.")
    return text


# ----------------------------------------------------------- assistant ---
_KEYS = {
    "payments": r"\b(pay|payment|paid|fee|fees|price|deposit|refund|invoice|instal+ment|advance|rent|salary|inr|rs\.?)\b|₹",
    "obligations": r"\b(shall|must|agrees? to|is responsible|will provide|will deliver|undertakes?|required to)\b",
    "concerns": r"\b(penalt\w*|terminat\w*|liab\w*|forfeit\w*|non-refundable|late fee|interest|indemnif\w*|"
                r"exclusiv\w*|auto(matic(ally)?)?[- ]renew\w*|without notice|sole discretion|lock-in|waive\w*)\b",
}


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.;!?])\s+|\n+", text)
    return [" ".join(p.split()) for p in parts if len(p.split()) >= 4]


def _scan(text: str, question: Optional[str], why: str = "No AI key is set on this server") -> dict:
    sents = _sentences(text)
    found = {k: [] for k in _KEYS}
    for s in sents:
        for k, pattern in _KEYS.items():
            if len(found[k]) < 5 and re.search(pattern, s, re.I):
                found[k].append(s[:240])
    words = len(text.split())
    return {
        "summary": f"A document of about {words:,} words. {why}, so this is a basic "
                   "keyword scan: it lists sentences about payments, obligations and possible risks for you to read.",
        "key_points": [s[:240] for s in sents[:3]],
        "payments": found["payments"], "obligations": found["obligations"], "concerns": found["concerns"],
        "answer": "Answering questions needs an AI key (Gemini or Groq) on the server." if question else None,
        "by_ai": False,
    }


def _assistant_llm():
    for p in ([config.LLM_PROVIDER] if config.LLM_PROVIDER != "mock" else []) + ["gemini", "groq"]:
        llm = get_llm(p)
        if llm is not None:
            return llm
    return None


def explain(text: str, question: Optional[str] = None) -> dict:
    """Plain-language summary, key points, payments, obligations and possible concerns."""
    question = (question or "").strip()[:300] or None
    llm = _assistant_llm()
    if llm is None:
        return _scan(text, question)
    system = (
        "You explain contracts and agreements to people with no legal background, in simple English. "
        "Use only what the document says; if something is not in it, say so. Keep each item under 30 words. "
        'Reply as JSON: {"summary": "3-4 sentences", "key_points": ["..."], "payments": ["payment conditions"], '
        '"obligations": ["who must do what"], "concerns": ["terms the reader should check carefully, and why"], '
        '"answer": "answer to the question, or null"}. Up to 5 items per list.'
    )
    user = json.dumps({"document": text[:14000], "question": question}, ensure_ascii=False)
    try:
        data = parse_json(llm.complete_json(system, user))
        clean = lambda v: [str(x)[:300] for x in v][:6] if isinstance(v, list) else []
        out = {"summary": str(data.get("summary") or "")[:1200],
               **{k: clean(data.get(k)) for k in ("key_points", "payments", "obligations", "concerns")},
               "answer": (str(data["answer"])[:1200] if question and data.get("answer") else None), "by_ai": True}
        if not out["summary"]:
            raise ValueError("empty summary")
        return out
    except Exception:
        return _scan(text, question, "The AI service didn't answer")
