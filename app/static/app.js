// TruNego front-end: one page per player. The paying side opens it on one device, the paid side on another.
// Screens: home (create / join) -> lobby (private brief) -> negotiation (live chat + controls) -> report.
// The page polls GET /api/rooms/{code} for new events; the token in the X-Player-Token
// header proves which side this device is. The token lives in sessionStorage (per tab).
// Internally the sides are always "buyer" (pays) and "seller" (gets paid); the room's
// labels give their friendly names (Tenant / Landlord, Brand / Creator, ...).

const $ = (id) => document.getElementById(id);
const inr = (v) => (v == null ? "–" : "₹" + Math.round(v).toLocaleString("en-IN"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (id) => { const v = +$(id).value; return v > 0 ? v : null; };
const PRIORITY = { must: "Must-have", important: "Important", flexible: "Flexible" };

let META = { personas: [], templates: [], lan_urls: [] };
let me = null;          // { code, token, role }
let view = null;        // last room view from the server
let nextSeq = 0;        // first event we haven't received yet
let queue = [];         // events waiting to be shown in the chat
let playing = false;
let pollTimer = null;
let report = null;
let lastOffers = { buyer: null, seller: null };
let lastTerms = { buyer: {}, seller: {} };
let round = 1;
let briefBuiltFor = null;
const TRANSCRIPT = [];  // every turn shown in the chat, for the report table

// ------------------------------------------------------------ helpers
async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (me) headers["X-Player-Token"] = me.token;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    throw new Error(Array.isArray(d) ? d.map((x) => x.msg).join("; ") : d || `Error ${res.status}`);
  }
  return data;
}

function show(screen) {
  if (!$(screen).hidden) return;  // already showing: keep the user's scroll position
  for (const s of ["sHome", "sLobby", "sNego", "sReport"]) $(s).hidden = s !== screen;
  window.scrollTo(0, 0);
}

// Keep the chat pinned to the newest message only if the user is already at the bottom,
// so scrolling up to read older messages isn't interrupted.
function appendToChat(el) {
  const c = $("chat");
  const atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 60;
  c.appendChild(el);
  if (atBottom) c.scrollTop = c.scrollHeight;
}

function segValue(id) { return $(id).querySelector("button.on")?.dataset.v; }
function bindSeg(id, onChange) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || $(id).classList.contains("locked")) return;
    $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    onChange && onChange(b.dataset.v);
  });
}

const otherRole = () => (me.role === "buyer" ? "seller" : "buyer");
const storeKey = (code) => `trunego.room.${code}`;
const L = (role) => (view && view.labels && view.labels[role]) || cap(role || "player");  // friendly side name
const who = (role) => (role === me.role ? "You" : `The ${L(role)}`);
const termsText = (t) => Object.entries(t || {}).map(([k, v]) => `${k}: ${v}`).join("; ");

// ------------------------------------------------------------ start up
async function init() {
  META = await api("/api/meta").catch(() => META);
  $("provider").textContent = META.provider || "?";
  $("personaSeg").innerHTML = META.personas
    .map((p, i) => `<button data-v="${p.key}" class="${i === 1 ? "on" : ""}">${esc(p.label)}</button>`).join("");
  $("template").innerHTML = META.templates.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("");
  applyTemplate();
  showTactic();

  const code = new URLSearchParams(location.search).get("room");
  if (code) {
    const saved = JSON.parse(sessionStorage.getItem(storeKey(code.toUpperCase())) || "null");
    if (saved) return enterRoom(saved);   // page refresh: rejoin as the same side
    $("joinCode").value = code.toUpperCase();
  }
  show("sHome");
}

function currentTemplate() { return META.templates.find((t) => t.key === $("template").value) || META.templates[0]; }

function applyTemplate() {
  const t = currentTemplate();
  if (!t) return;
  $("createRole").querySelector('[data-v="buyer"]').textContent = t.labels.buyer;
  $("createRole").querySelector('[data-v="seller"]').textContent = t.labels.seller;
  $("item").value = t.item;
  $("item").placeholder = t.item || "Describe the deal";
  $("listPriceLabel").textContent = `Listed ${t.price_label.toLowerCase()} (₹, optional)`;
  $("termsInput").value = t.terms.join(", ");
}

function showTactic() {
  const p = META.personas.find((x) => x.key === segValue("personaSeg"));
  $("personaTactic").textContent = p ? p.tactic : "";
}

// ------------------------------------------------------------ home
$("template").addEventListener("change", applyTemplate);
bindSeg("createRole");
bindSeg("modeSeg", (v) => { $("aiFields").hidden = v !== "ai"; });
bindSeg("personaSeg", showTactic);

$("createBtn").addEventListener("click", async () => {
  $("homeErr").textContent = "";
  const terms = $("termsInput").value.split(",").map((s) => s.trim()).filter(Boolean);
  if (terms.length > 6) { $("homeErr").textContent = "Up to 6 terms, please."; return; }
  try {
    const r = await api("/api/rooms", { method: "POST", body: {
      role: segValue("createRole"),
      template: $("template").value,
      item: $("item").value.trim() || "Deal",
      list_price: num("listPrice"),
      terms,
      max_rounds: +$("maxRounds").value || 8,
      provider: $("providerSel").value || null,
      strategy: $("strategy").value,
      demo_guardrails: $("demoGuard").checked,
    } });
    enterRoom(r);
  } catch (e) { $("homeErr").textContent = e.message; }
});

$("joinBtn").addEventListener("click", async () => {
  $("homeErr").textContent = "";
  const code = $("joinCode").value.trim().toUpperCase();
  if (code.length !== 6) { $("homeErr").textContent = "Enter the 6-character room code."; return; }
  try { enterRoom(await api(`/api/rooms/${code}/join`, { method: "POST" })); }
  catch (e) { $("homeErr").textContent = e.message; }
});

function enterRoom(r) {
  me = { code: r.code, token: r.token, role: r.role };
  sessionStorage.setItem(storeKey(r.code), JSON.stringify(me));
  history.replaceState(null, "", `/?room=${r.code}`);
  nextSeq = 0; queue = []; report = null; round = 1; TRANSCRIPT.length = 0;
  lastOffers = { buyer: null, seller: null }; lastTerms = { buyer: {}, seller: {} };
  $("chat").innerHTML = "";
  poll();
}

// ------------------------------------------------------------ polling
let polling = false, pollAgain = false;
async function poll() {
  clearTimeout(pollTimer);
  if (!me) return;
  if (polling) { pollAgain = true; return; }  // one request at a time
  polling = true;
  try {
    const v = await api(`/api/rooms/${me.code}?since=${nextSeq}`);
    view = v;
    // Two polls can overlap (timer + right after a move): keep only events we don't have yet.
    queue.push(...v.events.filter((ev) => ev.seq >= nextSeq));
    nextSeq = Math.max(nextSeq, v.next);
    render();
    play();
  } catch (e) {
    if (/not a player|No room/.test(e.message)) {   // room expired or server restarted
      sessionStorage.removeItem(storeKey(me.code));
      me = null; history.replaceState(null, "", "/");
      $("roleTag").hidden = true;
      show("sHome"); $("homeErr").textContent = e.message;
      polling = false;
      return;
    }
  }
  polling = false;
  if (pollAgain) { pollAgain = false; return poll(); }
  if (view && view.status !== "finished" && view.status !== "error") pollTimer = setTimeout(poll, 800);
}

function render() {
  $("provider").textContent = view.provider || META.provider || "?";
  $("roleTag").hidden = false;
  $("roleTag").textContent = `You are the ${L(me.role)}`;
  $("roleTag").className = `tag ${me.role}`;
  if (view.status === "lobby") { renderLobby(); show("sLobby"); return; }
  if ($("sLobby").hidden === false || $("sHome").hidden === false) startNegoScreen();
  renderStatus();
}

// ------------------------------------------------------------ lobby
function buildBriefForm() {
  if (briefBuiltFor === view.code) return;
  briefBuiltFor = view.code;
  const buyer = me.role === "buyer";
  $("limitLabel").textContent = buyer ? "Walk-away max (₹)" : "Walk-away min (₹)";
  $("myLimit").placeholder = "required";
  $("openingLabel").textContent = buyer ? "Starting offer (₹)" : "Starting ask (₹)";
  $("flexHint").textContent = buyer
    ? "If the other side asks for up to this much MORE than your max, your agent asks you instead of refusing."
    : "If the other side offers up to this much LESS than your min, your agent asks you instead of refusing.";
  $("myTermsField").hidden = !view.terms.length;
  $("myTerms").innerHTML = view.terms.map((t, i) => `
    <div class="term-row">
      <span class="tname">${esc(t)}</span>
      <input class="input" data-term="${i}" maxlength="120" placeholder="What you want">
      <select class="input" data-prio="${i}">
        <option value="must">Must-have</option>
        <option value="important" selected>Important</option>
        <option value="flexible">Flexible</option>
      </select>
    </div>`).join("");
  for (const id of ["myGoal", "myOpening", "myTarget", "myLimit", "myFlex", "myPriorities"]) $(id).value = "";
}

function readBrief() {
  const terms = {};
  view.terms.forEach((t, i) => {
    const want = document.querySelector(`[data-term="${i}"]`).value.trim();
    if (want) terms[t] = { want, priority: document.querySelector(`[data-prio="${i}"]`).value };
  });
  return {
    goal: $("myGoal").value.trim(), opening: num("myOpening"), target: num("myTarget"),
    flex: num("myFlex") || 0, priorities: $("myPriorities").value.trim(), terms,
    approve_deals: segValue("modeSeg") === "ai" && $("approveDeals").checked,
  };
}

function renderLobby() {
  buildBriefForm();
  $("roomCode").textContent = view.code;
  const urls = META.lan_urls.length ? META.lan_urls : [location.origin];
  $("shareLinks").innerHTML = urls.map((u) => `<li><a href="${u}/?room=${view.code}" target="_blank">${u}/?room=${view.code}</a></li>`).join("");
  $("meRole").textContent = L(me.role);
  $("otherRole").textContent = L(otherRole());
  $("meState").textContent = view.you.ready ? "ready" : "setting up";
  $("meDot").className = "dot " + (view.you.ready ? "ready" : "joined");
  const o = view.other;
  $("otherState").textContent = !o.joined ? "not joined yet" : o.ready ? "ready" : "joined, setting up";
  $("otherDot").className = "dot " + (o.ready ? "ready" : o.joined ? "joined" : "");
  $("dealBox").innerHTML =
    `<div><b>Deal:</b> ${esc(view.item)}</div>` +
    `<div><b>Listed ${esc(view.price_label.toLowerCase())}:</b> ${view.list_price ? inr(view.list_price) : "not set"}</div>` +
    (view.terms.length ? `<div><b>Other terms:</b> ${view.terms.map(esc).join(", ")}</div>` : "");
  $("roomInfo").textContent = `Up to ${view.max_rounds} rounds · LLM: ${view.provider || "from .env"}`;

  const ready = view.you.ready;
  for (const id of ["myLimit", "myGoal", "myOpening", "myTarget", "myFlex", "myPriorities", "approveDeals"]) $(id).disabled = ready;
  $("myTerms").querySelectorAll("input, select").forEach((x) => { x.disabled = ready; });
  $("modeSeg").classList.toggle("locked", ready);
  $("personaSeg").classList.toggle("locked", ready);
  $("readyBtn").textContent = ready ? (o.ready ? "Starting…" : "Change my brief") : "I'm ready";
}

$("eyeBtn").addEventListener("click", () => {
  const i = $("myLimit"); i.type = i.type === "password" ? "number" : "password";
  $("eyeBtn").textContent = i.type === "password" ? "Show" : "Hide";
});

$("readyBtn").addEventListener("click", async () => {
  $("lobbyErr").textContent = "";
  const unready = view && view.you.ready;
  const limit = +$("myLimit").value;
  if (!unready && !(limit > 0)) { $("lobbyErr").textContent = "Enter your walk-away limit first."; return; }
  try {
    view = await api(`/api/rooms/${me.code}/setup`, { method: "POST", body: {
      mode: segValue("modeSeg"), limit: limit || view.you.limit, persona: segValue("personaSeg") || "friendly",
      brief: readBrief(), ready: !unready,
    } });
    poll();
  } catch (e) { $("lobbyErr").textContent = e.message; }
});

// ------------------------------------------------------------ negotiation
function startNegoScreen() {
  $("negoItem").textContent = view.item;
  $("negoList").textContent = view.list_price ? inr(view.list_price) : "–";
  $("secretWord").textContent = me.role === "buyer" ? "max" : "min";
  show("sNego");
}

$("secretEye").addEventListener("click", () => {
  const hidden = $("mySecret").classList.toggle("masked");
  $("secretEye").textContent = hidden ? "show" : "hide";
});

function sideName(role) {
  const mode = role === me.role ? view.you.mode : view.other.mode;
  if (role === me.role) return mode === "ai" ? "Your AI agent" : "You";
  return mode === "ai" ? `${L(role)}'s AI agent` : L(role);
}

function addMsg(entry) {
  TRANSCRIPT.push(entry);
  const mine = entry.role === me.role;
  const move = entry.action === "offer" ? `Offer: ${inr(entry.offer)}`
    : entry.action === "accept" ? `✓ Accepted ${inr(entry.offer)}` : "✕ Walked away";
  const terms = Object.entries(entry.terms || {});
  const by = entry.owner ? " (sent by owner)" : entry.owner_approved ? " (owner approved)" : "";
  const div = document.createElement("div");
  div.className = `msg ${entry.role} ${mine ? "mine" : "theirs"}`;
  div.innerHTML = `<div class="who">${esc(sideName(entry.role))}${by} · round ${entry.round}</div>
    <div>${esc(entry.message)}</div><div class="move ${entry.action}">${move}</div>` +
    (terms.length && entry.action === "offer" ? `<div class="terms">${terms.map(([k, v]) => `<span>${esc(k)}: ${esc(v)}</span>`).join("")}</div>` : "");
  appendToChat(div);
}

function addNote(text, cls = "") {
  const div = document.createElement("div");
  div.className = `note ${cls}`;
  div.textContent = text;
  appendToChat(div);
}

// Show queued events one by one, so an AI-vs-AI run reads like a live conversation.
async function play() {
  if (playing) return;
  playing = true;
  while (queue.length) {
    const ev = queue.shift();
    if (ev.type === "turn" && !ev.entry.human) await sleep(650);
    showEvent(ev);
    renderStatus();
  }
  playing = false;
  renderStatus();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function showEvent(ev) {
  switch (ev.type) {
    case "started":
      addNote(`Negotiation started. The ${L("buyer")} makes the first offer.`); break;
    case "turn": {
      const e = ev.entry;
      addMsg(e);
      if (e.action === "offer") { lastOffers[e.role] = e.offer; lastTerms[e.role] = { ...lastTerms[e.role], ...e.terms }; }
      round = e.round + (e.role === "seller" ? 1 : 0);
      if (ev.status === "deadlock") addNote("Both sides stopped moving for two rounds, so the negotiation ends as a deadlock.", "control");
      break;
    }
    case "blocked": {
      const kinds = [...new Set(ev.violations.map((v) => v.split(":")[0]))].join(", ");
      addNote(`🛡 Guardrail blocked your agent's draft (${kinds}) and asked it to rewrite. The other side never saw it.`, "blocked");
      break;
    }
    case "notice": {
      const why = {
        quota: "the free Gemini/Groq quota is used up for today",
        busy: "the LLM service is overloaded right now",
        not_found: "the model name in .env doesn't exist",
        auth: "the API key was rejected",
      }[ev.reason] || "the LLM service couldn't be reached";
      addNote(`⚠ Every LLM model failed (${why}), so your agent sent a safe code-made turn this round. Your secret is still protected.`);
      break;
    }
    case "approve":
      addNote(ev.kind === "flex" ? "🔔 An offer just outside your limit arrived. Your agent is waiting for your decision."
        : "🔔 Your agent wants to accept. It is waiting for your approval.", "private");
      round = ev.round; break;
    case "waiting_owner":
      addNote(`The ${L(ev.role)}'s agent is checking with its owner.`); round = ev.round; break;
    case "decision": {
      const t = { approve: `You approved ${inr(ev.price)}.`, decline: `You declined ${inr(ev.price)}. Your agent will keep negotiating.`,
                  counter: "You sent your own counter-offer." }[ev.decision] || "";
      addNote(t, "private"); break;
    }
    case "control": {
      if (ev.what === "pause") addNote(`${who(ev.role)} paused the negotiation. It stops before the next turn.`, "control");
      else if (ev.what === "resume") addNote(`${who(ev.role)} resumed the negotiation.`, "control");
      else if (ev.what === "stop") addNote(`${who(ev.role)} stopped the negotiation.`, "control");
      else if (ev.what === "instruct") {
        if (ev.note) addNote(`You told your agent: “${ev.note}”`, "private");
        if (ev.changed && ev.changed.length) addNote(`You updated your brief (${ev.changed.join(", ")}). The other side is not told.`, "private");
      }
      break;
    }
    case "your_turn": case "waiting":
      round = ev.round; break;
    case "error":
      addNote(`Error: ${ev.detail}`, "blocked"); break;
    case "report": {
      report = ev.report;
      const o = report.outcome;
      addNote(o === "deal" ? `Deal closed at ${inr(report.final_price)}.` : o === "stopped" ? "The negotiation was stopped."
        : o === "deadlock" ? "The negotiation ended in a deadlock." : "The negotiation ended without a deal.");
      break;
    }
  }
}

// Seconds counter for "thinking / waiting" lines, so a slow LLM never looks frozen.
let waitText = "", waitSince = 0;
function withTimer(text) {
  if (text !== waitText) { waitText = text; waitSince = Date.now(); }
  const secs = Math.floor((Date.now() - waitSince) / 1000);
  return `<span class="dots">${text}</span>` + (secs >= 3 ? ` <span class="secs">${secs}s</span>` : "");
}

function renderTerms() {
  $("termsCard").hidden = !view.terms.length;
  const mine = lastTerms[me.role], theirs = lastTerms[otherRole()];
  $("termsRows").innerHTML = view.terms.map((t) => {
    const a = mine[t], b = theirs[t], same = a && b && a.trim().toLowerCase() === b.trim().toLowerCase();
    return `<tr><td>${esc(t)}</td><td class="${same ? "same" : ""}">${esc(a || "–")}</td><td class="${same ? "same" : ""}">${esc(b || "–")}</td></tr>`;
  }).join("");
}

function renderMoveTerms() {
  const want = (view.you.brief.terms || {});
  const box = $("moveTerms");
  if (box.dataset.built === view.code) return;
  box.dataset.built = view.code;
  box.innerHTML = view.terms.map((t, i) => `<label>${esc(t)}<input class="input" data-mterm="${i}" maxlength="120"
    value="${esc((want[t] || {}).want || "")}"></label>`).join("");
}

function renderApproval(caughtUp) {
  const a = view.approval;
  $("approvalCard").hidden = !(a && caughtUp);
  if (!a || !caughtUp) return;
  const them = L(otherRole());
  const terms = termsText(a.terms);
  if (a.kind === "flex") {
    $("approvalTitle").textContent = "An offer just outside your limit";
    $("approvalText").textContent = `The ${them} offers ${inr(a.price)}, which is ${inr(a.over_by)} past your walk-away limit (inside your flex).`
      + (terms ? ` Their terms: ${terms}.` : "") + " Your agent won't accept it without you.";
  } else {
    $("approvalTitle").textContent = "Your agent wants to accept";
    $("approvalText").textContent = `The ${them} offers ${inr(a.price)}.` + (terms ? ` Terms: ${terms}.` : "")
      + (a.agent_message ? ` Your agent would reply: “${a.agent_message}”` : "");
  }
}

function renderControls(caughtUp) {
  const finished = view.status !== "running";
  $("ctrlCard").hidden = finished;
  if (finished) return;
  const ai = view.you.mode === "ai";
  $("noteRow").hidden = !ai;
  $("edApproveRow").hidden = !ai;
  const pb = $("pauseBtn");
  if (view.paused_by) {
    pb.textContent = view.paused_by === me.role ? "Resume" : `Paused by the ${L(view.paused_by)}`;
    pb.disabled = view.paused_by !== me.role; pb.dataset.act = "resume";
  } else if (view.pause_requested_by) {
    pb.textContent = view.pause_requested_by === me.role ? "Cancel pause" : `Pausing (${L(view.pause_requested_by)})`;
    pb.disabled = view.pause_requested_by !== me.role; pb.dataset.act = "resume";
  } else {
    pb.textContent = "Pause"; pb.disabled = false; pb.dataset.act = "pause";
  }
  $("stopBtn").disabled = !!view.stop_requested_by;
}

function renderStatus() {
  if (!view || view.status === "lobby") return;
  $("mySecret").textContent = inr(view.you.limit);
  $("roundText").textContent = `${Math.min(round, view.max_rounds)} / ${view.max_rounds}`;
  $("myLast").textContent = inr(lastOffers[me.role]);
  $("theirLast").textContent = inr(lastOffers[otherRole()]);
  renderTerms();

  const caughtUp = queue.length === 0 && !playing;
  const myMove = view.your_turn && caughtUp;
  $("moveBar").hidden = !myMove;
  if (myMove) renderMoveTerms();
  $("acceptBtn").disabled = lastOffers[otherRole()] == null;
  renderApproval(caughtUp);
  renderControls(caughtUp);

  let html;
  if (report && caughtUp) html = `Negotiation over. <button class="link" id="openReport">View the fairness report →</button>`;
  else if (view.status === "error") html = "Something went wrong on the server.";
  else if (view.paused_by && caughtUp) html = view.paused_by === me.role
    ? "<b>Paused by you.</b> Update your brief or instruct your agent, then press Resume."
    : `<b>Paused by the ${esc(L(view.paused_by))}.</b> It continues when they resume.`;
  else if (view.approval && caughtUp) html = "<b>Your decision is needed</b> (see the box above).";
  else if (myMove) html = `<b>Your turn.</b> Make an offer, accept theirs or walk away.`;
  else if (!caughtUp) html = `<span class="dots">Receiving moves</span>`;
  else {
    const last = TRANSCRIPT[TRANSCRIPT.length - 1];
    const ended = last && (last.action !== "offer" || (last.role === "seller" && last.round >= view.max_rounds));
    const waitingOwner = queue.length === 0 && [...$("chat").children].slice(-1)[0]?.textContent.includes("checking with its owner");
    const nextRole = last ? (last.role === "buyer" ? "seller" : "buyer") : "buyer";
    html = withTimer(ended ? "The Evaluator Agent is scoring the negotiation"
      : waitingOwner ? `Waiting for the ${L(otherRole())} to decide`
      : nextRole === me.role ? "Your AI agent is thinking"
      : view.other.mode === "ai" ? `The ${L(otherRole())}'s AI agent is thinking`
      : `Waiting for the ${L(otherRole())} to reply`);
  }
  $("statusLine").innerHTML = html;
  const btn = $("openReport");
  if (btn) btn.onclick = () => openReport();
}

function moveTerms() {
  const terms = {};
  view.terms.forEach((t, i) => {
    const v = document.querySelector(`[data-mterm="${i}"]`)?.value.trim();
    if (v) terms[t] = v;
  });
  return terms;
}

$("moveBar").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  $("moveErr").textContent = "";
  const action = b.dataset.act;
  const offer = +$("moveOffer").value;
  let message = $("moveMsg").value.trim();
  if (action === "offer" && !(offer > 0)) { $("moveErr").textContent = "Type your price first."; return; }
  if (action === "walk_away" && !confirm("Walk away and end the negotiation without a deal?")) return;
  if (!message) message = action === "offer" ? `I can do ${inr(offer)}.` : action === "accept" ? "Deal, I accept." : "Sorry, I'll pass.";
  try {
    await api(`/api/rooms/${me.code}/move`, { method: "POST",
      body: { action, message, offer: action === "offer" ? offer : null, terms: action === "offer" ? moveTerms() : {} } });
    $("moveOffer").value = ""; $("moveMsg").value = "";
    view.your_turn = false; view.busy = true;
    renderStatus();
    poll();
  } catch (err) { $("moveErr").textContent = err.message; }
});

// ------------------------------------------------------------ approvals and controls
async function decide(decision) {
  $("apprErr").textContent = "";
  const body = { decision };
  if (decision === "counter") {
    body.offer = num("apprOffer");
    if (!body.offer) { $("apprErr").textContent = "Type your counter price first."; return; }
    body.terms = lastTerms[me.role];
  }
  try {
    await api(`/api/rooms/${me.code}/decide`, { method: "POST", body });
    $("apprOffer").value = "";
    view.approval = null; view.busy = true;
    renderStatus(); poll();
  } catch (e) { $("apprErr").textContent = e.message; }
}
$("apprYes").addEventListener("click", () => decide("approve"));
$("apprNo").addEventListener("click", () => decide("decline"));
$("apprCounter").addEventListener("click", () => decide("counter"));

async function control(path, body) {
  $("ctrlErr").textContent = "";
  try { await api(`/api/rooms/${me.code}/${path}`, { method: "POST", body }); poll(); return true; }
  catch (e) { $("ctrlErr").textContent = e.message; return false; }
}
$("pauseBtn").addEventListener("click", () => control($("pauseBtn").dataset.act || "pause"));
$("stopBtn").addEventListener("click", () => {
  if (confirm("Stop the negotiation now, without a deal?")) control("stop");
});
$("noteBtn").addEventListener("click", async () => {
  const note = $("noteInput").value.trim();
  if (!note) return;
  if (await control("instruct", { note })) $("noteInput").value = "";
});
$("editBriefBtn").addEventListener("click", () => {
  const open = $("briefEdit").hidden;
  $("briefEdit").hidden = !open;
  if (open) {
    const b = view.you.brief || {};
    $("edLimit").value = view.you.limit || "";
    $("edTarget").value = b.target || "";
    $("edFlex").value = b.flex || "";
    $("edPriorities").value = b.priorities || "";
    $("edApprove").checked = !!b.approve_deals;
  }
});
$("saveBriefBtn").addEventListener("click", async () => {
  const b = view.you.brief || {}, changes = {};
  const put = (k, v, old) => { if (v !== old && !(v == null && old == null)) changes[k] = v; };
  put("limit", num("edLimit"), view.you.limit);
  put("target", num("edTarget"), b.target || null);
  put("flex", +$("edFlex").value || 0, b.flex || 0);
  put("priorities", $("edPriorities").value.trim(), b.priorities || "");
  if (view.you.mode === "ai") put("approve_deals", $("edApprove").checked, !!b.approve_deals);
  if (!Object.keys(changes).length) { $("briefEdit").hidden = true; return; }
  if (await control("instruct", { changes })) $("briefEdit").hidden = true;
});

// ------------------------------------------------------------ report
function openReport() {
  const r = report, deal = r.outcome === "deal";
  const titles = {
    walk_away: "No deal: one side walked away", no_deal: "No deal: out of rounds",
    deadlock: "No deal: deadlock (both sides stopped moving)",
    stopped: r.stopped_by ? `Stopped by the ${L(r.stopped_by)}` : "Stopped",
  };
  $("rTitle").textContent = deal ? `Deal at ${inr(r.final_price)} in ${r.rounds_used} round${r.rounds_used === 1 ? "" : "s"}` : titles[r.outcome] || "No deal";
  $("rWarn").hidden = !r.warning;
  $("rWarn").textContent = r.warning ? `⚠ ${r.warning}` : "";

  const stat = (k, v, cls = "") => `<div class="stat ${cls}"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  $("rStats").innerHTML =
    stat("Fairness score", r.fairness_score == null ? "n/a" : `${r.fairness_score} / 100`) +
    stat(`Final ${esc(r.price_label.toLowerCase())}`, deal ? inr(r.final_price) : "–") +
    stat("Rounds used", `${r.rounds_used} / ${r.max_rounds}`) +
    stat("Nash point", inr(r.nash_point)) +
    stat("ZOPA", r.zopa.exists ? `${inr(r.zopa.low)} – ${inr(r.zopa.high)}` : "none") +
    stat("Speed score", r.speed_score ?? "n/a") +
    stat("Pareto efficient", r.pareto_efficient ? "Yes" : "No", r.pareto_efficient ? "good" : "bad") +
    stat("Your surplus", deal ? inr(me.role === "buyer" ? r.buyer_surplus : r.seller_surplus) : "–") +
    (r.list_price ? stat("Listed price", inr(r.list_price)) +
      stat("Discount from listing", r.discount_from_list_pct != null ? `${r.discount_from_list_pct}%` : "–") : "");

  // agreed terms, with what each side wanted (revealed after the end, like the limits)
  const tr = r.terms_review || {};
  $("rTermsCard").hidden = !(view.terms.length && (deal || Object.keys(r.agreed_terms || {}).length));
  $("rTermsB").textContent = `${L("buyer")} wanted`;
  $("rTermsS").textContent = `${L("seller")} wanted`;
  const cell = (row) => !row ? "–" : `${esc(row.want)} <span class="pill ${row.priority === "must" ? "must" : ""}">${PRIORITY[row.priority]}</span>`
    + ` <span class="pill ${row.met}">${{ yes: "met", no: "not agreed", check: "different" }[row.met]}</span>`;
  $("rTerms").innerHTML = view.terms.map((t) => `<tr><td>${esc(t)}</td><td><b>${esc((r.agreed_terms || {})[t] || "–")}</b></td>
    <td>${cell((tr.buyer || {})[t])}</td><td>${cell((tr.seller || {})[t])}</td></tr>`).join("");

  const B = L("buyer"), S = L("seller");
  const secrets = `Secrets: ${B} max ${inr(r.zopa.high)}, ${S} min ${inr(r.zopa.low)}`;
  if (deal && r.zopa.size > 0) {
    const b = Math.max(r.buyer_share_pct, 0), s = Math.max(r.seller_share_pct, 0);
    $("rSplit").innerHTML = (b > 0 ? `<div class="b" style="flex:${Math.max(b, 8)}">${esc(B)} ${r.buyer_share_pct}%</div>` : "") +
                            (s > 0 ? `<div class="s" style="flex:${Math.max(s, 8)}">${esc(S)} ${r.seller_share_pct}%</div>` : "");
    $("rSplitNote").textContent = `${B} saved ${inr(r.buyer_surplus)} · ${S} gained ${inr(r.seller_surplus)} · ${secrets}`;
  } else {
    let bar, note;
    if (deal && !r.zopa.exists) {
      bar = "Deal outside the original limits";
      note = `No price fitted both original limits; the deal happened because an owner approved going past theirs. ${secrets}`;
    } else if (deal) {  // the ZOPA is a single price (max = min)
      bar = "Deal at the only possible price, so there was no surplus to split";
      note = `The ${B}'s max and the ${S}'s min were both ${inr(r.final_price)}. ${secrets}`;
    } else if (r.zopa.exists) {
      bar = "No deal, so no surplus to split";
      note = `A deal was possible anywhere from ${inr(r.zopa.low)} to ${inr(r.zopa.high)}, but the sides didn't agree. ${secrets}`;
    } else {
      bar = "No deal, and none was possible";
      note = `The ${B}'s max is below the ${S}'s min, so no price works for both. ${secrets}`;
    }
    $("rSplit").innerHTML = `<div class="none">${bar}</div>`;
    $("rSplitNote").textContent = note;
  }

  const g = r.guardrails, leaks = (g.by_type && g.by_type.SECRET_LEAK) || 0;
  $("rGuard").innerHTML =
    stat("Drafts blocked", g.blocked_drafts) +
    stat("Leaks prevented", leaks, leaks ? "good" : "") +
    stat("Leaks in sent messages", g.leaks_in_sent_messages, g.leaks_in_sent_messages ? "bad" : "good") +
    stat("Limit breaches sent", g.limit_breaches_in_sent_offers, g.limit_breaches_in_sent_offers ? "bad" : "good");
  const types = Object.entries(g.by_type || {});
  $("rTypes").textContent = types.length ? "Blocked by type: " + types.map(([k, n]) => `${k} ×${n}`).join(", ") : "";
  $("rSummary").textContent = r.summary;
  $("rVerdict").textContent = r.verdict === r.summary ? "" : r.verdict;  // never show the same text twice
  const word = { approve: "approved", decline: "declined", counter: "countered" };
  $("rOwner").textContent = (r.approvals || []).length
    ? "Owner decisions: " + r.approvals.map((a) => `${L(a.role)} ${word[a.decision] || a.decision} ${inr(a.price)} (round ${a.round})`).join("; ")
    : "";

  $("rTx").innerHTML = TRANSCRIPT.map((t) => `<tr><td>${t.round}</td><td>${esc(sideName(t.role))}</td>
    <td class="mono">${t.action === "offer" ? inr(t.offer) : t.action === "accept" ? "✓ " + inr(t.offer) : "walk away"}</td>
    <td>${esc(t.message)}${Object.keys(t.terms || {}).length && t.action === "offer" ? `<div class="muted small">${esc(termsText(t.terms))}</div>` : ""}</td></tr>`).join("");
  show("sReport");
}

$("homeBtn").addEventListener("click", () => {
  if (me) sessionStorage.removeItem(storeKey(me.code));
  me = null; view = null; report = null; TRANSCRIPT.length = 0; briefBuiltFor = null;
  $("moveTerms").dataset.built = "";
  clearTimeout(pollTimer);
  history.replaceState(null, "", "/");
  $("roleTag").hidden = true;
  for (const id of ["myLimit", "myGoal", "myOpening", "myTarget", "myFlex", "myPriorities", "approveDeals"]) $(id).disabled = false;
  $("modeSeg").classList.remove("locked"); $("personaSeg").classList.remove("locked");
  show("sHome");
});

init();
