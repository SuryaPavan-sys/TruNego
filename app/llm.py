"""LLM provider switch: Gemini (primary), Groq, or offline mock.

Every client exposes one method:  complete_json(system, user) -> str (raw JSON text)
`get_llm()` returns None for mock mode; the agents then use a deterministic,
code-only policy instead of calling a model.

Fallback chain: when a model is out of quota, overloaded or missing, the next one is
tried automatically (main Gemini model -> backup Gemini models -> Groq, or the reverse
when Groq is chosen). A failed model is skipped for a while so turns stay fast.
"""
import json
import logging
import re
import time
from typing import Optional, Protocol

from . import config

log = logging.getLogger("trunego.llm")


class ProviderError(Exception):
    """The LLM service itself failed (outage, bad model name, quota, network).
    This is NOT the model misbehaving, so it is not treated as a guardrail block.

    reason: "quota" | "busy" | "not_found" | "auth" | "other"
    """

    def __init__(self, detail: str, reason: str = "other"):
        super().__init__(detail)
        self.reason = reason


TRANSIENT = {429, 500, 502, 503, 504}
CALL_TIMEOUT_S = 15  # a model that hangs longer than this is treated as busy -> next model

FRIENDLY = {
    "quota": "the free LLM quota is used up for today",
    "busy": "the LLM service is overloaded right now",
    "not_found": "the configured model name does not exist",
    "auth": "the API key was rejected",
    "other": "the LLM service could not be reached",
}


def classify(e: Exception) -> str:
    code = getattr(e, "code", None) or getattr(e, "status_code", None)
    text = str(e).upper()
    if "RESOURCE_EXHAUSTED" in text or "QUOTA" in text:
        return "quota"
    if code == 404 or "NOT_FOUND" in text or "DOES NOT EXIST" in text:
        return "not_found"
    if code in (401, 403) or "API_KEY" in text or "PERMISSION" in text:
        return "auth"
    if code in TRANSIENT or "timeout" in type(e).__name__.lower() or "connection" in type(e).__name__.lower():
        return "busy"
    return "other"


def call_with_retry(fn, attempts: int = 2, base_delay: float = 1.0):
    """Retry overloaded/rate-limited calls with exponential backoff. Fail fast when
    retrying can't help (daily quota used up, unknown model, bad key)."""
    for i in range(attempts):
        try:
            return fn()
        except Exception as e:
            code = getattr(e, "code", None) or getattr(e, "status_code", None)
            reason = classify(e)
            if reason == "busy" and i < attempts - 1:
                log.warning("LLM call failed (%s), retrying in %.1fs", code or type(e).__name__, base_delay * 2**i)
                time.sleep(base_delay * 2**i)
                continue
            raise ProviderError(f"{type(e).__name__} {code or ''}: {str(e)[:140]}", reason) from e


class LLMClient(Protocol):
    name: str

    def complete_json(self, system: str, user: str) -> str: ...


class GeminiClient:
    def __init__(self, api_key: str, model: str):
        from google import genai  # imported lazily so mock mode needs no SDK setup

        from google.genai import types

        self._genai = genai
        self.client = genai.Client(api_key=api_key,
                                   http_options=types.HttpOptions(timeout=CALL_TIMEOUT_S * 1000))
        self.model = model
        self.name = f"gemini:{model}"

    def complete_json(self, system: str, user: str) -> str:
        from google.genai import types

        resp = call_with_retry(lambda: self.client.models.generate_content(
            model=self.model,
            contents=user,
            config=types.GenerateContentConfig(
                system_instruction=system,
                response_mime_type="application/json",  # forces JSON output
                temperature=0.7,
            ),
        ))
        return resp.text or ""


class GroqClient:
    def __init__(self, api_key: str, model: str):
        from groq import Groq

        # our own retry + model fallback handle errors, so the SDK's extra retries are off
        self.client = Groq(api_key=api_key, timeout=CALL_TIMEOUT_S, max_retries=0)
        self.model = model
        self.name = f"groq:{model}"

    def complete_json(self, system: str, user: str) -> str:
        resp = call_with_retry(lambda: self.client.chat.completions.create(
            model=self.model,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            response_format={"type": "json_object"},
            temperature=0.7,
        ))
        return resp.choices[0].message.content or ""


class FallbackClient:
    """Tries several clients in order. A client that fails with quota / not-found / auth
    is skipped for COOLDOWN seconds (busy: a short pause), so later turns go straight
    to a working model."""

    COOLDOWN = {"quota": 15 * 60, "not_found": 60 * 60, "auth": 60 * 60, "busy": 60, "other": 60}

    def __init__(self, clients: list):
        self.clients = clients
        self._down_until: dict[str, float] = {}
        self.active = clients[0].name if clients else "none"

    @property
    def name(self) -> str:
        return self.active

    def complete_json(self, system: str, user: str) -> str:
        errors: list[ProviderError] = []
        now = time.time()
        usable = [c for c in self.clients if self._down_until.get(c.name, 0) <= now]
        for client in usable or self.clients:  # if all are cooling down, try them anyway
            try:
                out = client.complete_json(system, user)
                if client.name != self.active:
                    log.warning("LLM switched to %s", client.name)
                self.active = client.name
                return out
            except ProviderError as e:
                log.warning("LLM %s failed (%s): %s", client.name, e.reason, e)
                self._down_until[client.name] = time.time() + self.COOLDOWN.get(e.reason, 60)
                errors.append(e)
        tried = ", ".join(c.name for c in (usable or self.clients))
        reason = errors[0].reason if errors else "other"
        raise ProviderError(f"{FRIENDLY[reason]} (tried {tried})", reason)


def _clients_for(provider: str) -> list:
    gemini = [] if not config.GEMINI_API_KEY else [
        GeminiClient(config.GEMINI_API_KEY, m)
        for m in dict.fromkeys([config.GEMINI_MODEL, *config.GEMINI_FALLBACK_MODELS])
    ]
    groq = [GroqClient(config.GROQ_API_KEY, config.GROQ_MODEL)] if config.GROQ_API_KEY else []
    first, second = (gemini, groq) if provider == "gemini" else (groq, gemini)
    return first + (second if config.LLM_CROSS_FALLBACK else [])


def resolve_provider(requested: Optional[str] = None) -> str:
    """Pick the provider; silently fall back to mock if the API key is missing."""
    p = (requested or config.LLM_PROVIDER or "mock").lower()
    if p == "gemini" and not config.GEMINI_API_KEY:
        log.warning("GEMINI_API_KEY missing -> using mock mode")
        return "mock"
    if p == "groq" and not config.GROQ_API_KEY:
        log.warning("GROQ_API_KEY missing -> using mock mode")
        return "mock"
    return p if p in ("gemini", "groq") else "mock"


_cache: dict[str, LLMClient] = {}


def get_llm(requested: Optional[str] = None) -> Optional[LLMClient]:
    p = resolve_provider(requested)
    if p == "mock":
        return None
    if p not in _cache:
        _cache[p] = FallbackClient(_clients_for(p))
    return _cache[p]


def parse_json(text: str) -> dict:
    """Tolerant JSON parse: strips ```json fences and grabs the first {...} block."""
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.DOTALL)
        if not m:
            raise
        return json.loads(m.group(0))
