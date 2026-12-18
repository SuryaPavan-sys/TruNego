// TruNego front-end: one page per player. The paying side opens it on one device, the paid side on another.
// Screens: home (create / join) -> lobby (private brief) -> negotiation, over the demo's full-screen arena
// (/static/arena.html in a frame), which also plays the ending and shows the summary.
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
let shown = null;        // screen on display
let ended = false, settled = false, replaying = false, ownerWait = false, skipAhead = false;
let leftHow = "";        // "leave" | "lost" when a player left a running game
const TRANSCRIPT = [];  // every turn shown in the chat, for the report table

// ------------------------------------------------------------ helpers
let writing = false;
async function api(path, options = {}) {
  if (options.method !== "POST") return request(path, options);
  if (writing) throw new Error("Wait for the previous action to finish.");
  writing = true;
  $("progressNote").textContent = "Saving…";
  const buttons = document.querySelectorAll("main button:not(:disabled)");
  buttons.forEach(b => b.setAttribute("aria-busy","true"));
  try {
    return await request(path, options);
  } finally {
    writing = false;
    $("progressNote").textContent = "";
    buttons.forEach(b => b.removeAttribute("aria-busy"));
  }
}

document.addEventListener("click", event => {
  if (writing && event.target.closest("main button")) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

async function request(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (me) headers["X-Player-Token"] = me.token;
  if (method === "POST") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    headers["Idempotency-Key"] = Array.from(bytes, x => x.toString(16).padStart(2,"0")).join("");
  }
  const res = await fetch(path, { signal: AbortSignal.timeout(15000), cache: "no-store", method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => { throw new Error("Unexpected server response. Please retry."); });
  if (!res.ok) {
    if (res.status === 401 && path.startsWith("/api/rooms")) needSignIn();  // rooms need an account
    const d = data.detail;
    const message = Array.isArray(d) ? d.map(x => x.msg).join("; ") : d;
    throw Object.assign(new Error(message || `Error ${res.status}`), {status: res.status});
  }
  let valid;
  if (path === "/api/meta") {
    valid = Array.isArray(data?.templates) && data.templates.length &&
      Array.isArray(data.personas) && data.personas.length && Array.isArray(data.lan_urls);
  } else if (path === "/api/rooms" || path.endsWith("/join")) {
    valid = /^[A-Z0-9]{6}$/.test(data?.code) && ["buyer","seller"].includes(data.role) &&
      typeof data.token === "string" && data.token.length;
  } else if (method === "GET" || path.endsWith("/setup")) {
    valid = data?.code === me.code && data.you?.role === me.role && data.other &&
      Array.isArray(data.events) && Number.isInteger(data.next) && Array.isArray(data.terms) &&
      ["lobby","running","finished","error"].includes(data.status);
  } else valid = data?.ok === true;
  if (!valid) throw new Error("Unexpected server response. Check room state before trying again.");
  return data;
}

function show(screen) {
  for (const s of ["sHome", "sLobby", "sNego", "sReport", "sAuth", "sDash", "sRecord"]) $(s).hidden = s !== screen;
  document.body.classList.toggle("setup", screen !== "sNego");
  if (shown === screen) return;  // already showing: keep the user's scroll position
  shown = screen;
  const pages = {
    sHome: ["live", "Create or join a room", "Set up a negotiation or enter a room code."],
    sLobby: ["lobby", "Your private brief", "Configure your agent, limits and priorities before negotiating."],
    sNego: ["negotiation", "Live negotiation", "Review offers, compare terms and guide your agent."],
    sReport: ["report", "Fairness report", "Review the negotiation outcome, terms and fairness measures."],
    sAuth: ["account", "Sign in", "Sign in or create an account to save your negotiations."],
    sDash: ["dashboard", "Dashboard", "Your ongoing and past negotiations and signed agreements."],
    sRecord: ["dashboard", "Saved negotiation", "The report and agreement of a past negotiation."],
  };
  window.truPage?.(...pages[screen]);
  window.scrollTo(0, 0);
}

function segValue(id) { return $(id).querySelector("button.on")?.dataset.v; }
function bindSeg(id, onChange) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    $(id).querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
    onChange && onChange(b.dataset.v);
  });
}

// A demo-style yes/no question instead of the browser's own popup.
function ask(title, text, yes) {
  const box = $("confirmBox");
  $("confirmTitle").textContent = title; $("confirmText").textContent = text; $("confirmYes").textContent = yes;
  box.returnValue = "";
  box.showModal();
  return new Promise((done) => { box.onclose = () => done(box.returnValue === "yes"); });
}

async function copyCode(e) {
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(me.code); b.textContent = "Copied"; } catch { b.textContent = me.code; }
  setTimeout(() => { b.textContent = "Copy code"; }, 2000);
}

const otherRole = () => (me.role === "buyer" ? "seller" : "buyer");
const storeKey = (code) => `trunego.room.${code}`;
const L = (role) => (view && view.labels && view.labels[role]) || cap(role || "player");  // friendly side name
const who = (role) => (role === me.role ? "You" : `The ${L(role)}`);
const termsText = (t) => Object.entries(t || {}).map(([k, v]) => `${k}: ${v}`).join("; ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------ the arena (the demo's scene, in a full-screen frame)
const frame = $("stageView");
const arenaReady = (async () => {
  for (let i = 0; i < 150; i++) {
    if (typeof frame.contentWindow?.paintTurns === "function") {
      frame.contentWindow.liveHook = onArena;
      frame.classList.add("ready");
      return true;
    }
    await sleep(100);
  }
  return false;
})();

function frontArena(on) {  // in front only for the walk-in and the summary; otherwise it is the backdrop
  frame.classList.toggle("front", on);
  frame.inert = !on;
  $("sNego").inert = on;
}

function onArena(what) {
  if (what === "intro") {
    frame.contentDocument.body.classList.remove("intro");
    frontArena(false);
    show("sHome"); focusHome();
  } else if (what === "ending") {
    ended = true;
    const o = report.outcome, deal = o === "deal";
    caption(deal ? "Agreement reached" : o === "stopped" ? "Session stopped" : "No agreement",
      deal ? `Deal at ${inr(report.final_price)}` : endingText(), deal ? "var(--won)" : "white");
    $("spread").textContent = "";
    renderStatus();
  } else if (what === "settled") {
    settled = true;
    renderStatus();
    if ($("record").hidden && $("ctrlCard").hidden) openSummary();
  } else if (what === "closed") {
    frontArena(false);
    if (settled) $("showSummary").focus();
  } else if (what === "replay") replay();
  else if (what === "finish") forget();
  else if (what === "home") goHome();
}

function syncArena(turns = TRANSCRIPT, outcome = report?.outcome) {
  frame.contentWindow?.paintTurns?.([...turns], outcome, { buyer: L("buyer"), seller: L("seller") });
}

// ------------------------------------------------------------ start up
async function init() {
  try { META = await api("/api/meta"); }
  catch {
    $("connection").hidden = false;
    $("progressNote").textContent = "";
    $("connection").textContent = "Cannot reach the server. Retrying in 3 seconds…";
    setTimeout(init, 3000);
    return;
  }
  $("connection").hidden = true;
  $("progressNote").textContent = "";
  $("joinBtn").disabled = $("createBtn").disabled = false;
  $("personaSeg").innerHTML = META.personas
    .map((p, i) => `<button type="button" data-v="${p.key}" class="${i === 1 ? "on" : ""}">${esc(p.label)}</button>`).join("");
  $("template").innerHTML = META.templates.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join("");
  applyTemplate();
  showTactic();
  await refreshUser();
  if (location.pathname === "/account") return openAccount();
  if (!USER) return needSignIn();  // every negotiation belongs to an account

  const params = new URLSearchParams(location.search);
  const expired = params.has("expired"), code = params.get("room");
  if (expired) $("homeErr").textContent = "Room unavailable or expired. Create a new room or join again.";
  if (code && /^[a-z0-9]{6}$/i.test(code)) {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(storeKey(code.toUpperCase()))); }
    catch { $("homeErr").textContent = "Cannot restore this tab. Check browser storage."; }
    if (saved?.code === code.toUpperCase() && saved.token) return enterRoom(saved, true);   // page refresh: rejoin as the same side
    $("joinCode").value = code.toUpperCase();
  }
  const joining = location.hash === "#joinCode" || params.has("room");
  pane(joining ? "joinPane" : "createPane");
  if (!joining && !expired && await arenaReady) {   // the demo's walk-in, with "Skip intro"
    frame.contentDocument.body.classList.add("intro");
    frontArena(true);
    frame.contentWindow.liveIntro();
    return;
  }
  show("sHome"); focusHome();
}

function pane(id) {
  for (const p of ["createPane", "joinPane"]) $(p).hidden = p !== id;
}
function focusHome() { ($("joinPane").hidden ? $("item") : $("joinCode")).focus({ preventScroll: true }); }
document.querySelectorAll("[data-pane]").forEach((b) => {
  b.onclick = () => { $("homeErr").textContent = ""; pane(b.dataset.pane); focusHome(); };
});

function currentTemplate() { return META.templates.find((t) => t.key === $("template").value) || META.templates[0]; }

function applyTemplate() {
  const t = currentTemplate();
  if (!t) return;
  for (const role of ["buyer", "seller"]) $("createRole").querySelector(`[data-v="${role}"] b`).textContent = t.labels[role];
  document.querySelector('label[for="item"]').textContent = t.key === "olx" ? "Item" : "What is the deal about?";
  $("item").value = t.item;
  $("item").placeholder = t.item || "Describe the deal";
  $("listPriceLabel").textContent = `Listed ${t.price_label.toLowerCase()} (₹, optional)`;
  $("termsInput").value = t.terms.join(", ");
}

function showTactic() {
  const p = META.personas.find((x) => x.key === segValue("personaSeg"));
  $("personaTactic").textContent = p ? p.tactic : "";
}

// Fields under a closed "More" fold can't show their own error, so open it first.
function validFields(ids, fold) {
  for (const id of ids) {
    if ($(id).checkValidity()) continue;
    if (fold.contains($(id))) fold.open = true;
    $(id).reportValidity();
    return false;
  }
  return true;
}

// ------------------------------------------------------------ home
$("template").addEventListener("change", applyTemplate);
bindSeg("createRole");
bindSeg("modeSeg", (v) => { $("aiFields").hidden = $("approveRow").hidden = v !== "ai"; });
bindSeg("personaSeg", showTactic);

$("createBtn").addEventListener("click", async () => {
  $("homeErr").textContent = "";
  if (!$("item").value.trim()) { $("homeErr").textContent = "Describe the deal first."; return; }
  const terms = $("termsInput").value.split(",").map((s) => s.trim()).filter(Boolean);
  if (terms.length > 6) { $("homeErr").textContent = "Up to 6 terms, please."; return; }
  if (!validFields(["listPrice", "maxRounds"], $("roomMore"))) return;
  try {
    const r = await api("/api/rooms", { method: "POST", body: {
      role: segValue("createRole"),
      template: $("template").value,
      item: $("item").value.trim(),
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
  if (!/^[A-Z0-9]{6}$/.test(code)) { $("homeErr").textContent = "Enter the 6-character room code."; return; }
  try { enterRoom(await api(`/api/rooms/${code}/join`, { method: "POST" })); }
  catch (e) { $("homeErr").textContent = e.message; }
});

function enterRoom(r, returning = false) {
  $("createBtn").disabled = $("joinBtn").disabled = true;
  me = { code: r.code, token: r.token, role: r.role };
  sessionStorage.setItem(storeKey(r.code), JSON.stringify(me));
  history.replaceState(null, "", `/?room=${r.code}`);
  nextSeq = 0; queue = []; report = null; round = 1; TRANSCRIPT.length = 0;
  lastOffers = { buyer: null, seller: null }; lastTerms = { buyer: {}, seller: {} };
  skipAhead = returning;
  $("chat").innerHTML = "";
  poll();
}
function forget() { if (me) sessionStorage.removeItem(storeKey(me.code)); }
function goHome() { if (report) forget(); location.assign("/"); }

// ------------------------------------------------------------ polling
let polling = false, pollAgain = false;
async function poll() {
  clearTimeout(pollTimer);
  if (!me) return;
  if (polling) { pollAgain = true; return; }  // one request at a time
  polling = true;
  try {
    const v = await api(`/api/rooms/${me.code}?since=${nextSeq}`);
    $("connection").hidden = true;
    view = v;
    // Two polls can overlap (timer + right after a move): keep only events we don't have yet.
    // Back after a refresh: what already happened is shown at once instead of replayed.
    queue.push(...v.events.filter((ev) => ev.seq >= nextSeq).map((ev) => ({ ...ev, past: skipAhead })));
    skipAhead = false;
    nextSeq = Math.max(nextSeq, v.next);
    render();
    play();
  } catch (e) {
    if ([403,404].includes(e.status)) {   // room expired or server restarted
      forget();
      location.replace("/live?expired=1");
      return;
    }
    $("connection").hidden = false;
    $("connection").textContent = "Connection interrupted. Retrying…";
    polling = false;
    pollTimer = setTimeout(poll, 2000);
    return;
  }
  polling = false;
  if (pollAgain) { pollAgain = false; return poll(); }
  if (view && view.status !== "finished" && view.status !== "error") pollTimer = setTimeout(poll, 800);
  else if (view?.agreement && view.agreement.status !== "signed") pollTimer = setTimeout(poll, 2000);  // until both sign
}

function render() {
  if (view.status === "lobby") {
    renderLobby();
    if (!view.you.ready) { show("sLobby"); return; }
  }
  if ($("sNego").hidden) startNegoScreen();
  renderStatus();
}

// ------------------------------------------------------------ lobby
function buildBriefForm() {
  if (briefBuiltFor === view.code) return;
  briefBuiltFor = view.code;
  const buyer = me.role === "buyer";
  $("limitLabel").textContent = buyer ? "Maximum spend (₹)" : view.template === "olx" ? "Minimum sale price (₹)" : "Minimum you accept (₹)";
  $("openingLabel").textContent = buyer ? "Starting offer (₹)" : "Starting ask (₹)";
  $("flexHint").textContent = buyer
    ? "If the other side asks for up to this much more than your maximum, your agent asks you instead of refusing."
    : "If the other side offers up to this much less than your minimum, your agent asks you instead of refusing.";
  $("myTermsField").hidden = !view.terms.length;
  $("myTerms").innerHTML = view.terms.map((t, i) => `
    <div class="term-row">
      <span class="tname">${esc(t)}</span>
      <input data-term="${i}" maxlength="120" aria-label="What you want for ${esc(t)}" placeholder="What you want">
      <select data-prio="${i}" aria-label="How much ${esc(t)} matters">
        <option value="must" title="Non-negotiable: numbers or yes/no work best, e.g. 500, 2 years, Yes">Must-have (non-negotiable)</option>
        <option value="important" selected>Important</option>
        <option value="flexible">Flexible</option>
      </select>
    </div>`).join("");
  const owner = view.you, b = owner.brief || {};
  for (const [id,value] of Object.entries({myGoal:b.goal, myOpening:b.opening, myTarget:b.target,
    myLimit:owner.limit, myFlex:b.flex, myPriorities:b.priorities})) $(id).value = value ?? "";
  if (owner.limit != null) {
    $("approveDeals").checked = !!b.approve_deals;
    for (const [id,value] of [["modeSeg",owner.mode],["personaSeg",owner.persona]])
      Array.from($(id).children).find(x => x.dataset.v === value)?.click();
    view.terms.forEach((name,i) => {
      const term = b.terms?.[name];
      if (!term) return;
      document.querySelector(`[data-term="${i}"]`).value = term.want;
      document.querySelector(`[data-prio="${i}"]`).value = term.priority;
    });
  }
  renderInvite(view.code);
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
  $("meRole").textContent = L(me.role).toLowerCase();
  $("otherRole").textContent = L(otherRole());
  const o = view.other;
  $("otherState").textContent = !o.joined ? "not joined yet" : o.away ? "left or offline" : o.ready ? "ready" : "joined, setting up";
  $("otherDot").className = "dot " + (o.away ? "" : o.ready ? "ready" : o.joined ? "joined" : "");
  $("dealBox").textContent = view.item + (view.list_price ? ` · Listed ${view.price_label.toLowerCase()} ${inr(view.list_price)}` : "");
  $("roomInfo").textContent = `Up to ${view.max_rounds} rounds · LLM: ${view.provider || META.provider || "from .env"}`;
  renderDocs(); renderSaveLine();
}

$("eyeBtn").addEventListener("click", () => {
  const i = $("myLimit"); i.type = i.type === "password" ? "number" : "password";
  $("eyeBtn").textContent = i.type === "password" ? "Show" : "Hide";
});
$("copyCode").onclick = $("copyRoom").onclick = copyCode;

async function sendBrief(ready) {
  const err = ready ? "lobbyErr" : "barErr";
  $(err).textContent = "";
  if (ready && !validFields(["myOpening", "myTarget", "myFlex"], $("briefMore"))) return;
  const limit = +$("myLimit").value;
  if (ready && (!Number.isFinite(limit) || !(limit > 0))) {
    $("lobbyErr").textContent = `Enter your ${me.role === "buyer" ? "maximum" : "minimum"} first.`;
    $("myLimit").focus();
    return;
  }
  try {
    view = await api(`/api/rooms/${me.code}/setup`, { method: "POST", body: {
      mode: segValue("modeSeg"), limit: limit || view.you.limit, persona: segValue("personaSeg") || "friendly",
      brief: readBrief(), ready,
    } });
    render();
    poll();
  } catch (e) { $(err).textContent = e.message; }
}
$("readyBtn").addEventListener("click", () => sendBrief(true));
$("editWaiting").addEventListener("click", () => sendBrief(false));

// ------------------------------------------------------------ negotiation
function startNegoScreen() {
  $("subject").textContent = `${view.code} · ${view.item}`;
  $("negoItem").textContent = view.item;
  $("negoList").textContent = view.list_price ? inr(view.list_price) : "Not set";
  $("secretWord").textContent = me.role === "buyer" ? "maximum" : "minimum";
  show("sNego");
  arenaReady.then((ok) => { if (ok) syncArena(); });
}

function caption(title, text, color = "white") {
  $("turn").textContent = title;
  $("turn").style.setProperty("--speaker", color);
  $("speech").textContent = text;
  $("speech").scrollTop = 0;
}

let flashTimer = null;
function flash(text) {  // private events pop up above the caption for a moment; the transcript keeps them
  clearTimeout(flashTimer);
  $("flash").textContent = text; $("flash").hidden = false;
  flashTimer = setTimeout(() => { $("flash").hidden = true; }, 5000);
}

$("secretEye").addEventListener("click", () => {
  const hidden = $("mySecret").classList.toggle("masked");
  $("mySecret").textContent = hidden ? "••••••" : inr(view.you.limit);
  $("secretEye").textContent = hidden ? "show" : "hide";
});

const sideName = (role) => L(role) + (role === me.role ? " (you)" : "");
const moveText = (e) => e.action === "walk_away" ? "Walked away" : (e.action === "accept" ? "Agreed " : "") + inr(e.offer);

function line(entry) {
  const p = document.createElement("p");
  p.className = entry.role;
  const by = entry.owner ? " · sent by owner" : entry.owner_approved ? " · owner approved" : "";
  p.innerHTML = `<span class="micro">Round ${entry.round}${by}</span><b>${esc(sideName(entry.role))} · ${moveText(entry)}</b> — ${esc(entry.message)}`
    + (entry.action === "offer" && Object.keys(entry.terms || {}).length ? `<br><span class="hint">${esc(termsText(entry.terms))}</span>` : "");
  return p;
}

// Put one turn on the stage: price bubble and camera in the arena, message in the caption.
function stageTurn(entry, turns) {
  if (entry.action === "offer") {
    lastOffers[entry.role] = entry.offer;
    lastTerms[entry.role] = { ...lastTerms[entry.role], ...entry.terms };
  }
  syncArena(turns, null);
  const { buyer, seller } = lastOffers;
  $("spread").textContent = entry.action === "offer" && buyer != null && seller != null && seller > buyer ? `${inr(seller - buyer)} apart` : "";
  caption(`Round ${entry.round}   /   ${sideName(entry.role)}`, entry.message, `var(--${entry.role})`);
}

// Keep the transcript pinned to the newest line only if the user is already at the bottom.
function appendToChat(el) {
  const c = $("record");
  const atBottom = c.scrollHeight - c.scrollTop - c.clientHeight < 60;
  $("chat").appendChild(el);
  if (atBottom) c.scrollTop = c.scrollHeight;
}

function addNote(text, cls = "", pop = true) {
  const p = document.createElement("p");
  p.className = `note ${cls}`;
  p.textContent = text;
  appendToChat(p);
  if (pop) flash(text);
}

// Show queued events one by one. Every turn stays on stage as long as in the demo.
const HOLD = 3400;
let turnAt = 0;
async function play() {
  if (playing) return;
  playing = true;
  while (queue.length) {
    const ev = queue.shift();
    if (!ev.past && ["turn", "approve", "your_turn"].includes(ev.type)) {
      const wait = turnAt + HOLD - Date.now();
      if (wait > 0) await sleep(wait);
    }
    if (ev.type === "turn") turnAt = ev.entry.human && ev.entry.role === me.role ? 0 : Date.now();
    showEvent(ev);
    renderStatus();
  }
  playing = false;
  renderStatus();
}

function showEvent(ev) {
  const pop = !ev.past;
  switch (ev.type) {
    case "started":
      addNote(`Negotiation started. The ${L("buyer")} makes the first offer.`, "", false);
      caption("Round 1", `The ${L("buyer")} makes the first offer.`); break;
    case "turn": {
      const e = ev.entry;
      TRANSCRIPT.push(e);
      appendToChat(line(e));
      stageTurn(e, TRANSCRIPT);
      round = e.round + (e.role === "seller" ? 1 : 0);
      ownerWait = false;
      if (ev.status === "deadlock") addNote("Both sides stopped moving for two rounds, so the negotiation ends as a deadlock.", "", pop);
      break;
    }
    case "blocked": {
      const kinds = [...new Set(ev.violations.map((v) => v.split(":")[0]))].join(", ");
      addNote(`🛡 Guardrail blocked your agent's draft (${kinds}) and asked it to rewrite. The other side never saw it.`, "blocked", pop);
      break;
    }
    case "notice": {
      const why = {
        quota: "the free Gemini/Groq quota is used up for today",
        busy: "the LLM service is overloaded right now",
        not_found: "the model name in .env doesn't exist",
        auth: "the API key was rejected",
      }[ev.reason] || "the LLM service couldn't be reached";
      addNote(`⚠ Every LLM model failed (${why}), so your agent sent a safe code-made turn this round. Your secret is still protected.`, "blocked", pop);
      break;
    }
    case "approve":
      addNote(ev.kind === "flex" ? "An offer just outside your limit arrived. Your agent is waiting for your decision."
        : "Your agent wants to accept. It is waiting for your approval.", "", false);
      round = ev.round; break;
    case "waiting_owner":
      addNote(`The ${L(ev.role)}'s agent is checking with its owner.`, "", false); ownerWait = true; round = ev.round; break;
    case "decision": {
      ownerWait = false;
      const t = { approve: `You approved ${inr(ev.price)}.`, decline: `You declined ${inr(ev.price)}. Your agent will keep negotiating.`,
                  counter: "You sent your own counter-offer." }[ev.decision] || "";
      addNote(t, "", pop); break;
    }
    case "control": {
      if (ev.what === "pause") addNote(`${who(ev.role)} paused the negotiation. It stops before the next turn.`, "", pop);
      else if (ev.what === "resume") addNote(`${who(ev.role)} resumed the negotiation.`, "", pop);
      else if (ev.what === "stop") addNote(`${who(ev.role)} stopped the negotiation.`, "", pop);
      else if (ev.what === "leave" || ev.what === "lost") {
        leftHow = ev.what;
        addNote(`${who(ev.role)} ${ev.what === "leave" ? "left the room" : "lost connection"}, so the negotiation ends here.`, "", pop);
      }
      else if (ev.what === "instruct") {
        if (ev.note) addNote(`You told your agent: “${ev.note}”`, "", pop);
        if (ev.changed && ev.changed.length) addNote(`You updated your brief (${ev.changed.join(", ")}). The other side is not told.`, "", pop);
      }
      break;
    }
    case "your_turn": case "waiting":
      round = ev.round; break;
    case "error":
      addNote(`Error: ${ev.detail}`, "blocked", false);
      caption("Session stopped", "Something went wrong on the server."); break;
    case "report":
      report = ev.report;
      addNote(report.outcome === "deal" ? `Deal closed at ${inr(report.final_price)}.` : endingText(), "", false);
      syncArena();   // the arena finishes this turn, plays the handshake or the walk-off, then calls onArena
      arenaReady.then((ok) => { if (!ok) { fillReport(); show("sReport"); } });
      break;
  }
}

function endingText() {
  return { walk_away: "One side walked away.", no_deal: "The rounds ran out without a deal.",
    deadlock: "Both sides stopped moving.",
    stopped: report.stopped_by && leftHow ? `${who(report.stopped_by)} ${leftHow === "leave" ? "left the room" : "lost connection"}.` : report.stopped_by ? `Stopped by the ${L(report.stopped_by)}.` : "The negotiation was stopped." }[report.outcome] || "The negotiation has ended.";
}

async function replay() {
  if (!TRANSCRIPT.length || !settled) return;
  ended = settled = false; replaying = true;
  lastOffers = { buyer: null, seller: null }; lastTerms = { buyer: {}, seller: {} };
  frame.contentWindow.liveReset();
  renderStatus();
  for (let i = 0; i < TRANSCRIPT.length; i++) {
    stageTurn(TRANSCRIPT[i], TRANSCRIPT.slice(0, i + 1));
    renderStatus();
    if (i < TRANSCRIPT.length - 1) await sleep(HOLD);
  }
  replaying = false;
  syncArena();
}

// Seconds counter for "thinking / waiting" lines, so a slow LLM never looks frozen.
let waitText = "", waitSince = 0;
function withTimer(text) {
  if (text !== waitText) { waitText = text; waitSince = Date.now(); }
  const secs = Math.floor((Date.now() - waitSince) / 1000);
  return `<span class="dots">${esc(text)}</span>` + (secs >= 3 ? ` ${secs}s` : "");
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
  $("moveTermsFold").hidden = !view.terms.length;
  if (box.dataset.built === view.code) return;
  box.dataset.built = view.code;
  box.innerHTML = view.terms.map((t, i) => `<label>${esc(t)}<input data-mterm="${i}" maxlength="120"
    value="${esc((want[t] || {}).want || "")}"></label>`).join("");
}

function renderApproval(on) {
  $("approvalCard").hidden = !on;
  if (!on) return;
  const a = view.approval, them = L(otherRole()), terms = termsText(a.terms);
  if (a.kind === "flex") {
    $("approvalTitle").textContent = `${inr(a.price)} is just outside your limit`;
    $("approvalText").textContent = `The ${them} offers ${inr(a.price)}, which is ${inr(a.over_by)} past your walk-away limit (inside your flex).`
      + (terms ? ` Their terms: ${terms}.` : "") + " Your agent won't accept it without you.";
  } else {
    $("approvalTitle").textContent = `Accept ${inr(a.price)}?`;
    $("approvalText").textContent = `Your agent wants to accept the ${them}'s offer.` + (terms ? ` Terms: ${terms}.` : "")
      + (a.agent_message ? ` It would reply: “${a.agent_message}”` : "");
  }
}

function renderStatus() {
  if (!view) return;
  const lobby = view.status === "lobby", running = view.status === "running", ai = view.you.mode === "ai";
  const caughtUp = queue.length === 0 && !playing;
  const deciding = running && caughtUp && !!view.approval;
  const myMove = running && caughtUp && view.your_turn;

  // facts drawer
  $("mySecret").textContent = $("mySecret").classList.contains("masked") ? "••••••" : inr(view.you.limit);
  $("roundText").textContent = `${Math.min(round, view.max_rounds)} / ${view.max_rounds}`;
  $("myLast").textContent = inr(lastOffers[me.role]);
  $("theirLast").textContent = inr(lastOffers[otherRole()]);
  renderTerms();
  $("guideLive").hidden = !running;
  $("noteRow").hidden = $("edApproveRow").hidden = !ai;

  // overlays
  renderApproval(deciding);
  $("subtitles").hidden = deciding;
  if (deciding || myMove) $("flash").hidden = true;
  $("moveBar").hidden = !myMove;
  if (myMove) renderMoveTerms();
  const theirs = lastOffers[otherRole()];
  $("acceptBtn").disabled = theirs == null;
  $("acceptBtn").textContent = theirs == null ? "Accept" : `Accept ${inr(theirs)}`;

  // pills
  const on = { copyRoom: lobby, editWaiting: lobby, history: !lobby, guide: !lobby && !replaying && !report, pauseBtn: running, stopBtn: running,
               showSummary: settled, replay: settled && TRANSCRIPT.length, homeBtn: settled || view.status === "error",
               agreeBtn: settled && !!view.agreement, voiceBtn: running && VOICE };
  for (const [id, yes] of Object.entries(on)) $(id).hidden = !yes;
  $("guide").textContent = ai ? "My agent" : "My brief";
  const pb = $("pauseBtn"), by = view.paused_by || view.pause_requested_by;
  pb.dataset.act = by ? "resume" : "pause";
  pb.disabled = !!by && by !== me.role;
  pb.textContent = !by ? "Pause" : by !== me.role ? "Paused" : view.paused_by ? "Resume" : "Cancel pause";
  $("stopBtn").disabled = !!view.stop_requested_by;
  if (view.agreement) { $("agreeBtn").textContent = view.agreement.status === "signed" ? "Agreement ✓" : "Agreement"; if (!$("agreeCard").hidden) renderAgreement(); }

  if (lobby) {
    const o = view.other;
    caption(`Room ${view.code}`, !o.joined ? `Share the code. Waiting for the ${L(o.role)} to join.` : o.away ? `The ${L(o.role)} left or is offline. Waiting for them to come back.` : o.ready ? "Starting…" : `Waiting for the ${L(o.role)} to get ready.`);
    $("statusLine").innerHTML = "";
    return;
  }

  let html = "";
  if (ended || settled || replaying || view.status === "error" || deciding || (report && caughtUp)) html = "";
  else if (view.paused_by && caughtUp) html = view.paused_by === me.role
    ? "<b>Paused by you.</b> Update your brief or instruct your agent, then press Resume."
    : `<b>Paused by the ${esc(L(view.paused_by))}.</b> It continues when they resume.`;
  else if (myMove) html = "<b>Your turn</b>";
  else if (caughtUp) {
    const last = TRANSCRIPT[TRANSCRIPT.length - 1];
    const over = last && (last.action !== "offer" || (last.role === "seller" && last.round >= view.max_rounds));
    const nextRole = last ? (last.role === "buyer" ? "seller" : "buyer") : "buyer";
    html = withTimer(over || view.stop_requested_by ? "The Evaluator Agent is scoring the negotiation"
      : ownerWait ? `Waiting for the ${L(otherRole())} to decide`
      : nextRole === me.role ? (ai ? "Your AI agent is thinking" : "Your turn is next")
      : view.other.mode === "ai" ? `The ${L(otherRole())}'s AI agent is thinking`
      : `Waiting for the ${L(otherRole())} to reply`);
  }
  // The other player's page is closed or offline. Only matters when the game needs them.
  const needsThem = ownerWait || view.paused_by === otherRole() || (view.other.mode === "human" && /reply/.test(html));
  if (html && caughtUp && view.other.away && needsThem)
    html = `<b>The ${esc(L(otherRole()))} seems to be offline.</b> The negotiation ends if they don't return within 2 minutes.`;
  if ($("statusLine").innerHTML !== html) $("statusLine").innerHTML = html;
}

// side drawers
function drawer(id) {
  for (const d of ["record", "ctrlCard", "agreeCard"]) $(d).hidden = d !== id;
  if (id === "agreeCard") renderAgreement();
  if (id) { $(id).querySelector("[data-close]").focus(); if (id === "record") $(id).scrollTop = $(id).scrollHeight; }
}
$("history").onclick = () => drawer("record");
$("guide").onclick = () => drawer("ctrlCard");
document.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => drawer(null); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("confirmBox").open && !$("assistBox").open) drawer(null);
  // Enter presses the main button of the box you are typing in, like the demo's forms.
  if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])")) {
    const go = e.target.id === "apprOffer" ? $("apprCounter") : e.target.closest("#noteRow, #briefEdit, #signRow, .ask, .sheet, #assistBox")?.querySelector(".pill.primary");
    if (go) { e.preventDefault(); go.click(); }
  }
});
$("leave").onclick = async () => {
  if (view.status !== "running") return report || view.status === "error" ? goHome() : exitRoom();
  if (await ask("Leave the room?", `This ends the negotiation for you and the ${L(otherRole())}, without a deal.`, "Leave")) exitRoom();
};
async function exitRoom() {  // tell the server, so the other side isn't left waiting
  try { await api(`/api/rooms/${me.code}/leave`, { method: "POST" }); } catch { /* offline: the server notices by itself */ }
  goHome();
}
document.querySelector("#sLobby .close").onclick = (e) => { e.preventDefault(); exitRoom(); };
$("homeBtn").onclick = () => { forget(); goHome(); };
$("showSummary").onclick = () => openSummary();
$("replay").onclick = () => replay();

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
  if (action === "walk_away" && !await ask("Walk away?", "This ends the negotiation without a deal.", "Walk away")) return;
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
  const err = path === "instruct" ? "ctrlErr" : "barErr";
  $(err).textContent = "";
  try { await api(`/api/rooms/${me.code}/${path}`, { method: "POST", body }); poll(); return true; }
  catch (e) { $(err).textContent = e.message; return false; }
}
$("pauseBtn").addEventListener("click", () => control($("pauseBtn").dataset.act || "pause"));
$("stopBtn").addEventListener("click", async () => {
  if (await ask("Stop the negotiation?", "It ends now for both sides, without a deal.", "Stop")) control("stop");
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
  if (!Number.isFinite(+$("edLimit").value) || !num("edLimit")) {
    $("ctrlErr").textContent = "Enter a positive walk-away limit."; return;
  }
  for (const id of ["edTarget","edFlex"]) if (!$(id).reportValidity()) return;
  put("limit", num("edLimit"), view.you.limit);
  put("target", num("edTarget"), b.target || null);
  put("flex", +$("edFlex").value || 0, b.flex || 0);
  put("priorities", $("edPriorities").value.trim(), b.priorities || "");
  if (view.you.mode === "ai") put("approve_deals", $("edApprove").checked, !!b.approve_deals);
  if (!Object.keys(changes).length) { $("briefEdit").hidden = true; return; }
  if (await control("instruct", { changes })) $("briefEdit").hidden = true;
});

// ------------------------------------------------------------ report
function fillReport() {
  const r = report, deal = r.outcome === "deal";
  const titles = {
    walk_away: "No deal: one side walked away", no_deal: "No deal: out of rounds",
    deadlock: "No deal: deadlock (both sides stopped moving)",
    stopped: r.stopped_by ? `Stopped by the ${L(r.stopped_by)}` : "Stopped",
  };
  $("rTitle").textContent = deal ? `Deal at ${inr(r.final_price)} in ${r.rounds_used} round${r.rounds_used === 1 ? "" : "s"}` : titles[r.outcome] || "No deal";
  $("briefSummary").replaceChildren(...["buyer","seller"].map(role => {
    const b = r.briefs?.[role] || {};
    const row = document.createElement("p");
    const limit = role === "buyer" ? r.zopa.high : r.zopa.low;
    row.textContent = [L(role), "Limit " + inr(limit), b.goal,
      ...["opening","target","flex"].filter(key => b[key] != null).map(key => cap(key)+" "+inr(b[key]))
    ].filter(Boolean).join(" · ");
    return row;
  }));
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
  const cell = (row) => !row ? "–" : `${esc(row.want)} <span class="chip ${row.priority === "must" ? "must" : ""}">${PRIORITY[row.priority]}</span>`
    + ` <span class="chip ${row.met}">${{ yes: "met", no: "not agreed", check: "different" }[row.met]}</span>`;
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

  $("rTx").replaceChildren(...TRANSCRIPT.map(line));
  $("rAgreeNote").hidden = !(view.agreement && view.agreement.status !== "signed");
}

// The demo's own summary dialog (price, rounds, fairness, offer chart, PDF), with the full report under it.
function openSummary() {
  if (!report || !settled) return;
  fillReport();
  drawer(null);
  frontArena(true);
  frame.contentWindow.liveSummary(TRANSCRIPT, report.outcome, report, me.code, $("subject").textContent, $("reportBody").innerHTML);
}

function renderInvite(code) {
  const local = ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(location.hostname);
  const urls = local ? META.lan_urls : [location.origin];
  const list = $("shareLinks");
  list.replaceChildren();
  if (!urls.length) list.textContent = "No Wi-Fi address found. Check the host network and refresh.";
  for (const url of urls) {
    const el = document.createElement("li"), a = document.createElement("a");
    a.href = a.textContent = new URL("/?room=" + code, url).href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    el.append(a);
    list.append(el);
  }
}

init();
