"use strict";
/* bloom-filter-service — interactive terminal demo.
   Talks to the live Render backend over HTTP. The bit grid on screen is a
   mirror of the server's Bloom filter: every response carries the probed
   indices (and /v1/filter the whole bitmap), so what you see is exactly the
   server's state — no client-side simulation. */

const $ = (id) => document.getElementById(id);

/* ---- backend wiring (kept out of the UI on purpose) ---- */
// Replace with your Render URL after deploying (render.yaml provisions it).
// For local dev: open index.html with ?backend=http://localhost:3000
const BACKEND_URL =
  new URLSearchParams(location.search).get("backend") ||
  "https://bloomfilter-ejes.onrender.com";
const API_KEY = "test";

const cfg = { base: BACKEND_URL, apiKey: API_KEY };

/* ============================ filter state (server-truth) ============================ */
const filter = {
  m: 512,
  k: 4,
  bits: [],        // boolean per bit, decoded from the server's base64 bitmap
  cells: [],       // DOM node per bit
};

function decodeBits(b64, m) {
  const raw = atob(b64);
  const out = new Array(m);
  for (let i = 0; i < m; i++) {
    out[i] = (raw.charCodeAt(i >> 3) & (1 << (i & 7))) !== 0;
  }
  return out;
}

function gridCols(m) {
  if (m <= 256) return 16;
  if (m <= 1024) return 32;
  return 64;
}

/* (re)build the DOM grid when geometry changes */
function buildGrid() {
  const box = $("bitgrid");
  box.style.gridTemplateColumns = `repeat(${gridCols(filter.m)}, 1fr)`;
  box.innerHTML = "";
  filter.cells = [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < filter.m; i++) {
    const c = document.createElement("div");
    c.className = "bit";
    c.title = `bit ${i}`;
    frag.appendChild(c);
    filter.cells.push(c);
  }
  box.appendChild(frag);
}

/* paint on/off state from filter.bits */
function paintGrid() {
  for (let i = 0; i < filter.m; i++) {
    const on = filter.bits[i];
    filter.cells[i].classList.toggle("on", on);
    filter.cells[i].title = `bit ${i} — ${on ? "set" : "empty"}`;
  }
}

/* absorb a /v1/filter snapshot (or the one piggybacked on seed/reset) */
function applySnapshot(snap) {
  const rebuilt = snap.m !== filter.m;
  filter.m = snap.m;
  filter.k = snap.k;
  filter.bits = decodeBits(snap.bits, snap.m);
  if (rebuilt || filter.cells.length !== filter.m) buildGrid();
  paintGrid();
  applyStats(snap);
  $("gridCaption").textContent = `— ${snap.m} bits · ${snap.k} hashes per name`;
  $("mLabel").textContent = snap.m;
  $("kLabel").textContent = snap.k;
}

/* stats arrive on every response as `filter` */
function applyStats(s) {
  $("stItems").textContent = s.itemCount;
  $("stSet").textContent = s.setBitCount;
  $("stM").textContent = s.m;
  $("stFill").textContent = (s.fillRatio * 100).toFixed(1) + "%";
  $("stFpr").textContent = fmtPct(s.estimatedFpr);
}

function fmtPct(p) {
  if (p === 0) return "0%";
  if (p < 0.0001) return "<0.01%";
  return (p * 100).toFixed(p < 0.01 ? 2 : 1) + "%";
}

/* ============================ probe visualization ============================ */
let probeTimer = null;

/* flash the k probed cells: amber = bit set, red ring = bit empty */
function showProbe(name, indices, bitValues) {
  clearTimeout(probeTimer);
  // clear previous probe marks
  for (const c of filter.cells) c.classList.remove("probe-hit", "probe-miss");

  indices.forEach((idx, j) => {
    const cell = filter.cells[idx];
    if (!cell) return;
    cell.classList.add(bitValues[j] ? "probe-hit" : "probe-miss");
  });

  const parts = indices.map((idx, j) =>
    `<span class="${bitValues[j] ? "hit" : "miss"}">${idx}${bitValues[j] ? "●" : "○"}</span>`
  );
  $("probe").innerHTML =
    `<b>h("${esc(name)}")</b> → ${filter.k} positions: [ ${parts.join(", ")} ] ` +
    `<span class="dim">● = set · ○ = empty</span>`;

  probeTimer = setTimeout(() => {
    for (const c of filter.cells) c.classList.remove("probe-hit", "probe-miss");
  }, 2600);
}

/* light up bits that just flipped on an add */
function showNewBits(indices, newlySet) {
  for (const idx of indices) {
    const cell = filter.cells[idx];
    if (!cell) continue;
    if (!filter.bits[idx]) {
      filter.bits[idx] = true;
      cell.classList.add("on");
      cell.title = `bit ${idx} — set`;
    }
    if (newlySet.includes(idx)) {
      cell.classList.remove("just-set");
      void cell.offsetWidth; // restart the animation
      cell.classList.add("just-set");
    }
  }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
  );
}

/* ============================ stats + log ============================ */
let checks = 0, free = 0, taken = 0, fps = 0;
function bumpCheck(maybePresent, falsePositive) {
  checks++;
  maybePresent ? taken++ : free++;
  if (falsePositive) fps++;
  $("statChecks").textContent = checks;
  $("statFree").textContent = free;
  $("statTaken").textContent = taken;
  $("statFp").textContent = fps;
}
function logLine(html) {
  const el = document.createElement("div");
  el.className = "line";
  el.innerHTML = html;
  const log = $("log");
  log.appendChild(el);
  while (log.childElementCount > 150) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}
function ts() { return new Date().toLocaleTimeString("en-GB"); }

function narrate(kind, html) {
  const n = $("narration");
  n.className = "narration " + (kind || "");
  n.innerHTML = `<span class="prompt">$</span> ${html}`;
}

/* ============================ HTTP helper ============================ */
async function api(method, path, body) {
  const res = await fetch(cfg.base + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-api-key": cfg.apiKey,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function logRequest(method, path, bodyNote) {
  logLine(`<span class="req">[${ts()}] <span class="mag">${method}</span> ${path}` +
          (bodyNote ? ` ${bodyNote}` : "") + `</span>`);
}

function handleTransportError(err) {
  logLine(`<span class="res warn">  ↳ network error: ${esc(err.message || err)}</span>`);
  narrate("bad", `⚠ couldn't reach the backend. Is it awake? (status pill, top right)`);
}

function unauthorized() {
  logLine(`<span class="res warn">  ↳ 401 unauthorized — check x-api-key</span>`);
  narrate("bad", `⚠ <b>401</b>: the <code>x-api-key</code> is wrong. It should be <b>test</b>.`);
}

/* ============================ actions ============================ */
function currentName() {
  const v = $("username").value.trim();
  if (!v) {
    narrate("warn", `type a username first — then <b>CHECK</b> or <b>CLAIM</b>.`);
    $("username").focus();
    return null;
  }
  return v;
}

async function checkName(nameArg, { silentNarration = false } = {}) {
  const name = nameArg ?? currentName();
  if (!name) return null;

  logRequest("POST", "/v1/check", `{username:"${esc(name)}"}`);
  let status, data;
  try { ({ status, data } = await api("POST", "/v1/check", { username: name })); }
  catch (err) { handleTransportError(err); return null; }
  if (status === 401) { unauthorized(); return null; }
  if (!data || typeof data.maybePresent === "undefined") {
    logLine(`<span class="res warn">  ↳ ${status}: unexpected response</span>`);
    return null;
  }

  applyStats(data.filter);
  showProbe(data.username, data.indices, data.bitValues);
  bumpCheck(data.maybePresent, data.falsePositive);

  if (!data.maybePresent) {
    const emptyAt = data.indices.filter((_, j) => !data.bitValues[j]);
    logLine(`<span class="res ok">  ↳ 200 definitely_available · bit ${emptyAt[0]} is 0</span>`);
    if (!silentNarration) narrate("ok",
      `<b>✅ "${esc(data.username)}" is DEFINITELY available.</b> ` +
      `Bit <b>${emptyAt[0]}</b> is empty — if the name had ever been added, ` +
      `all ${filter.k} of its bits would be lit. Zero doubt, zero list scan.`);
  } else if (data.falsePositive) {
    logLine(`<span class="res fp">  ↳ 200 possibly_taken · FALSE POSITIVE (never actually added)</span>`);
    narrate("fp",
      `🎭 <b>FALSE POSITIVE!</b> All ${filter.k} bits for "${esc(data.username)}" are lit — ` +
      `but <i>nobody ever added it</i>. Other names lit those bits by coincidence. ` +
      `This is the price of using ${filter.m} bits instead of a full list. ` +
      `Current odds: <b>${$("stFpr").textContent}</b>.`);
  } else {
    logLine(`<span class="res warn">  ↳ 200 possibly_taken · (and it really was added)</span>`);
    if (!silentNarration) narrate("warn",
      `<b>⚠️ "${esc(data.username)}" is probably taken.</b> All ${filter.k} probed bits are lit. ` +
      `The filter can't be 100% sure — but this one really was added. ` +
      `<span class="dim">(a real signup flow would now do one exact DB lookup)</span>`);
  }
  return data;
}

async function claimName() {
  const name = currentName();
  if (!name) return;

  logRequest("POST", "/v1/add", `{username:"${esc(name)}"}`);
  let status, data;
  try { ({ status, data } = await api("POST", "/v1/add", { username: name })); }
  catch (err) { handleTransportError(err); return; }
  if (status === 401) { unauthorized(); return; }
  if (!data || !data.indices) {
    logLine(`<span class="res warn">  ↳ ${status}: unexpected response</span>`);
    return;
  }

  applyStats(data.filter);
  showNewBits(data.indices, data.newlySet);
  showProbe(data.username, data.indices, data.indices.map(() => true));

  if (data.alreadyMaybePresent) {
    logLine(`<span class="res warn">  ↳ 200 added · 0 new bits (all were already lit)</span>`);
    narrate("warn",
      `<b>"${esc(data.username)}" claimed — but every bit was already lit.</b> ` +
      `Either it was claimed before, or other names covered its ${filter.k} positions. ` +
      `The filter genuinely cannot tell the difference.`);
  } else {
    logLine(`<span class="res ok">  ↳ 200 added · lit ${data.newlySet.length} new bit(s): [${data.newlySet.join(", ")}]</span>`);
    narrate("ok",
      `<b>🔒 "${esc(data.username)}" is yours.</b> Lit bits <b>[${data.indices.join(", ")}]</b>. ` +
      `From now on, checking this name will always say "taken" — a Bloom filter ` +
      `<i>never</i> has false negatives.`);
  }
}

async function seed() {
  const count = Number($("seedCount").value);
  logRequest("POST", "/v1/seed", `{count:${count}}`);
  $("seedBtn").disabled = true;
  let status, data;
  try { ({ status, data } = await api("POST", "/v1/seed", { count })); }
  catch (err) { handleTransportError(err); return; }
  finally { $("seedBtn").disabled = false; }
  if (status === 401) { unauthorized(); return; }
  if (!data || !data.filter) return;

  applySnapshot(data.filter);
  const names = data.added.map((a) => a.username);
  const shown = names.slice(0, 6).join(", ") + (names.length > 6 ? `, +${names.length - 6} more` : "");
  logLine(`<span class="res ok">  ↳ 200 seeded ${names.length} users: ${esc(shown)}</span>`);
  narrate("ok",
    `<b>+${names.length} random users moved in</b> (${esc(names.slice(0, 3).join(", "))}…). ` +
    `Fill is now <b>${$("stFill").textContent}</b> — false-positive odds: <b>${$("stFpr").textContent}</b>. ` +
    `The fuller it gets, the more the filter bluffs.`);
}

async function listItems() {
  logRequest("GET", "/v1/items");
  let status, data;
  try { ({ status, data } = await api("GET", "/v1/items")); }
  catch (err) { handleTransportError(err); return; }
  if (status === 401) { unauthorized(); return; }
  logLine(`<span class="res ok">  ↳ 200 ledger holds ${data.total} name(s)</span>`);
  logLine(`<span class="res">  ${esc(data.usernames.join(", ") || "(empty)")}</span>`);
  narrate("", `ledger dumped to the log → <span class="dim">(the filter itself stores none of ` +
    `these names — this side list exists only so the demo can catch false positives)</span>`);
}

async function rebuild() {
  const m = Number($("mSel").value), k = Number($("kSel").value);
  logRequest("POST", "/v1/reset", `{m:${m}, k:${k}}`);
  let status, data;
  try { ({ status, data } = await api("POST", "/v1/reset", { m, k })); }
  catch (err) { handleTransportError(err); return; }
  if (status === 401) { unauthorized(); return; }
  if (!data || !data.filter) return;
  stopHunt();
  applySnapshot(data.filter);
  logLine(`<span class="res ok">  ↳ 200 fresh filter · m=${m}, k=${k}</span>`);
  narrate("", `rebuilt: <b>${m} bits</b>, <b>k=${k}</b>, everything forgotten. ` +
    `<span class="dim">(you can't delete one name from a Bloom filter — only start over)</span>`);
}

async function loadFilter({ quiet = false } = {}) {
  if (!quiet) logRequest("GET", "/v1/filter");
  let status, data;
  try { ({ status, data } = await api("GET", "/v1/filter")); }
  catch (err) { if (!quiet) handleTransportError(err); return false; }
  if (status === 401) { if (!quiet) unauthorized(); return false; }
  if (!data || typeof data.m === "undefined") return false;
  applySnapshot(data);
  if (!quiet) logLine(`<span class="res ok">  ↳ 200 synced · ${data.setBitCount}/${data.m} bits set · ${data.itemCount} names</span>`);
  return true;
}

/* ============================ false-positive hunt ============================ */
/* Fires checks for made-up names nobody added until the filter bluffs. */
let huntTimer = null, huntTries = 0;

function randomCandidate() {
  return "ghost_" + Math.random().toString(36).slice(2, 8);
}

function stopHunt() {
  if (!huntTimer) return;
  clearInterval(huntTimer);
  huntTimer = null;
  $("huntBtn").classList.remove("active");
  $("huntBtn").textContent = "🎯 hunt a false positive";
}

$("huntBtn").onclick = () => {
  if (huntTimer) { stopHunt(); narrate("", `hunt paused after ${huntTries} tries.`); return; }

  const fpr = Number($("stFpr").textContent.replace(/[<%~]/g, "")) / 100;
  if (fpr < 0.005) {
    narrate("warn", `odds are <b>${$("stFpr").textContent}</b> — this hunt could take a while. ` +
      `<b>Seed more users</b> to raise the false-positive rate, then hunt again.`);
  } else {
    narrate("", `hunting… checking made-up names until the filter wrongly says "taken".`);
  }

  huntTries = 0;
  $("huntBtn").classList.add("active");
  $("huntBtn").textContent = "⏸ hunting…";
  huntTimer = setInterval(async () => {
    if (!huntTimer) return;
    huntTries++;
    const data = await checkName(randomCandidate(), { silentNarration: true });
    // several checks can be in flight over the network — only the first
    // false positive (while the hunt is still live) gets to claim the catch
    if (data && data.falsePositive && huntTimer) {
      stopHunt();
      // checkName already wrote the celebratory narration; add the tally.
      logLine(`<span class="res fp">  🎯 caught one after ${huntTries} tries</span>`);
    } else if (huntTries >= 200) {
      stopHunt();
      narrate("warn", `gave up after 200 tries — the filter is too empty to bluff. ` +
        `<b>Seed more users</b> and try again.`);
    }
  }, 220);
};

/* ============================ controls ============================ */
$("checkBtn").onclick = () => checkName();
$("claimBtn").onclick = claimName;
$("seedBtn").onclick = seed;
$("listBtn").onclick = listItems;
$("resetBtn").onclick = rebuild;
$("refreshBtn").onclick = () => loadFilter();

$("username").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); checkName(); }
});

/* ---- terminal window chrome: minimize / close / maximize ---- */
const appEl = $("app");
function minimizeApp() { appEl.classList.add("minimized"); $("launcher").classList.add("show"); endTour(); }
function restoreApp() { appEl.classList.remove("minimized"); $("launcher").classList.remove("show"); }
function toggleMax() { appEl.classList.toggle("maximized"); requestAnimationFrame(positionTour); }
$("winMin").onclick = minimizeApp;
$("winClose").onclick = minimizeApp;   // single-page app: "close" parks it as an icon too
$("winMax").onclick = toggleMax;
$("launcher").onclick = restoreApp;

/* ---- request log show / hide ---- */
$("logBtn").onclick = () => $("grid").classList.toggle("no-log");

/* ---- copy a ready-to-run curl for a check ---- */
function currentCurl() {
  const name = $("username").value.trim() || "slayde";
  return `curl -X POST ${cfg.base}/v1/check \\\n` +
         `  -H 'content-type: application/json' \\\n` +
         `  -H 'x-api-key: ${cfg.apiKey}' \\\n` +
         `  -d '${JSON.stringify({ username: name })}'`;
}
$("copyCurl").onclick = async () => {
  const curl = currentCurl();
  let copied = false;
  try {
    await navigator.clipboard.writeText(curl);
    copied = true;
  } catch (_) {
    // fallback for non-secure contexts / older browsers
    const ta = document.createElement("textarea");
    ta.value = curl; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { copied = document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
  }
  const b = $("copyCurl"), label = b.textContent;
  b.textContent = copied ? "✓ copied" : "⧉ copy failed";
  b.disabled = true;
  setTimeout(() => { b.textContent = label; b.disabled = false; }, 1300);
};

/* ============================ backend warm-up ============================ */
/* Free Render instances sleep; ping /healthz immediately so the dyno is
   spinning up while the visitor is busy with the guided tour. */
async function warmUp() {
  setWarm("amber", "waking backend…");
  const start = Date.now();
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      const res = await fetch(cfg.base + "/healthz", { cache: "no-store" });
      if (res.ok) {
        const secs = ((Date.now() - start) / 1000).toFixed(1);
        setWarm("green", `backend online · ${secs}s`);
        loadFilter({ quiet: true });   // pull real state once it's up
        return;
      }
    } catch (_) { /* cold start: keep trying */ }
    await sleep(2500);
  }
  setWarm("red", "backend unreachable");
}
function setWarm(color, text) {
  const d = $("warmDot");
  if (d) d.className = "dot " + color + (color !== "green" ? " pulse" : "");
  const t = $("warmText");
  if (t) t.textContent = text;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ============================ guided spotlight tour ============================ */
const TOUR = [
  { sel: "#bitgrid", place: "left", title: "1. the filter",
    text: 'This grid <b>is</b> the whole database: just bits, no names stored. Every username maps to a handful of cells. <span class="g">green</span> = lit.' },
  { sel: "#username", place: "top", title: "2. claim a username",
    text: 'Type a username and hit <b>CLAIM IT</b> — watch its bits <b>ignite</b>. That\'s the entire write path: k hashes, k bits.' },
  { sel: "#checkBtn", place: "top", title: "3. check availability",
    text: 'Now <b>CHECK</b> any name. One probed cell empty → <span class="g">DEFINITELY available</span>. All lit → <span class="y">probably taken</span>.' },
  { sel: "#seedRow", place: "right", title: "4. crowd it",
    text: 'Seed <b>random users</b> and watch the grid fill up. More lit bits → higher odds the filter <i>bluffs</i> about names nobody owns.' },
  { sel: "#huntBtn", place: "top", last: true, title: "5. catch it lying →",
    text: 'The famous flaw: <span class="m"><b>false positives</b></span>. This button checks made-up names until the filter claims one is taken. Go catch it!' }
];

let tIdx = 0, tEls = null, tTarget = null;

function buildTour() {
  const block = document.createElement("div"); block.className = "tour-block";
  const spot = document.createElement("div");  spot.className = "tour-spot";
  const tip = document.createElement("div");   tip.className = "tour-tip";
  document.body.append(block, spot, tip);
  return { block, spot, tip };
}

function startTour() {
  if (!tEls) tEls = buildTour();
  tIdx = 0;
  for (const k of ["block", "spot", "tip"]) tEls[k].style.display = "block";
  window.addEventListener("resize", positionTour);
  window.addEventListener("scroll", positionTour, true);
  showTourStep();
}

function endTour() {
  try { localStorage.setItem("bf_seen", "1"); } catch (_) {}
  if (tTarget) tTarget.classList.remove("tour-highlight");
  tTarget = null;
  if (tEls) for (const k of ["block", "spot", "tip"]) tEls[k].style.display = "none";
  window.removeEventListener("resize", positionTour);
  window.removeEventListener("scroll", positionTour, true);
}

function showTourStep() {
  const step = TOUR[tIdx];
  if (tTarget) tTarget.classList.remove("tour-highlight");
  tTarget = document.querySelector(step.sel);
  if (!tTarget) { // target missing — skip gracefully
    if (tIdx < TOUR.length - 1) { tIdx++; return showTourStep(); }
    return endTour();
  }
  tTarget.scrollIntoView({ block: "center", inline: "nearest" });
  tTarget.classList.add("tour-highlight");

  const dots = TOUR.map((_, i) => `<span class="${i === tIdx ? "on" : ""}"></span>`).join("");
  tEls.tip.innerHTML =
    `<h3><span class="prompt">$</span>${step.title}</h3>` +
    `<p>${step.text}</p>` +
    `<div class="tour-foot"><div class="tour-dots">${dots}</div><div class="tour-acts">` +
      `<button class="btn ghost tiny" id="tourSkip">skip</button>` +
      (tIdx > 0 ? `<button class="btn ghost tiny" id="tourBack">back</button>` : ``) +
      `<button class="btn primary tiny" id="tourNext">${step.last ? "got it ✓" : "next →"}</button>` +
    `</div></div>`;

  $("tourSkip").onclick = endTour;
  const back = document.getElementById("tourBack");
  if (back) back.onclick = () => { tIdx--; showTourStep(); };
  $("tourNext").onclick = () => {
    if (tIdx < TOUR.length - 1) { tIdx++; showTourStep(); } else endTour();
  };
  // last step: clicking the real hunt button also ends the tour
  if (step.last) tTarget.addEventListener("click", endTour, { once: true });

  requestAnimationFrame(positionTour);
}

function positionTour() {
  if (!tTarget || !tEls) return;
  const r = tTarget.getBoundingClientRect();
  const pad = 7;
  Object.assign(tEls.spot.style, {
    top: (r.top - pad) + "px",
    left: (r.left - pad) + "px",
    width: (r.width + pad * 2) + "px",
    height: (r.height + pad * 2) + "px"
  });

  const tip = tEls.tip;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight, gap = 14;
  const place = TOUR[tIdx].place || "bottom";
  let top, left;
  if (place === "right" && r.right + tw + gap < vw)      { left = r.right + gap;  top = r.top; }
  else if (place === "left" && r.left - tw - gap > 0)    { left = r.left - tw - gap; top = r.top; }
  else if (place === "top")                              { top = r.top - th - gap; left = r.left; }
  else                                                   { top = r.bottom + gap; left = r.left; }
  left = Math.max(12, Math.min(left, vw - tw - 12));
  top  = Math.max(12, Math.min(top,  vh - th - 12));
  tip.style.left = left + "px";
  tip.style.top = top + "px";
}

$("helpBtn").onclick = startTour;

/* ============================ boot ============================ */
buildGrid();                    // empty grid immediately (default geometry)
paintGrid();
$("gridCaption").textContent = `— ${filter.m} bits · ${filter.k} hashes per name`;
warmUp();                       // start warming the dyno immediately
let seen = false;
try { seen = !!localStorage.getItem("bf_seen"); } catch (_) {}
if (!seen) startTour();         // first-time visitors get the tour while Render wakes up
