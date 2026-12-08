import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, onSnapshot, serverTimestamp } from "firebase/firestore";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { firebaseConfig, GEMINI_MODEL, CLAUDE_MODEL, RECAPTCHA_ENTERPRISE_SITE_KEY } from "./config.js";

const app = initializeApp(firebaseConfig);
if (RECAPTCHA_ENTERPRISE_SITE_KEY) {
  try { initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_SITE_KEY), isTokenAutoRefreshEnabled: true }); } catch (e) { console.warn("App Check", e); }
}
const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
let gemini = null;
function geminiModel() {
  if (!gemini) {
    const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: !!RECAPTCHA_ENTERPRISE_SITE_KEY });
    gemini = getGenerativeModel(ai, { model: GEMINI_MODEL, generationConfig: { responseMimeType: "application/json", temperature: 0.1 } });
  }
  return gemini;
}

/* ---------------- constants & helpers ---------------- */
const DAY = 864e5, LOWD = 3, $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CATS = [
  { k: "food", l: "Food", c: "#e4572e", subs: [["fruits", "Fruits", 7], ["vegetables", "Vegetables", 6], ["meat", "Meat & seafood", 5], ["dairy", "Dairy & eggs", 10], ["canned", "Canned goods", 45], ["grains", "Rice, pasta & grains", 30], ["bakery", "Bread & bakery", 5], ["snacks", "Snacks", 10], ["beverages", "Beverages", 14], ["condiments", "Condiments & spices", 60], ["frozen", "Frozen food", 30]] },
  { k: "kitchen", l: "Kitchen", c: "#d08c0b", subs: [["dishwashing", "Dishwashing", 30], ["wraps", "Foil, wraps & bags", 45], ["paper", "Paper towels & napkins", 21], ["cooking", "Cooking oil & gas", 30]] },
  { k: "bathroom", l: "Bathroom", c: "#1b998b", subs: [["toiletries", "Shampoo & soap", 40], ["oral", "Oral care", 30], ["tissue", "Toilet paper & tissue", 14]] },
  { k: "cleaning", l: "Cleaning", c: "#2e86de", subs: [["surface", "Surface cleaners", 45], ["laundry", "Laundry", 30], ["trash", "Trash bags", 30]] },
  { k: "health", l: "Health & care", c: "#9b5de5", subs: [["meds", "Medicine & vitamins", 30], ["personal", "Personal care", 30]] },
  { k: "pets", l: "Pet supplies", c: "#b5651d", subs: [["petfood", "Pet food", 30], ["petcare", "Pet care", 45]] },
  { k: "other", l: "Other", c: "#7a7469", subs: [["misc", "Miscellaneous", 30]] }];
const SUB = {}; CATS.forEach(c => c.subs.forEach(([k, l, d]) => SUB[c.k + "/" + k] = { top: c, l, d }));
const UNITS = ["pcs", "packs", "kg", "g", "L", "mL", "cans", "bottles", "rolls", "boxes", "sachets", "bars"];
const pad = n => String(n).padStart(2, "0");
const ymd = t => { const d = new Date(t); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const sod = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fdate = t => new Date(t).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const fq = n => n >= 100 ? Math.round(n).toString() : n >= 10 ? n.toFixed(1).replace(/\.0$/, "") : (n.toFixed(2).replace(/\.?0+$/, "") || "0");
const key = n => String(n).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
const nid = () => "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function dur(d) { if (!isFinite(d)) return "no burn set"; let s = Math.max(0, Math.floor(d * 86400)); const D = Math.floor(s / 86400); s -= D * 86400; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60; return (D ? D + "d " : "") + pad(h) + ":" + pad(m) + ":" + pad(s); }
const CODE_CH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => CODE_CH[b % CODE_CH.length]).join("");
const show = id => ["#gate", "#onb", "#app"].forEach(s => $(s).hidden = s !== id);

/* ---------------- state ---------------- */
let user = null, hid = null, house = null, members = [], items = [], rates = {}, offset = 0, cat = "all", q = "", sort = "soon";
let editing = null, restocking = null, lastDel = null, prevSt = {}, unsubs = [], loaded = false;
const now = () => Date.now() + offset * DAY;
const hpath = (...p) => ["households", hid, ...p];

function calc(it, t = now()) {
  const rem = Math.max(0, it.q0 - it.rate * (t - it.t0) / DAY);
  const left = it.rate > 0 ? rem / it.rate : Infinity;
  const pct = it.full > 0 ? Math.min(1, rem / it.full) : 0;
  const ed = it.exp ? Math.round((pd(it.exp) - sod(t)) / DAY) : null;
  let st = "ok";
  if (ed !== null && ed < 0) st = "expired"; else if (rem <= 1e-6) st = "out"; else if (left <= LOWD || (ed !== null && ed <= LOWD)) st = "low";
  return { rem, left, pct, ed, st };
}

/* ---------------- auth & household ---------------- */
$("#bGoogle").addEventListener("click", async () => {
  $("#gErr").textContent = "";
  const p = new GoogleAuthProvider();
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/cancelled-popup-request"].includes(e.code)) { try { await signInWithRedirect(auth, p); } catch (e2) { $("#gErr").textContent = msg(e2); } }
    else if (e.code !== "auth/popup-closed-by-user") $("#gErr").textContent = msg(e);
  }
});
getRedirectResult(auth).catch(e => { $("#gErr").textContent = msg(e); });
const msg = e => (e && (e.code ? e.code.replace(/^[a-z-]+\//, "").replace(/-/g, " ") : e.message)) || "Something went wrong";

onAuthStateChanged(auth, async u => {
  user = u; detach();
  if (!u) { show("#gate"); return; }
  $("#oWho").innerHTML = "Signed in as " + esc(u.email || u.displayName) + " · <button id=\"oOut\">Sign out</button>";
  $("#oOut").onclick = () => signOut(auth);
  try {
    const us = await getDoc(doc(db, "users", u.uid));
    const h = us.exists() ? us.data().hid : null;
    if (h) {
      const m = await getDoc(doc(db, "households", h, "members", u.uid));
      if (m.exists()) { attach(h); return; }
    }
  } catch (e) { console.warn(e); }
  show("#onb");
});

$("#fCreate").addEventListener("submit", async e => {
  e.preventDefault(); $("#oErr").textContent = "";
  const name = $("#hName").value.trim(); if (!name) return;
  const h = doc(collection(db, "households")).id, code = newCode(), b = writeBatch(db);
  b.set(doc(db, "households", h), { name, owner: user.uid, code, created: serverTimestamp() });
  b.set(doc(db, "households", h, "members", user.uid), profile("owner"));
  b.set(doc(db, "invites", code), { hid: h, by: user.uid, created: serverTimestamp() });
  b.set(doc(db, "users", user.uid), { hid: h });
  try { await b.commit(); attach(h); toast("Household created. Invite others from the Household button."); } catch (err) { $("#oErr").textContent = "Could not create household: " + msg(err); }
});
$("#fJoin").addEventListener("submit", async e => {
  e.preventDefault(); $("#oErr").textContent = "";
  const code = $("#jCode").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  try {
    const inv = await getDoc(doc(db, "invites", code));
    if (!inv.exists()) { $("#oErr").textContent = "That invite code wasn't found. Check it with the person who shared it."; return; }
    const h = inv.data().hid, b = writeBatch(db);
    b.set(doc(db, "households", h, "members", user.uid), Object.assign(profile("member"), { code }));
    b.set(doc(db, "users", user.uid), { hid: h });
    await b.commit(); attach(h); toast("Welcome! You've joined the household.");
  } catch (err) { $("#oErr").textContent = "Could not join: " + msg(err); }
});
const profile = role => ({ name: user.displayName || user.email || "Member", email: user.email || "", role, joined: serverTimestamp() });

function attach(h) {
  hid = h; loaded = false; show("#app"); render();
  const err = e => { console.warn(e); $("#sync").textContent = "Can't reach your household data (" + msg(e) + ")"; };
  unsubs.push(onSnapshot(doc(db, ...hpath()), s => { house = s.data() || null; if (!house) return; $("#hhName").textContent = house.name; document.title = house.name + " · Inventory"; syncLine(s.metadata.fromCache); }, err));
  unsubs.push(onSnapshot(collection(db, ...hpath("members")), s => { members = s.docs.map(d => Object.assign({ id: d.id }, d.data())); syncLine(s.metadata.fromCache); }, err));
  unsubs.push(onSnapshot(collection(db, ...hpath("items")), { includeMetadataChanges: true }, s => { items = s.docs.map(d => Object.assign({}, d.data(), { id: d.id })); loaded = true; syncLine(s.metadata.fromCache || s.metadata.hasPendingWrites); render(); }, err));
  unsubs.push(onSnapshot(collection(db, ...hpath("rates")), s => { const r = {}; s.docs.forEach(d => r[d.id] = d.data()); rates = r; }, () => {}));
}
function detach() { unsubs.forEach(u => u()); unsubs = []; hid = null; house = null; items = []; members = []; rates = {}; }
function syncLine(pending) { $("#sync").textContent = members.length + " member" + (members.length === 1 ? "" : "s") + " · " + (navigator.onLine ? (pending ? "syncing…" : "synced live") : "offline, will sync later"); }
addEventListener("online", () => { $("#offline").classList.remove("on"); syncLine(false); });
addEventListener("offline", () => { $("#offline").classList.add("on"); syncLine(true); });
if (!navigator.onLine) $("#offline").classList.add("on");

/* ---------------- storage ---------------- */
function save(it) {
  const i = items.findIndex(x => x.id === it.id); if (i < 0) items.push(it); else items[i] = it; render();
  setDoc(doc(db, ...hpath("items", it.id)), it).catch(e => toast("Could not save: " + msg(e)));
}
function remove(id) {
  items = items.filter(x => x.id !== id); render();
  deleteDoc(doc(db, ...hpath("items", id))).catch(e => toast("Could not delete: " + msg(e)));
}
function saveRate(k, v) { rates[k] = v; setDoc(doc(db, ...hpath("rates", k)), v).catch(() => {}); }

/* ---------------- learning ---------------- */
function teach(it, actual, t) {
  const el = (t - it.t0) / DAY;
  if (el >= 0.25 && it.rate > 0) {
    const obs = Math.max((it.q0 - actual) / el, it.rate * 0.2);
    it.rate = it.rate * 0.4 + obs * 0.6; it.n = (it.n || 0) + 1;
    saveRate(key(it.name), { dpu: 1 / it.rate, n: it.n, at: t });
  }
  it.q0 = actual; it.t0 = t; if (actual > it.full) it.full = actual;
}
function suggest(name, catv, qty) {
  const r = rates[key(name)];
  if (r && r.dpu > 0) return { days: +(qty * r.dpu).toFixed(1), hint: "Learned from your own use (" + r.n + "×)" };
  const s = SUB[catv]; return { days: s ? s.d : 30, hint: s ? "Typical for " + s.l.toLowerCase() : "" };
}

/* ---------------- render ---------------- */
function stats() {
  const c = items.map(it => calc(it));
  const low = c.filter(x => x.st === "low").length, out = c.filter(x => x.st === "out" || x.st === "expired").length, exp = c.filter(x => x.ed !== null && x.ed >= 0 && x.ed <= LOWD).length;
  $("#stats").innerHTML = `<div><b>${items.length}</b><span>Items tracked</span></div><div class="w"><b>${low}</b><span>Low (≤${LOWD} days left)</span></div><div class="r"><b>${out}</b><span>Out or expired</span></div><div class="w"><b>${exp}</b><span>Expiring in ${LOWD} days</span></div>`;
  const n = low + out; $("#shopN").textContent = n ? "(" + n + ")" : "";
  if ("setAppBadge" in navigator) { try { n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch (e) {} }
}
function timeline() {
  const t = now(), base = sod(t), cols = Array.from({ length: 14 }, () => []);
  items.forEach(it => {
    const c = calc(it, t);
    if (c.st === "out" || c.st === "expired") cols[0].push({ it, k: "out", l: c.st === "out" ? "out" : "expired" });
    else { const i = Math.floor((t + c.left * DAY - base) / DAY); if (i >= 0 && i < 14) cols[i].push({ it, k: "run", l: "runs out" }); if (c.ed !== null && c.ed >= 0 && c.ed < 14) cols[c.ed].push({ it, k: "exp", l: "expires" }); }
  });
  cols.forEach((a, i) => { const seen = new Set(); cols[i] = a.filter(x => !seen.has(x.it.id) && seen.add(x.it.id)); });
  $("#tl").innerHTML = cols.map((a, i) => `<div class="day${i === 0 ? " today" : ""}"><h5>${i === 0 ? (offset ? "Preview day" : "Today") : i === 1 ? "Tomorrow" : fdate(base + i * DAY + 3600e3)}</h5>${a.slice(0, 4).map(x => `<button class="${x.k}" data-go="${esc(x.it.id)}" title="${esc(x.it.name)} ${x.l}">${esc(x.it.name)}</button>`).join("")}${a.length > 4 ? `<div class="more">+${a.length - 4} more</div>` : ""}</div>`).join("");
}
function chips() {
  const cnt = {}; items.forEach(it => { const s = SUB[it.cat]; const k = s ? s.top.k : "other"; cnt[k] = (cnt[k] || 0) + 1; });
  const lowN = items.filter(it => calc(it).st !== "ok").length;
  const b = (k, l, c, n) => `<button data-cat="${k}" aria-pressed="${cat === k}" style="--c:${c}">${c ? "<i></i>" : ""}${l} <small>${n}</small></button>`;
  $("#chips").innerHTML = b("all", "All", "", items.length) + b("attn", "Needs attention", "var(--flame)", lowN) + CATS.filter(c => cnt[c.k]).map(c => b(c.k, c.l, c.c, cnt[c.k])).join("");
}
function card(it) {
  const c = calc(it), s = SUB[it.cat] || SUB["other/misc"], ro = offset > 0;
  const tag = { low: "Low", out: "Out of stock", expired: "Expired" }[c.st] || "";
  const ex = c.ed === null ? "" : c.ed < 0 ? `<p class="exp x">Expired ${fdate(pd(it.exp))}</p>` : `<p class="exp${c.ed <= LOWD ? " w" : ""}">${c.ed === 0 ? "Expires today" : c.ed === 1 ? "Expires tomorrow" : "Expires in " + c.ed + " days · " + fdate(pd(it.exp))}</p>`;
  return `<article class="card s-${c.st}${c.rem <= 1e-6 ? " used" : ""}" id="c-${esc(it.id)}" data-id="${esc(it.id)}" style="--c:${s.top.c}">
 <div class="ct"><span class="sw" aria-hidden="true">${esc((it.name || "?").trim().charAt(0).toUpperCase())}</span><div><h4>${esc(it.name)}</h4><p>${esc(s.l)} · bought ${esc(fdate(pd(it.bought || ymd(it.t0))))}</p></div><span class="tag">${tag}</span></div>
 <div class="fuse" role="meter" aria-label="${esc(it.name)} remaining" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(c.pct * 100)}"><i style="width:${(c.pct * 100).toFixed(3)}%"></i></div>
 <div class="nums"><span><b class="rem">${fq(c.rem)}</b> of ${fq(it.full)} ${esc(it.unit)}</span><span class="pct">${(c.pct * 100).toFixed(1)}%</span></div>
 <p class="eta">${c.rem <= 1e-6 ? "Used up — time to restock" : `Runs out in <b class="cd">${dur(c.left)}</b> · ${fdate(now() + c.left * DAY)}`}</p>${ex}
 ${it.n ? `<span class="learn">Pace learned from ${it.n} update${it.n > 1 ? "s" : ""} · about ${fq(it.rate)} ${esc(it.unit)}/day</span>` : `<span class="learn">Using ${fq(it.rate)} ${esc(it.unit)}/day (estimate)</span>`}
 <div class="ca"><button data-act="out" ${ro || c.rem <= 1e-6 ? "disabled" : ""}>Ran out</button><button data-act="re" ${ro ? "disabled" : ""}>Restock</button><button data-act="edit" ${ro ? "disabled" : ""}>Edit</button></div></article>`;
}
function render() {
  if (!hid) return;
  stats(); timeline(); chips();
  $("#sampl").classList.toggle("on", items.some(x => x.sample));
  $("#names").innerHTML = [...new Set(Object.keys(rates).concat(items.map(x => x.name)))].slice(0, 200).map(n => `<option value="${esc(n)}">`).join("");
  if (!loaded) { $("#list").innerHTML = '<div class="empty"><h3>Loading your inventory…</h3></div>'; return; }
  let a = items.map(it => ({ it, c: calc(it) }));
  if (q) a = a.filter(x => (x.it.name + " " + (SUB[x.it.cat]?.l || "") + " " + (x.it.note || "")).toLowerCase().includes(q));
  if (cat === "attn") a = a.filter(x => x.c.st !== "ok"); else if (cat !== "all") a = a.filter(x => (SUB[x.it.cat]?.top.k || "other") === cat);
  const rank = { expired: 0, out: 1, low: 2, ok: 3 };
  const so = { soon: (x, y) => rank[x.c.st] - rank[y.c.st] || Math.min(x.c.left, x.c.ed ?? 1e9) - Math.min(y.c.left, y.c.ed ?? 1e9), name: (x, y) => x.it.name.localeCompare(y.it.name), new: (x, y) => (y.it.created || 0) - (x.it.created || 0), pct: (x, y) => y.c.pct - x.c.pct }[sort];
  a.sort(so); prevSt = {}; a.forEach(x => prevSt[x.it.id] = x.c.st);
  if (!items.length) { $("#list").innerHTML = `<div class="empty"><h3>Your shelves are empty</h3><p>Add your first item, scan a receipt, or load a few sample items to see how burning works.</p><div class="acts"><button class="pri" data-empty="add">Add item</button><button data-empty="scan">Scan receipt</button><button data-empty="sample">Load sample items</button></div></div>`; return; }
  if (!a.length) { $("#list").innerHTML = '<div class="empty"><h3>Nothing matches</h3><p>Try another search or category.</p></div>'; return; }
  const groups = CATS.map(c => ({ c, a: a.filter(x => (SUB[x.it.cat]?.top.k || "other") === c.k) })).filter(g => g.a.length);
  $("#list").innerHTML = groups.map(g => `<section class="shelf" style="--c:${g.c.c}"><h3>${g.c.l} <small>${g.a.length} item${g.a.length > 1 ? "s" : ""}</small></h3><div class="grid">${g.a.map(x => card(x.it)).join("")}</div></section>`).join("");
}
function tick() {
  if (!hid || document.hidden) return;
  const t = now(); let changed = false;
  document.querySelectorAll(".card").forEach(el => {
    const it = items.find(x => x.id === el.dataset.id); if (!it) return; const c = calc(it, t);
    if (prevSt[it.id] !== c.st) changed = true;
    el.querySelector(".fuse i").style.width = (c.pct * 100).toFixed(3) + "%";
    el.querySelector(".rem").textContent = fq(c.rem); el.querySelector(".pct").textContent = (c.pct * 100).toFixed(1) + "%";
    const cd = el.querySelector(".cd"); if (cd) cd.textContent = dur(c.left);
  });
  if (changed) render();
}

/* ---------------- sample items ---------------- */
function loadSamples() {
  const t = Date.now();
  const rows = [["Eggs", "food/dairy", "pcs", 12, 14, 9, null], ["Bananas", "food/fruits", "pcs", 8, 6, 4, 6], ["Chicken breast", "food/meat", "kg", 1, 4, 2, 3], ["Corned beef", "food/canned", "cans", 6, 45, 10, null], ["Jasmine rice", "food/grains", "kg", 10, 30, 27, null], ["Fresh milk", "food/dairy", "L", 2, 5, 3, 5], ["Soy sauce", "food/condiments", "bottles", 1, 60, 12, null], ["Dishwashing liquid", "kitchen/dishwashing", "bottles", 1, 30, 20, null], ["Toilet paper", "bathroom/tissue", "rolls", 12, 14, 12, null], ["Shampoo", "bathroom/toiletries", "bottles", 1, 40, 8, null], ["Laundry detergent", "cleaning/laundry", "packs", 1, 30, 5, null]];
  rows.forEach(([name, c, unit, qn, last, ago, exp], i) => { const t0 = t - ago * DAY; save({ id: "sample" + i, name, cat: c, unit, full: qn, q0: qn, t0, rate: qn / last, n: 0, created: t - i * 1000, bought: ymd(t0), exp: exp ? ymd(t0 + exp * DAY) : "", price: null, note: "", sample: true }); });
}

/* ---------------- item form ---------------- */
const catOpts = CATS.map(c => `<optgroup label="${c.l}">${c.subs.map(([k, l]) => `<option value="${c.k}/${k}">${l}</option>`).join("")}</optgroup>`).join("");
$("#iCat").innerHTML = catOpts;
$("#iUnit").innerHTML = UNITS.map(u => `<option>${u}</option>`).join("");
let lastTouched = false;
function refreshSuggest() {
  if (editing) return;
  const name = $("#iName").value, qty = +$("#iQty").value || 1, s = suggest(name, $("#iCat").value, qty);
  if (!lastTouched) $("#iLast").value = s.days; $("#iHint").textContent = lastTouched ? "Your own estimate" : s.hint;
  const ex = items.find(x => key(x.name) === key(name)), m = $("#iMerge");
  if (ex && name.trim()) { m.hidden = false; m.textContent = 'You already track "' + ex.name + '". Saving will restock it with this quantity instead of adding a duplicate.'; } else m.hidden = true;
  if (ex && !$("#iName").dataset.filled) { $("#iCat").value = ex.cat; $("#iUnit").value = ex.unit; $("#iName").dataset.filled = 1; }
}
function openItem(it) {
  editing = it || null; lastTouched = !!it; $("#iName").dataset.filled = "";
  $("#iTitle").textContent = it ? "Edit " + it.name : "Add item";
  $("#iName").value = it ? it.name : ""; $("#iCat").value = it ? it.cat : "food/fruits"; $("#iQty").value = it ? fq(it.full) : 1; $("#iUnit").value = it ? it.unit : "pcs";
  $("#iBought").value = it ? (it.bought || ymd(it.t0)) : ymd(Date.now()); $("#iExp").value = it?.exp || ""; $("#iPrice").value = it?.price ?? ""; $("#iNote").value = it?.note || "";
  $("#iLeftW").hidden = !it; $("#iDel").hidden = !it; $("#iMerge").hidden = true;
  if (it) { const c = calc(it, Date.now()); $("#iLeft").value = fq(c.rem); $("#iLast").value = +(it.full / it.rate).toFixed(1); $("#iHint").textContent = "Days a full " + fq(it.full) + " " + it.unit + " lasts"; } else refreshSuggest();
  $("#dItem").showModal(); if (!it) $("#iName").focus();
}
["#iName", "#iCat", "#iQty"].forEach(s => $(s).addEventListener("input", refreshSuggest));
$("#iLast").addEventListener("input", () => { lastTouched = true; $("#iHint").textContent = "Your own estimate"; });
$("#fItem").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("#iName").value.trim(), qty = +$("#iQty").value, last = +$("#iLast").value, t = Date.now();
  if (!name || !(qty > 0) || !(last > 0)) { toast("Please fill name, quantity and days"); return; }
  const base = { name, cat: $("#iCat").value, unit: $("#iUnit").value, exp: $("#iExp").value || "", price: $("#iPrice").value === "" ? null : +$("#iPrice").value, note: $("#iNote").value.trim(), bought: $("#iBought").value || ymd(t) };
  if (editing) {
    const it = Object.assign({}, editing, base);
    const left = $("#iLeft").value === "" ? null : +$("#iLeft").value, cur = calc(editing, t).rem;
    if (Math.abs(qty - editing.full) > 1e-9) it.full = qty;
    const newRate = it.full / last;
    if (Math.abs(newRate - editing.rate) / editing.rate > 0.01) { it.q0 = cur; it.t0 = t; it.rate = newRate; }
    if (left !== null && Math.abs(left - cur) > 0.005) { teach(it, left, t); toast("Thanks — pace updated to about " + fq(it.rate) + " " + it.unit + "/day"); }
    delete it.sample; save(it);
  } else {
    const ex = items.find(x => key(x.name) === key(name));
    if (ex) { doRestock(ex, qty, base.exp); $("#dItem").close(); return; }
    const bt = pd(base.bought), t0 = bt < sod(t) ? bt : t;
    save(Object.assign(base, { id: nid(), full: qty, q0: qty, t0, rate: qty / last, n: 0, created: t, by: user.uid })); toast("Added " + name);
  }
  $("#dItem").close();
});
$("#iDel").addEventListener("click", () => { const it = editing; $("#dItem").close(); lastDel = it; remove(it.id); toast("Deleted " + it.name, true); });

/* ---------------- restock / ran out ---------------- */
function doRestock(it, qty, exp) {
  const t = Date.now(), c = calc(it, t), n = Object.assign({}, it);
  n.q0 = c.rem + qty; n.t0 = t; n.full = n.q0; n.bought = ymd(t); if (exp) n.exp = exp; else if (it.exp && c.ed <= LOWD) n.exp = ""; delete n.sample;
  save(n); toast("Restocked " + it.name + " to " + fq(n.q0) + " " + it.unit);
}
$("#fRe").addEventListener("submit", e => { e.preventDefault(); const v = +$("#rQty").value; if (v > 0) doRestock(restocking, v, $("#rExp").value); $("#dRe").close(); });
function openRe(it) {
  restocking = it; const c = calc(it, Date.now()); $("#rTitle").textContent = "Restock " + it.name; $("#rQty").value = fq(it.full); $("#rUnit").textContent = it.unit; $("#rExp").value = "";
  $("#rInfo").textContent = "You have about " + fq(c.rem) + " " + it.unit + " left. The new amount is added on top and the fuse refills."; $("#dRe").showModal();
}
function ranOut(it) { const n = Object.assign({}, it), t = Date.now(); teach(n, 0, t); delete n.sample; save(n); toast(it.name + " marked out. Pace now ~" + fq(n.rate) + " " + it.unit + "/day"); }

/* ---------------- receipt reading ---------------- */
let rBlob = null, rRows = [];
const claudeKey = () => { try { return localStorage.getItem("shi-claude-key") || ""; } catch (e) { return ""; } };
async function shrink(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise(r => cv.toBlob(r, "image/jpeg", .86));
}
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
async function pick(file) {
  if (!file) return; if (!/^image\//.test(file.type) && !/\.(heic|heif)$/i.test(file.name)) { $("#sMsg").textContent = "Please use a photo of the receipt."; return; }
  try { rBlob = await shrink(file); } catch (e) { $("#sMsg").textContent = "Could not open that image. Try a JPG or PNG (or a screenshot of it)."; return; }
  const img = $("#sImg"); img.src = URL.createObjectURL(rBlob); img.hidden = false; $("#sMsg").textContent = (file.name || "Photo") + " · ready"; $("#sRead").disabled = false;
}
["#sFile", "#sCam", "#sPick"].forEach(s => $(s).addEventListener("change", e => pick(e.target.files[0])));
const dp = $("#drop"); dp.addEventListener("dragover", e => { e.preventDefault(); dp.classList.add("over"); }); dp.addEventListener("dragleave", () => dp.classList.remove("over"));
dp.addEventListener("drop", e => { e.preventDefault(); dp.classList.remove("over"); pick(e.dataTransfer.files[0]); });
function parseJ(t) { const s = String(t), a = s.indexOf("{"), b = s.lastIndexOf("}"); return JSON.parse(s.slice(a, b + 1)); }
const CATLIST = Object.entries(SUB).map(([k, v]) => k + " = " + v.l).join("; ");
const PROMPT = `You convert a photo of a shopping receipt into home-inventory rows. Reply with ONLY a JSON object, no prose:
{"store":string|null,"date":"YYYY-MM-DD"|null,"items":[{"name":string,"category":string,"qty":number,"unit":string,"price":number|null,"lastsDays":number,"expiresInDays":number|null}]}
Rules:
- One row per purchased product. Skip totals, subtotals, tax/VAT, change, discounts, points, bag fees and payment lines.
- Expand cryptic abbreviations to a plain everyday product name (e.g. "BNLS CHKN BRST" -> "Chicken breast", "SAFEGRD BAR" -> "Safeguard soap bar"). Keep a short brand when useful.
- qty = number of units actually bought (multiply quantity columns; "EGGS 12S" x1 -> qty 12 unit "pcs"). For weighed goods use kg or g.
- unit must be one of: ${UNITS.join(", ")}.
- category must be one of these keys: ${CATLIST}.
- lastsDays = realistic days a household of 3-4 people takes to use up that quantity.
- expiresInDays only for perishables (fresh produce, meat, fish, dairy, bread); otherwise null.
- price = line total in the receipt's currency, or null.
If the image is not a receipt, return {"store":null,"date":null,"items":[]}.`;
async function readWithGemini(data) {
  const r = await geminiModel().generateContent([PROMPT, { inlineData: { data, mimeType: "image/jpeg" } }]);
  return parseJ(r.response.text());
}
async function readWithClaude(data, k) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": k, "anthropic-version": "2023-06-01", "content-type": "application/json", "anthropic-dangerous-direct-browser-access": "true" },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 4000, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data } }, { type: "text", text: PROMPT }] }] })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || ("Claude error " + res.status));
  return parseJ((j.content || []).filter(c => c.type === "text").map(c => c.text).join(""));
}
$("#sRead").addEventListener("click", async () => {
  if (!rBlob) return; const bt = $("#sRead"), st = $("#sStream"), k = claudeKey();
  if (!navigator.onLine) { st.style.display = "block"; st.textContent = "Receipt reading needs an internet connection."; return; }
  bt.disabled = true; bt.textContent = "Reading…"; st.style.display = "block"; st.textContent = (k ? "Claude" : "Gemini") + " is reading the receipt. This takes a few seconds…";
  try {
    const data = await b64(rBlob);
    const r = k ? await readWithClaude(data, k) : await readWithGemini(data);
    if (!r || !Array.isArray(r.items) || !r.items.length) throw new Error("No items were found on that photo. Try a sharper, well-lit picture with the whole receipt in frame.");
    showReview(r); st.style.display = "none";
  } catch (e) {
    console.warn(e);
    const m = String(e.message || e);
    st.textContent = /quota|429|RESOURCE_EXHAUSTED/i.test(m) ? "The free receipt reader hit its limit for now. Try again later, or add items by hand." : /api.key|401|authentication/i.test(m) ? "Your Claude API key was rejected. Check it in Household → Receipt reading." : m;
  }
  bt.disabled = false; bt.textContent = "Read receipt";
});
function showReview(r) {
  const base = r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && pd(r.date) <= Date.now() ? r.date : ymd(Date.now());
  rRows = r.items.map(x => {
    const c = SUB[x.category] ? x.category : "other/misc", qty = +x.qty > 0 ? +x.qty : 1, learned = rates[key(x.name)];
    return { on: true, name: String(x.name || "Item").slice(0, 80), cat: c, qty, unit: UNITS.includes(x.unit) ? x.unit : "pcs", last: learned ? +(qty * learned.dpu).toFixed(1) : (+x.lastsDays > 0 ? +x.lastsDays : SUB[c].d), exp: x.expiresInDays !== null && Number.isFinite(+x.expiresInDays) ? ymd(pd(base) + (+x.expiresInDays) * DAY) : "", price: x.price !== null && Number.isFinite(+x.price) ? +x.price : null, bought: base };
  });
  $("#sMeta").textContent = (r.store ? r.store + " · " : "") + fdate(pd(base)) + " · " + rRows.length + " items found. Check and tweak anything before adding. Items you already track will be restocked.";
  $("#sRows").innerHTML = rRows.map((x, i) => { const ex = items.find(y => key(y.name) === key(x.name)); return `<tr data-i="${i}"><td><input type="checkbox" data-f="on" checked aria-label="Include"></td><td><input data-f="name" value="${esc(x.name)}">${ex ? '<span class="rtag">Restocks existing</span>' : ""}</td><td><select data-f="cat">${catOpts}</select></td><td><input class="n" data-f="qty" type="number" step="any" min="0" value="${x.qty}" inputmode="decimal"></td><td><select data-f="unit">${UNITS.map(u => `<option${u === x.unit ? " selected" : ""}>${u}</option>`).join("")}</select></td><td><input class="n" data-f="last" type="number" step="any" min="0.5" value="${x.last}" inputmode="decimal"></td><td><input data-f="exp" type="date" value="${x.exp}"></td></tr>`; }).join("");
  document.querySelectorAll("#sRows tr").forEach(tr => tr.querySelector("[data-f=cat]").value = rRows[+tr.dataset.i].cat);
  $("#sStep1").hidden = true; $("#sStep2").hidden = false;
}
$("#sRows").addEventListener("input", e => { const f = e.target.dataset.f, i = +e.target.closest("tr").dataset.i; if (!f) return; rRows[i][f] = f === "on" ? e.target.checked : (f === "qty" || f === "last") ? +e.target.value : e.target.value; });
$("#sAdd").addEventListener("click", () => {
  const t = Date.now(); let a = 0, r = 0;
  for (const x of rRows) {
    if (!x.on || !x.name.trim() || !(x.qty > 0)) continue; const ex = items.find(y => key(y.name) === key(x.name));
    if (ex) { doRestock(ex, x.qty, x.exp); r++; }
    else { const bt = pd(x.bought), t0 = bt < sod(t) ? bt : t; save({ id: nid(), name: x.name.trim(), cat: x.cat, unit: x.unit, full: x.qty, q0: x.qty, t0, rate: x.qty / (x.last > 0 ? x.last : SUB[x.cat].d), n: 0, created: t, bought: x.bought, exp: x.exp, price: x.price, note: "From receipt", by: user.uid }); a++; }
  }
  $("#dScan").close(); toast("Added " + a + " new item" + (a === 1 ? "" : "s") + (r ? ", restocked " + r : ""));
});
$("#sBack").addEventListener("click", resetScan);
function resetScan() {
  $("#sStep1").hidden = false; $("#sStep2").hidden = true; $("#sStream").style.display = "none"; $("#sImg").hidden = true; $("#sRead").disabled = true;
  $("#sMsg").textContent = "Drop a receipt photo here, or use the buttons below."; ["#sFile", "#sCam", "#sPick"].forEach(s => $(s).value = ""); rBlob = null;
  $("#sEngine").textContent = claudeKey() ? "Read by Claude using your own API key (set in Household)." : "Read for free by Gemini. The photo is sent once to be read and is never stored.";
}

/* ---------------- shopping list ---------------- */
const shopItems = () => items.map(it => ({ it, c: calc(it, Date.now()) })).filter(x => x.c.st !== "ok").sort((a, b) => a.c.left - b.c.left);
const shopText = () => "Shopping list" + (house ? " · " + house.name : "") + "\n" + shopItems().map(x => "☐ " + x.it.name + " — " + fq(x.it.full) + " " + x.it.unit).join("\n");
function openShop() {
  const a = shopItems();
  $("#shopL").innerHTML = a.length ? a.map(x => `<li><div><b>${esc(x.it.name)}</b> — ${fq(x.it.full)} ${esc(x.it.unit)}<small>${x.c.st === "out" ? "Out of stock" : x.c.st === "expired" ? "Expired" : x.c.ed !== null && x.c.ed <= LOWD && x.c.ed < x.c.left ? "Expires " + (x.c.ed === 0 ? "today" : "in " + x.c.ed + " day" + (x.c.ed === 1 ? "" : "s")) : x.c.left < 1 ? "Runs out within a day" : "Runs out in about " + Math.round(x.c.left) + " day" + (Math.round(x.c.left) === 1 ? "" : "s")}</small></div><button data-buy="${esc(x.it.id)}">Bought</button></li>`).join("") : "<li>Nothing to buy. Every fuse has more than 3 days left.</li>";
  $("#shopShare").hidden = !navigator.share; $("#dShop").showModal();
}
$("#shopL").addEventListener("click", e => { const b = e.target.closest("[data-buy]"); if (!b) return; const it = items.find(x => x.id === b.dataset.buy); $("#dShop").close(); if (it) openRe(it); });
$("#shopCopy").addEventListener("click", () => copy(shopText(), "Shopping list copied"));
$("#shopShare").addEventListener("click", () => navigator.share({ title: "Shopping list", text: shopText() }).catch(() => {}));
async function copy(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch (e) { toast("Couldn't copy. Long-press to copy instead."); } }

/* ---------------- household settings ---------------- */
const inviteText = () => `Join our home inventory "${house?.name || ""}": open ${location.origin}, sign in with Google, choose "Join with an invite code" and enter ${house?.code || ""}`;
function openSet() {
  $("#sName").value = house?.name || ""; $("#sCode").textContent = house?.code || "--------";
  const isOwner = house?.owner === user.uid;
  $("#sMembers").innerHTML = members.map(m => `<li><span>${esc(m.name)}${m.id === user.uid ? " (you)" : ""}<br><small>${esc(m.email)}</small></span><small>${m.role === "owner" ? "Owner" : "Member"}</small></li>`).join("");
  $("#sShare").hidden = !navigator.share; $("#sLeave").textContent = isOwner && members.length <= 1 ? "Delete household" : "Leave household";
  const k = claudeKey(); setEngine(!!k); $("#kKey").value = k;
  $("#dSet").showModal();
}
function setEngine(cla) { $("#eGem").setAttribute("aria-pressed", !cla); $("#eCla").setAttribute("aria-pressed", cla); $("#kWrap").hidden = !cla; }
$("#eGem").addEventListener("click", () => setEngine(false));
$("#eCla").addEventListener("click", () => setEngine(true));
$("#sCopy").addEventListener("click", () => copy(inviteText(), "Invite copied"));
$("#sShare").addEventListener("click", () => navigator.share({ title: "Join our home inventory", text: inviteText() }).catch(() => {}));
$("#sNew").addEventListener("click", async () => {
  const old = house?.code, code = newCode(), b = writeBatch(db);
  b.set(doc(db, "invites", code), { hid, by: user.uid, created: serverTimestamp() });
  b.update(doc(db, ...hpath()), { code });
  if (old) b.delete(doc(db, "invites", old));
  try { await b.commit(); $("#sCode").textContent = code; toast("New invite code made. The old one no longer works."); } catch (e) { toast("Could not change code: " + msg(e)); }
});
$("#sSave").addEventListener("click", async () => {
  const cla = $("#eCla").getAttribute("aria-pressed") === "true", k = $("#kKey").value.trim();
  try { if (cla && k) localStorage.setItem("shi-claude-key", k); else localStorage.removeItem("shi-claude-key"); } catch (e) {}
  const name = $("#sName").value.trim();
  if (name && name !== house?.name) { try { await updateDoc(doc(db, ...hpath()), { name }); } catch (e) { toast("Could not rename: " + msg(e)); return; } }
  $("#dSet").close(); toast(cla && !k ? "Add your Anthropic key to use Claude. Using Gemini for now." : "Saved");
});
$("#sOut").addEventListener("click", () => { $("#dSet").close(); signOut(auth); });
$("#sLeave").addEventListener("click", () => {
  const isOwner = house?.owner === user.uid, alone = members.length <= 1;
  if (isOwner && !alone) { toast("You own this household. Other members must leave first, or keep it and just sign out."); return; }
  confirmBox(alone ? "Delete household?" : "Leave household?", alone ? "This removes the household and its inventory for good. It can't be undone." : "You'll lose access to this inventory until someone shares an invite code with you again.", async () => {
    const h = hid, code = house?.code;
    try {
      if (alone && isOwner) {
        const b = writeBatch(db); items.forEach(it => b.delete(doc(db, "households", h, "items", it.id))); Object.keys(rates).forEach(k => b.delete(doc(db, "households", h, "rates", k)));
        if (code) b.delete(doc(db, "invites", code)); await b.commit();
        await deleteDoc(doc(db, "households", h, "members", user.uid)); await deleteDoc(doc(db, "households", h));
      } else await deleteDoc(doc(db, "households", h, "members", user.uid));
      await deleteDoc(doc(db, "users", user.uid));
      $("#dSet").close(); detach(); show("#onb");
    } catch (e) { toast("Could not leave: " + msg(e)); }
  });
});
function confirmBox(t, m, yes) { $("#cTitle").textContent = t; $("#cMsg").textContent = m; $("#cYes").onclick = () => { $("#dConfirm").close(); yes(); }; $("#cNo").onclick = () => $("#dConfirm").close(); $("#dConfirm").showModal(); }

/* ---------------- misc wiring ---------------- */
let tt; function toast(m, undo) { $("#toastT").textContent = m; $("#toastB").hidden = !undo; $("#toast").classList.add("on"); clearTimeout(tt); tt = setTimeout(() => $("#toast").classList.remove("on"), undo ? 7000 : 3400); }
$("#toastB").addEventListener("click", () => { if (lastDel) { save(lastDel); toast("Restored " + lastDel.name); lastDel = null; } });
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
$("#bAdd").addEventListener("click", () => openItem());
$("#bScan").addEventListener("click", () => { resetScan(); $("#dScan").showModal(); });
$("#bShop").addEventListener("click", openShop);
$("#bSet").addEventListener("click", openSet);
$("#bClear").addEventListener("click", () => { items.filter(x => x.sample).forEach(x => remove(x.id)); toast("Sample items removed"); });
$("#q").addEventListener("input", e => { q = e.target.value.toLowerCase().trim(); render(); });
$("#sort").addEventListener("change", e => { sort = e.target.value; render(); });
$("#chips").addEventListener("click", e => { const b = e.target.closest("[data-cat]"); if (b) { cat = b.dataset.cat; render(); } });
$("#tm").addEventListener("input", e => { offset = +e.target.value; $("#tmo").textContent = offset ? "+" + offset + " day" + (offset > 1 ? "s" : "") : "Today"; const p = $("#pv"); p.classList.toggle("on", offset > 0); p.textContent = offset ? "Previewing " + fdate(now()) + ": this is how your stock will look if usage continues. Editing is paused while previewing." : ""; render(); });
$("#list").addEventListener("click", e => {
  const em = e.target.closest("[data-empty]"); if (em) { ({ add: () => openItem(), scan: () => $("#bScan").click(), sample: loadSamples })[em.dataset.empty](); return; }
  const b = e.target.closest("[data-act]"); if (!b) return; const it = items.find(x => x.id === b.closest(".card").dataset.id); if (!it) return;
  ({ out: ranOut, re: openRe, edit: openItem })[b.dataset.act](it);
});
$("#tl").addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (!b) return; cat = "all"; q = ""; $("#q").value = ""; render(); const el = document.getElementById("c-" + b.dataset.go); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
setInterval(tick, 1000);
setInterval(() => { if (hid) { timeline(); stats(); } }, 60000);

if ("serviceWorker" in navigator && location.hostname !== "localhost") navigator.serviceWorker.register("/sw.js").catch(() => {});
