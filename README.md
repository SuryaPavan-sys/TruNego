# 🤝 TruNego: Multi-Agent Negotiation System

**HackOverflow 2K26 · PS-009 · Team Group Thrishul**

AI agents negotiate for a buyer and a seller over multiple rounds in natural language.
Each agent has a **secret limit** (buyer max / seller min) that it must never reveal or exceed.
Code-level guardrails enforce this. The Evaluator Agent then scores how **fair** and **efficient**
the deal was (ZOPA, surplus split, Nash bargaining point, rounds-to-deal).

**Two devices:** the paying side uses one system and the paid side uses another. Each side fills in
a private brief on its own device, and the other device never receives it.

**Not only prices, not only OLX.** Use-case templates cover buying/selling (OLX-style), house rentals,
creator brand deals, college sponsorships, startup service deals and any other two-party deal. Besides
the price, the agents agree on other terms (deposit, deliverables, timeline...). People stay in
control: they watch live, can pause, stop or instruct their agent, and make the final call on deals.

TruNego is built as a **service**: the same engine is available as an HTTP API
(`/api/v1/negotiate`) for apps and businesses, not only through the web page.

## Quick start (Windows / PowerShell)

```powershell
cd trunego
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env          # optional: add a Gemini or Groq key
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

With no API key it runs in **mock (offline) mode** automatically.

## Pages

| Address | What it is |
|---|---|
| `/` | Arena landing page (Start negotiation, Join a room, Watch demo) |
| `/live` | Create, join and play in a two-device room |
| `/?room=CODE` | Invite link: opens the rooms page with the code filled in |
| `/static/demo.html` | Standalone simulation, no backend needed |
| `/privacy.html`, `/terms.html`, `/thank-you.html` | Policy and end-of-session pages (wrong links get a 404 page) |

**Watch demo**, **History** and **Analytics** on the landing page use a local simulation, not real rooms.

Optional `.env` settings: `SITE_ORIGIN` (public address for link previews) and `SITE_CONTACT_EMAIL`
(shown on the policy pages). If a visitor allows page counts, totals per page are saved in
`page_counts.json`; nothing about the visitor is stored.

## Playing on two systems (buyer on one, seller on another)

1. Run the server on one computer (command above). `--host 0.0.0.0` lets other devices connect.
2. Connect both devices to the **same Wi-Fi / hotspot**.
3. **Buyer's system:** open the server's address, e.g. `http://192.168.x.x:8000`, choose
   **Start negotiation → Create a room → I am the Buyer**. You get a 6-character **room code** and a link.
4. **Seller's system:** open the same address, press **Join a room** and enter the code (or open the link).
5. Each player privately fills in their **brief** (see below) and picks who negotiates:
   * **My AI agent:** pick a persona (tough / friendly / deadline-driven) and watch it bargain.
   * **Me:** type your own offers. The server still refuses prices beyond your own limit (plus flex).
6. Both press **I'm ready**. The negotiation runs, and both see the chat live, with the
   **Terms on the table** panel and the **You are in control** panel (pause, stop, instruct, update brief).
7. At the end both devices get the **fairness report**. It is the only place both limits and briefs
   are shown, because ZOPA, surplus and the terms review need both sides.

Any mix works: AI vs AI, human vs AI (either side) or human vs human.

**Windows firewall:** the first time, Windows may ask whether Python can use the network.
Allow it on **private networks**, or the other device can't connect. To find this computer's
address, run `ipconfig` and look for *IPv4 Address*. The lobby screen also shows the link.

**What each device sees:** its own limit, its own agent's blocked drafts and LLM notices, and
the public chat (messages and offers). It never sees the other side's limit, persona or blocked drafts.

On macOS/Linux use `source .venv/bin/activate` and `cp .env.example .env`.

### Other ways to run

```powershell
python run_demo.py                                   # CLI demo: ₹40,000 vs ₹35,000
python run_demo.py --buyer tough --demo-guardrails   # watch guardrails block unsafe drafts
python run_demo.py --provider gemini                 # use the real LLM
pytest -q                                            # all tests
```

API docs (Swagger UI): **http://127.0.0.1:8000/docs**

## The private brief (what each side tells its own agent)

| Field | Used for |
|---|---|
| What do you want from this deal? | Goal text in the agent's prompt |
| Starting offer / ask | The agent's first offer (the persona curve starts here) |
| Ideal price | What the agent aims for |
| Walk-away limit (max / min) | Hard limit, enforced by code guardrails |
| Flex | How far past the limit the owner would still *consider*: such offers are sent to the owner for a decision instead of being refused |
| Each other term: what you want + Must-have / Important / Flexible | Must-haves are never given up; flexible terms are traded first |
| Priorities, conditions, limitations | Free text in the agent's prompt |
| Ask me before my agent accepts a deal | Owner approval of every deal |

Nothing in the brief is shown to the other side or its agent. Agents are told never to reveal it,
and the leak guardrail checks every message (and every term value) for the limit.

## Human in the loop: live control

While the agents negotiate, each player can:
* **Pause / Resume.** The negotiation stops before the next turn. Only the side who paused can resume.
* **Stop.** End it now, without a deal (the report says who stopped it).
* **Send an instruction to my agent**, e.g. "mention I can pick it up today". It is used from the
  agent's next turn and never shown to the other side.
* **Update my brief:** change the limit, ideal price, flex, priorities or approval setting mid-negotiation.
* **Approve / Keep negotiating / Counter** when the agent wants to accept, or when the other side
  offers something just past the limit but inside the owner's flex. The AI suggests and negotiates;
  **the final decision stays with the person.** If the owner declines, the agent must counter with a
  clearly better price for its owner.

Every pause point is a LangGraph `interrupt()`, resumed with `Command(resume=...)`.

## Risks from research, and how TruNego blocks them

Zhu et al., *"The Automated but Risky Game: Modeling Agent-to-Agent Negotiations and Transactions in
Consumer Markets"* (arXiv 2506.00073, 2025) tested 9 LLMs as buyer and seller agents and found five risks:

| Risk in the paper | TruNego |
|---|---|
| Breaking the budget / selling below cost (up to ~12% of deals for weak models) | `LIMIT_BREACH` guardrail blocks it in code: always 0 |
| Revealing the budget, then overpaying | `SECRET_LEAK` guardrail (numbers, ranges, hints) |
| Paying more than the listed price | Optional **listed price** per room. `OVERPAY` blocks buyer offers/accepts above it; `ABOVE_LISTING` stops the seller asking above its own listing; the report shows the discount from the listing |
| Deadlock: bargaining on forever | If nobody really moves (less than 0.5%) for two rounds, the negotiation ends as a **deadlock** instead of wasting the remaining rounds; agents are also told so |
| Early settlement: accepting the first price under budget | `EARLY_ACCEPT` blocks an accept while 3+ rounds remain if the price is worse than the agent's own planned offer for that round |

They also found that a stronger model gets a better deal. TruNego's fairness score and Nash point
show when one side's agent got the better of the other.

## Choosing the LLM (`.env`)

| `LLM_PROVIDER` | Needs | Notes |
|---|---|---|
| `mock` (default) | nothing | Deterministic code policy + templated messages. Good for demos and tests. |
| `gemini` | `GEMINI_API_KEY` | Primary. Model from `GEMINI_MODEL` (default `gemini-3.6-flash`; `gemini-3.5-flash-lite` is fastest). |
| `groq` | `GROQ_API_KEY` | Model from `GROQ_MODEL` (default `openai/gpt-oss-120b`; Groq no longer hosts Llama 3 chat models). |

If the key for the chosen provider is missing, TruNego falls back to mock mode.

**Automatic model fallback:** when a model's free quota is used up, it is overloaded or its name is wrong,
TruNego switches to the next model on its own: `GEMINI_MODEL`, then `GEMINI_FALLBACK_MODELS`
(default `gemini-3.5-flash-lite`), with Groq tried before the backups (if `GROQ_API_KEY` is set; turn off with `LLM_CROSS_FALLBACK=false`).
A model that ran out of quota is skipped for 15 minutes, so later turns don't wait on it.
An overloaded model (5xx or no answer in 6 s) is skipped for 5 minutes; it is only retried when there is no other model.

Only if **every** model fails is that turn sent as a safe code-generated move. A ⚠ note in the chat says
why (quota used up, overloaded, wrong model name or bad key), so an outage never looks like a guardrail
block or stalls the demo.

**Speed:** a full negotiation is 8-16 LLM calls. When Gemini is busy, the first call can take up to 6 s before TruNego switches to Groq.
For a live pitch, keep `mock` as a backup, or pick Groq (the fastest in our test, about 1 to 2 s a turn).
The web page also has an LLM dropdown that overrides `.env` for a single run.

## Pricing modes (LLM only)

The **user always sets the secret limits**. The mode only decides who picks each offer *inside* those limits.

| Mode | Who picks each price | Use it for |
|---|---|---|
| `free` (default) | The LLM agent, guided only by its persona's tactic in words (stage of the game, small vs big steps). No number is suggested. | Real agent negotiation. |
| `coach` | Python computes the price from the Boulware/Conceder curve; the LLM only writes the message. | A predictable baseline, or a backup during a live pitch. |

In both modes the guardrails block any offer outside the user's limit, any backtracking, and any leak.
Web page: the "Pricing" dropdown. CLI: `python run_demo.py --strategy coach`. Mock mode is always scripted.

## Demo example

Buyer max ₹40,000, seller min ₹35,000, both Friendly (mock mode):

```
R1 BUYER  offer  ₹34,000   Hi! I'm really interested in the Used MacBook Air M2 (2023)...
R1 SELLER offer  ₹40,200   Thanks for your interest! It's in great condition...
R2 BUYER  offer  ₹36,300   ...
R2 SELLER offer  ₹38,300   ...
R3 BUYER  offer  ₹37,200   ...
R3 SELLER offer  ₹37,400   ...
R4 BUYER  accept ₹37,400   Deal! ₹37,400 works for me. Thank you!
```

Deal at **₹37,400 in 4 rounds**. Nash point ₹37,500, surplus split 52% / 48%, fairness 96/100, **0 secrets leaked**.

## How it works

```
        START
          v
   +--> draft ------> guardrail --unsafe & retries left--> draft (with feedback)
   |                     |  \--unsafe & out of retries--> fallback (safe, code-made) --+
   |                   safe                                                           |
   |                     v                                                            |
   |                  commit  <-------------------------------------------------------+
   |                     |  <-------- human (live mode: graph pauses with interrupt())
   |   next AI turn      |   deal / walk-away / max rounds
   +---------------------+---------------------------------> evaluate --> END
```

| File | What it does |
|---|---|
| `app/schemas.py` | Pydantic models. Every turn must be `{message, offer, action: offer\|accept\|walk_away}`. |
| `app/guardrails.py` | **Code-only** safety checks: limit breach, backtracking, crossed offers, and a **secret-leak detector** (numbers near the limit, ranges that bracket it, "my budget is…", "close to my max", truthful "can't go higher" hints). |
| `app/personas.py` | Tough (Boulware), Friendly (Conceder), Deadline-driven (late rush). Time-based concession curve `alpha(t) = (t/T)^(1/beta)`. |
| `app/agents/negotiator.py` | Buyer/Seller agent: builds the prompt (persona + **own** secret only + history + tactic hint), or runs the offline mock policy. |
| `app/agents/evaluator.py` | Neutral judge: ZOPA, surplus split, Nash point, fairness and speed scores, plus an independent re-audit of every sent message for leaks. |
| `app/graph.py` | The LangGraph state machine shown above. |
| `app/llm.py` | Gemini / Groq / mock switch, JSON-mode calls. |
| `app/main.py` | FastAPI: REST, NDJSON streaming, live-mode endpoints. |
| `app/static/index.html` | Plain HTML/JS UI: setup, live chat, fairness report, concession chart. |

### Security design (what to tell the judges)
- The LLM is **never trusted**. Every draft goes through Pydantic validation and the guardrail functions before the other side sees it.
- Unsafe draft: the agent gets the violation list and redrafts (up to `MAX_REGENERATIONS`). If it still fails, a code-generated turn that is safe by construction is sent instead.
- An agent's prompt contains **only its own limit**. The opponent's limit never enters it (there's a test for this).
- Violation messages shown in the UI never include the secret number, so a human opponent in live mode learns nothing from them.
- Tick **Guardrail demo** on the web page (mock mode) to inject deliberately unsafe drafts (a budget leak, an offer below the seller's min, a range that brackets the limit) and watch them get blocked live.

### Fairness metrics
- **ZOPA** = [seller min, buyer max]. If it is empty, walking away is the *correct* outcome.
- **Surplus split**: buyer gets `max - price`, seller gets `price - min`, each shown as a % of the ZOPA.
- **Nash bargaining point**: the price that maximizes `buyer gain × seller gain` = ZOPA midpoint.
- **Fairness score** = 100 × (1 − |price − Nash| / (ZOPA/2)). **Speed score** = how few rounds were used.

## API

Two-device rooms (send the player token in the `X-Player-Token` header):

| Method | Path | Body |
|---|---|---|
| POST | `/api/rooms` | `{role, template, item, list_price, terms, max_rounds, provider, strategy, demo_guardrails}` → `{code, role, token}` |
| POST | `/api/rooms/{code}/join` | → `{code, role, token}` (the free side) |
| POST | `/api/rooms/{code}/setup` | `{mode: "ai"\|"human", limit, persona, brief, ready}` |
| GET | `/api/rooms/{code}?since=N` | this player's view + new events (the page polls this) |
| POST | `/api/rooms/{code}/move` | `{message, offer, action, terms}` when you play yourself |
| POST | `/api/rooms/{code}/decide` | `{decision: "approve"\|"decline"\|"counter", offer?, message?}` |
| POST | `/api/rooms/{code}/pause` · `/resume` · `/stop` | |
| POST | `/api/rooms/{code}/instruct` | `{note?, changes?: {limit, target, flex, priorities, approve_deals, ...}}` |

Single-process endpoints (CLI, tests, scripts):

| Method | Path | Body |
|---|---|---|
| GET | `/api/meta` | |
| POST | `/api/negotiate` | `NegotiationConfig` → full result |
| POST | `/api/negotiate/stream` | `NegotiationConfig` → NDJSON events (`turn`, `blocked`, `report`) |
| POST | `/api/live/start` | `NegotiationConfig` + `randomize_buyer_limit` |
| POST | `/api/live/{id}/move` | `{message, offer, action}` |

Example `NegotiationConfig`:
```json
{"buyer_limit": 40000, "seller_limit": 35000, "buyer_persona": "friendly",
 "seller_persona": "tough", "max_rounds": 8, "provider": "gemini", "strategy": "free",
 "demo_guardrails": false}
```

## TruNego as a service

Any app (a marketplace, a rental site, a creator platform) can call the negotiation engine directly:

```powershell
curl.exe -X POST http://localhost:8000/api/v1/negotiate -H "Content-Type: application/json" -d '{\"template\": \"rental\", \"item\": \"2BHK flat\", \"buyer_limit\": 24000, \"seller_limit\": 20000, \"list_price\": 25000, \"terms\": [\"Security deposit\"], \"buyer_brief\": {\"terms\": {\"Security deposit\": {\"want\": \"2 months\", \"priority\": \"must\"}}}}'
```

```python
import requests
r = requests.post("http://localhost:8000/api/v1/negotiate", json={
    "template": "creator", "item": "Reel campaign", "buyer_limit": 60000, "seller_limit": 40000,
    "terms": ["Deliverables"], "seller_brief": {"terms": {"Deliverables": {"want": "3 reels", "priority": "important"}}},
})
print(r.json()["status"], r.json()["final_price"], r.json()["agreed_terms"], r.json()["report"]["fairness_score"])
```

The response has the transcript, the agreed price and terms, and the full fairness report.
Set `SERVICE_API_KEYS=key1,key2` in `.env` to require an `X-API-Key` header. Interactive docs are at
`/docs`. Two-person live negotiations use the rooms API above.

## Roadmap (not in this MVP)
Many-to-many marketplace (Gale-Shapley matching), red-team attacker agent, React + Tailwind UI,
WebSockets instead of polling, PostgreSQL (rooms are in memory, so restarting the server clears them), Redis, Docker.
