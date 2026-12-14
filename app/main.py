"""FastAPI server for TruNego.

Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000
      then open http://<this-computer's-IP>:8000 on the buyer's AND the seller's device.

Endpoints (two-device play: buyer on one system, seller on another)
  GET  /                      web page
  GET  /api/meta              active LLM provider, personas, use-case templates, LAN addresses
  POST /api/rooms             create a room (use case, item, listed price, terms) -> code + private token
  POST /api/rooms/{code}/join join the free side of a room   -> role + private token
  POST /api/rooms/{code}/setup  your private brief, AI agent or yourself, persona, ready
  GET  /api/rooms/{code}?since=N  your view of the room (poll this)
  POST /api/rooms/{code}/move     your move when you play yourself
  POST /api/rooms/{code}/decide   approve / decline / counter when your agent asks you
  POST /api/rooms/{code}/pause    pause the negotiation (before the next turn)
  POST /api/rooms/{code}/resume   resume it (only the side who paused)
  POST /api/rooms/{code}/stop     stop it now, without a deal
  POST /api/rooms/{code}/instruct give your own agent an instruction / update your brief
  (send the token in the X-Player-Token header)

Negotiation as a service (for businesses and apps; see README "TruNego as a service")
  POST /api/v1/negotiate      both briefs in, AI vs AI, full result + fairness report out
                              (needs X-API-Key when SERVICE_API_KEYS is set in .env)

Single-process endpoints (used by the CLI and tests)
  POST /api/negotiate         AI vs AI, returns the whole result at once
  POST /api/negotiate/stream  AI vs AI, streams events (NDJSON, one JSON per line)
  POST /api/live/start        live mode: human = seller; runs the buyer's first turn
  POST /api/live/{id}/move    live mode: send the human seller's move
"""
import json
import random
import socket
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import config, graph, rooms
from .llm import resolve_provider
from .personas import PERSONAS
from .schemas import MAX_TERMS, HumanMove, NegotiationConfig, PersonaKey, SideBrief
from .templates import TEMPLATES, template

STATIC = Path(__file__).parent / "static"
app = FastAPI(title="TruNego: Multi-Agent Negotiation", version="0.2.0",
              description="AI agents negotiate for both sides of a deal, with code guardrails and a fairness report.")
app.mount("/static", StaticFiles(directory=STATIC), name="static")

LIVE_SESSIONS: dict[str, dict] = {}  # session_id -> {"finished": bool}


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC / "index.html")


def _lan_ips() -> list[str]:
    """This computer's address on the local network, so the other device can connect."""
    ips = set()
    try:  # no packet is sent: connect() on UDP only picks the outgoing interface
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            ips.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        ips.update(ip for ip in socket.gethostbyname_ex(socket.gethostname())[2] if not ip.startswith("127."))
    except OSError:
        pass
    return sorted(ips)


@app.get("/api/meta")
def meta(request: Request):
    port = request.url.port or 80
    return {
        "provider": resolve_provider(),
        "personas": [{"key": p.key, "label": p.label, "tactic": p.tactic} for p in PERSONAS.values()],
        "templates": [{"key": k, **v} for k, v in TEMPLATES.items()],
        "lan_urls": [f"http://{ip}:{port}" for ip in _lan_ips()],
    }


# ------------------------------------------------- two-device rooms ---
class RoomCreate(BaseModel):
    role: Literal["buyer", "seller"]  # buyer = the paying side, seller = the side being paid
    template: str = "olx"
    item: str = Field(default="Used MacBook Air M2 (2023)", min_length=1, max_length=120)
    price_label: Optional[str] = Field(default=None, max_length=40)
    list_price: Optional[float] = Field(default=None, gt=0)
    terms: Optional[list[str]] = Field(default=None, max_length=MAX_TERMS)
    max_rounds: int = Field(default=8, ge=2, le=20)
    provider: Optional[Literal["mock", "gemini", "groq"]] = None
    strategy: Literal["free", "coach"] = "free"
    demo_guardrails: bool = False


class SideSetup(BaseModel):
    mode: Literal["ai", "human"]
    limit: float = Field(gt=0)
    persona: PersonaKey = "friendly"
    brief: SideBrief = Field(default_factory=SideBrief)
    ready: bool = True


class Decision(BaseModel):
    decision: Literal["approve", "decline", "counter"]
    offer: Optional[float] = Field(default=None, gt=0)
    message: Optional[str] = Field(default=None, max_length=800)
    terms: dict[str, str] = Field(default_factory=dict)


class BriefChanges(BaseModel):
    limit: Optional[float] = Field(default=None, gt=0)
    goal: Optional[str] = Field(default=None, max_length=400)
    opening: Optional[float] = Field(default=None, gt=0)
    target: Optional[float] = Field(default=None, gt=0)
    priorities: Optional[str] = Field(default=None, max_length=500)
    flex: Optional[float] = Field(default=None, ge=0)
    approve_deals: Optional[bool] = None
    terms: Optional[dict] = None


class Instruction(BaseModel):
    note: Optional[str] = Field(default=None, max_length=300)
    changes: BriefChanges = Field(default_factory=BriefChanges)


def _room_call(fn, *args):
    try:
        return fn(*args)
    except rooms.RoomError as e:
        raise HTTPException(e.status, e.detail)


@app.post("/api/rooms")
def create_room(body: RoomCreate):
    terms = None if body.terms is None else NegotiationConfig.clean_terms(body.terms)
    room, token = rooms.create_room(body.role, body.item, body.max_rounds, body.provider, body.strategy,
                                    body.demo_guardrails, body.template, body.price_label, body.list_price, terms)
    return {"code": room.code, "role": body.role, "token": token}


@app.post("/api/rooms/{code}/join")
def join_room(code: str):
    room, role, token = _room_call(rooms.join_room, code)
    return {"code": room.code, "role": role, "token": token}


@app.post("/api/rooms/{code}/setup")
def setup_room(code: str, body: SideSetup, x_player_token: str = Header(...)):
    room = _room_call(rooms.get_room, code)
    _room_call(rooms.setup_side, room, x_player_token, body.mode, body.limit, body.persona, body.ready,
               body.brief.model_dump(mode="json"))
    return _room_call(rooms.view, room, x_player_token, 0)


@app.get("/api/rooms/{code}")
def room_view(code: str, since: int = 0, x_player_token: str = Header(...)):
    room = _room_call(rooms.get_room, code)
    return _room_call(rooms.view, room, x_player_token, since)


@app.post("/api/rooms/{code}/move")
def room_move(code: str, move: HumanMove, x_player_token: str = Header(...)):
    room = _room_call(rooms.get_room, code)
    _room_call(rooms.human_move, room, x_player_token, move.model_dump(mode="json"))
    return {"ok": True}


@app.post("/api/rooms/{code}/decide")
def room_decide(code: str, body: Decision, x_player_token: str = Header(...)):
    room = _room_call(rooms.get_room, code)
    move = None
    if body.decision == "counter":
        move = {"action": "offer", "offer": body.offer, "terms": body.terms,
                "message": body.message or (f"I can do ₹{body.offer:,.0f}." if body.offer else "")}
    _room_call(rooms.decide, room, x_player_token, body.decision, move)
    return {"ok": True}


@app.post("/api/rooms/{code}/pause")
def room_pause(code: str, x_player_token: str = Header(...)):
    _room_call(rooms.pause, _room_call(rooms.get_room, code), x_player_token)
    return {"ok": True}


@app.post("/api/rooms/{code}/resume")
def room_resume(code: str, x_player_token: str = Header(...)):
    _room_call(rooms.resume_room, _room_call(rooms.get_room, code), x_player_token)
    return {"ok": True}


@app.post("/api/rooms/{code}/stop")
def room_stop(code: str, x_player_token: str = Header(...)):
    _room_call(rooms.stop, _room_call(rooms.get_room, code), x_player_token)
    return {"ok": True}


@app.post("/api/rooms/{code}/instruct")
def room_instruct(code: str, body: Instruction, x_player_token: str = Header(...)):
    room = _room_call(rooms.get_room, code)
    _room_call(rooms.instruct, room, x_player_token, body.note, body.changes.model_dump(exclude_none=True))
    return {"ok": True}


def _with_template(cfg: NegotiationConfig) -> NegotiationConfig:
    """Fill names and terms from the use-case template unless the caller set them."""
    t, given = template(cfg.template), cfg.model_fields_set
    upd = {"human_seller": False, "human_buyer": False}
    if "labels" not in given:
        upd["labels"] = t["labels"]
    if "price_label" not in given:
        upd["price_label"] = t["price_label"]
    return cfg.model_copy(update=upd)


def _require_api_key(x_api_key: Optional[str] = Header(default=None)):
    if config.SERVICE_API_KEYS and x_api_key not in config.SERVICE_API_KEYS:
        raise HTTPException(401, "Missing or wrong X-API-Key")


@app.post("/api/v1/negotiate", tags=["Negotiation as a service"], dependencies=[Depends(_require_api_key)])
def service_negotiate(cfg: NegotiationConfig):
    """Run a complete AI-vs-AI negotiation for a client: send both sides' briefs, get the
    transcript, the agreed price and terms, and the Evaluator's fairness report."""
    return negotiate(cfg)


@app.post("/api/negotiate")
def negotiate(cfg: NegotiationConfig):
    cfg = _with_template(cfg)
    s = graph.run_to_end(cfg.model_dump())
    return {
        "provider": resolve_provider(cfg.provider),
        "status": s["status"],
        "final_price": s.get("final_price"),
        "agreed_terms": s.get("final_terms") or {},
        "transcript": s["transcript"],
        "guardrail_log": s["guardrail_log"],
        "report": s["report"],
    }


@app.post("/api/negotiate/stream")
def negotiate_stream(cfg: NegotiationConfig):
    cfg = _with_template(cfg)
    _, events = graph.start(cfg.model_dump())

    def ndjson():
        yield json.dumps({"type": "start", "provider": resolve_provider(cfg.provider)}) + "\n"
        try:
            for ev in events:
                yield json.dumps(ev, default=str) + "\n"
        except Exception as e:  # surface errors to the UI instead of a silent broken stream
            yield json.dumps({"type": "error", "detail": f"{type(e).__name__}: {e}"}) + "\n"

    return StreamingResponse(ndjson(), media_type="application/x-ndjson")


# ------------------------------------------------------------- live mode ---
class LiveStart(NegotiationConfig):
    randomize_buyer_limit: bool = False  # hide the buyer's secret from the human player


def _live_payload(sid: str, events: list[dict]) -> dict:
    finished = any(e["type"] == "report" for e in events)
    LIVE_SESSIONS[sid]["finished"] = finished
    return {"session_id": sid, "events": events, "waiting_for_you": not finished, "finished": finished}


@app.post("/api/live/start")
def live_start(body: LiveStart):
    data = body.model_dump(exclude={"randomize_buyer_limit"})
    data["human_seller"] = True
    if body.randomize_buyer_limit:  # secret max somewhere around the seller's min
        data["buyer_limit"] = float(round(body.seller_limit * random.uniform(0.95, 1.3) / 500) * 500)
    sid, events = graph.start(data)
    LIVE_SESSIONS[sid] = {"finished": False}
    return _live_payload(sid, list(events))


@app.post("/api/live/{sid}/move")
def live_move(sid: str, move: HumanMove):
    sess = LIVE_SESSIONS.get(sid)
    if sess is None:
        raise HTTPException(404, "Unknown live session")
    if sess["finished"]:
        raise HTTPException(409, "This negotiation has already ended")
    state = graph.get_state(sid)
    if move.action.value == "accept" and not state["offers"].get("buyer"):
        raise HTTPException(422, "There is no buyer offer to accept yet")
    events = list(graph.resume(sid, move.model_dump(mode="json")))
    return _live_payload(sid, events)
