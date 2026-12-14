# TruNego: complete UI design brief

**HackOverflow 2K26 · PS-009 Multi-Agent Negotiation System · Team Group Thrishul**

This brief is for the teammates designing the screens. It covers only the **look and layout**, with no code.
Everything described here **already works** in the app. Design exactly these screens and states, and
nothing extra, so the final design can be applied without changing how the app works.

> **Update 2026-12-11:** new features were added after this brief was first sent. Read
> **section 24** first: it lists every new field, panel, state and message to design. Sections 1-23
> are still valid except where section 24 says otherwise.

Contents
1. What TruNego is
2. Words you need to know
3. Who uses it, and where
4. How it works: the full journey
5. Visual rules
6. The top bar (on every screen)
7. Screen 1: Home
8. Screen 2: Lobby
9. Screen 3: Negotiation
10. Screen 4: Fairness report
11. Every state to design
12. Exact wording (all labels and messages)
13. Sample data for mockups
14. Privacy rules
15. Demo moments (most important to get right)
16. Layout sizes, phone and projector
17. Buttons, inputs and interaction details
18. Animation guide
19. Accessibility
20. Do NOT add
21. What to hand back
22. Process: versions, deadline and final pick
23. Final checklist
24. New on 2026-12-11 (read first)

---

## 1. What TruNego is

**One line (use it on the Home screen):**
> AI agents that bargain smartly, fairly and safely.

**Longer explanation:**
AI agents negotiate a price for a **buyer** and a **seller** over several rounds, in normal sentences.
Each side has a **secret limit**: the buyer's maximum price and the seller's minimum price. The agent must
never reveal its limit or go past it. Code checks called **guardrails** read every message before it is sent.
If a message would leak the secret or break the limit, it is **blocked**, and the agent has to write it again.
When the negotiation ends, an **Evaluator Agent** writes a **fairness report**.

**The key idea for the design:** the buyer and the seller use **two different devices** (two laptops, or a
laptop and a phone). Each person only sees their own side. So **every screen is designed from one player's
point of view**: "me" and "the other side". There is no screen that shows both sides at once.

---

## 2. Words you need to know

| Word | Meaning | Where it appears |
|---|---|---|
| Buyer | Wants to pay as little as possible | everywhere |
| Seller | Wants to earn as much as possible | everywhere |
| Secret limit | Buyer: max price they will pay. Seller: min price they will accept | Lobby, Negotiation, Report |
| Room | One negotiation between one buyer and one seller | Home, Lobby |
| Room code | 6 characters (e.g. `KP6T43`) the second player types to join | Home, Lobby |
| AI agent | The AI that negotiates for a player | Lobby, Negotiation |
| Persona | The agent's style: Tough, Friendly or Deadline-driven | Lobby |
| Round | One buyer move + one seller move. Max 2–20 rounds, default 8 | Negotiation, Report |
| Offer | A price proposed by one side | Negotiation |
| Accept | Agreeing to the other side's last offer: a deal | Negotiation |
| Walk away | Ending without a deal | Negotiation |
| Guardrail | Code check that blocks unsafe messages | Negotiation, Report |
| Blocked draft | A message the guardrail stopped before the other side saw it | Negotiation, Report |
| LLM | The AI model (Gemini, Groq or offline Mock) | Home, top bar |
| ZOPA | "Zone of possible agreement": the price range between seller min and buyer max (e.g. ₹35,000–₹40,000). A deal is possible only inside it | Report |
| Nash point | The fairest price: the middle of the ZOPA (e.g. ₹37,500) | Report |
| Surplus | How much each side gained. Buyer: max minus price. Seller: price minus min | Report |
| Fairness score | 0–100. 100 = the deal is exactly at the Nash point | Report |
| Speed score | 0–100. Higher = a deal in fewer rounds | Report |
| Pareto efficient | "Yes" if a deal was made when one was possible | Report |

---

## 3. Who uses it, and where

- **Two players:** our team members, one on each device.
- **Judges:** watching a live demo on a **laptop screen or a projector**, from a few metres away.
- **Devices:** laptop (main) and phone (must also work). Both connect to the same Wi-Fi.

---

## 4. How it works: the full journey

1. **Buyer's device:** opens TruNego → Home → **Create a room** → chooses "I am the Buyer" → sets item, rounds, LLM → presses **Create room**.
2. Buyer goes to the **Lobby** and sees a big **room code** and a link.
3. **Seller's device:** opens TruNego → Home → types the code under **Join a room** (or opens the link) → presses **Join room**. The seller is put in the same room as the other side automatically.
4. **Both, in the Lobby, privately:** enter their **secret limit** → choose **My AI agent** (and a persona) or **Me (I type offers)** → press **I'm ready**.
5. Each Lobby shows the other player's status live (not joined → joined → ready). When **both** are ready, both screens move to the **Negotiation** screen by themselves.
6. **Negotiation:** the buyer always makes the first offer. Messages appear in the chat one by one.
   - AI agents play automatically and the player watches.
   - A human player gets the **move bar** when it is their turn.
   - Guardrail blocks and LLM problems appear as small notes, only to the side they happened to.
7. The negotiation ends with **Accept** (deal), **Walk away** (no deal) or **out of rounds** (no deal).
8. The Evaluator Agent scores it ("scoring…" status), then both devices show **View the fairness report**.
9. **Report:** both secrets are revealed here, together with fairness, surplus, guardrail stats, the AI summary and the transcript.
10. **New negotiation** → back to Home.

Any combination works: **AI vs AI**, **human vs AI** (either side) or **human vs human**.

---

## 5. Visual rules

- **Two side colours.** Buyer and seller each get one colour, used the same way everywhere: bubbles, names, tags, the split bar, the report. They must be clearly different and both readable on the background.
- **Status colours (separate from the side colours):**
  - **Green**: deal, accepted, safe, ready, "0 leaks".
  - **Red**: blocked, walked away, errors, warnings.
  - **Amber/yellow**: "joined, setting up" (waiting).
- **Prices:** always rupees with Indian grouping (**₹37,400**, **₹1,20,000**), in a **monospace font**, bold.
- **Secrets are hidden by default:** blurred or shown as dots (₹••,•••), with a small **show / hide** toggle.
- **Theme:** light or dark is your choice, with **high contrast** for projectors.
- **Fonts:** one sans-serif for text and headings, one monospace for prices and the room code.
- **Icons:** the app currently uses 🛡 (guardrail), ⚠ (LLM problem), ✓ (accepted), ✕ (walked away). Use these or matching icons.
- **Tone:** professional and clean, a bit playful in the animations. Not childish.

---

## 6. The top bar (on every screen)

- Left: **TruNego** (logo or wordmark).
- Right:
  - Role tag: **"You are the Buyer"** / **"You are the Seller"**, filled with that side's colour. Hidden on Home before you create or join a room.
  - LLM tag: **"LLM: gemini"** / "mock" / "groq". Inside a room it shows the room's LLM.

---

## 7. Screen 1: Home

**Title:** "Negotiate from two devices"
**Subtitle:** "The buyer uses one system and the seller uses another. Each side keeps its secret limit on its own device."

Two cards side by side on a laptop, stacked on a phone.

**Card A: Create a room**
| Field | Type | Values / default |
|---|---|---|
| I am the | 2-option toggle | **Buyer** (default) / Seller |
| Item | text | "Used MacBook Air M2 (2023)", max 120 characters |
| Max rounds | number | 2–20, default 8 |
| LLM | dropdown | From .env (default) / Mock (offline) / Gemini / Groq (gpt-oss) |
| AI pricing | dropdown | LLM decides prices (default) / Code coach suggests |
| Guardrail demo | checkbox | off. Label: "Guardrail demo (mock injects unsafe drafts)" |
| **Create room** | main button | |

**Card B: Join a room**
- Text: "Got a code from the other player? Enter it here."
- **Room code** input: 6 characters, big, monospace, letter-spaced, uppercase. Placeholder `ABC123`.
- **Join room** main button.
- If the page was opened from a link, the code is already filled in.

**Error line** under the cards (red), e.g.:
- "Enter the 6-character room code."
- "No room with that code. Check the code or create a new room."
- "This room already has a buyer and a seller"

---

## 8. Screen 2: Lobby (private setup)

Two areas side by side on a laptop, stacked on a phone.

**Left card: Room info**
- Label "ROOM CODE", then the **code very large** (it gets read across a table).
- "Open TruNego on the other device and enter this code, or open:" plus one or more links like `http://192.168.10.40:8000/?room=KP6T43`.
- **Player status**, each with a coloured dot:
  - "You (Buyer): **setting up**" (amber) → "**ready**" (green)
  - "Seller: **not joined yet**" (grey) → "**joined, setting up**" (amber) → "**ready**" (green)
- Small grey line: "Item: Used MacBook Air M2 (2023) · up to 8 rounds · LLM: mock"

**Right card: Your private setup**
- Title "Your private setup", small text "Only you and the server see this. The other device never receives it."
- **Secret limit input:**
  - Buyer label: "Your secret MAX price (₹)", placeholder "e.g. 40000"
  - Seller label: "Your secret MIN price (₹)", placeholder "e.g. 35000"
  - Hidden by default (dots), with a **Show / Hide** button.
- **"Who negotiates for you?"** 2-option toggle: **My AI agent** (default) / **Me (I type offers)**
- **Agent persona** (only when "My AI agent" is chosen): 3 options, with the explanation of the selected one underneath:
  - **Tough**: "Boulware (concede slowly, mostly late)"
  - **Friendly** (default): "Conceder (concede early, aim for a quick win-win)"
  - **Deadline-driven**: "Boulware with a deadline rush (hold firm, then concede fast near the end)"
- **I'm ready** main button.
  - After pressing it: the inputs look **locked**, and the button says **"Change my setup"** (which unlocks them).
  - When both are ready: the button says **"Starting…"**, then the Negotiation screen opens.
- Error line, e.g. "Enter your secret limit first."

---

## 9. Screen 3: Negotiation (live chat)

**A. Info bar** (5 items in one row on a laptop, 2 columns on a phone)
| Label | Example |
|---|---|
| ITEM | Used MacBook Air M2 (2023) |
| ROUND | 4 / 8 |
| YOUR SECRET MAX (buyer) / YOUR SECRET MIN (seller) | ₹40,000, blurred, with "show" |
| YOUR LAST OFFER | ₹37,200 (or "–" before any) |
| THEIR LAST OFFER | ₹37,400 (or "–") |

**B. Chat** (main area, about 460 px tall on a laptop, about 60% of the screen on a phone, scrolls inside)
- **My messages on the right, theirs on the left.** Bubble colour comes from the side colour.
- Each bubble shows:
  1. **Name + round**: "Your AI agent · round 3" / "You · round 3" / "Seller's AI agent · round 3" / "Seller · round 3"
  2. **Message**: 1–3 sentences, up to about 300 characters
  3. **Move line** (bold, monospace):
     - "Offer: ₹37,400"
     - "✓ Accepted ₹37,400" (green)
     - "✕ Walked away" (red)
- **System notes**: small, centred, between the bubbles:
  - Start: "Negotiation started. The buyer makes the first offer."
  - **Guardrail blocked** (red style; the most important note):
    "🛡 Guardrail blocked your agent's draft (SECRET_LEAK) and asked it to rewrite. The other side never saw it."
    The reason in brackets can be one or more of: **SECRET_LEAK**, **LIMIT_BREACH**, **CROSSED_OFFER**, **BACKTRACK**, **INVALID_ACCEPT**.
  - **LLM problem** (neutral/grey style):
    "⚠ Every LLM model failed (the free Gemini/Groq quota is used up for today), so your agent sent a safe code-made turn this round. Your secret is still protected."
  - End: "Deal closed at ₹37,400." / "The negotiation ended without a deal."
  - Error: "Error: …" (red)
- Messages arrive one by one, about 0.6 seconds apart. New messages scroll into view.

**C. Status line** (under the chat, one line, always visible, changes live)
- "Your AI agent is thinking…"
- "The seller's AI agent is thinking…"
- "Waiting for the seller to reply…" (when the other side is a human)
- "The Evaluator Agent is scoring the negotiation…"
- "**Your turn.** Make an offer, accept theirs or walk away."
- "Negotiation over. **View the fairness report →**" (link/button)
- "Something went wrong on the server."
The "…" is animated.

**D. Move bar** (only when it's **your turn** and you chose **"Me"**)
- Price input: "Your price ₹"
- Message input: "Message to the other side…" (optional; if left empty, a default message is sent)
- **Send offer** (main button)
- **Accept their offer** (disabled until the other side has made an offer)
- **Walk away** (red text). It asks: "Walk away and end the negotiation without a deal?"
- Error line (red), e.g.:
  - "Type your price first."
  - "That price is above your secret max. Choose another price or walk away." (buyer)
  - "That price is below your secret min. Choose another price or walk away." (seller)
  - "There is no offer to accept yet"
  - "It is not your turn yet"

---

## 10. Screen 4: Fairness report

Both devices see it at the end. Content top to bottom:

1. Small label "FAIRNESS REPORT", then a **big title**:
   - "Deal at ₹37,400 in 4 rounds"
   - "No deal: one side walked away"
   - "No deal: out of rounds"
2. **Warning box** (red, rare, only if present), e.g. "⚠ The final price is outside the ZOPA…"
3. **8 stat cards** (4 per row on a laptop, 2 on a phone):
   | Card | Example | Note |
   |---|---|---|
   | Fairness score | 96 / 100 | **Headline: make it the most prominent** |
   | Final price | ₹37,400 | "–" if no deal |
   | Rounds used | 4 / 8 | |
   | Nash point | ₹37,500 | |
   | ZOPA | ₹35,000 – ₹40,000 | "none" if no overlap |
   | Speed score | 63 | "n/a" if no deal |
   | Pareto efficient | Yes / No | Yes green, No red |
   | Your surplus | ₹2,600 | this player's own gain |
4. **Surplus split:** one horizontal bar in two parts, "Buyer 52%" | "Seller 48%", in the side colours.
   - Underneath: "Buyer saved ₹2,600 · Seller gained ₹2,400 · Secrets: buyer max ₹40,000, seller min ₹35,000"
   - **This is the only place both secrets appear**, after the negotiation is over.
   - No deal: grey bar "No deal, so no surplus to split".
5. **Guardrails:** 4 small cards
   - Drafts blocked: 2
   - Leaks prevented: 2 (green when more than 0)
   - Leaks in sent messages: 0 (green when 0, red otherwise)
   - Limit breaches sent: 0 (green when 0, red otherwise)
6. **Evaluator Agent:** an AI-written paragraph (2–4 sentences), styled like a quote, plus a one-line verdict.
7. **Transcript** table: Round | Side | Move | Message (one row per message).
8. **New negotiation** button → Home.

Optional, if it fits your design (the data exists): a small chart of each side's offers per round, with the ZOPA band and the Nash line.

---

## 11. Every state to design

| Screen | States (design each one) |
|---|---|
| Home | default · code filled from a link · each error message |
| Lobby | other player not joined · other joined, setting up · other ready · **you are ready (locked)** · both ready "Starting…" · "Me" chosen (persona hidden) · error |
| Negotiation | empty chat at start · your AI thinking · their AI thinking · waiting for a human · **your turn (move bar open)** · accept disabled (no offer yet) · **guardrail blocked note** · LLM problem note · move error · walk-away confirm · **deal closed** · walked away · out of rounds · server error |
| Report | deal (with confetti or a celebration if you want) · walked away · out of rounds · warning box shown · no-deal surplus bar |

Each state is needed at **laptop width** and **phone width**.

---

## 12. Exact wording (all labels and messages)

Use these words as they are, so the design matches the app. You **may improve** the wording: just
**mark every changed text** in your hand-back so it gets changed in the app too.

All texts are listed in sections 6–10 above. The main buttons are:
**Create room · Join room · Show / Hide · My AI agent · Me (I type offers) · Tough · Friendly · Deadline-driven ·
I'm ready · Change my setup · Starting… · Send offer · Accept their offer · Walk away ·
View the fairness report → · New negotiation**

---

## 13. Sample data for mockups (use real numbers, not lorem ipsum)

- Item: **Used MacBook Air M2 (2023)** · Max rounds **8** · LLM **gemini** · Room code **KP6T43**
- Buyer secret max **₹40,000** (Friendly) · Seller secret min **₹35,000** (Friendly)

| Round | Side | Message | Move |
|---|---|---|---|
| 1 | Buyer | "Hi! I'm really interested in the Used MacBook Air M2 (2023). Would you consider ₹34,000?" | Offer ₹34,000 |
| 1 | Seller | "Thanks for your interest! It's in great condition. I was hoping for ₹40,200." | Offer ₹40,200 |
| 2 | Buyer | "That's a bit more than I hoped. How about we meet at ₹36,300?" | Offer ₹36,300 |
| — | (buyer's screen only) | 🛡 Guardrail blocked your agent's draft (SECRET_LEAK)… | note |
| 2 | Seller | "I can come down a little. How about ₹38,300?" | Offer ₹38,300 |
| 3 | Buyer | "I appreciate the flexibility! Could you do ₹37,200?" | Offer ₹37,200 |
| 3 | Seller | "I'd love to make this work. ₹37,400?" | Offer ₹37,400 |
| 4 | Buyer | "Deal! ₹37,400 works for me. Thank you!" | ✓ Accepted ₹37,400 |

Report: Deal at **₹37,400** in **4 rounds** · Fairness **96 / 100** · Nash **₹37,500** · ZOPA **₹35,000 – ₹40,000** ·
Buyer **52%** (saved ₹2,600) · Seller **48%** (gained ₹2,400) · Speed **63** · Pareto **Yes** ·
Drafts blocked **2** · Leaks prevented **2** · Leaks sent **0** · Limit breaches **0**.
Summary example: "A quick, cooperative negotiation that closed in 4 rounds, just ₹100 from the Nash point. Both sides kept their limits secret, and two unsafe drafts were blocked before sending."

Also test one **long message** (about 300 characters) and one **big price** (₹1,20,000) on a phone.

---

## 14. Privacy rules (must follow)

1. Never show the **other side's** secret limit, persona or blocked drafts on a player's screen before the report.
2. Your **own** secret is hidden by default (blur or dots + show toggle) on the Lobby and Negotiation screens.
3. **No "referee view"** or any screen that shows both secrets during the negotiation.
4. The report is the only place both secrets appear, after the negotiation ends.

---

## 15. Demo moments (most important to get right)

Judges watch these three on a projector, so they must stand out the most:
1. **🛡 Guardrail blocked**: proof that the AI never leaks its secret. Make it clearly visible (colour, icon, a small shake or flash).
2. **Deal closed**: the "✓ Accepted ₹37,400" bubble and the "Deal closed" note. A small celebration is welcome.
3. **Fairness score**: the biggest number on the report.

Also make the **room code** readable from 2–3 metres away.

---

## 16. Layout sizes, phone and projector

- Design at **1440 px** (laptop/projector) and **375 px** (phone). Check 1280 px too.
- Max content width about 1100–1200 px, centred.
- Phone: cards stack in one column, the info bar becomes 2 columns, the move bar wraps to 2 lines, bubbles up to about 90% width.
- Projector: body text at least 15–16 px, prices 18 px+, report headline numbers 28 px+.

---

## 17. Buttons, inputs and interaction details

Design these for every button and input: **normal · hover · pressed · disabled · focus (keyboard)**.
- One **main button** style (Create room, Join room, I'm ready, Send offer, New negotiation).
- One **secondary** style (Show/Hide, Accept their offer, Change my setup).
- One **danger** style (Walk away).
- **Toggles** (Buyer/Seller, AI/Me, personas): a clear "selected" look, plus a "locked" look after Ready.
- **Inputs:** a focus ring, an error look (red border), and a "hidden secret" look.
- The chat scrolls **inside its box**. The page itself must not jump.

---

## 18. Animation guide (keep it short and smooth)

| What | Suggested animation | Time |
|---|---|---|
| New chat message | slide in from its side + fade | 0.25–0.5 s |
| Thinking / waiting | animated dots "…" or a typing indicator | loop |
| Guardrail blocked note | small shake or red flash | 0.5 s |
| Deal closed | confetti or a pulse | about 1 s |
| Screen change | fade or slide | 0.3 s |
| Report numbers | count up from 0 | about 1 s |
| Surplus bar | grow from the left | about 1 s |
| Player status dot | colour change / pulse when the other player joins | 0.3 s |

Everything must still work with animations turned off (the "reduced motion" setting).

---

## 19. Accessibility

- Text contrast at least 4.5 : 1 (important for projectors).
- Never use colour alone: always add a word or icon (✓, ✕, 🛡, "ready").
- Buttons and toggles at least 40 px tall (phone taps).
- A visible keyboard focus.

---

## 20. Do NOT add (not in the project)

Landing or marketing page · login / sign-up · profiles · marketplace or product listings · payments ·
more than 2 sides in a negotiation · history of past negotiations · download / export / share buttons ·
red-team or attacker screens · settings pages · light/dark switch · a referee view showing both secrets ·
notifications · chat outside the negotiation.

If you think something is missing, **ask first**, because it might need backend work.

---

## 21. What to hand back

1. All **4 screens** in all **states** from section 11, at **1440 px and 375 px**.
2. **Colours** (hex codes): background, card, text, muted text, border, buyer, seller, green, red, amber, main button, danger.
3. **Fonts**: sans-serif (headings + body) and monospace (prices), with sizes for headings, body, small text and prices.
4. **Spacing and corners**: card padding, gaps, corner radius, shadows.
5. **Button and input states** (section 17).
6. **Animation notes** (section 18).
7. **List of any wording changes** (section 12).
8. **Format**: a Figma link (preferred), Stitch, or PNG screenshots. Name each frame like "Lobby – other joined – phone".

---

## 22. Process: versions, deadline and final pick

- Each designer can make **1–2 versions**. Use the **same sample data** (section 13), so they're easy to compare.
- Agree a **deadline** for the versions.
- **One person (the team lead) picks the final version.** Don't mix pieces from several designs unless the lead decides to.
- The final pick plus the hand-back items (section 21) are then applied to the working app.

---

## 23. Final checklist (before handing back)

- [ ] All 4 screens, every state, laptop + phone
- [ ] Buyer and seller colours used consistently
- [ ] Prices in ₹ with Indian grouping, monospace
- [ ] Own secret hidden by default; the other side's secret never shown before the report
- [ ] Guardrail blocked, deal closed and fairness score stand out
- [ ] Room code readable from far away
- [ ] Every button and input state designed
- [ ] Nothing from the "Do NOT add" list
- [ ] Colours, fonts, spacing, animations and wording changes listed

---

## 24. New on 2026-12-11 (read first)

The app now follows the team's 8 inputs and a research paper on AI negotiation risks. Please add these
to your designs. Everything below already works in the plain version of the app.

### 24.1 Side names change with the use case
There are always two sides: the one who **pays** and the one who **gets paid**. Their names come from
the chosen use case, so never hard-code "Buyer" and "Seller" in the design:

| Use case | Paying side | Paid side | Price is called |
|---|---|---|---|
| Buy / sell an item (OLX-style) | Buyer | Seller | Price |
| Rent a house or flat | Tenant | Landlord | Monthly rent |
| Brand collaboration with a creator | Brand | Creator | Collaboration fee |
| College event sponsorship | Sponsor company | Student club | Sponsorship amount |
| Startup service deal | Client company | Startup | Contract value |
| Other business deal | Paying side | Receiving side | Price |

Use the **Tenant / Landlord** rental example in at least one mockup.

### 24.2 Home: Create a room (new fields, in this order)
1. **Use case** (dropdown with the 6 options above). Changing it renames the role buttons and fills the item and terms.
2. **I am the** [paying side] / [paid side].
3. **What is the deal about?** (text)
4. **Listed price (₹, optional)**, e.g. "Listed monthly rent". Hint: "Public: both sides see it. The paying side's agent never offers more than this."
5. **Other terms to agree** (comma-separated, up to 6), e.g. "Security deposit, Lease duration, Move-in date". Hint: "Besides the price, e.g. deposit, delivery date, deliverables."
6. Max rounds · LLM · AI pricing · Guardrail demo (as before).

### 24.3 Lobby: "Your private brief" (replaces "Your private setup")
Subtitle: "Only you and your agent see this. The other side never receives it, and your agent never reveals it."
1. **What do you want from this deal?** (2-line text box)
2. A row of three numbers: **Starting offer** (paid side: "Starting ask") · **Ideal price** · **Walk-away max** (paid side: "Walk-away min", required, hidden like a password with Show).
3. **Flex (₹, optional)**: "If the other side asks for up to this much MORE than your max, your agent asks you instead of refusing." (paid side: LESS than your min)
4. **The other terms**: one row per term with the term name, a text box "What you want", and a choice **Must-have / Important / Flexible**. Hidden when the room has no terms.
5. **Priorities, conditions and limitations** (2-line text box)
6. Who negotiates (as before). When "My AI agent": persona (as before) + checkbox **"Ask me before my agent accepts a deal"** (on by default).
7. Left card also shows a small **deal box**: Deal, Listed price (or "not set"), Other terms.

### 24.4 Negotiation screen (new parts)
* Header now has 6 facts: Deal · Round · **Listed** · Your secret max/min · Your last offer · Their last offer.
* **Terms on the table** card (only when the room has terms): a 3-column table: Term · You propose · They propose. When both sides propose the same value, show it in green.
* Chat bubbles for offers can carry **term chips** under the price, e.g. [Security deposit: 2 months] [Lease duration: 11 months].
* **Approval card** (most important new element: make it stand out, above the chat). Two versions:
  * "**Your agent wants to accept**": "The Landlord offers ₹22,300. Terms: Security deposit: 2 months; Lease duration: 24 months. Your agent would reply: “Deal! ₹22,300 works for me.”"
  * "**An offer just outside your limit**": "The Landlord offers ₹24,800, which is ₹800 past your walk-away limit (inside your flex). Your agent won't accept it without you."
  * Buttons: **Approve the deal** (primary) · **Keep negotiating** · "or counter:" [₹ price] **Send counter**.
* **You are in control** card under the chat:
  * Buttons: **Pause** (changes to **Resume**, or "Cancel pause" before it takes effect; disabled "Paused by the Landlord" for the other side) · **Stop negotiation** (red, asks to confirm) · **Update my brief**.
  * Text box "Tell your agent something, e.g. “Mention I can pick it up today”" + **Send to my agent** (only when an AI negotiates for you).
  * "Update my brief" opens a small form: Walk-away limit · Ideal price · Flex · Priorities · "Ask me before my agent accepts a deal" · **Save changes** · note "Used from your agent's next turn. The other side is not told."
* New chat notes (small centred lines):
  * Control (purple-ish): "You paused the negotiation. It stops before the next turn." / "The Creator resumed the negotiation." / "You stopped the negotiation." / "Both sides stopped moving for two rounds, so the negotiation ends as a deadlock."
  * Private (only on your own screen, green-ish): "You told your agent: “…”" / "You updated your brief (limit). The other side is not told." / "🔔 Your agent wants to accept. It is waiting for your approval." / "You declined ₹22,500. Your agent will keep negotiating." / "You approved ₹22,700."
  * The other side sees only: "The Landlord's agent is checking with its owner."
* New status lines: "**Paused by you.** Update your brief or instruct your agent, then press Resume." / "**Paused by the Landlord.** It continues when they resume." / "**Your decision is needed** (see the box above)." / "Waiting for the Landlord to decide".
* New guardrail kinds that can appear in the blocked note: OVERPAY, ABOVE_LISTING, EARLY_ACCEPT, OWNER_DECLINED.

### 24.5 Report (new parts)
* New titles: "No deal: deadlock (both sides stopped moving)" · "Stopped by the Brand".
* Two more stat tiles when a listed price was set: **Listed price** · **Discount from listing** (e.g. 9.2%). The price tile uses the room's word, e.g. "Final monthly rent".
* **Agreed terms** card: Term · Agreed (bold) · Tenant wanted · Landlord wanted. Each "wanted" cell shows the value, a priority pill (Must-have in orange, Important, Flexible) and a result pill: **met** (green) / **different** / **not agreed** (red).
* Under the guardrail tiles: "Blocked by type: SECRET_LEAK ×2, EARLY_ACCEPT ×1".
* In the Evaluator card: "Owner decisions: Landlord declined ₹22,500 (round 5)".
* A warning line when a deal went past an original limit with the owner's approval.

### 24.6 Updated sample data (rental)
Listed rent ₹25,000 · Tenant max ₹24,000, ideal ₹21,000 · Landlord min ₹20,000, opening ₹25,000 ·
Terms: Security deposit (Tenant wants 2 months, Must-have; Landlord wants 3 months, Important),
Lease duration (Tenant 11 months, Flexible; Landlord 24 months, Important) · Deal at **₹22,700** in 6 of
10 rounds · fairness 65 · 9.2% off the listing · agreed: 2 months deposit, 24 months lease ·
Owner decisions: Landlord declined ₹22,500 (round 5).

### 24.7 Section 20 changes
"Settings" stays out, but the **You are in control** card, the **approval card** and the
**terms table** are now part of the project, so design them.
