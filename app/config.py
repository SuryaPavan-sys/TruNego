"""Settings loaded from .env (or real environment variables)."""
import os

from dotenv import load_dotenv

load_dotenv()

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "mock").strip().lower()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.6-flash").strip()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
# Backup Gemini models, tried in order when the main one is out of quota or down.
GEMINI_FALLBACK_MODELS = [m.strip() for m in os.getenv("GEMINI_FALLBACK_MODELS", "gemini-3.5-flash-lite").split(",") if m.strip()]
# Use the other provider (Gemini <-> Groq) when every model of the chosen one fails.
LLM_CROSS_FALLBACK = os.getenv("LLM_CROSS_FALLBACK", "true").strip().lower() in ("1", "true", "yes")
MAX_REGENERATIONS = int(os.getenv("MAX_REGENERATIONS", "3"))
# Negotiation-as-a-service API: comma-separated keys clients must send as X-API-Key.
# Empty = the /api/v1 endpoints are open (fine on a private network / for the demo).
SERVICE_API_KEYS = [k.strip() for k in os.getenv("SERVICE_API_KEYS", "").split(",") if k.strip()]
