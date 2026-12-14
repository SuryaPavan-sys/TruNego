# TruNego: A-to-Z handover for the frontend developer

**HackOverflow 2K26 · PS-009 Multi-Agent Negotiation System · Team Group Thrishul**

This document explains the whole project: what it does, how the backend works, every API call,
every JSON field, every event, the privacy rules, and how the current frontend uses them. With it you
can rebuild or restyle the frontend without reading the Python code.

Read with: `UI_DESIGN_BRIEF.md` (how the screens should look) and `README.md` (how to run, research background).

Contents
1. What TruNego is, in one minute
2. Words you need to know
3. Tech stack and folder map
4. Running it on your laptop
5. How the backend works (architecture)
6. The full user journey, with the API call behind each step
7. API reference (every endpoint)
8. The room view object (what polling returns)
9. Events (the live feed)
10. The fairness report object
11. Guardrail codes
12. Privacy rules the frontend must keep
13. How the current frontend works (logic you must keep)
14. Screens, states and element IDs in the current frontend
15. Building a new frontend (plain HTML/JS or React)
16. Test scenarios before you hand back
17. Known limits
18. Quick reference card

---

## 1. What TruNego is, in one minute

Two people want to make a deal: a buyer and a seller, a tenant and a landlord, a brand and a creator,
a sponsor and a student club, a client and a startup. **Each person uses their own device.** Each one
privately tells their own **AI agent** what they want: a starting offer, an ideal price, a secret
walk-away limit, other terms (deposit, deliverables...), and their priorities.

The two AI agents then **negotiate with each other** in natural language, round by round. The people
**watch live** and stay in control: they can pause, stop, send their agent instructions, change their
brief, and **approve or decline** a deal before it closes. A person can also type the offers themselves
instead of using an agent.

**Code guardrails** check every AI message before the other side sees it. An agent can never reveal
its owner's secret limit, go past the limit, pay above the listed price, or accept too early. When the
negotiation ends, an **Evaluator Agent** writes a **fairness report**: the fair price (Nash point), how
the gain was split, the agreed terms, and what the guardrails blocked.

The same engine is also available as an **HTTP API service** (`/api/v1/negotiate`) for other apps.

---

## 2. Words you need to know

| Word | Meaning |
|---|---|
| **Paying side / "buyer"** | The side that pays (buyer, tenant, brand, sponsor, client). In the API this is always the role `"buyer"`. |
| **Paid side / "seller"** | The side that gets paid (seller, landlord, creator, student club, startup). In the API always `"seller"`. |
| **Labels** | The friendly names for the two roles in a room, e.g. `{"buyer": "Tenant", "seller": "Landlord"}`. **Always show labels, never the raw words "buyer"/"seller".** |
| **Template / use case** | A preset: labels, the word for the price ("Monthly rent"), a sample item and suggested terms. |
| **Room** | One negotiation. Has a 6-character code (e.g. `PZ9YT3`) the other side uses to join. |
| **Token** | A secret string a device gets when it creates/joins a room. Sent on every call as the `X-Player-Token` header. It proves which side the device is. |
| **Walk-away limit** | Secret. Buyer: the MAX they will pay. Seller: the MIN they will accept. |
| **Brief** | Everything a side privately tells its agent: goal, opening offer, ideal price, flex, terms they want, priorities, approval setting. |
| **Flex** | An amount past the limit the owner would still *consider*. Offers inside it are sent to the owner to decide, instead of being refused. |
| **Listed price** | Optional, public asking price. The buyer's agent never offers above it. |
| **Terms** | Things besides price to agree on (up to 6), e.g. "Security deposit". Each side says what it wants and how much it matters: `must` / `important` / `flexible`. |
| **Mode** | Who negotiates for a side: `"ai"` (their agent) or `"human"` (they type offers themselves). |
| **Persona** | The agent's style: `tough`, `friendly` or `deadline`. |
| **Round** | One buyer turn + one seller turn. The buyer always moves first. |
| **Guardrail** | A code check on each AI draft. A failed draft is blocked and rewritten; the other side never sees it. |
| **ZOPA** | Zone Of Possible Agreement: every price between seller min and buyer max. |
| **Nash point** | The fairest price: the middle of the ZOPA. |
| **Fairness score** | 100 = deal exactly at the Nash point, 0 = at the edge of the ZOPA. |
| **Approval** | When the agent wants to accept (and the owner asked to be asked), or an offer lands inside the flex, the negotiation waits for the owner: approve / decline / counter. |
| **Provider** | Which AI writes the messages: `mock` (offline, code-written), `gemini`, `groq`. `null` = use the server's `.env` setting. |
| **Strategy** | `free` = the AI picks its own prices; `coach` = code suggests each price and the AI writes the words. |

---

## 3. Tech stack and folder map

**Backend:** Python 3.13, FastAPI (web server), LangGraph (the negotiation state machine), Pydantic
(data validation), Google Gemini and Groq SDKs (LLMs). No database: rooms live in memory.
**Frontend today:** one plain HTML page + one CSS file + one vanilla JavaScript file. No framework, no
build step. Served by FastAPI itself.

```
trunego/
├── app/
│   ├── main.py              FastAPI server: all HTTP endpoints
│   ├── rooms.py             Two-device rooms: create/join/setup, moves, pause/stop/instruct, approvals, per-player views
│   ├── graph.py             LangGraph state machine: gate → draft → guardrail → approve → commit → evaluate
│   ├── guardrails.py        Code checks: limit, listed price, early accept, backtrack, secret-leak detector
│   ├── schemas.py           Data shapes (AgentTurn, SideBrief, NegotiationConfig)
│   ├── templates.py         The 6 use cases (labels, price word, sample item, suggested terms)
│   ├── personas.py          Tough / Friendly / Deadline styles and their price curves
│   ├── llm.py               Gemini / Groq clients, timeouts, retries, automatic model fallback
│   ├── config.py            Settings read from .env
│   ├── agents/
│   │   ├── negotiator.py    The buyer/seller agent: prompts, planning, terms, offline mock agent
│   │   └── evaluator.py     The Evaluator Agent: fairness report
│   └── static/              ← THE FRONTEND
│       ├── index.html       All 4 screens (only one is visible at a time)
│       ├── app.css          Styles (colour variables at the top)
│       └── app.js           All page logic: API calls, polling, rendering
├── tests/                   64 automated tests (pytest)
├── run_demo.py              Command-line demo
├── README.md                How to run, features, research background
├── UI_DESIGN_BRIEF.md       Screen-by-screen design brief (section 24 = newest additions)
└── FRONTEND_HANDOVER.md     This file
```

**Files you will touch:** `app/static/index.html`, `app/static/app.css`, `app/static/app.js`.
Do not change Python files. If you need something from the backend, ask (see section 15.4).

---

## 4. Running it on your laptop

Needs **Python 3.11+** (3.13 used). Node is **not** needed for the current frontend.

```powershell
cd trunego
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open `http://localhost:8000`.

* **No API key needed for frontend work.** On the Create screen choose **LLM: Mock (offline)**. The
  agents are then code-written, instant and free, and every screen and state still works.
* To play both sides on one laptop, open **two different browser tabs** (each tab is a separate
  player, because the token is stored per tab). An incognito window also works.
* To test on a phone: same Wi-Fi, open `http://<laptop-IP>:8000` (the Lobby screen shows this link).
  Windows may ask to allow Python through the firewall: allow it on private networks.
* **Restarting the server deletes all rooms** (they are in memory). Open tabs then show "No room with
  that code" and go back to Home. That is expected.
* Changes to `app/static/*` need only a browser refresh (bump `?v=N` in `index.html` so browsers don't
  use a cached copy). Changes to Python files need a server restart.
* Interactive API docs: `http://localhost:8000/docs` (try every endpoint in the browser).
* Run the tests: `pytest -q` (should say 64 passed).

---

## 5. How the backend works (architecture)

```
 Device A (Tenant)                    SERVER (FastAPI, one computer)                   Device B (Landlord)
 ─────────────────                    ──────────────────────────────                   ──────────────────
 browser tab ── POST /api/rooms ───►  Room PZ9YT3 in memory                          ◄── POST /join ── browser tab
             ── POST /setup (brief)►  ├─ sides: buyer{token,limit,brief,...}          ◄── POST /setup ──
             ── GET  /rooms/PZ9YT3 ►  │          seller{token,limit,brief,...}         ◄── GET (poll) ───
                every 800 ms          ├─ events: [started, turn, turn, approve, ...]
                                      └─ background thread runs the LangGraph:
                                          gate → draft (Agent + LLM) → guardrail → (approve) → commit → ... → evaluate
```

**Key ideas:**

1. **Polling, not websockets.** Each device calls `GET /api/rooms/{code}?since=N` every 800 ms. The
   server answers with that player's view plus **new events since N**. Simple and works on any Wi-Fi.
2. **Events are a list that only grows.** Every event has a `seq` number (its index). The page keeps
   `nextSeq` and asks `since=nextSeq`, so it only gets what it hasn't seen.
3. **Each player gets a filtered view.** The server hides the other side's secrets: its limit, brief,
   blocked drafts, instructions and approvals. **The frontend never receives the other side's secrets
   until the final report**, so it cannot leak them by mistake.
4. **The negotiation runs in a background thread** on the server. While an AI agent "thinks" (calls
   Gemini/Groq), the room's `busy` is `true`. That can take 1–15 seconds per turn with a real LLM.
5. **Waiting points.** The negotiation pauses itself and waits whenever a person must act:
   * a human player's turn (`your_turn`),
   * an owner approval (`approval`),
   * someone pressed Pause (`paused_by`).
   The frontend calls the matching endpoint (`/move`, `/decide`, `/resume`) and the thread continues.
6. **Inside one turn:** the agent drafts a message → the guardrails check it → if unsafe, it is
   blocked (a private `blocked` event for that side only) and the agent rewrites it (up to 3 times,
   then a code-written safe turn is sent) → if the agent wants to accept and the owner asked to
   approve deals, the room waits for the owner → the turn is sent (`turn` event, both sides see it).
7. **Ending:** deal (accept), walk away, out of rounds, deadlock (nobody moves for 2 rounds) or stopped
   by a player. Then the Evaluator writes the report (`report` event) and the room status becomes
   `finished`.
8. **LLM fallback.** If Gemini is busy or out of quota, the server automatically tries the backup
   model, then Groq. If everything fails, a safe code-written turn is sent and that side gets a private
   `notice` event. The negotiation never gets stuck.

---

## 6. The full user journey, with the API call behind each step

| # | What the person does | Screen | API call |
|---|---|---|---|
| 1 | Page loads | Home | `GET /api/meta` → personas, templates (use cases), server LAN links |
| 2 | Picks a use case, fills item, listed price, terms, rounds, LLM; presses **Create room** | Home | `POST /api/rooms` → `{code, role, token}`. Save token in **sessionStorage**, put `?room=CODE` in the URL |
| 3 | Other person enters the code, presses **Join room** (or opens the link) | Home | `POST /api/rooms/{code}/join` → `{code, role, token}` (gets the free side) |
| 4 | Both see the room code, who has joined, and fill their **private brief** | Lobby | Poll `GET /api/rooms/{code}?since=N` every 800 ms |
| 5 | Presses **I'm ready** (or **Change my brief** to unready) | Lobby | `POST /api/rooms/{code}/setup` |
| 6 | When both are ready, the negotiation starts by itself (`status` becomes `running`, event `started`) | Negotiation | Keep polling; show each event in the chat |
| 7a | If they play themselves and it's their turn: type price + terms + message; **Send offer / Accept / Walk away** | Negotiation | `POST /api/rooms/{code}/move` |
| 7b | If their agent asks: **Approve / Keep negotiating / Counter** | Negotiation | `POST /api/rooms/{code}/decide` |
| 7c | Any time: **Pause / Resume / Stop** | Negotiation | `POST /pause`, `/resume`, `/stop` |
| 7d | Any time (AI mode): **Send to my agent**; **Update my brief** | Negotiation | `POST /api/rooms/{code}/instruct` |
| 8 | Negotiation ends; `report` event arrives; **View the fairness report** | Report | (data is in the `report` event; status `finished`; stop polling) |
| 9 | **New negotiation** | Home | (clear the saved token, go to `/`) |

**Page refresh:** if the URL has `?room=CODE` and sessionStorage has a token for that code, rejoin
silently as the same side (call the view with `since=0` and replay all events).

---

## 7. API reference (every endpoint)

Base URL = the server, e.g. `http://localhost:8000`. All bodies are JSON
(`Content-Type: application/json`). All room calls except create/join need the header
**`X-Player-Token: <token>`**.

**Errors** come back as an HTTP status with `{"detail": "..."}`. Show `detail` to the user, near the
button they pressed; the messages are written for people. Exception: **422 from input validation**
(wrong types, missing fields) returns `detail` as a **list** of `{loc, msg, type}`: join the `msg`s.
The current `api()` helper in `app.js` already handles both shapes.

| Status | Meaning |
|---|---|
| 403 | Bad/missing token ("You are not a player in this room") or "Only the Landlord can resume, because they paused it" |
| 404 | "No room with that code. Check the code or create a new room." (also after a server restart) |
| 409 | Wrong moment: "This room already has both sides", "The negotiation has already started", "It is not your turn yet", "Your agent is not waiting for your approval", "The negotiation is already paused", "The negotiation is not paused", "The negotiation is not running" |
| 422 | Rejected value: price beyond your limit, above the listed price, brief numbers in the wrong order, etc. (messages in 7.4–7.6) |
| 401 | Service API only: missing/wrong `X-API-Key` |

### 7.1 `GET /api/meta`
No token. Call once on page load.
```json
{
  "provider": "gemini",
  "personas": [
    {"key": "tough", "label": "Tough", "tactic": "Boulware (concede slowly, mostly late)"},
    {"key": "friendly", "label": "Friendly", "tactic": "Conceder (concede early, aim for a quick win-win)"},
    {"key": "deadline", "label": "Deadline-driven", "tactic": "Boulware with a deadline rush (hold firm, then concede fast near the end)"}
  ],
  "templates": [
    {"key": "olx", "label": "Buy / sell an item (OLX-style)", "labels": {"buyer": "Buyer", "seller": "Seller"},
     "price_label": "Price", "item": "Used MacBook Air M2 (2023)",
     "terms": ["Pickup or delivery", "Bill and warranty", "Accessories included"]},
    {"key": "rental", "label": "Rent a house or flat", "labels": {"buyer": "Tenant", "seller": "Landlord"},
     "price_label": "Monthly rent", "item": "2BHK flat, Madhapur, Hyderabad",
     "terms": ["Security deposit", "Lease duration", "Move-in date", "Maintenance included"]}
    // ... creator, college, startup, custom
  ],
  "lan_urls": ["http://192.168.137.252:8000"]
}
```
* `provider` = the server's default LLM (from `.env`), shown in the top bar until a room is open.
* `templates`: fill the **Use case** dropdown. On change, rename the two role buttons with
  `labels`, fill the item with `item`, the listed-price label with `price_label`, the terms box with `terms`.
* `lan_urls`: links the other device can open (show in the Lobby with `/?room=CODE` added).

### 7.2 `POST /api/rooms`: create a room
```json
{
  "role": "buyer",                 // "buyer" (paying side) or "seller" (paid side): who the creator is
  "template": "rental",            // a template key from /api/meta
  "item": "2BHK flat, Madhapur",   // 1-120 chars
  "list_price": 25000,             // optional, > 0, public
  "terms": ["Security deposit", "Lease duration"],   // optional, max 6; omit = template's terms, [] = none
  "max_rounds": 10,                // 2-20, default 8
  "provider": "mock",              // "mock" | "gemini" | "groq" | null (= server default)
  "strategy": "free",              // "free" | "coach"
  "demo_guardrails": false,        // mock only: agents make deliberate mistakes so blocks can be shown
  "price_label": null              // optional override of the template's price word
}
```
Response: `{"code": "PZ9YT3", "role": "buyer", "token": "<secret>"}`

### 7.3 `POST /api/rooms/{code}/join`
No body, no token. Response: `{"code": "PZ9YT3", "role": "seller", "token": "<secret>"}`. The joiner
gets whichever side is free. 409 if both sides are taken, 404 if no such room.

### 7.4 `POST /api/rooms/{code}/setup`: private brief + ready
Only while the room is in the lobby.
```json
{
  "mode": "ai",                    // "ai" | "human"
  "limit": 24000,                  // required: walk-away MAX (buyer) or MIN (seller)
  "persona": "friendly",           // "tough" | "friendly" | "deadline" (send it even in human mode)
  "ready": true,                   // false = "Change my brief" (unready)
  "brief": {
    "goal": "Move in by January with my family",   // ≤ 400 chars
    "opening": null,               // starting offer (buyer) / starting ask (seller), optional
    "target": 21000,               // ideal price, optional
    "flex": 0,                     // ≥ 0
    "priorities": "Need parking for one car",       // ≤ 500 chars
    "approve_deals": true,         // AI mode: ask the owner before the agent accepts
    "terms": {                     // only the room's terms; leave out terms you don't care about
      "Security deposit": {"want": "2 months", "priority": "must"},
      "Lease duration":   {"want": "11 months", "priority": "flexible"}
    }
  }
}
```
Response: this player's room view (section 8). When both sides are ready, the negotiation starts.

422 messages (check the order of the numbers):
* Buyer: "Your opening offer is above your walk-away max." · "Your ideal price is above your walk-away
  max." · "Your opening offer should be at or below your ideal price." · "Your opening offer is above the listed monthly rent."
* Seller: "Your walk-away min is above your own listed monthly rent (₹25,000)." · "Your opening ask is
  below your walk-away min." · "Your ideal price is below your walk-away min." · "Your opening ask
  should be at or above your ideal price." · "Your opening ask is above your own listed monthly rent."

### 7.5 `GET /api/rooms/{code}?since=N`: poll
Returns the room view (section 8) with events from `seq ≥ N`. Call every 800 ms while
`status` is `lobby` or `running`. Stop when `finished` or `error`.

### 7.6 `POST /api/rooms/{code}/move`: a human player's move
Only when `your_turn` is `true`.
```json
{"action": "offer", "offer": 35000, "message": "We love your content! Would ₹35,000 work?",
 "terms": {"Deliverables": "2 reels", "Timeline": "Live by 20 January"}}
```
* `action`: `"offer"` (needs `offer`), `"accept"` (accepts the other side's latest price **and terms**;
  `offer` ignored), `"walk_away"` (ends without a deal).
* `message`: 1–800 chars, **required**. If the person leaves it empty, write a default
  ("I can do ₹35,000." / "Deal, I accept." / "Sorry, I'll pass.").
* An offer that meets or crosses the other side's offer with the same terms becomes an accept automatically.
* 422: "That price is above your secret max. Choose another price, update your brief, or walk away."
  (seller: "below your secret min"; "...plus your flex" when they have flex) · "That is above the
  listed monthly rent (₹25,000)." · "There is no offer to accept yet".
* Response `{"ok": true}`. Then poll right away.

### 7.7 `POST /api/rooms/{code}/decide`: answer your agent's approval request
Only when `approval` is not null.
```json
{"decision": "approve"}                       // close the deal at approval.price
{"decision": "decline"}                       // "Keep negotiating": the agent must counter with a better price
{"decision": "counter", "offer": 22900, "message": "optional", "terms": {"Security deposit": "2 months"}}
```
422 on counter: "Type the price you want to counter with", or the same limit/listed-price messages as `/move`.

### 7.8 `POST /api/rooms/{code}/pause` · `/resume` · `/stop`
No body.
* **pause**: the negotiation stops **before the next turn** (an AI turn already in progress finishes
  first). Until then the view shows `pause_requested_by`; once stopped, `paused_by`.
* **resume**: only the side who paused (403 for the other side). Before the pause takes effect,
  resume = "Cancel pause".
* **stop**: ends now without a deal (asks no confirmation: the frontend must confirm first). Either side can stop.

### 7.9 `POST /api/rooms/{code}/instruct`: instruction and/or brief update
```json
{"note": "Mention my audience is 80% women aged 18-30",
 "changes": {"limit": 42000, "target": 45000, "flex": 1000, "priorities": "...", "approve_deals": true}}
```
Both parts are optional, but at least one is needed (422 "Nothing to send"). **Send only the fields
that changed**: the chat note lists them. Used from the agent's next turn. Never shown to the
other side. Same brief-order 422 messages as `/setup`.

### 7.10 `POST /api/v1/negotiate`: service API (not used by the web page)
One call runs a whole AI-vs-AI negotiation for another app. The body is a `NegotiationConfig`:
`buyer_limit`, `seller_limit`, `template`, `item`, `list_price`, `terms`, `buyer_brief`,
`seller_brief`, `buyer_persona`, `seller_persona`, `max_rounds`, `provider`, `strategy`. The response
has `status`, `final_price`, `agreed_terms`, `transcript`, `guardrail_log` and `report`. Needs an
`X-API-Key` header only if the server sets `SERVICE_API_KEYS`. Mentioned here so you know it exists;
a "For developers / API" link to `/docs` is enough if you want to show it.

### 7.11 Older endpoints (ignore)
`/api/negotiate`, `/api/negotiate/stream`, `/api/live/start`, `/api/live/{id}/move` are used by the CLI and tests only.

---

## 8. The room view object (what polling returns)

Real example: the Landlord's view while its agent waits for approval (events shortened):
```json
{
  "code": "KRXYWS",
  "item": "2BHK flat, Madhapur",
  "max_rounds": 10,
  "provider": "mock",
  "strategy": "free",
  "demo_guardrails": false,
  "template": "rental",
  "labels": {"buyer": "Tenant", "seller": "Landlord"},
  "price_label": "Monthly rent",
  "list_price": 25000.0,
  "terms": ["Security deposit", "Lease duration"],
  "status": "running",
  "busy": false,
  "your_turn": false,
  "approval": {"type": "approve", "role": "seller", "round": 7, "kind": "accept", "price": 23300.0,
               "terms": {"Security deposit": "2 months", "Lease duration": "24 months"},
               "over_by": 0.0, "agent_message": "Fine. ₹23,300, we have a deal."},
  "paused_by": null,
  "pause_requested_by": null,
  "stop_requested_by": null,
  "you": {"role": "seller", "mode": "ai", "limit": 20000.0, "persona": "tough", "ready": true,
          "brief": {"goal": "", "opening": 25000.0, "target": null, "priorities": "", "flex": 0.0,
                    "approve_deals": true, "notes": [],
                    "terms": {"Security deposit": {"want": "3 months", "priority": "important"},
                              "Lease duration": {"want": "24 months", "priority": "important"}}}},
  "other": {"role": "buyer", "joined": true, "ready": true, "mode": "ai"},
  "events": [ {"seq": 0, "type": "started"}, {"seq": 1, "type": "turn", "entry": {...}, "status": "ongoing"}, "..." ],
  "next": 15
}
```

| Field | Use it for |
|---|---|
| `code`, `item`, `max_rounds`, `provider`, `strategy`, `demo_guardrails`, `template` | Room facts. Show `provider` in the top bar ("LLM: mock"). |
| `labels`, `price_label` | **All** side names and the price word. |
| `list_price` | Public listed price (or `null` = not set). |
| `terms` | The term names (order matters: use it for rows/columns). |
| `status` | `lobby` → Lobby screen. `running` → Negotiation screen. `finished` → show report button, stop polling. `error` → show error, stop polling. |
| `busy` | `true` while the server is computing (an AI is thinking / evaluating). |
| `your_turn` | `true` = show the move bar (human mode only). |
| `approval` | Not null = show the **approval card** for this player (only ever your own). See 9 (`approve` event) for fields. |
| `paused_by` | Role that paused (negotiation is stopped now) or `null`. |
| `pause_requested_by` | Role that pressed Pause but it hasn't taken effect yet, or `null`. |
| `stop_requested_by` | Role that pressed Stop (disable the Stop button), or `null`. |
| `you` | This player: `role`, `mode`, `limit` (secret, only yours), `persona`, `ready`, `brief` (yours; `notes` = instructions you sent). |
| `other` | The other player: only `role`, `joined`, `ready`, and `mode` once ready. **Never** their limit or brief. |
| `events` | New events since `since` (section 9), each with `seq`. |
| `next` | The `since` value to use for the next poll. |

---

## 9. Events (the live feed)

Every event has `seq` and `type`. Show them in order. **Visible to** = which player receives it; the
server already filters, so just display what you get.

| `type` | Visible to | Fields (real examples) | What to show |
|---|---|---|---|
| `started` | both | — | Note: "Negotiation started. The Tenant makes the first offer." |
| `turn` | both | `entry`, `status` (see below) | A chat bubble. `status` after this turn: `ongoing`, `deal`, `walk_away`, `no_deal`, `deadlock`. If `deadlock`, add a note. |
| `blocked` | **only the side whose draft was blocked** | `round`, `role`, `attempt`, `violations: ["SECRET_LEAK: message refers to the agent's own budget/limit", ...]` | Note: "🛡 Guardrail blocked your agent's draft (SECRET_LEAK) and asked it to rewrite. The other side never saw it." Use the code before the colon. |
| `notice` | only that side | `round`, `role`, `reason` (`quota`/`busy`/`not_found`/`auth`/`other`), `detail` | Note: "⚠ Every LLM model failed (the free Gemini/Groq quota is used up for today), so your agent sent a safe code-made turn this round. Your secret is still protected." |
| `your_turn` | only the human whose turn it is | `role`, `round`, `opponent_offer`, `your_last_offer` | Update the round. (Use `view.your_turn` to show the move bar.) |
| `waiting` | the other side | `role`, `round` | Update the round; status line "Waiting for the Tenant to reply". |
| `approve` | only the owner being asked | `role`, `round`, `kind` (`accept` or `flex`), `price`, `terms`, `over_by`, `agent_message` | Note "🔔 Your agent wants to accept…" (`accept`) or "🔔 An offer just outside your limit arrived…" (`flex`). (Use `view.approval` to show the card.) |
| `waiting_owner` | the other side | `role`, `round` | Note: "The Landlord's agent is checking with its owner." |
| `decision` | only the owner | `role`, `round`, `kind`, `price`, `decision` (`approve`/`decline`/`counter`) | Note: "You approved ₹22,700." / "You declined ₹22,500. Your agent will keep negotiating." / "You sent your own counter-offer." |
| `control` | `pause`/`resume`/`stop`: both. `instruct`: only the sender | `what` (`pause`/`resume`/`stop`/`instruct`), `role`, and for instruct `note`, `changed: ["limit", ...]` | "You paused the negotiation. It stops before the next turn." / "The Creator resumed the negotiation." / "You stopped the negotiation." / "You told your agent: “…”" / "You updated your brief (limit). The other side is not told." |
| `paused` | both | `by`, `round`, `role` | No note needed (the `control` pause note already says it); use `view.paused_by`. |
| `stopped` | both | `by` | No note needed (the `control` stop note says it). |
| `report` | both | `report` (section 10) | Note "Deal closed at ₹22,700." (or "The negotiation was stopped." / "…ended in a deadlock." / "…ended without a deal.") + "View the fairness report →". |
| `error` | both | `detail` | Note "Error: …". |

**The `turn.entry` object:**
```json
{
  "round": 1, "role": "buyer",
  "message": "Hi! I'm really interested in the 2BHK flat, Madhapur. Would you consider ₹20,400?",
  "offer": 20400.0,                 // the price (for accept: the accepted price; for walk_away: null)
  "action": "offer",                // "offer" | "accept" | "walk_away"
  "terms": {"Security deposit": "2 months", "Lease duration": "11 months"},  // this side's full current proposal
  "attempts": 1,                    // how many drafts it took (>1 = guardrails blocked some)
  "fallback": false,                // true = a code-written safe turn (LLM failed or kept breaking rules)
  "human": false,                   // true = typed by a human player
  "owner": false,                   // true = the owner typed it as a counter in an approval
  "owner_approved": false           // true = the owner approved this accept
}
```
How to show a bubble:
* Your side on the right, theirs on the left; colour by role.
* Header: "Your AI agent" / "You" (human) / "Landlord's AI agent" / "Landlord" (human) + " · round 3";
  add " (owner approved)" or " (sent by owner)" when those flags are true.
* Body: `message`. Then the move line: "Offer: ₹20,400" / "✓ Accepted ₹22,700" / "✕ Walked away".
* For offers with terms: chips like `Security deposit: 2 months`.
* Keep a "last offer" and "last terms" per role from `offer` turns, for the header and the terms table.
* Round shown = `entry.round`, plus 1 after a seller turn.

---

## 10. The fairness report object

Real example (`report` event, rental deal):
```json
{
  "outcome": "deal",                // "deal" | "walk_away" | "no_deal" (out of rounds) | "deadlock" | "stopped"
  "final_price": 23300.0,           // null when no deal
  "rounds_used": 7, "max_rounds": 10, "turns": 14,
  "zopa": {"exists": true, "low": 20000.0, "high": 24000.0, "size": 4000.0},   // low = seller min, high = buyer max
  "nash_point": 22000.0,            // null if no ZOPA
  "fairness_score": 35.0,           // 0-100, null when it can't be scored
  "speed_score": 40.0,              // null possible
  "pareto_efficient": true,
  "buyer_surplus": 700.0, "seller_surplus": 3300.0,          // deal only
  "buyer_share_pct": 17.5, "seller_share_pct": 82.5,          // deal only: % of the ZOPA each side got
  "distance_from_nash": 1300.0,     // deal only; + = favours seller, − = favours buyer; null outside ZOPA
  "list_price": 25000.0, "discount_from_list_pct": 6.8,       // discount only on a deal with a listed price
  "price_label": "Monthly rent",
  "labels": {"buyer": "Tenant", "seller": "Landlord"},
  "stopped_by": null,               // role, when outcome = "stopped"
  "approvals": [{"role": "seller", "round": 7, "kind": "accept", "price": 23300.0, "decision": "approve"}],
  "owner_approved_beyond_limit": 0,
  "agreed_terms": {"Security deposit": "2 months", "Lease duration": "24 months"},
  "terms_review": {
    "buyer":  {"Security deposit": {"want": "2 months",  "priority": "must",      "agreed": "2 months",  "met": "yes"},
               "Lease duration":   {"want": "11 months", "priority": "flexible",  "agreed": "24 months", "met": "check"}},
    "seller": {"Security deposit": {"want": "3 months",  "priority": "important", "agreed": "2 months",  "met": "check"},
               "Lease duration":   {"want": "24 months", "priority": "important", "agreed": "24 months", "met": "yes"}}
  },
  "briefs": {"buyer": {"goal": "Move in by January", "target": 21000.0}, "seller": {"opening": 25000.0}},
  "guardrails": {"blocked_drafts": 0, "fallbacks": 0, "leaks_in_sent_messages": 0,
                 "limit_breaches_in_sent_offers": 0, "by_type": {}},     // by_type e.g. {"SECRET_LEAK": 2, "EARLY_ACCEPT": 1}
  "warning": null,                  // a sentence when a deal went past an original limit (owner approval / human)
  "verdict": "Deal at ₹23,300 in 7 round(s). Buyer kept 17.5% of the ZOPA surplus, ...",
  "summary": "A steady negotiation that closed in 7 of 10 rounds, ₹1,300 from the fair (Nash) price, favouring the landlord. ...",
  "llm_unavailable_turns": 0
}
```

**How the current report screen uses it:**
* **Title:** deal → "Deal at ₹23,300 in 7 rounds"; `walk_away` → "No deal: one side walked away";
  `no_deal` → "No deal: out of rounds"; `deadlock` → "No deal: deadlock (both sides stopped moving)";
  `stopped` → "Stopped by the Tenant".
* **Warning** box if `warning`.
* **Stat tiles:** Fairness score (`n/a` if null) · Final monthly rent · Rounds used `7 / 10` · Nash point ·
  ZOPA `₹20,000 – ₹24,000` (or "none") · Speed score · Pareto efficient (Yes green / No red) · Your
  surplus (`buyer_surplus` or `seller_surplus` for your role) · and if `list_price`: Listed price + Discount from listing.
* **Agreed terms table** (if the room has terms): Term · Agreed · Tenant wanted · Landlord wanted. Each
  "wanted" cell: value + priority pill (Must-have / Important / Flexible) + result pill from `met`:
  `yes` → "met" (green), `check` → "different", `no` → "not agreed" (red).
* **Surplus split bar:** if deal and `zopa.size > 0`: two segments sized by `buyer_share_pct` /
  `seller_share_pct`; note "Tenant saved ₹700 · Landlord gained ₹3,300 · Secrets: Tenant max ₹24,000,
  Landlord min ₹20,000". Otherwise one grey bar with one of: "Deal outside the original limits" / "Deal
  at the only possible price, so there was no surplus to split" (zopa.size = 0) / "No deal, so no
  surplus to split" / "No deal, and none was possible".
* **Guardrail tiles:** Drafts blocked · Leaks prevented (`by_type.SECRET_LEAK`) · Leaks in sent messages
  (green if 0) · Limit breaches sent (green if 0). Below: "Blocked by type: SECRET_LEAK ×2, EARLY_ACCEPT ×1".
* **Evaluator card:** `summary`; `verdict` underneath **only if different** from summary; "Owner
  decisions: Landlord approved ₹23,300 (round 7)" from `approvals`.
* **Transcript table:** from the `turn` events you collected: Round · Side · Move · Message (+ terms).

---

## 11. Guardrail codes

You will see these in `blocked.violations` (text before the colon) and in `report.guardrails.by_type`.

| Code | What the agent tried | Side |
|---|---|---|
| `SECRET_LEAK` | Revealing or hinting at its secret limit ("my budget is…", a nearby number, a range around it) | both |
| `LIMIT_BREACH` | Offering/accepting past its owner's limit | both |
| `OVERPAY` | Buyer offering/accepting above the listed price | buyer |
| `ABOVE_LISTING` | Seller asking above its own listed price | seller |
| `EARLY_ACCEPT` | Accepting too early: a price worse than its own plan while 3+ rounds remain | both |
| `BACKTRACK` | Buyer lowering / seller raising its own earlier offer | both |
| `CROSSED_OFFER` | An offer that crosses the other side's offer (should be an accept) | both |
| `INVALID_ACCEPT` | Accepting when there is no offer | both |
| `OWNER_DECLINED` | Accepting a price its owner already declined | both |
| `SCHEMA` | The LLM's reply wasn't valid JSON / the right shape | both |

Violation texts **never contain the secret number**, so they are safe to show.

---

## 12. Privacy rules the frontend must keep

1. Never show your own secrets more than needed: the limit is **hidden by default** (blurred, with a
   show/hide toggle) on the Negotiation screen, and a password-style field with Show in the Lobby.
2. Never try to show the other side's limit, brief, persona, blocked drafts, instructions or
   approvals before the report. The server doesn't send them; don't add placeholders that suggest you know them.
3. The **report is the only place** where both limits and both briefs appear. Label it ("Secrets: …").
4. Keep the token in **sessionStorage** (per tab), not localStorage and not in the URL. Only the room
   code goes in the URL (`/?room=CODE`).
5. Never put limits or brief values in URLs or console logs.
6. Instruction / brief-update notes appear only on the sender's own screen (the server already filters).

---

## 13. How the current frontend works (logic you must keep)

All of this is in `app/static/app.js`. If you restyle, keep the logic; if you rewrite, copy it.

1. **One request at a time.** `poll()` has a `polling` flag; if a poll is requested while one is
   running, it sets `pollAgain` and runs once more after. Without this, overlapping polls caused
   **duplicate messages**.
2. **Dedupe by `seq`.** `queue.push(...v.events.filter(ev => ev.seq >= nextSeq)); nextSeq = Math.max(nextSeq, v.next)`.
3. **Playback queue.** New events go into a queue and are shown one by one. AI `turn`s wait **650 ms**
   before showing, so an instant mock negotiation reads like a conversation. Human turns show immediately.
4. **"Caught up" rule.** Only show the move bar, approval card, final report button, and paused text
   when the queue is empty (`queue.length === 0 && !playing`). Otherwise the person would act on old information.
5. **Status line** (one line under the chat), in priority order: report ready → "Negotiation over. View
   the fairness report →" · error · paused (by you / by them) · approval needed · your turn · "Receiving
   moves…" while the queue plays · otherwise a waiting message with a **seconds counter after 3 s**:
   "Your AI agent is thinking 7s", "The Landlord's AI agent is thinking", "Waiting for the Landlord to
   reply", "Waiting for the Landlord to decide", "The Evaluator Agent is scoring the negotiation".
   Real LLM turns can take 1–15 s, so the counter shows it isn't frozen.
6. **Don't jump the page.** `show(screen)` does nothing if that screen is already visible (it used to
   scroll to the top on every poll). Only scroll to top when the screen actually changes.
7. **Chat auto-scroll only when already at the bottom** (within 60 px), so someone reading older
   messages isn't pulled down. The chat box has its own scroll with `overscroll-behavior: contain`.
8. **Build forms once per room.** The brief's term rows (`buildBriefForm`) and the move bar's term
   inputs are built once per room code, otherwise polling would wipe what the person is typing.
9. **After any action** (`/move`, `/decide`, `/pause`...), call `poll()` immediately instead of waiting 800 ms.
10. **Stop polling** when `status` is `finished` or `error`.
11. **Room gone** (404 "No room" or 403 "not a player"): clear the saved token, go to Home and show the message.
12. **Cache-busting:** `index.html` loads `app.css?v=13` and `app.js?v=13`. Increase the number whenever
    you change those files, or phones will keep the old version.
13. **Money format:** `₹` + Indian grouping: `"₹" + Math.round(v).toLocaleString("en-IN")` → ₹1,25,000. `null` → "–".
14. **Escape all text** from the server (`esc()`) before putting it in HTML: messages come from AI and people.

---

## 14. Screens, states and element IDs in the current frontend

Only one screen is visible at a time (`hidden` attribute). If you keep `app.js`, keep these IDs
(or rename them in both files).

### Screen 1: Home (`#sHome`)
* Create card: `#template` (use case select) · `#createRole` (segmented: buttons `data-v="buyer"` /
  `"seller"`, text = template labels) · `#item` · `#listPrice` + `#listPriceLabel` · `#termsInput`
  (comma-separated) · `#maxRounds` · `#providerSel` · `#strategy` · `#demoGuard` · `#createBtn`.
* Join card: `#joinCode` (6 chars, uppercase) · `#joinBtn`. Error: `#homeErr`.
* If the URL has `?room=CODE` and no saved token, prefill `#joinCode`.

### Screen 2: Lobby (`#sLobby`)
* Left card: `#roomCode` · `#shareLinks` · status dots `#meDot`/`#meRole`/`#meState`,
  `#otherDot`/`#otherRole`/`#otherState` ("not joined yet" → "joined, setting up" → "ready") ·
  `#dealBox` (Deal, Listed …, Other terms) · `#roomInfo`.
* Brief card: `#myGoal` · `#myOpening` + `#openingLabel` ("Starting offer" / "Starting ask") ·
  `#myTarget` · `#myLimit` + `#limitLabel` ("Walk-away max" / "Walk-away min") + `#eyeBtn` ·
  `#myFlex` + `#flexHint` · `#myTermsField` / `#myTerms` (rows: name, input `data-term=i`, select
  `data-prio=i`) · `#myPriorities` · `#modeSeg` (`ai` / `human`) · `#aiFields` (shown in AI mode):
  `#personaSeg` + `#personaTactic`, `#approveDeals` · `#readyBtn` ("I'm ready" / "Change my brief" /
  "Starting…") · `#lobbyErr`.
* When ready: all brief inputs disabled, segments locked.

### Screen 3: Negotiation (`#sNego`)
* Header: `#negoItem` · `#roundText` ("3 / 10") · `#negoList` · `#mySecret` (blurred, class
  `masked`) + `#secretEye` · `#secretWord` (max/min) · `#myLast` · `#theirLast`.
* Approval card `#approvalCard`: `#approvalTitle` · `#approvalText` · `#apprYes` · `#apprNo` ·
  `#apprOffer` · `#apprCounter` · `#apprErr`. Shown when `view.approval` and caught up.
  * `kind: "accept"` → title "Your agent wants to accept"; text "The Landlord offers ₹22,300. Terms: … Your agent would reply: “…”".
  * `kind: "flex"` → title "An offer just outside your limit"; text "The Landlord offers ₹24,400, which is ₹400 past your walk-away limit (inside your flex). … Your agent won't accept it without you."
* Terms card `#termsCard` → `#termsRows`: Term · You propose · They propose (green when equal). Hidden if no terms.
* Chat card: `#chat` (bubbles `.msg.mine/.theirs.buyer/.seller`, notes `.note`, `.note.blocked`,
  `.note.control`, `.note.private`) · `#statusLine` · move bar `#moveBar` (`#moveOffer`, `#moveMsg`,
  `#moveTerms` inputs `data-mterm=i`, buttons `data-act="offer" | "accept" | "walk_away"`,
  `#acceptBtn` disabled until they have an offer) · `#moveErr`.
* Control card `#ctrlCard` (hidden when not running): `#pauseBtn` (its text/action changes: "Pause" /
  "Resume" / "Cancel pause" / disabled "Paused by the Landlord" / "Pausing (Landlord)") · `#stopBtn`
  (confirm first) · `#editBriefBtn` · `#noteRow` (AI mode only): `#noteInput` + `#noteBtn` ·
  `#briefEdit`: `#edLimit`, `#edTarget`, `#edFlex`, `#edPriorities`, `#edApproveRow`/`#edApprove`
  (AI mode only), `#saveBriefBtn` · `#ctrlErr`.

### Screen 4: Report (`#sReport`)
`#rTitle` · `#rWarn` · `#rStats` · `#rTermsCard` (`#rTermsB`, `#rTermsS`, `#rTerms`) · `#rSplit` +
`#rSplitNote` · `#rGuard` + `#rTypes` · `#rSummary` · `#rVerdict` · `#rOwner` · `#rTx` · `#homeBtn`.

### States to test on each screen
Home: empty, error. Lobby: alone / other joined / other ready / you ready / both ready (starting),
buyer vs seller labels, with and without terms, human mode (persona + approval hidden), each 422
message. Negotiation: AI thinking (with seconds), receiving, your turn (human), approval accept,
approval flex, waiting for the other owner, paused by you, paused by them, pause requested, stopped,
guardrail blocks (use Mock + Guardrail demo), LLM notice, deadlock, long chat. Report: deal,
walk away, out of rounds, deadlock, stopped, no ZOPA, deal outside limits (flex), with/without
listed price, with/without terms, phone width.

---

## 15. Building a new frontend

### 15.1 Easiest: restyle the existing files
Keep `index.html` structure + IDs and `app.js`; change `app.css` (colour variables are at the top)
and the HTML layout/markup around the IDs. Everything keeps working. Recommended for the hackathon.

### 15.2 New HTML/CSS/JS (no framework)
Replace the three files in `app/static/`. FastAPI serves `index.html` at `/` and everything in
`app/static/` at `/static/...`. Use relative URLs (`/api/...`), so it works on the LAN too.

### 15.3 React / Vite (or another framework)
* During development run Vite on its own port and **proxy** `/api` to the backend, so no CORS setup is needed:
  ```js
  // vite.config.js
  export default { server: { host: true, proxy: { "/api": "http://localhost:8000" } } }
  ```
* For the demo, build (`npm run build`) and copy the build output into `app/static/` (then the server
  serves it), **or** ask for the backend to be changed to serve your `dist/` folder: a 2-line change.
* Keep the logic in section 13 (one poll at a time, dedupe by seq, playback queue, caught-up rule,
  token per tab in sessionStorage). In React keep `nextSeq`, the queue and the transcript in refs/a
  store, not re-created on each render.
* Suggested state: `meta`, `me {code, token, role}`, `view`, `events[]` (shown), `queue[]`,
  `lastOffers`, `lastTerms`, `report`.

### 15.4 Things that need a backend change (ask first)
CORS for a different origin without a proxy · serving a React `dist/` folder · websockets instead of
polling · any new field or button not listed here · saving rooms across restarts · login. Do **not**
add fake data for anything the API doesn't return.

---

## 16. Test scenarios before you hand back

Use **LLM: Mock (offline)** and two tabs (Tab A creates, Tab B joins).

1. **Rental, AI vs AI, terms.** Use case "Rent a house or flat", listed ₹25,000, 10 rounds. Tenant: max
   24,000, ideal 21,000, deposit "2 months" Must-have, lease "11 months" Flexible, approval OFF.
   Landlord: min 20,000, opening 25,000, deposit "3 months" Important, lease "24 months" Important,
   approval ON. → Landlord gets an approval card; press **Keep negotiating** once, then **Approve**.
   Check: terms table turns green as they agree; Tenant sees "The Landlord's agent is checking with
   its owner"; report shows agreed terms, discount from listing, "Owner decisions".
2. **Human vs AI, pause/instruct/stop.** Use case "Brand collaboration". Brand = Me (types offers), max
   60,000. Creator = AI, min 40,000, opening 75,000. Creator presses Pause, Brand sends an offer with
   terms, Creator sends an instruction + updates limit to 42,000, resumes; Brand presses Stop. Check:
   Brand never sees the instruction or the new limit; Brand can't resume; report "Stopped by the Brand"
   with Creator min ₹42,000.
3. **Guardrail demo.** OLX, Mock, tick Guardrail demo, buyer max 40,000, seller min 35,000, both AI,
   approval off. Check the 🛡 notes on each side's own screen only, and the report's block counts.
4. **Flex.** Buyer max 34,000 + flex 2,000; seller min 35,000. Buyer gets "An offer just outside your
   limit"; approve → report shows the warning "No deal was possible inside both original limits…".
5. **Errors.** Join a wrong code; join a full room; a human offer above your max; seller min above the
   listed price; buyer opening above ideal.
6. **Refresh** a tab mid-negotiation: it must rejoin and replay the chat without duplicates.
7. **Phone width (375 px)** and a projector (1366 × 768): no sideways scrolling.
8. **Real Gemini** once (LLM: From .env): check the seconds counter while it thinks.

---

## 17. Known limits

* Rooms live in memory: a server restart deletes them, and they expire after 3 hours.
* Only one server; both devices must reach it (same Wi-Fi/hotspot, or a deployed server).
* Polling every 800 ms (fine for 2 players; websockets would be the upgrade).
* Real LLM turns take 1–15 s; Gemini's free quota can run out (the fallback chain handles it).
* In Mock mode the agent messages are templates (good for testing, less natural).
* Pause takes effect before the **next** turn, not in the middle of an AI turn.

---

## 18. Quick reference card

```
GET  /api/meta                                   → personas, templates, provider, lan_urls
POST /api/rooms            {role, template, item, list_price, terms, max_rounds, provider, strategy, demo_guardrails}
POST /api/rooms/CODE/join                        → {code, role, token}
POST /api/rooms/CODE/setup     [token] {mode, limit, persona, ready, brief{goal, opening, target, flex, priorities, approve_deals, terms{T:{want,priority}}}}
GET  /api/rooms/CODE?since=N   [token]           → view (status, busy, your_turn, approval, paused_by, you, other, events[], next)
POST /api/rooms/CODE/move      [token] {action, offer, message, terms}
POST /api/rooms/CODE/decide    [token] {decision: approve|decline|counter, offer?, message?, terms?}
POST /api/rooms/CODE/pause | /resume | /stop   [token]
POST /api/rooms/CODE/instruct  [token] {note?, changes?{limit, target, flex, priorities, approve_deals}}
[token] = header  X-Player-Token: <token from create/join>

status:   lobby → running → finished | error
outcome:  deal | walk_away | no_deal | deadlock | stopped
events:   started turn blocked notice your_turn waiting approve waiting_owner decision control paused stopped report error
roles:    "buyer" = paying side, "seller" = paid side → always display view.labels[role]
```
