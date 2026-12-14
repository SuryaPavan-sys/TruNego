"""The LangGraph state machine that runs a negotiation.

        START
          |
          v
   +--> gate --(paused: waits for resume)--+         pause / stop / owner instructions
   |      |-- stopped ------------------------------------------------> evaluate
   |      |-- offer just outside limit, within owner's flex --> approve
   |      |-- human side --> human --------------------------> commit
   |      v
   |    draft ------> guardrail --unsafe & retries left--> draft
   |                     |  \\--unsafe & out of retries--> fallback --+
   |                   safe                                          |
   |                     |-- accept & owner wants to approve --> approve (owner: approve / decline / counter)
   |                     v                                           |
   |                  commit  <--------------------------------------+
   |   next turn         |   deal / walk-away / deadlock / max rounds
   +---------------------+------------------------------> evaluate --> END

Human-in-the-loop: every pause point (a human's move, an owner approval, a pause button)
is a LangGraph interrupt(); the room resumes the graph with Command(resume=...).
Owner instructions and brief updates sent while the graph runs are queued in a Control
object and applied by the gate node before the next turn.

State is a plain dict (so the checkpointer can save it between moves).
"""
import copy
import threading
import uuid
from typing import Any, Iterator, Optional, TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from . import config
from .agents.evaluator import evaluate
from .agents.negotiator import (DraftError, TurnContext, draft_turn, guard_kwargs, money, normalize,
                                safe_fallback)
from .guardrails import check_turn
from .llm import ProviderError, get_llm
from .schemas import Action, AgentTurn

STALL_TURNS = 4  # 4 turns in a row (2 rounds) where nobody really moves = deadlock
STALL_PCT = 0.005  # a move smaller than 0.5% of the price counts as "not moving"


class NegState(TypedDict, total=False):
    cfg: dict
    round: int
    turn: str  # whose turn: "buyer" | "seller"
    transcript: list[dict]
    offers: dict  # latest offer per role
    terms: dict  # latest proposed terms per role
    draft: Optional[dict]
    attempts: int
    violations: list[str]
    guardrail_log: list[dict]
    notices: list[dict]  # LLM service problems (not guardrail blocks)
    notice: Optional[dict]  # the latest one, for streaming
    declined: dict  # role -> prices that side's owner refused to accept
    approvals: list[dict]  # owner decisions (approve / decline / counter)
    stall: int  # turns in a row without a real move
    status: str  # ongoing | deal | walk_away | no_deal | deadlock | stopped
    stopped_by: Optional[str]
    final_price: Optional[float]
    final_terms: Optional[dict]
    report: Optional[dict]


# --------------------------------------------------------------- control ---
class Control:
    """Requests from the players that arrive while the graph is running."""

    def __init__(self):
        self.lock = threading.Lock()
        self.pause_by: Optional[str] = None
        self.stop_by: Optional[str] = None
        self.updates: list[dict] = []

    def take_updates(self) -> list[dict]:
        with self.lock:
            out, self.updates = self.updates, []
            return out


CONTROLS: dict[str, Control] = {}


def control(thread_id: str) -> Control:
    return CONTROLS.setdefault(thread_id, Control())


def _control_of(cfg_run: Optional[dict]) -> Control:
    tid = ((cfg_run or {}).get("configurable") or {}).get("thread_id")
    return control(tid) if tid else Control()


def apply_updates(cfg: dict, updates: list[dict]) -> dict:
    """Owner instructions / brief changes -> a new cfg (never mutates the old one)."""
    if not updates:
        return cfg
    cfg = copy.deepcopy(cfg)
    for u in updates:
        role = u["role"]
        brief = cfg.setdefault(f"{role}_brief", {})
        if u.get("note"):
            brief.setdefault("notes", []).append(u["note"])
        if u.get("limit"):
            cfg[f"{role}_limit"] = float(u["limit"])
        for k in ("goal", "opening", "target", "priorities", "flex", "approve_deals", "terms"):
            if k in u:
                brief[k] = u[k]
    return cfg


# --------------------------------------------------------------- helpers ---
def _other(role: str) -> str:
    return "seller" if role == "buyer" else "buyer"


def _is_human(state: NegState, role: str) -> bool:
    return bool(state["cfg"].get(f"human_{role}", False))


def _brief(state: NegState, role: str) -> dict:
    return state["cfg"].get(f"{role}_brief") or {}


def _ctx(state: NegState) -> TurnContext:
    cfg, role = state["cfg"], state["turn"]
    terms = state.get("terms") or {}
    return TurnContext(
        role=role,
        item=cfg["item"],
        limit=cfg["buyer_limit"] if role == "buyer" else cfg["seller_limit"],
        persona=cfg[f"{role}_persona"],
        round=state["round"],
        max_rounds=cfg["max_rounds"],
        transcript=state["transcript"],
        own_last=state["offers"].get(role),
        opp_last=state["offers"].get(_other(role)),
        attempt=state.get("attempts", 0),
        violations=state.get("violations", []),
        seed=cfg.get("seed", 7),
        demo_guardrails=cfg.get("demo_guardrails", False),
        strategy=cfg.get("strategy", "free"),
        labels=cfg.get("labels") or {"buyer": "Buyer", "seller": "Seller"},
        price_label=cfg.get("price_label") or "Price",
        list_price=cfg.get("list_price"),
        brief=_brief(state, role),
        term_names=cfg.get("terms") or [],
        own_terms=terms.get(role) or {},
        opp_terms=terms.get(_other(role)) or {},
        declined=(state.get("declined") or {}).get(role, []),
    )


def _stopped(by: str) -> dict:
    return {"status": "stopped", "stopped_by": by, "draft": None}


def _flex_offer(state: NegState) -> bool:
    """The other side's offer is just outside my owner's limit but inside their flex band:
    the AI may not take it alone, so it asks the owner (teammate rule: final decision = user)."""
    role = state["turn"]
    flex = float(_brief(state, role).get("flex") or 0)
    opp = state["offers"].get(_other(role))
    if not flex or opp is None or _is_human(state, role):
        return False
    if any(abs(opp - d) < 1 for d in (state.get("declined") or {}).get(role, [])):
        return False
    cfg = state["cfg"]
    if role == "buyer":
        if cfg.get("list_price") and opp > cfg["list_price"]:
            return False
        return cfg["buyer_limit"] < opp <= cfg["buyer_limit"] + flex
    return cfg["seller_limit"] - flex <= opp < cfg["seller_limit"]


# ------------------------------------------------------------------ nodes ---
def gate_node(state: NegState, config: RunnableConfig) -> dict:
    """Before every turn: wait while paused, apply owner updates, honour a stop."""
    ctl = _control_of(config)
    if ctl.pause_by:
        ans = interrupt({"type": "paused", "by": ctl.pause_by, "round": state["round"], "role": state["turn"]})
        ctl.pause_by = None
        if (ans or {}).get("stop"):
            return {**_stopped(ans.get("by") or ctl.stop_by or "buyer"), "cfg": apply_updates(state["cfg"], ctl.take_updates())}
    cfg = apply_updates(state["cfg"], ctl.take_updates())
    if ctl.stop_by:
        return {**_stopped(ctl.stop_by), "cfg": cfg}
    return {"cfg": cfg}


def route_after_gate(state: NegState) -> str:
    if state["status"] != "ongoing":
        return "evaluate"
    if _is_human(state, state["turn"]):
        return "human"
    return "approve" if _flex_offer(state) else "draft"


def draft_node(state: NegState) -> dict:
    """The current AI agent writes a draft turn (LLM or mock)."""
    ctx = _ctx(state)
    try:
        turn = draft_turn(ctx, get_llm(state["cfg"].get("provider")))
        return {"draft": turn.model_dump(mode="json"), "violations": [], "attempts": ctx.attempt + 1}
    except DraftError as e:
        return {"draft": None, "violations": [str(e)], "attempts": ctx.attempt + 1}
    except ProviderError as e:
        # The LLM service is down/misconfigured: don't burn retries, send a safe code-made turn.
        turn = safe_fallback(ctx)
        notice = {"round": state["round"], "role": ctx.role, "reason": getattr(e, "reason", "other"),
                  "detail": f"LLM unavailable, sent a safe code-generated turn instead ({e})"}
        return {"draft": {**turn.model_dump(mode="json"), "fallback": True}, "violations": [],
                "attempts": ctx.attempt + 1, "notices": state.get("notices", []) + [notice], "notice": notice}


def guardrail_node(state: NegState) -> dict:
    """Code-only safety check on the draft. Records blocked attempts (never the secret)."""
    violations = list(state.get("violations", []))
    if state.get("draft"):
        ctx = _ctx(state)
        public = [t["offer"] for t in state["transcript"] if t.get("offer")]
        violations = check_turn(AgentTurn.model_validate(state["draft"]), ctx.role, ctx.limit,
                                ctx.own_last, ctx.opp_last, public, **guard_kwargs(ctx))
    update: dict = {"violations": violations}
    if violations:
        entry = {"round": state["round"], "role": state["turn"], "attempt": state["attempts"], "violations": violations}
        update["guardrail_log"] = state["guardrail_log"] + [entry]
    return update


def _needs_approval(state: NegState) -> bool:
    d = state.get("draft") or {}
    return d.get("action") == Action.accept.value and bool(_brief(state, state["turn"]).get("approve_deals"))


def route_after_guardrail(state: NegState) -> str:
    if not state["violations"]:
        return "approve" if _needs_approval(state) else "commit"
    return "draft" if state["attempts"] <= config.MAX_REGENERATIONS else "fallback"


def fallback_node(state: NegState) -> dict:
    turn = safe_fallback(_ctx(state))
    return {"draft": {**turn.model_dump(mode="json"), "fallback": True}, "violations": []}


def route_after_fallback(state: NegState) -> str:
    return "approve" if _needs_approval(state) else "commit"


def human_node(state: NegState) -> dict:
    """A human plays this side: pause the graph and wait for their move."""
    role = state["turn"]
    move = interrupt({
        "type": "your_turn",
        "role": role,
        "round": state["round"],
        "opponent_offer": state["offers"].get(_other(role)),
        "buyer_offer": state["offers"].get("buyer"),  # kept for the older live-mode API
        "your_last_offer": state["offers"].get(role),
    })
    if move.get("stop"):
        return _stopped(move.get("by") or role)
    ctx = _ctx(state)
    turn = normalize(AgentTurn.model_validate(move), role, ctx.opp_last, convert_cross=True,
                     term_names=ctx.term_names, opp_terms=ctx.opp_terms)
    return {"draft": {**turn.model_dump(mode="json"), "human": True}, "attempts": 1, "violations": []}


def approve_node(state: NegState) -> dict:
    """The owner decides: their agent wants to accept (kind "accept"), or the other side
    offered something just outside the owner's limit but inside their flex (kind "flex")."""
    role, d = state["turn"], state.get("draft")
    kind = "accept" if d else "flex"
    price = state["offers"].get(_other(role))
    ctx = _ctx(state)
    over = max(0.0, price - ctx.limit) if role == "buyer" else max(0.0, ctx.limit - price)
    ans = interrupt({
        "type": "approve", "role": role, "round": state["round"], "kind": kind, "price": price,
        "terms": ctx.opp_terms, "over_by": over, "agent_message": (d or {}).get("message"),
    })
    if ans.get("stop"):
        return _stopped(ans.get("by") or role)
    decision = ans.get("decision", "decline")
    log = state.get("approvals", []) + [{"role": role, "round": state["round"], "kind": kind,
                                         "price": price, "decision": decision}]
    if decision == "approve":
        draft = {"action": "accept", "offer": price, "terms": dict(ctx.opp_terms), "owner_approved": True,
                 "message": (d or {}).get("message") or f"Deal at {money(price)}. Agreed."}
        return {"draft": draft, "approvals": log, "violations": [], "attempts": 1}
    if decision == "counter":
        turn = normalize(AgentTurn.model_validate(ans["move"]), role, ctx.opp_last, convert_cross=True,
                         term_names=ctx.term_names, opp_terms=ctx.opp_terms)
        draft = {**turn.model_dump(mode="json"), "owner": True, "owner_approved": turn.action == Action.accept}
        return {"draft": draft, "approvals": log, "violations": [], "attempts": 1}
    declined = {k: list(v) for k, v in (state.get("declined") or {}).items()}
    declined.setdefault(role, []).append(price)
    why = ([f"OWNER_DECLINED: your owner does not want to accept {money(price)}; counter with a price that is "
            "clearly better for your owner (you may move back from your previous offer this time)"]
           if kind == "accept" else [])
    return {"draft": None, "declined": declined, "approvals": log, "violations": why, "attempts": 0}


def route_after_approve(state: NegState) -> str:
    if state["status"] != "ongoing":
        return "evaluate"
    return "commit" if state.get("draft") else "draft"


def route_after_human(state: NegState) -> str:
    return "evaluate" if state["status"] != "ongoing" else "commit"


def commit_node(state: NegState) -> dict:
    """Send the approved turn to the other side and advance the game."""
    d, role = state["draft"], state["turn"]
    entry = {
        "round": state["round"],
        "role": role,
        "message": d["message"],
        "offer": d.get("offer"),
        "action": d["action"],
        "terms": d.get("terms") or {},
        "attempts": state.get("attempts", 1),
        "fallback": d.get("fallback", False),
        "human": d.get("human", False),
        "owner": d.get("owner", False),  # the owner typed this move in an approval
        "owner_approved": d.get("owner_approved", False),
    }
    offers, terms = dict(state["offers"]), {k: dict(v) for k, v in (state.get("terms") or {}).items()}
    status, final_price, final_terms, stall = "ongoing", None, None, state.get("stall", 0)
    if d["action"] == Action.offer.value:
        prev, prev_terms = offers.get(role), terms.get(role) or {}
        new_terms = {**prev_terms, **entry["terms"]}
        moved = prev is None or abs(d["offer"] - prev) >= STALL_PCT * prev or new_terms != prev_terms
        stall = 0 if moved else stall + 1
        offers[role], terms[role] = d["offer"], new_terms
        if stall >= STALL_TURNS:
            status = "deadlock"
    elif d["action"] == Action.accept.value:
        status, final_price = "deal", d["offer"]
        final_terms = {**(terms.get(role) or {}), **(terms.get(_other(role)) or {})}
    else:
        status = "walk_away"

    rnd = state["round"] + (1 if role == "seller" else 0)
    if status == "ongoing" and rnd > state["cfg"]["max_rounds"]:
        status = "no_deal"
    return {
        "transcript": state["transcript"] + [entry],
        "offers": offers,
        "terms": terms,
        "stall": stall,
        "status": status,
        "final_price": final_price,
        "final_terms": final_terms,
        "round": rnd,
        "turn": _other(role),
        "draft": None,
        "notice": None,
        "attempts": 0,
        "violations": [],
    }


def route_next_turn(state: NegState) -> str:
    return "evaluate" if state["status"] != "ongoing" else "gate"


def evaluate_node(state: NegState) -> dict:
    report = evaluate(
        state["cfg"], state["transcript"], state["status"], state.get("final_price"),
        state["guardrail_log"], get_llm(state["cfg"].get("provider")),
        final_terms=state.get("final_terms"), approvals=state.get("approvals", []),
        stopped_by=state.get("stopped_by"),
    )
    report["llm_unavailable_turns"] = len(state.get("notices", []))
    return {"report": report}


# ------------------------------------------------------------------ build ---
def build_graph():
    g = StateGraph(NegState)
    for name, fn in [("gate", gate_node), ("draft", draft_node), ("guardrail", guardrail_node),
                     ("fallback", fallback_node), ("human", human_node), ("approve", approve_node),
                     ("commit", commit_node), ("evaluate", evaluate_node)]:
        g.add_node(name, fn)

    g.add_edge(START, "gate")  # the buyer always opens
    g.add_conditional_edges("gate", route_after_gate, ["draft", "human", "approve", "evaluate"])
    g.add_edge("draft", "guardrail")
    g.add_conditional_edges("guardrail", route_after_guardrail, ["draft", "fallback", "commit", "approve"])
    g.add_conditional_edges("fallback", route_after_fallback, ["commit", "approve"])
    g.add_conditional_edges("human", route_after_human, ["commit", "evaluate"])
    g.add_conditional_edges("approve", route_after_approve, ["commit", "draft", "evaluate"])
    g.add_conditional_edges("commit", route_next_turn, ["gate", "evaluate"])
    g.add_edge("evaluate", END)
    return g.compile(checkpointer=InMemorySaver())  # checkpointer enables pause/resume


GRAPH = build_graph()


def initial_state(cfg: dict) -> NegState:
    return NegState(
        cfg=cfg, round=1, turn="buyer", transcript=[], offers={}, terms={"buyer": {}, "seller": {}},
        draft=None, attempts=0, violations=[], guardrail_log=[], notices=[],
        declined={"buyer": [], "seller": []}, approvals=[], stall=0, status="ongoing",
        stopped_by=None, final_price=None, final_terms=None, report=None,
    )


def _run_config(thread_id: str) -> dict:
    return {"configurable": {"thread_id": thread_id}, "recursion_limit": 1000}


def stream_events(graph_input: Any, thread_id: str) -> Iterator[dict]:
    """Run the graph and translate node updates into UI-friendly events."""
    for chunk in GRAPH.stream(graph_input, _run_config(thread_id), stream_mode="updates"):
        for node, upd in chunk.items():
            if node == "__interrupt__":
                yield {"type": "your_turn", **upd[0].value}  # payload "type": your_turn | approve | paused
                continue
            if not upd:
                continue
            if upd.get("status") == "stopped" and node in ("gate", "human", "approve"):
                yield {"type": "stopped", "by": upd.get("stopped_by")}
            if node == "draft" and upd.get("notice"):
                yield {"type": "notice", **upd["notice"]}
            elif node == "guardrail" and upd.get("violations"):
                yield {"type": "blocked", **upd["guardrail_log"][-1]}
            elif node == "approve" and upd.get("approvals"):
                yield {"type": "decision", **upd["approvals"][-1]}
            elif node == "commit":
                yield {"type": "turn", "entry": upd["transcript"][-1], "status": upd["status"]}
            elif node == "evaluate":
                yield {"type": "report", "report": upd["report"]}


def start(cfg: dict, thread_id: Optional[str] = None) -> tuple[str, Iterator[dict]]:
    tid = thread_id or uuid.uuid4().hex
    return tid, stream_events(initial_state(cfg), tid)


def resume(thread_id: str, move: dict) -> Iterator[dict]:
    return stream_events(Command(resume=move), thread_id)


def get_state(thread_id: str) -> NegState:
    return GRAPH.get_state(_run_config(thread_id)).values


def run_to_end(cfg: dict) -> NegState:
    tid, events = start(cfg)
    for _ in events:
        pass
    return get_state(tid)
