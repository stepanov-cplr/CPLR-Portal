/* Портал ЦППР: «Запитай у Миколи», звіти донорам, документи, карта експертиз. Версія 1.7.
   Жодних даних у цьому файлі немає: усе приходить із сервера після входу. */
"use strict";

// ══ НАЛАШТУВАННЯ ════════════════════════════════════════
// Адреса розгортання Apps Script (закінчується на /exec)
const API_URL = "https://script.google.com/macros/s/AKfycbxB64bylyS8qeaHMZmFIa4uxx3uSLUY9WLXUTXd4lNvHOM3iFwEfSZxCJGF7aTRL7L01A/exec";
const CLIENT_ID = "480913215993-h8o3gcsismg88cjg7h7e48h9o8gpj45r.apps.googleusercontent.com";
const SK = "cplrp_"; // префікс ключів у сховищі браузера

// ══ СТАН ════════════════════════════════════════════════
const S = {
  token: null, me: null, data: null, people: [], tab: "faq",
  f: { q: "", dirs: new Set(), toggles: new Set(), contact: "", donor: "", grantDone: "", grantReady: "", exp: "" }
};
const $ = id => document.getElementById(id);

// ══ ДОПОМІЖНЕ ═══════════════════════════════════════════
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = s => String(s == null ? "" : s).toLowerCase().replace(/[ʼ’`´]/g, "'").replace(/ё/g, "е");
const arr = v => Array.isArray(v) ? v : [];

function store(kind) { try { return kind === "s" ? window.sessionStorage : window.localStorage; } catch (e) { return null; } }
function saveToken(t) { const s = store("s"); try { s && s.setItem(SK + "token", t); } catch (e) {} }
function jwtExp(t) {
  try {
    const b = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(b + "===".slice((b.length + 3) % 4))))).exp || 0;
  } catch (e) { return 0; }
}
function loadToken() {
  const s = store("s");
  try {
    const t = s && s.getItem(SK + "token");
    if (t && jwtExp(t) > Date.now() / 1000 + 60) return t;
  } catch (e) {}
  return null;
}
// Після виходу чи відмови — прибрати все наше з браузера
function clearLocal() {
  ["s", "l"].forEach(k => {
    const s = store(k);
    if (!s) return;
    try { Object.keys(s).filter(x => x.indexOf(SK) === 0).forEach(x => s.removeItem(x)); } catch (e) {}
  });
}

// ══ ВХІД ════════════════════════════════════════════════
let gisReady = false;
window.onGoogleLibraryLoad = function () {
  gisReady = true;
  google.accounts.id.initialize({
    client_id: CLIENT_ID,
    callback: r => { if (r && r.credential) { S.token = r.credential; saveToken(r.credential); loadMap(); } },
    auto_select: true,
    use_fedcm_for_prompt: true,
    cancel_on_tap_outside: false
  });
  if (!$("gate").hidden) renderGoogleButton();
};

function renderGoogleButton() {
  if (!gisReady) return;
  $("gbtn").innerHTML = "";
  google.accounts.id.renderButton($("gbtn"), { theme: "filled_blue", size: "large", shape: "pill", text: "signin_with", locale: "uk" });
  try { google.accounts.id.prompt(); } catch (e) {}
}

function showGate(msg, isErr) {
  $("app").hidden = true; $("me").hidden = true; $("gate").hidden = false; $("gbtn").hidden = false;
  const m = $("gateMsg");
  m.hidden = !msg; m.textContent = msg || ""; m.className = "msg" + (isErr ? " err" : "");
  renderGoogleButton();
}
// Поки сервер не підтвердив доступ — лише екран входу з «Перевіряю доступ…», без розділів сторінки
function showChecking() {
  $("app").hidden = true; $("me").hidden = true; $("gate").hidden = false; $("gbtn").hidden = true;
  const m = $("gateMsg");
  m.hidden = false; m.textContent = "Перевіряю доступ…"; m.className = "msg info";
}

function forget(msg, isErr) {
  S.token = null; S.me = null; S.data = null; S.people = [];
  $("cards").innerHTML = ""; $("secBody").innerHTML = ""; $("teamBody").innerHTML = "";
  S.teamRows = null; S.teamDirty = false;
  S.faq = null; S.faqErr = false; S.ask = { to: null, sending: false, find: "" }; S.docs = null; S.docsQ = ""; S.rc = null;
  S.ans = { open: "", edit: "", del: "", draft: {}, topic: {}, busy: false, status: {} }; S.openQ = new Set(); S.faqItems = []; S.faqOpenQ = [];
  S.fix = { open: "", draft: {}, note: {}, status: {}, busy: false };
  S.fq = { q: "", topic: "" }; S.tab = "faq"; // S.pendingQ і S.pendingR лишаємо: після повторного входу відкриємо питання чи рядок із листа
  S.rep = null; S.repErr = false; S.repLoading = false; S.repF = { project: "", all: false }; S.repUi = { open: "", edit: false, note: {}, date: {}, busy: "", status: {}, missing: false }; S.repSet = null;
  ["faqList", "faqTopics", "askTo", "askIntro", "askSimilar", "askSuggest", "askDone", "docsBody", "rcptBody", "openQ", "faqMine", "faqFlags", "askMoreList", "repBody", "repSetBody"].forEach(id => $(id).innerHTML = "");
  $("fq").value = ""; $("askText").value = ""; $("askFind").value = ""; $("askForm").hidden = false; $("askDone").hidden = true; $("ask").hidden = true; $("openQ").hidden = true; $("faqMine").hidden = true; $("faqFlags").hidden = true; $("askSuggest").hidden = true;
  clearLocal();
  try { gisReady && google.accounts.id.disableAutoSelect(); } catch (e) {}
  showGate(msg, isErr);
}

// ══ СЕРВЕР ══════════════════════════════════════════════
async function api(action, extra) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(Object.assign({ action: action, token: S.token }, extra || {})),
    redirect: "follow", cache: "no-store", credentials: "omit"
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function loadMap() {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(API_URL)) {
    showGate("Сторінку ще не під'єднано до сервера: у файлі app.js не вписано адресу розгортання.", true);
    return;
  }
  // Розділи показуємо лише тим, кого сервер уже пустив у цій вкладці (кнопка «Оновити»)
  const inside = !!S.data;
  if (inside) {
    $("loading").hidden = false; $("error").hidden = true;
    ["faq", "docs", "reports", "people", "sec", "team"].forEach(t => $("tab-" + t).hidden = true);
  } else showChecking();
  // База питань вантажиться паралельно з картою; показуємо її лише після того, як сервер пустив
  const faqP = api("getFaq").catch(() => null);
  let r;
  try { r = await api("getMap"); }
  catch (e) {
    if (inside) { $("loading").hidden = true; showError("Не вдалося зв'язатися з сервером. Перевірте інтернет і натисніть «Оновити»."); $("me").hidden = false; }
    else showGate("Не вдалося зв'язатися з сервером. Перевірте інтернет і спробуйте ще раз.", true);
    return;
  }
  if (r && r.ok) {
    $("gate").hidden = true; $("gbtn").hidden = false; $("app").hidden = false; $("loading").hidden = true; $("error").hidden = true;
    if (S.pendingR) S.tab = "reports"; // прийшли з листа про звіт — одразу на вкладку «Звіти»
    S.me = r.me; S.data = r.map; prepare(); renderAll();
    loadFaq(faqP);
    if (S.tab === "docs" || S.docs) loadDocs();
    if (S.tab === "reports" || S.rep || S.pendingR) loadReports();
    return;
  }
  if (r && r.error === "AUTH_REQUIRED") {
    if (r.denied) forget("Цієї адреси немає в списку доступу. Увійдіть робочим акаунтом або зверніться до адміністратора порталу.", true);
    else forget("Сесія завершилася. Увійдіть ще раз.");
    return;
  }
  if (inside) { $("loading").hidden = true; showError("Сервер повернув помилку. Спробуйте «Оновити» за хвилину; якщо не минає — напишіть адміністратору."); $("me").hidden = false; }
  else showGate("Сервер повернув помилку. Спробуйте увійти ще раз за хвилину; якщо не минає — напишіть адміністратору.", true);
}
function showError(t) { const e = $("error"); e.textContent = t; e.hidden = false; }

// ══ ПІДГОТОВКА ДАНИХ ════════════════════════════════════
const ROLE = { expert: "Експерт(-ка)", comms: "Комунікації", admin: "Адміністрація" };
const LANG_SHORT = { "Читаю фахові тексти": "читаю", "Пишу аналітичні тексти": "пишу", "Виступаю і веду дискусію": "виступаю" };
const LVL = v => /^Роблю/i.test(v) ? "ok" : /^Не робив/i.test(v) ? "try" : "no";
const LVL_TXT = { ok: "роблю", try: "спробую", no: "радше ні" };
const INTERNS = "Готовий(-а) брати стажерів і практикантів за своїм напрямом";
const MENTOR = "Менторство нових колег";
let DIRS = [], DIR_SHORT = {};

function pubKey(p, start) { return Object.keys(p.pub || {}).find(k => k.indexOf(start) === 0); }
function canPub(p, start) { const k = pubKey(p, start); return !!k && LVL(p.pub[k]) !== "no"; }

function prepare() {
  DIRS = arr(S.data.directions);
  DIR_SHORT = {}; DIRS.forEach(d => DIR_SHORT[d.full] = d.short);
  S.people = arr(S.data.people).map((p, i) => {
    p._id = "p" + i;
    p.initials = p.name.split(/\s+/).map(w => w[0] || "").slice(0, 2).join("").toUpperCase();
    p.dirKeys = p.role === "comms" ? arr(p.gridAssigned) : arr(p.dirs);
    p.en = canPub(p, "Коментар або виступ англійською");
    p.live = canPub(p, "Коментар або інтерв");
    const top = [p.name, ROLE[p.role], p.email, arr(p.dirs).map(d => DIR_SHORT[d] + " " + d).join(" "), arr(p.dirsOther).join(" "),
      arr(p.gridAssigned).map(d => DIR_SHORT[d]).join(" "), p.topics, p.adjacent, arr(p.contacts).join(" "), p.speed,
      Object.keys(p.lang || {}).join(" ")].join(" \n ");
    const det = [p.now, arr(p.exp).join(" "), arr(p.donors).join(" "), arr(p.grantDone).join(" "), arr(p.grantReady).join(" "),
      Object.keys(p.pub || {}).join(" "), p.pubOther, p.noComment, arr(p.comms).join(" "), p.commsTools, arr(p.adminQ).join(" "),
      p.adminTools, p.faq, arr(p.share).join(" "), p.shareTxt, p.langOther, p.note, p.learn, p.hide, p.forgot,
      arr(p.gridExtra).join(" ")].join(" \n ");
    p._top = norm(top); p._det = norm(det);
    p._name = norm(p.name); p._topics = norm(p.topics); p._adj = norm(p.adjacent);
    return p;
  });
}

// ══ ПІДСВІЧУВАННЯ ═══════════════════════════════════════
let TERMS = [], HL_WHOLE = false; // HL_WHOLE: підсвічувати слово до кінця (пошук за коренем у «Запитай у Миколи»)
function hl(text) {
  text = String(text == null ? "" : text);
  if (!TERMS.length) return esc(text);
  const n = norm(text);
  if (n.length !== text.length) return esc(text);
  const m = [];
  TERMS.forEach(t => { let i = 0; while ((i = n.indexOf(t, i)) >= 0) { let e = i + t.length; if (HL_WHOLE) while (e < n.length && /[\p{L}'’ʼ]/u.test(n[e])) e++; m.push([i, e]); i += t.length; } });
  if (!m.length) return esc(text);
  m.sort((a, b) => a[0] - b[0]);
  const merged = [m[0].slice()];
  m.slice(1).forEach(r => { const last = merged[merged.length - 1]; if (r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r.slice()); });
  let out = "", pos = 0;
  merged.forEach(([a, b]) => { out += esc(text.slice(pos, a)) + "<mark>" + esc(text.slice(a, b)) + "</mark>"; pos = b; });
  return out + esc(text.slice(pos));
}

// ══ ФІЛЬТРИ ═════════════════════════════════════════════
const TOGGLES = [
  { k: "en", label: "Коментує англійською", test: p => p.en },
  { k: "live", label: "Готовий(-а) до прямого ефіру", test: p => p.live },
  { k: "interns", label: "Бере стажерів", test: p => arr(p.share).includes(INTERNS) },
  { k: "mentor", label: "Менторство", test: p => arr(p.share).includes(MENTOR) }
];
const SELECTS = [
  { k: "contact", label: "Контакти в середовищі", field: "contacts" },
  { k: "donor", label: "Працював(-ла) з донором", field: "donors" },
  { k: "grantDone", label: "Досвід заявок і звітів", field: "grantDone" },
  { k: "grantReady", label: "Готовий(-а) в заявках", field: "grantReady" },
  { k: "exp", label: "Досвід", field: "exp" }
];

function optionCounts(field) {
  const c = {};
  S.people.forEach(p => arr(p[field]).forEach(v => c[v] = (c[v] || 0) + 1));
  return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b, "uk")).map(v => [v, c[v]]);
}

function renderFilters() {
  const pseudo = [{ k: "@comms", short: "Комунікації" }, { k: "@admin", short: "Адмінпитання" }];
  $("dirChips").innerHTML = DIRS.map(d => ({ k: d.full, short: d.short })).concat(pseudo)
    .map(d => `<button type="button" class="chip" data-dir="${esc(d.k)}" aria-pressed="${S.f.dirs.has(d.k)}" title="${esc(d.k)}">${esc(d.short)}</button>`).join("");
  $("toggleChips").innerHTML = TOGGLES
    .map(t => `<button type="button" class="chip toggle" data-toggle="${t.k}" aria-pressed="${S.f.toggles.has(t.k)}">${esc(t.label)}</button>`).join("");
  $("selects").innerHTML = SELECTS.map(s => `<label>${esc(s.label)}<select data-sel="${s.k}"><option value="">— будь-що —</option>` +
    optionCounts(s.field).filter(([, n]) => n > 0).map(([v, n]) => `<option value="${esc(v)}"${S.f[s.k] === v ? " selected" : ""}>${esc(v)} (${n})</option>`).join("") +
    `</select></label>`).join("");
}

function matches(p) {
  const f = S.f;
  if (f.dirs.size) {
    const ok = [...f.dirs].some(d => d === "@comms" ? p.role === "comms" : d === "@admin" ? (p.role === "admin" || arr(p.adminQ).length > 0) : p.dirKeys.includes(d));
    if (!ok) return false;
  }
  for (const t of TOGGLES) if (f.toggles.has(t.k) && !t.test(p)) return false;
  for (const s of SELECTS) if (f[s.k] && !arr(p[s.field]).includes(f[s.k])) return false;
  for (const t of TERMS) if (p._top.indexOf(t) < 0 && p._det.indexOf(t) < 0) return false;
  return true;
}

function anyFilter() {
  const f = S.f;
  return !!(f.q || f.dirs.size || f.toggles.size || SELECTS.some(s => f[s.k]));
}

// ══ КАРТКА ══════════════════════════════════════════════
function tags(list, cls) { return arr(list).map(v => `<span class="tag ${cls || ""}">${hl(v)}</span>`).join(""); }
function sec(title, body) { return body ? `<div class="sec"><div class="lbl">${esc(title)}</div>${body}</div>` : ""; }
function txt(v) { return v ? `<div class="txt">${hl(v)}</div>` : ""; }
function ul(list) { return arr(list).length ? `<ul class="plain">${arr(list).map(v => `<li>${hl(v)}</li>`).join("")}</ul>` : ""; }

const CONTACTS_SHOWN = 6;
function contactTags(p) {
  const c = arr(p.contacts);
  if (TERMS.length || c.length <= CONTACTS_SHOWN + 1) return tags(c);
  return tags(c.slice(0, CONTACTS_SHOWN)) + `<button type="button" class="tag soft more-contacts" data-more="${p._id}">ще ${c.length - CONTACTS_SHOWN}</button>`;
}

function langLine(p) {
  const parts = Object.keys(p.lang || {}).map(l => `${hl(l)}: ${arr(p.lang[l]).map(x => esc(LANG_SHORT[x] || x)).join(" · ")}`);
  return parts.join("; ");
}

function card(p, prefix) {
  const isComms = p.role === "comms";
  const dirs = isComms
    ? tags(arr(p.gridAssigned).map(d => DIR_SHORT[d] || d), "dir assigned") + tags(arr(p.gridExtra).map(d => DIR_SHORT[d] || d), "soft")
    : tags(arr(p.dirs).map(d => DIR_SHORT[d] || d), "dir") + tags(p.dirsOther, "soft");
  const facts = [];
  const lang = langLine(p);
  if (lang) facts.push(`<span><b>Мови:</b> ${lang}</span>`);
  if (p.speed) facts.push(`<span><b>Коментар:</b> ${hl(p.speed)}</span>`);

  const pubRows = Object.keys(p.pub || {}).map(k => { const l = LVL(p.pub[k]); return `<li><span class="lvl ${l}"></span>${hl(k)} — <i>${LVL_TXT[l]}</i></li>`; });
  let det = "";
  det += sec("Зараз працює над", txt(p.now));
  det += sec("Досвід", ul(p.exp));
  det += sec("Комунікаційні вміння", ul(p.comms));
  det += sec("Інструменти", txt(p.commsTools));
  det += sec("З яких адмінпитань звертатися", ul(p.adminQ));
  det += sec("Системи й інструменти", txt(p.adminTools));
  det += sec("Про що найчастіше запитують колеги", txt(p.faq));
  det += sec("Заявки: що вже робив(-ла)", ul(p.grantDone));
  det += sec("Заявки: до чого готовий(-а)", ul(p.grantReady));
  det += sec("Донори й програми (особистий досвід)", arr(p.donors).length ? `<div class="tags">${tags(p.donors)}</div>` : "");
  det += sec("Публічні формати", pubRows.length ? `<ul class="plain" style="list-style:none;padding-left:0">${pubRows.join("")}</ul>` : "");
  det += sec("Інші формати", txt(p.pubOther));
  det += sec("Не просити про публічний коментар", txt(p.noComment));
  det += sec("Чим готовий(-а) ділитися", ul(p.share));
  det += sec("Про це детальніше", txt(p.shareTxt));
  det += sec("Інші мови", txt(p.langOther));
  if (S.me && S.me.isAdmin && (p.learn || p.hide || p.forgot)) {
    det += `<div class="sec adminonly"><div class="lbl">Бачать лише адміни</div>` +
      sec("Чого хотів(-ла) б навчитися", txt(p.learn)) + sec("Чи є щось, чого не показувати", txt(p.hide)) + sec("Що ми забули запитати", txt(p.forgot)) + `</div>`;
  }
  const openDet = TERMS.length && TERMS.some(t => p._top.indexOf(t) < 0 && p._det.indexOf(t) >= 0);

  return `<article class="card" id="${(prefix || "") + p._id}">
    <div class="head"><div class="ava ${esc(p.role)}">${esc(p.initials)}</div>
      <div><div class="nm">${hl(p.name)}</div><div class="role">${esc(ROLE[p.role] || "")}</div>
      ${p.email ? `<a class="mail" href="mailto:${esc(p.email)}">${hl(p.email)}</a>` : ""}</div></div>
    ${dirs ? `<div class="tags">${dirs}</div>` : ""}
    ${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
    ${p.topics ? `<div><div class="lbl">Звертатися в першу чергу</div>${txt(p.topics)}</div>` : ""}
    ${p.adjacent ? `<div><div class="lbl">Суміжне</div>${txt(p.adjacent)}</div>` : ""}
    ${arr(p.contacts).length ? `<div><div class="lbl">Робочі контакти</div><div class="tags">${contactTags(p)}</div></div>` : ""}
    ${facts.length ? `<div class="facts">${facts.join("")}</div>` : ""}
    ${det ? `<details class="more-info"${openDet ? " open" : ""}><summary>Детальніше</summary>${det}</details>` : ""}
  </article>`;
}

// ══ ВКЛАДКИ ═════════════════════════════════════════════
// Релевантність: збіг у «Звертатися в першу чергу» важить більше, ніж у деталях
function score(p) {
  if (!TERMS.length) return 0;
  const phrase = TERMS.join(" ");
  let s = 0;
  TERMS.forEach(t => {
    if (p._name.indexOf(t) >= 0) s += 6;
    if (p._topics.indexOf(t) >= 0) s += 5;
    else if (p._adj.indexOf(t) >= 0) s += 3;
    else if (p._top.indexOf(t) >= 0) s += 2;
    else s += 1;
  });
  if (TERMS.length > 1) {
    if (p._topics.indexOf(phrase) >= 0) s += 12;
    else if (p._adj.indexOf(phrase) >= 0) s += 8;
    else if (p._top.indexOf(phrase) >= 0) s += 4;
    else if (p._det.indexOf(phrase) >= 0) s += 2;
  }
  return s;
}

function renderPeople() {
  let list = S.people.filter(matches);
  if (TERMS.length) list = list.map((p, i) => [score(p), i, p]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[2]);
  $("cards").innerHTML = list.length ? list.map(p => card(p)).join("") : `<div class="empty">Нікого не знайдено. Спробуйте коротше слово або скиньте фільтри.</div>`;
  $("count").textContent = anyFilter() ? `Знайдено: ${list.length} з ${S.people.length}` : `Усього: ${S.people.length}`;
  $("reset").hidden = !anyFilter();
}

// ══ РОЗДІЛИ-ТАБЛИЦІ «ЛЮДИ × ПУНКТИ» ═════════════════════
// Короткі назви стовпців; повна назва — у підказці
const SHORT = {
  // заявки
  "Писав(-ла) змістовну частину заявки": "Змістовна частина заявки", "Складав(-ла) бюджет проєкту": "Бюджет",
  "Готував(-ла) логічну рамку та індикатори": "Лограмка, індикатори", "Керував(-ла) проєктом": "Керував(-ла) проєктом",
  "Готував(-ла) змістовний звіт донору": "Змістовний звіт", "Готував(-ла) фінансовий звіт": "Фінансовий звіт",
  "Вів(-ла) переговори з донором": "Переговори з донором",
  "Пропонувати проєктні ідеї": "Проєктні ідеї", "Писати змістовну частину": "Писати змістовну частину",
  "Виходити на контакт із донорами": "Контакт із донорами", "Шукати конкурси й донорів у своїй темі": "Шукати конкурси",
  "Бути керівником проєкту": "Керівник проєкту", "Поки не готовий(-а)": "Поки не готовий(-а)",
  // донори
  "USAID (зокрема через Pact, Internews, MSI)": "USAID", "Міжнародний фонд «Відродження»": "МФ «Відродження»",
  "GIZ (зокрема U-LEAD)": "GIZ / U-LEAD", "DRI (Democracy Reporting International)": "DRI", "Chemonics (Кімонікс)": "Chemonics",
  "Європейська комісія / ЄС": "ЄК / ЄС", "Програма МАТРА (Нідерланди)": "МАТРА", "EUACI (Антикорупційна ініціатива ЄС)": "EUACI",
  "Уряд Великої Британії (FCDO)": "FCDO", "Центральне агентство з управління проєктами (Литва)": "Агентство проєктів (Литва)",
  "Посольство США в Україні": "Посольство США",
  // публічні формати
  "Письмовий коментар для медіа": "Письмовий коментар", "Коментар або інтерв'ю в прямому ефірі (радіо, ТБ, стрими)": "Прямий ефір",
  "Авторська колонка чи блог": "Колонка, блог", "Підготовка поінтсів — коротких тез позиції ЦППР зі своєї теми": "Поінтси",
  "Участь у відео ЦППР (коротке пояснення на камеру)": "Відео ЦППР", "Тексти чи тези для соцмереж ЦППР": "Тексти для соцмереж",
  "Виступ на публічному заході": "Виступ на заході", "Модерація заходу": "Модерація", "Коментар або виступ англійською": "Англійською",
  // досвід
  "Підготовка законопроєктів і поправок": "Законопроєкти, поправки",
  "Підготовка документів політики (зелені, білі книги, концепції, стратегії, дорожні карти)": "Документи політики",
  "Правова експертиза, підготовка експертних висновків": "Правова експертиза",
  "Участь у робочих групах при органах державної влади або органах місцевого самоврядування": "Робочі групи при органах",
  "Членство в консультативно-дорадчих органах, дисциплінарних або конкурсних комісіях": "Дорадчі органи, комісії",
  "Державна служба або робота в органах державної влади або органах місцевого самоврядування": "Держслужба, робота в органах",
  "Судова, прокурорська чи адвокатська практика": "Суд, прокуратура, адвокатура", "Викладання у закладах вищої освіти": "Викладання у ЗВО",
  "Проведення тренінгів і навчань": "Тренінги",
  // контакти
  "Верховна Рада, комітети": "ВРУ, комітети", "Кабінет Міністрів, міністерства": "КМУ, міністерства",
  "Президент і його консультативно-дорадчі органи": "Президент, дорадчі органи", "Органи місцевого самоврядування та їхні асоціації": "ОМС та асоціації",
  "Суди, органи суддівського врядування": "Суди, суддівське врядування", "Міжнародні організації і донори": "Міжнародні організації",
  "Університети й наукові установи": "Університети, наука", "Громадські організації та коаліції": "ГО, коаліції",
  "Уповноважений ВРУ з прав людини": "Омбудсман",
  // вміння
  "Готовий(-а) брати стажерів і практикантів за своїм напрямом": "Бере стажерів", "Менторство нових колег": "Менторство",
  "Редагування і коректура текстів": "Редагування, коректура", "ШІ-інструменти для аналітики й роботи з текстами": "ШІ для аналітики й текстів",
  "Автоматизація процесів за допомогою ШІ": "Автоматизація з ШІ", "Excel, таблиці, робота з даними": "Excel, дані",
  "Візуалізація даних, інфографіка": "Візуалізація, інфографіка", "Соціологія, методологія досліджень": "Соціологія, методологія",
  // комунікації
  "Новини, пресрелізи, анонси": "Новини, пресрелізи", "Редагування аналітичних матеріалів": "Редагування аналітики",
  "Робота з журналістами, пропонування тем медіа": "Робота з журналістами", "Підготовка спікерів до ефірів та інтерв'ю": "Підготовка спікерів",
  "Моніторинг медіа, аналітика охоплень": "Моніторинг медіа", "Таргетована реклама, просування": "Таргетована реклама",
  "Графічний дизайн, інфографіка": "Дизайн, інфографіка",
  // адмінпитання
  "Оформлення грантових заявок і додатків до них": "Оформлення заявок", "Організація заходів, логістика, відрядження": "Заходи, логістика, відрядження",
  "Політики і внутрішні положення ЦППР": "Політики й положення", "Фінансова звітність донорам": "Фінзвітність донорам",
  "Технічні питання по сайту": "Сайт", "Техніка, акаунти, доступи": "Техніка, акаунти"
};
const short = v => SHORT[v] || DIR_SHORT[v] || v;

// Таблиця за полем-списком: стовпці — офіційні варіанти (за кількістю), решта відповідей — стовпець «Інше»
function fieldTable(id, title, field, more) {
  const official = arr((S.data.options || {})[field]);
  const cnt = {};
  S.people.forEach(p => arr(p[field]).forEach(v => cnt[v] = (cnt[v] || 0) + 1));
  const offSet = new Set(official);
  const cols = Object.keys(cnt).filter(v => offSet.has(v)).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b, "uk"))
    .map(v => ({ k: v, label: short(v), full: v }));
  // Відповіді своїми словами («Інше») — окремим текстовим стовпцем поруч, щоб їх було видно одразу
  const otherOf = p => arr(p[field]).filter(v => !offSet.has(v));
  const hasOther = S.people.some(p => otherOf(p).length);
  more = more || {};
  const extras = (hasOther ? [{ title: "Своїми словами", get: p => otherOf(p).join("; ") }] : []).concat(more.extras || []);
  return Object.assign({
    id, title, cols,
    rows: p => arr(p[field]).length > 0,
    val: (p, c) => arr(p[field]).includes(c.k) ? "yes" : ""
  }, more, { extras });
}

const PUB_LVL = { ok: "yes", try: "try", no: "no" };
const LANG_LEVELS = [["Читаю фахові тексти", "Читає"], ["Пишу аналітичні тексти", "Пише"], ["Виступаю і веду дискусію", "Виступає"]];
const SPEED_SHORT = { "Того ж дня": "того ж дня", "Наступного дня": "наступного дня", "Залежить від теми, потрібно більше часу": "залежить від теми", "Протягом години-двох": "1–2 години" };

function sections() {
  const people = S.people;
  const pubKeys = [];
  people.forEach(p => Object.keys(p.pub || {}).forEach(k => { if (!pubKeys.includes(k)) pubKeys.push(k); }));
  const langs = [];
  people.forEach(p => Object.keys(p.lang || {}).forEach(k => { if (!langs.includes(k)) langs.push(k); }));
  return [
    { id: "dirs", title: "Напрями", lead: "Хто з експертів і адміністрації працює в яких напрямах (з анкети). Команду комунікацій за напрямами див. у розділі «Комунікації».",
      tables: [{
        id: "dirs", title: "Напрями ЦППР",
        cols: DIRS.map(d => ({ k: d.full, label: d.short, full: d.full })),
        rows: p => p.role !== "comms" && (arr(p.dirs).length || arr(p.dirsOther).length),
        val: (p, c) => arr(p.dirs).includes(c.k) ? "yes" : "",
        extras: [{ title: "Інші напрями", get: p => arr(p.dirsOther).join("; ") }]
      }] },
    { id: "comms", title: "Комунікації", lead: "Команда комунікацій: закріплення за напрямами і комунікаційні вміння всіх, хто їх позначив.",
      tables: [{
        id: "commsDirs", title: "Закріплення за напрямами",
        cols: DIRS.map(d => ({ k: d.full, label: d.short, full: d.full })),
        rows: p => p.role === "comms",
        val: (p, c) => arr(p.gridAssigned).includes(c.k) ? "yes" : arr(p.gridExtra).includes(c.k) ? "try" : "",
        legend: [["yes", "закріплений(-а)"], ["try", "працював(-ла) додатково"]]
      }, fieldTable("commsSkills", "Комунікаційні вміння", "comms", { extras: [{ title: "Інструменти", get: p => p.commsTools || "" }] })] },
    { id: "projects", title: "Проєкти", lead: "Досвід заявок і звітів, готовність долучатися до нових заявок, донори й програми. Донори — особистий досвід людей (у проєктах ЦППР або деінде).",
      tables: [fieldTable("grantDone", "Що вже робили", "grantDone"), fieldTable("grantReady", "До чого готові в нових заявках", "grantReady"),
        fieldTable("donors", "З якими донорами й програмами працювали", "donors")] },
    { id: "public", title: "Публічність", lead: "До яких публічних форматів люди готові і як швидко можуть дати коментар.",
      tables: [{
        id: "pub", title: "Публічні формати",
        cols: pubKeys.map(k => ({ k, label: short(k), full: k })),
        rows: p => Object.keys(p.pub || {}).length > 0,
        val: (p, c) => p.pub && p.pub[c.k] ? PUB_LVL[LVL(p.pub[c.k])] : "",
        legend: [["yes", "роблю і готовий(-а) далі"], ["try", "не робив(-ла), але спробую"], ["no", "радше ні"]],
        extras: [{ title: "Коментар", get: p => SPEED_SHORT[p.speed] || p.speed || "" }, { title: "Не просити коментувати", get: p => p.noComment || "" }]
      }] },
    { id: "lang", title: "Мови", lead: "Іноземні мови: читає фахові тексти, пише аналітику, виступає й веде дискусію.",
      tables: [{
        id: "lang", title: "Іноземні мови",
        cols: [].concat(...langs.map(l => LANG_LEVELS.map(([full, lab]) => ({ k: l + "|" + full, label: lab, full: l + ": " + full.toLowerCase(), group: l })))),
        rows: p => Object.keys(p.lang || {}).length > 0 || !!p.langOther,
        val: (p, c) => { const [l, lvl] = c.k.split("|"); return arr((p.lang || {})[l]).includes(lvl) ? "yes" : ""; },
        extras: [{ title: "Інші мови", get: p => p.langOther || "" }]
      }] },
    { id: "contacts", title: "Контакти і досвід", lead: "У яких середовищах люди мають робочі контакти і який мають досвід.",
      tables: [fieldTable("contacts", "Робочі контакти", "contacts"), fieldTable("exp", "Досвід", "exp")] },
    { id: "skills", title: "Вміння", lead: "Чим колеги готові ділитися — зокрема хто бере стажерів і готовий менторити.",
      tables: [fieldTable("share", "Чим готові ділитися з колегами", "share", { extras: [{ title: "Детальніше", get: p => p.shareTxt || "" }] })] },
    { id: "admin", title: "Адмінпитання", lead: "До кого звертатися з організаційними, фінансовими й технічними питаннями.",
      tables: [fieldTable("adminQ", "До кого з якими питаннями", "adminQ", { extras: [{ title: "Системи й інструменти", get: p => p.adminTools || "" }] })],
      cards: p => arr(p.adminQ).length > 0 }
  ];
}

S.sort = {};
function surname(p) { return p.name.split(" ").slice(-1)[0]; }
function cellScore(v) { v = v && v.v ? v.v : v; return v === "yes" ? 3 : v === "try" ? 2 : v === "no" ? 0.5 : 0; }

function matrixHtml(t) {
  const people = S.people.filter(p => t.rows(p));
  if (!people.length || !t.cols.length) return "";
  const vals = new Map(people.map(p => [p._id, t.cols.map(c => t.val(p, c))]));
  const total = p => vals.get(p._id).reduce((a, v) => a + (cellScore(v) >= 2 ? 1 : 0), 0);
  const sk = S.sort[t.id] || "";
  const ci = t.cols.findIndex(c => c.k === sk);
  people.sort((a, b) => {
    if (sk === "@name") return surname(a).localeCompare(surname(b), "uk");
    if (ci >= 0) { const d = cellScore(vals.get(b._id)[ci]) - cellScore(vals.get(a._id)[ci]); if (d) return d; }
    return total(b) - total(a) || surname(a).localeCompare(surname(b), "uk");
  });
  const groups = t.cols.some(c => c.group);
  let head = "";
  if (groups) {
    const g = [];
    t.cols.forEach(c => { const last = g[g.length - 1]; if (last && last.n === c.group) last.span++; else g.push({ n: c.group, span: 1 }); });
    head += `<tr class="grp"><th class="nm"></th>${g.map(x => `<th colspan="${x.span}">${esc(x.n)}</th>`).join("")}${(t.extras || []).map(() => "<th></th>").join("")}</tr>`;
  }
  head += `<tr><th class="nm"><button type="button" class="sortbtn${sk === "@name" ? " on" : ""}" data-sort="${esc(t.id)}" data-col="@name">Ім'я ↕</button></th>` +
    t.cols.map(c => `<th class="col${c.k === sk ? " on" : ""}"><button type="button" class="vh" data-sort="${esc(t.id)}" data-col="${esc(c.k)}" title="${esc(c.full)} — натисніть, щоб відсортувати">${esc(c.label)}</button></th>`).join("") +
    (t.extras || []).map(x => `<th class="ex">${esc(x.title)}</th>`).join("") + `</tr>`;
  const body = people.map(p => {
    const v = vals.get(p._id);
    return `<tr><th class="nm"><button type="button" class="plink2" data-open="${p._id}">${esc(p.name)}</button><span class="tot">${total(p)}</span></th>` +
      v.map((x, i) => {
        const cls = x && x.v ? x.v : x;
        const tip = p.name + " — " + t.cols[i].full + (x && x.tip ? ": " + x.tip : "");
        return `<td class="${i === ci ? "on" : ""}">${cls ? `<span class="dot ${cls}" title="${esc(tip)}"></span>` : `<span class="nil"></span>`}</td>`;
      }).join("") +
      (t.extras || []).map(x => `<td class="ex">${esc(x.get(p))}</td>`).join("") + `</tr>`;
  }).join("");
  const foot = `<tr class="sum"><th class="nm">Разом</th>` + t.cols.map((c, i) => {
    let y = 0, tr = 0; people.forEach(p => { const s = cellScore(vals.get(p._id)[i]); if (s === 3) y++; else if (s === 2) tr++; });
    return `<td>${y || ""}${tr ? `<small>+${tr}</small>` : ""}</td>`;
  }).join("") + (t.extras || []).map(() => "<td></td>").join("") + `</tr>`;
  const legend = t.legend ? `<div class="legend">${t.legend.map(([c, l]) => `<span><span class="dot ${c}"></span>${esc(l)}</span>`).join("")}</div>` : "";
  return `<div class="mx-block"><h2>${esc(t.title)} <small>${people.length} ${people.length === 1 ? "особа" : "осіб"}</small></h2>${legend}
    <div class="mx-wrap"><table class="mx"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div></div>`;
}

function renderSection(id) {
  const sec = sections().find(x => x.id === id);
  if (!sec) return;
  const saved = TERMS; TERMS = [];
  let html = `<p class="lead">${esc(sec.lead)} Натисніть назву стовпця, щоб відсортувати; ім'я — щоб відкрити картку.</p>` +
    sec.tables.map(matrixHtml).join("");
  if (sec.cards) {
    const ppl = S.people.filter(sec.cards);
    html += `<h2 class="sec-h">Картки</h2><div class="grid">${ppl.map(p => card(p, "s-")).join("")}</div>`;
  }
  TERMS = saved;
  $("secBody").innerHTML = html || `<div class="empty">Немає даних.</div>`;
}

// ══ КОМАНДА (білий список; лише адміни) ═════════════════
const EMAIL_RE = /^[^@\s"'<>()\[\],;:]+@[^@\s"'<>()\[\],;:]+\.[^@\s"'<>()\[\],;:]+$/;

async function loadTeam() {
  $("teamBody").innerHTML = `<div class="loading">Завантажую команду…</div>`;
  let r;
  try { r = await api("getAccess"); } catch (e) { r = null; }
  if (!r || !r.ok) { $("teamBody").innerHTML = `<div class="banner">Не вдалося завантажити команду${r && r.error === "FORBIDDEN" ? ": немає прав адміністратора" : ""}.</div>`; return; }
  S.teamRows = r.rows.map(x => ({ name: x.name, email: x.email, note: x.note }));
  S.teamAdmins = arr(r.admins);
  S.teamDirty = false; S.teamBad = [];
  renderTeam();
}

function teamProblems() {
  const bad = new Set(), seen = {};
  S.teamRows.forEach((r, i) => {
    const e = String(r.email || "").trim().toLowerCase();
    const n = String(r.name || "").trim();
    if (!n && !e && !String(r.note || "").trim()) return;
    if (!n || (e && !EMAIL_RE.test(e))) bad.add(i);
    if (e) { if (seen[e] !== undefined) { bad.add(i); bad.add(seen[e]); } else seen[e] = i; }
  });
  return bad;
}

function renderTeam(status) {
  if (status) S.teamStatus = status;
  else if (S.teamDirty) S.teamStatus = null;
  status = status || S.teamStatus;
  const rows = S.teamRows || [];
  const bad = teamProblems();
  const withMail = rows.filter(r => EMAIL_RE.test(String(r.email || "").trim().toLowerCase())).length;
  const inList = new Set(rows.map(r => norm(r.name).split(/\s+/).sort().join(" ")));
  const notInList = S.people.filter(p => !inList.has(norm(p.name).split(/\s+/).sort().join(" ")));
  $("teamBody").innerHTML = `
    <p class="lead">Білий список порталу: хто може увійти. Пошта звідси показується й на картках.
      Адміністратори (${S.teamAdmins.map(esc).join(", ")}) мають доступ завжди.
      ${withMail ? "" : "<b>Поки в списку немає жодної адреси, діє команда з CPLR Events.</b>"}</p>
    <div class="team-tools">
      <button type="button" class="btn primary" id="teamSave"${S.teamDirty ? "" : " disabled"}>Зберегти</button>
      <button type="button" class="btn" id="teamAdd">+ Додати людину</button>
      ${notInList.length ? `<button type="button" class="btn" id="teamAddMap">+ Додати всіх із карти, кого немає (${notInList.length})</button>` : ""}
      <span class="team-status${status && status.err ? " err" : ""}" id="teamStatus">${esc(status ? status.text : (S.teamDirty ? "Є незбережені зміни" : `У списку ${rows.length}, з поштою ${withMail}`))}</span>
    </div>
    <div class="mx-wrap"><table class="team">
      <thead><tr><th>Ім'я та прізвище</th><th>Пошта</th><th>Примітка</th><th></th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${bad.has(i) ? "bad" : ""}">
        <td><input data-i="${i}" data-f="name" value="${esc(r.name)}" maxlength="120" placeholder="Ім'я Прізвище"></td>
        <td><input data-i="${i}" data-f="email" value="${esc(r.email)}" maxlength="200" placeholder="пошта" inputmode="email" autocomplete="off"></td>
        <td><input data-i="${i}" data-f="note" value="${esc(r.note)}" maxlength="200"></td>
        <td><button type="button" class="del" data-del="${i}" title="Видалити рядок" aria-label="Видалити рядок">✕</button></td></tr>`).join("")}</tbody>
    </table></div>
    ${bad.size ? `<p class="team-hint err">Позначені рядки: потрібне ім'я і правильна пошта; одна адреса — лише в одному рядку.</p>` : ""}`;
}

function teamMark(text, err) { const s = $("teamStatus"); if (s) { s.textContent = text; s.className = "team-status" + (err ? " err" : ""); } }

async function saveTeam() {
  if (teamProblems().size) { renderTeam({ text: "Виправте позначені рядки", err: true }); return; }
  teamMark("Зберігаю…");
  const btn = $("teamSave"); if (btn) btn.disabled = true;
  let r;
  try { r = await api("saveAccess", { rows: S.teamRows }); } catch (e) { r = null; }
  if (r && r.ok) {
    S.teamRows = r.rows.map(x => ({ name: x.name, email: x.email, note: x.note }));
    S.teamDirty = false;
    renderTeam({ text: "Збережено ✓" });
    refreshMapQuietly();
  } else if (r && r.error === "AUTH_REQUIRED") {
    forget("Сесія завершилася. Увійдіть ще раз — незбережені зміни команди втрачено.");
  } else {
    renderTeam({ text: (r && r.message) || "Не вдалося зберегти. Спробуйте ще раз.", err: true });
    if ($("teamSave")) $("teamSave").disabled = false;
  }
}

async function refreshMapQuietly() {
  try {
    const r = await api("getMap");
    if (r && r.ok) { S.me = r.me; S.data = r.map; prepare(); renderAll(true); }
  } catch (e) {}
}

function renderAll(keepTeam) {
  $("me").hidden = false;
  $("meName").textContent = (S.me.name || S.me.email) + (S.me.isAdmin ? " · адмін" : "");
  const upd = S.data.updated ? new Date(S.data.updated).toLocaleDateString("uk-UA") : "";
  $("stat").textContent = `${S.people.length} людей · ${S.data.answered} анкет${upd ? " · остання " + upd : ""}`;
  const miss = S.me.isAdmin ? arr(S.data.missingEmail) : [];
  const an = $("adminNote");
  an.hidden = !miss.length;
  an.innerHTML = miss.length ? `<b>Бачать лише адміни.</b> Без пошти на карті (${miss.length}): ${miss.map(esc).join(", ")}. ` +
    `Допишіть адреси в розділі <button type="button" class="linkbtn" data-tab="team">«Команда»</button>.` : "";
  document.querySelectorAll("[data-adminonly]").forEach(b => b.hidden = !S.me.isAdmin);
  if (!S.me.isAdmin && S.tab === "team") S.tab = "people";
  if (!keepTeam) { S.teamRows = null; S.teamDirty = false; S.repSet = null; }
  renderFilters(); renderPeople(); renderFaqAll(); switchTab(S.tab);
}

function switchTab(t) {
  if (t === "team" && !(S.me && S.me.isAdmin)) t = "faq";
  S.tab = t;
  document.querySelectorAll("nav.tabs [role=tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
  const own = ["faq", "docs", "reports", "people", "team"];
  const isSec = !own.includes(t);
  own.forEach(x => $("tab-" + x).hidden = t !== x);
  $("tab-sec").hidden = !isSec;
  if (isSec) renderSection(t);
  if (t === "docs") { if (S.docs) renderDocs(); else loadDocs(); }
  if (t === "reports") { if (S.rep) renderReports(); else loadReports(); }
  if (t === "team") {
    if (S.teamRows) renderTeam(); else loadTeam();
    if (S.rc) renderRecipients(); else loadRecipients();
    if (S.repSet) renderRepSettings(); else loadRepSettings();
  }
}

function openPerson(id) {
  const p = S.people.find(x => x._id === id);
  if (!p) return;
  S.f = { q: "", dirs: new Set(), toggles: new Set(), contact: "", donor: "", grantDone: "", grantReady: "", exp: "" };
  $("q").value = p.name; S.f.q = p.name; TERMS = norm(p.name).split(/\s+/).filter(Boolean);
  renderFilters(); renderPeople(); switchTab("people");
  const el = $(id);
  if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
}

// ══ ЗАПИТАЙ У МИКОЛИ ════════════════════════════════════
// База Миколи (S.faq.faq) + питання колег із порталу (S.faq.threads, версія 1.4): з відповідями — у загальному переліку,
// без відповідей — у блоці «Чекають на відповідь».
S.faq = null; S.faqErr = false; S.fq = { q: "", topic: "" };
S.ask = { to: null, sending: false, find: "" };
S.ans = { open: "", edit: "", del: "", draft: {}, topic: {}, busy: false, status: {} };
S.openQ = new Set();
S.pendingQ = "";
S.fix = { open: "", draft: {}, note: {}, status: {}, busy: false }; // «Це вже не так» (1.5)
const safeUrl = u => /^https:\/\/(docs|drive)\.google\.com\//.test(String(u || "")) ? String(u) : "";
const firstName = n => String(n || "").trim().split(/\s+/)[0] || "";
const QID_RE = /^[qf][A-Za-z0-9]{6,20}$/; // q… — питання колег, f… — відповідь із бази (1.5)
const fmtDate = iso => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString("uk-UA") : ""; };
// «Микола, Андрій та Інеса»
function joinNames(list) { list = arr(list); return list.length < 2 ? (list[0] || "") : list.slice(0, -1).join(", ") + " та " + list[list.length - 1]; }
function shortNames(list) {
  const f = arr(list).map(firstName);
  return f.map((x, i) => f.indexOf(x) !== f.lastIndexOf(x) ? arr(list)[i] : x);
}
// Простий корінь для пошуку: «оплати» → «опла», «акти» → «акт»
const stem = t => t.length >= 6 ? t.slice(0, t.length - 2) : t.length >= 4 ? t.slice(0, t.length - 1) : t;
const faqTerms = q => norm(q).replace(/[«»"“”„.,!?:;()\[\]]/g, " ").split(/\s+/).filter(Boolean).map(stem);
const personKey = n => norm(String(n).replace(/\(.*?\)/g, "")).split(/\s+/).filter(Boolean).sort().join(" ");

function prepareFaq() {
  if (!S.faq || !S.faq.ok) return;
  arr(S.faq.faq).forEach(f => {
    f._q = norm(f.q); f._t = norm(f.topic);
    f._all = norm([f.q, f.topic, f.a, arr(f.who).join(" "), arr(f.docs).map(d => d.name).join(" ")].join(" \n "));
  });
  arr(S.faq.threads).forEach(t => {
    t.kind = "t"; t._topic = t.topic || "Інше";
    t._q = norm(t.q); t._t = norm(t._topic);
    t._all = norm([t.q, t._topic, t.author, arr(t.answers).map(a => a.text + " " + a.who).join(" \n ")].join(" \n "));
  });
  // загальний перелік: спершу база Миколи, далі питання колег із відповідями (новіші — вище)
  S.faqItems = arr(S.faq.faq).concat(arr(S.faq.threads).filter(t => arr(t.answers).length));
  S.faqOpenQ = arr(S.faq.threads).filter(t => !arr(t.answers).length);
  const rc = arr(S.faq.recipients);
  // 1.5: галочок за умовчанням немає — людина сама вибирає, кого питати (портал підказує за картою експертиз)
  if (!S.ask.to) S.ask.to = new Set();
  else S.ask.to = new Set([...S.ask.to].filter(id => rc.some(r => r.id === id)));
}

function faqMatches(f, terms) { return terms.every(t => f._all.indexOf(t) >= 0); }
function faqScore(f, terms) {
  let s = 0;
  terms.forEach(t => { s += f._q.indexOf(t) >= 0 ? 5 : f._t.indexOf(t) >= 0 ? 2 : 1; });
  return s;
}

// Посилання й пошта в тексті відповіді — клікабельні; решта екранується і підсвічується
const LINK_RE = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|(https?:\/\/[^\s<>«»"]+|\b[\w-]+(?:\.[\w-]+)*\.(?:github\.io|org\.ua|gov\.ua|com\.ua)(?:\/[^\s<>«»",;]*)?)/gi;
function richText(text) {
  text = String(text == null ? "" : text);
  let out = "", pos = 0, m;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text))) {
    let raw = m[0].replace(/[.)]+$/, "");
    out += hl(text.slice(pos, m.index));
    const href = m[1] ? "mailto:" + raw : (/^https?:/i.test(raw) ? raw : "https://" + raw);
    out += `<a href="${esc(href)}"${m[1] ? "" : ' target="_blank" rel="noopener noreferrer"'}>${hl(raw)}</a>`;
    pos = m.index + raw.length;
    LINK_RE.lastIndex = pos;
  }
  return out + hl(text.slice(pos));
}

function whoHtml(list) {
  return arr(list).map(n => {
    const p = S.people.find(x => personKey(x.name) === personKey(n));
    return p ? `<button type="button" class="plink" data-open="${p._id}" title="Відкрити картку">${hl(n)}</button>` : `<span class="tag soft">${hl(n)}</span>`;
  }).join("");
}
function nameLink(n) {
  const p = S.people.find(x => personKey(x.name) === personKey(n));
  return p ? `<button type="button" class="plink2" data-open="${p._id}" title="Відкрити картку">${hl(n)}</button>` : `<span class="nm-plain">${hl(n)}</span>`;
}

function accessMailto(docName) {
  const a = (S.faq && S.faq.access) || (S.docs && S.docs.access) || {};
  if (!a.email || !EMAIL_RE.test(a.email)) return "";
  return "mailto:" + a.email + "?subject=" + encodeURIComponent("Доступ до документа: " + docName);
}
function accessWho() {
  const a = (S.faq && S.faq.access) || (S.docs && S.docs.access) || {};
  return firstName(a.name) === "Микола" ? "Миколі" : a.name ? "адміністраторові (" + a.name + ")" : "адміністраторові";
}

function docsHtml(list) {
  return arr(list).map(d => {
    const u = safeUrl(d.url);
    if (!u) return `<span class="doclink plain">${hl(d.name)}</span>`;
    return `<a class="doclink" href="${esc(u)}" target="_blank" rel="noopener noreferrer"${d.locked ? ` title="Доступ до цієї теки мають не всі. Не відкривається? Напишіть ${esc(accessWho())}"` : ""}>${d.locked ? '<span class="lock" aria-label="обмежений доступ">🔒</span>' : ""}${hl(d.name)}</a>`;
  }).join("");
}

function qaHtml(f, open) {
  if (f.kind === "t") return threadHtml(f, open);
  const meta = [];
  if (arr(f.who).length) meta.push(`<div><div class="lbl">До кого</div><div class="people">${whoHtml(f.who)}</div></div>`);
  if (arr(f.docs).length) meta.push(`<div><div class="lbl">Документи</div><div class="doclist">${docsHtml(f.docs)}</div></div>`);
  const fixing = S.fix.open === f.id;
  const info = fixInfo(f), acts = fixActions(f, false);
  const foot = info || acts || S.fix.status[f.id] ? `<div class="fix-foot">${info ? `<span class="fix-info">${info}</span>` : ""}${acts}${fixStatus(f.id)}</div>` : "";
  return `<article class="qa${f.flag ? " flagged" : ""}" id="faq-${esc(f.id)}"><details${open || fixing || S.openQ.has(f.id) ? " open" : ""} data-qid="${esc(f.id)}"><summary><span class="qa-q">${hl(f.q)}</span>${f.flag ? FLAG_BADGE : ""}<span class="qa-topic">${esc(f.topic)}</span></summary>
    <div class="qa-body">${fixing ? fixFormHtml(f, f.a, true) : `<div class="qa-a">${richText(f.a)}</div>${flagHtml(f)}`}${meta.length ? `<div class="qa-meta">${meta.join("")}</div>` : ""}${fixing ? "" : foot}</div></details></article>`;
}

// ── «Це вже не так» (1.5): виправити може будь-хто з команди або лише позначити; усе пишеться в «Журнал змін» ──
const FLAG_BADGE = `<span class="badge warn">можливо, застаріло</span>`;
function flagHtml(x) {
  if (!x.flag) return "";
  const f = x.flag;
  return `<div class="flag" role="note"><strong>Можливо, вже не так.</strong> ${nameLink(f.who)}${f.date ? ", " + esc(fmtDate(f.date)) : ""}: «${hl(f.note)}»
    <span class="flag-act"><button type="button" class="linkbtn small" data-fixopen="${esc(x.id)}">Виправити</button><button type="button" class="linkbtn small" data-fixok="${esc(x.id)}">Відповідь чинна</button></span></div>`;
}
// «виправлено: Ольга Виноградова, 12.12.2026» або «перевірено: …» — що пізніше
function fixInfo(x) {
  const t = d => d && d.date ? new Date(d.date).getTime() || 0 : 0;
  const last = x.okBy && t(x.okBy) >= t(x.fixed) ? ["перевірено", x.okBy] : x.fixed ? ["виправлено", x.fixed] : null;
  return last ? `${last[0]}: ${esc(last[1].who)}${last[1].date ? ", " + esc(fmtDate(last[1].date)) : ""}` : "";
}
function fixActions(x, own) {
  if (S.fix.open === x.id || !S.faq) return "";
  const b = [];
  if (!own) b.push(`<button type="button" class="linkbtn small" data-fixopen="${esc(x.id)}" title="Виправити або позначити, що відповідь застаріла">Це вже не так</button>`);
  if (S.faq.reviewer && !x.flag) b.push(`<button type="button" class="linkbtn small" data-fixok="${esc(x.id)}" title="Перевірено: відповідь чинна (дата перевірки запишеться в журнал)">Перевірено</button>`);
  return b.join("");
}
function fixStatus(id) { const st = S.fix.status[id]; return st && S.fix.open !== id ? `<span class="ask-status${st.err ? " err" : ""}" role="status">${esc(st.text)}</span>` : ""; }
function fixFormHtml(x, current, isBase) {
  const k = x.id, st = S.fix.status[k];
  const max = (S.faq && S.faq.maxAnswer) || 5000, maxN = (S.faq && S.faq.maxNote) || 500;
  return `<div class="fix-form" data-fixform="${esc(k)}">
    <div class="fix-h">Це вже не так</div>
    <label class="fix-l" for="fixText-${esc(k)}">Як правильно зараз</label>
    <textarea id="fixText-${esc(k)}" data-fixdraft="${esc(k)}" rows="5" maxlength="${max}">${esc(S.fix.draft[k] !== undefined ? S.fix.draft[k] : current)}</textarea>
    <label class="fix-l" for="fixNote-${esc(k)}">Що змінилося <small>(для «Лише позначити» — обов'язково)</small></label>
    <input id="fixNote-${esc(k)}" type="text" data-fixnote="${esc(k)}" maxlength="${maxN}" placeholder="Наприклад: з грудня акти підписує Андрій" value="${esc(S.fix.note[k] || "")}">
    <p class="ans-note">Виправлення одразу з'явиться в базі з вашим іменем і запишеться в журнал змін; ${isBase ? "той, хто переглядає базу," : "автор відповіді"} отримає лист. Не знаєте, як правильно? «Лише позначити»: біля відповіді з'явиться позначка з вашим коментарем, і її перевірять.</p>
    <div class="ask-actions"><button type="button" class="btn primary" data-fixsave="${esc(k)}"${S.fix.busy ? " disabled" : ""}>Зберегти виправлення</button>
      <button type="button" class="btn" data-fixflag="${esc(k)}"${S.fix.busy ? " disabled" : ""}>Лише позначити</button>
      <button type="button" class="btn" data-fixcancel>Скасувати</button>
      <span class="ask-status${st && st.err ? " err" : ""}" role="status">${esc(st ? st.text : "")}</span></div></div>`;
}
function fixTarget(id) {
  if (!S.faq) return null;
  const f = arr(S.faq.faq).find(x => x.id === id);
  if (f) return { x: f, text: f.a, base: true, qid: f.id };
  for (const t of arr(S.faq.threads)) { const a = arr(t.answers).find(y => y.id === id); if (a) return { x: a, text: a.text, base: false, qid: t.id }; }
  return null;
}
async function sendFix(id, mode) {
  if (S.fix.busy) return;
  const tg = fixTarget(id); if (!tg) return;
  const payload = { target: id, mode, base: tg.text };
  const note = String(S.fix.note[id] || "").trim();
  const fail = m => { S.fix.status[id] = { text: m, err: true }; rerenderFaq(); };
  if (mode === "fix") {
    const text = String(S.fix.draft[id] !== undefined ? S.fix.draft[id] : tg.text).trim();
    if (text.length < 2) return fail("Напишіть, як правильно зараз. Якщо не знаєте — натисніть «Лише позначити».");
    if (text === String(tg.text).trim()) return fail("Текст не змінився. Виправте його або натисніть «Лише позначити».");
    payload.text = text;
  }
  if (mode === "flag" && note.length < 3) { fail("Напишіть коротко в полі «Що змінилося», що саме вже не так."); const n = document.getElementById("fixNote-" + id); if (n) n.focus(); return; }
  if (note && mode !== "ok") payload.note = note;
  S.fix.busy = true; S.fix.status[id] = { text: mode === "ok" ? "Записую…" : "Зберігаю…" }; rerenderFaq();
  let r;
  try { r = await api("fixAnswer", payload); } catch (e) { r = null; }
  S.fix.busy = false;
  if (r && r.ok) {
    if (r.item) S.faq.faq = arr(S.faq.faq).map(f => f.id === r.item.id ? r.item : f);
    if (r.thread) putThread(r.thread);
    S.openQ.add(tg.qid);
    delete S.fix.draft[id]; delete S.fix.note[id]; S.fix.open = "";
    S.fix.status[id] = { text: mode === "fix" ? "Виправлено ✓ Записано в журнал." : mode === "flag" ? "Позначено ✓ Відповідь перевірять." : "Записано: відповідь чинна ✓" };
    rerenderFaq();
    const el = document.getElementById("faq-" + tg.qid);
    if (el) { el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
    return;
  }
  fail(r && r.error === "AUTH_REQUIRED" ? "Сесія завершилася — нічого не збережено. Скопіюйте текст, натисніть «Оновити» вгорі й спробуйте ще раз."
    : (r && r.message) || "Не вдалося зберегти. Спробуйте ще раз за хвилину.");
}
// Позначені «застаріло» — угорі для тих, хто переглядає базу, і для авторів позначених відповідей
function renderFaqFlags() {
  const box = $("faqFlags");
  const list = [];
  if (S.faq && S.faq.ok) {
    arr(S.faq.faq).forEach(f => { if (f.flag && S.faq.reviewer) list.push({ q: f.q, go: f.id }); });
    arr(S.faq.threads).forEach(t => arr(t.answers).forEach(a => { if (a.flag && (S.faq.reviewer || a.mine)) list.push({ q: t.q, go: t.id, mine: a.mine }); }));
  }
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<b>Позначено «можливо, вже не так»: ${list.length}.</b> Виправте або натисніть «Відповідь чинна»: ` +
    list.slice(0, 5).map(x => `<button type="button" class="linkbtn" data-goq="${esc(x.go)}">«${esc(x.q.length > 70 ? x.q.slice(0, 70) + "…" : x.q)}»</button>${x.mine ? " (ваша відповідь)" : ""}`).join(", ") + (list.length > 5 ? ` і ще ${list.length - 5}` : "") : "";
}

// ── питання колег (1.4) ──
function topicSelect(id, current) {
  const topics = arr(S.faq && S.faq.topics);
  const cur = S.ans.topic[id] !== undefined ? S.ans.topic[id] : (current || "");
  const isNew = cur && !topics.includes(cur);
  return `<div class="ans-topic"><label>Тема <select data-topicsel="${esc(id)}">
      <option value=""${!cur ? " selected" : ""}>— без теми —</option>
      ${topics.map(t => `<option value="${esc(t)}"${t === cur ? " selected" : ""}>${esc(t)}</option>`).join("")}
      <option value="__new"${isNew ? " selected" : ""}>Нова тема…</option></select></label>
    <input type="text" data-topicnew="${esc(id)}" maxlength="${(S.faq && S.faq.maxTopic) || 60}" placeholder="Назва нової теми" value="${isNew ? esc(cur) : ""}"${isNew ? "" : " hidden"}></div>`;
}

function ansFormHtml(t) {
  const st = S.ans.status[t.id];
  return `<div class="ans-form" data-form="${esc(t.id)}">
    <label class="sr" for="ansText-${esc(t.id)}">Ваша відповідь</label>
    <textarea id="ansText-${esc(t.id)}" data-ansdraft="${esc(t.id)}" rows="4" maxlength="${(S.faq && S.faq.maxAnswer) || 5000}" placeholder="Ваша відповідь">${esc(S.ans.draft[t.id] || "")}</textarea>
    ${topicSelect(t.id, t.topic)}
    <p class="ans-note">Відповідь одразу з'явиться в базі з вашим іменем${t.mine ? "" : ", а автор отримає її на пошту"}. Виправити її зможете ви або адміни.</p>
    <div class="ask-actions"><button type="button" class="btn primary" data-anssend="${esc(t.id)}"${S.ans.busy ? " disabled" : ""}>Опублікувати відповідь</button>
      <button type="button" class="btn" data-anscancel>Скасувати</button>
      <span class="ask-status${st && st.err ? " err" : ""}" role="status">${esc(st ? st.text : "")}</span></div></div>`;
}

function answerHtml(t, a) {
  const editing = S.ans.edit === a.id;
  const st = S.ans.status[a.id];
  const by = `<div class="ans-by">— ${nameLink(a.who)}${a.date ? `, ${esc(fmtDate(a.date))}` : ""}${a.edited ? ` <span class="edited" title="Виправлено ${esc(fmtDate(a.edited))}">(виправлено)</span>` : ""}`;
  if (editing) {
    const key = "e:" + a.id;
    return `<li class="ans editing" id="ans-${esc(a.id)}">
      <label class="sr" for="ansEdit-${esc(a.id)}">Виправити відповідь</label>
      <textarea id="ansEdit-${esc(a.id)}" data-ansdraft="${esc(key)}" rows="4" maxlength="${(S.faq && S.faq.maxAnswer) || 5000}">${esc(S.ans.draft[key] !== undefined ? S.ans.draft[key] : a.text)}</textarea>
      ${topicSelect(key, t.topic)}
      <div class="ask-actions"><button type="button" class="btn primary" data-anssave="${esc(a.id)}"${S.ans.busy ? " disabled" : ""}>Зберегти</button>
        <button type="button" class="btn" data-anscancel>Скасувати</button>
        ${S.ans.del === a.id ? `<span class="del-confirm">Видалити відповідь? <button type="button" class="linkbtn danger" data-ansdelyes="${esc(a.id)}">Так, видалити</button> <button type="button" class="linkbtn" data-ansdelno>Ні</button></span>`
          : `<button type="button" class="linkbtn danger" data-ansdel="${esc(a.id)}">Видалити</button>`}
        <span class="ask-status${st && st.err ? " err" : ""}" role="status">${esc(st ? st.text : "")}</span></div></li>`;
  }
  if (S.fix.open === a.id) return `<li class="ans editing" id="ans-${esc(a.id)}">${fixFormHtml(a, a.text, false)}</li>`;
  const info = fixInfo(a);
  return `<li class="ans${a.flag ? " flagged" : ""}" id="ans-${esc(a.id)}"><div class="qa-a">${richText(a.text)}</div>${flagHtml(a)}${by}${info ? ` <span class="fix-info">· ${info}</span>` : ""}${a.canEdit ? ` <button type="button" class="linkbtn small" data-ansedit="${esc(a.id)}">Виправити</button>` : ""}${fixActions(a, a.mine)}${fixStatus(a.id)}</div></li>`;
}

function threadHtml(t, open) {
  const answers = arr(t.answers);
  const isOpen = open || S.openQ.has(t.id) || S.ans.open === t.id || answers.some(a => a.id === S.ans.edit || a.id === S.fix.open);
  const to = arr(t.to).length ? ` · кому: ${arr(t.to).map(esc).join(", ")}` : "";
  const waitsMe = t.toMe && !answers.some(a => a.mine);
  const badge = waitsMe ? `<span class="badge">питання до вас</span>` : "";
  // на власне питання без відповідей кнопки немає: чекаємо колег
  const action = S.ans.open === t.id ? ansFormHtml(t)
    : t.canAnswer && !(t.mine && !answers.length) ? `<button type="button" class="btn ${answers.length ? "" : "primary"}" data-ansopen="${esc(t.id)}">${answers.length ? "Додати відповідь" : "Відповісти"}</button>` : "";
  const flagged = answers.some(a => a.flag);
  return `<article class="qa thread${waitsMe ? " tome" : ""}${flagged ? " flagged" : ""}" id="faq-${esc(t.id)}"><details${isOpen ? " open" : ""} data-qid="${esc(t.id)}"><summary><span class="qa-q">${hl(t.q)}</span>${badge}${flagged ? FLAG_BADGE : ""}<span class="qa-topic">${esc(answers.length ? t._topic : "без відповіді")}</span></summary>
    <div class="qa-body"><div class="qa-asked">Питає ${nameLink(t.author)}${t.date ? ` · ${esc(fmtDate(t.date))}` : ""}${to}</div>
      ${answers.length ? `<ol class="answers">${answers.map(a => answerHtml(t, a)).join("")}</ol>` : ""}
      ${action ? `<div class="ans-action">${action}</div>` : ""}</div></details></article>`;
}

function renderFaqTopics() {
  const list = S.faq && S.faq.ok ? arr(S.faqItems) : [];
  const topics = [];
  list.forEach(f => { const tp = f._topic || f.topic; if (!topics.includes(tp)) topics.push(tp); });
  const cnt = tp => list.filter(f => (f._topic || f.topic) === tp).length;
  $("faqTopics").innerHTML = list.length ? [`<button type="button" class="chip" data-topic="" aria-pressed="${!S.fq.topic}">Усі</button>`]
    .concat(topics.map(t => `<button type="button" class="chip" data-topic="${esc(t)}" aria-pressed="${S.fq.topic === t}">${esc(t)} <small>${cnt(t)}</small></button>`)).join("") : "";
}

function renderFaqMine() {
  const box = $("faqMine");
  const mine = S.faq && S.faq.ok ? arr(S.faq.threads).filter(t => t.toMe && !arr(t.answers).some(a => a.mine)) : [];
  box.hidden = !mine.length;
  box.innerHTML = mine.length ? `<b>Вам поставили ${mine.length === 1 ? "питання" : "питання: " + mine.length}.</b> ` +
    mine.slice(0, 3).map(t => `<button type="button" class="linkbtn" data-goq="${esc(t.id)}">«${esc(t.q.length > 70 ? t.q.slice(0, 70) + "…" : t.q)}»</button>`).join(", ") : "";
}

function renderOpenQ() {
  const box = $("openQ");
  const list = arr(S.faqOpenQ).slice().sort((a, b) => (b.toMe - a.toMe));
  const filtered = !!(S.fq.q || S.fq.topic);
  box.hidden = !list.length || filtered;
  if (box.hidden) { box.innerHTML = ""; return; }
  const saved = TERMS; TERMS = [];
  box.innerHTML = `<h2>Чекають на відповідь <small>${list.length}</small></h2>
    <p class="lead">Нові питання колег. Відповісти може ${S.faq.anyoneCanAnswer ? "кожен, хто знає відповідь" : "той, кому питання адресоване"}: відповідь одразу з'явиться в базі.</p>
    ${list.map(t => threadHtml(t, false)).join("")}`;
  TERMS = saved;
}

function renderFaqList() {
  const box = $("faqList");
  if (S.faqErr || !S.faq) {
    box.innerHTML = S.faqErr ? `<div class="banner">Не вдалося завантажити базу питань. Натисніть «Оновити» вгорі.</div>` : `<div class="loading">Завантажую питання…</div>`;
    $("faqCount").textContent = ""; $("faqReset").hidden = true; $("ask").hidden = true; $("openQ").hidden = true; $("faqMine").hidden = true; $("faqFlags").hidden = true;
    return;
  }
  if (S.faq.notReady) {
    box.innerHTML = `<div class="empty">Базу питань ще не підключено.${S.me && S.me.isAdmin ? " Адмінам: запустіть testSetup в Apps Script (див. «00_Читай_мене»)." : ""}</div>`;
    $("faqCount").textContent = ""; $("faqReset").hidden = true; $("ask").hidden = true; $("openQ").hidden = true; $("faqMine").hidden = true;
    return;
  }
  const terms = faqTerms(S.fq.q);
  let list = arr(S.faqItems).filter(f => (!S.fq.topic || (f._topic || f.topic) === S.fq.topic) && faqMatches(f, terms));
  if (terms.length) list = list.map((f, i) => [faqScore(f, terms), i, f]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[2]);
  const saved = TERMS; TERMS = terms; HL_WHOLE = true;
  const open = terms.length > 0 && list.length <= 4;
  box.innerHTML = list.length ? list.map(f => qaHtml(f, open)).join("")
    : `<div class="empty">Такого питання в базі ще немає.${S.fq.q ? ` <button type="button" class="linkbtn" data-askprefill>Запитати «${esc(S.fq.q.slice(0, 80))}»</button>` : ""}</div>`;
  TERMS = saved; HL_WHOLE = false;
  const any = !!(S.fq.q || S.fq.topic);
  const total = arr(S.faqItems).length;
  $("faqCount").textContent = any ? `Знайдено: ${list.length} з ${total}` : `Питань у базі: ${total}`;
  $("faqReset").hidden = !any;
  $("ask").hidden = false;
  renderOpenQ(); renderFaqMine(); renderFaqFlags();
}

function rcLabel(r) { return `<label><input type="checkbox" data-rc="${esc(r.id)}"${S.ask.to.has(r.id) ? " checked" : ""}> ${esc(r.name)}</label>`; }
function renderAsk() {
  if (!S.faq || !S.faq.ok || S.faq.notReady) return;
  const rc = arr(S.faq.recipients);
  const def = rc.filter(r => r.def), others = rc.filter(r => !r.def);
  const names = joinNames(shortNames(def.map(r => r.name)));
  // 1.5: галочок за умовчанням немає; «Адресати» — запасний варіант «не знаєте, кого питати»
  $("askIntro").textContent = rc.length
    ? "Позначте, кого запитати: можна будь-кого з команди. Поки ви пишете, портал підкаже, хто з колег знає тему (за картою експертиз)." +
      (def.length ? ` Не знаєте, кого питати, — ${def.length > 1 ? names + " підкажуть" : names + " підкаже"}.` : "") +
      " Відповідь прийде вам на пошту й одразу з'явиться в базі, щоб наступному вже не довелося шукати."
    : "Список колег з поштою поки порожній — адміни ще його не заповнили.";
  // зверху — «не знаєте, кого питати» і всі, кого вже позначили
  const extra = others.filter(r => S.ask.to.has(r.id));
  $("askTo").innerHTML = (def.length ? `<span class="rc-hint">Не знаєте, кого питати:</span>` : "") + def.map(rcLabel).join("") +
    (extra.length ? `<span class="rc-hint mine">Ви позначили:</span>` + extra.map(rcLabel).join("") : "");
  askSuggest();
  const f = norm(S.ask.find);
  $("askMore").hidden = !others.length;
  $("askMoreN").textContent = others.length ? String(others.length) : "";
  $("askMoreList").innerHTML = others.map(r => `<span class="rc-item"${f && norm(r.name).indexOf(f) < 0 ? " hidden" : ""} data-rcname="${esc(norm(r.name))}">${rcLabel(r)}</span>`).join("");
  $("askText").maxLength = S.faq.maxLen || 2000;
  askLenUpdate();
}

function askLenUpdate() {
  const max = (S.faq && S.faq.maxLen) || 2000, n = $("askText").value.length;
  const el = $("askLen");
  el.textContent = n > max * 0.8 ? `${n} / ${max}` : "";
  el.className = "ask-len" + (n > max ? " over" : "");
}

// Схожі питання з бази, поки людина пише
function askSimilar() {
  const box = $("askSimilar");
  const words = faqTerms($("askText").value).filter(t => t.length >= 3);
  if (!S.faq || !S.faq.ok || words.length < 1) { box.hidden = true; return; }
  const scored = arr(S.faqItems).map(f => {
    let s = 0; words.forEach(w => { if (f._q.indexOf(w) >= 0) s += 2; else if (f._all.indexOf(w) >= 0) s += 1; });
    return [s, f];
  }).filter(x => x[0] >= Math.min(3, words.length + 1)).sort((a, b) => b[0] - a[0]).slice(0, 3);
  box.hidden = !scored.length;
  box.innerHTML = scored.length ? `<b>Можливо, відповідь уже є:</b><ul>${scored.map(([, f]) => `<li><button type="button" class="linkbtn" data-faq="${esc(f.id)}">${esc(f.q)}</button></li>`).join("")}</ul>` : "";
}

// ── «Можливо, знають» (1.5): хто з колег знає тему — за картою експертиз і «До кого» у схожих питаннях бази ──
const STOP = new Set(("як де що хто коли чому чи можна треба потрібно мені нам вам мене його її їх цей ця це ці той та те для про при від " +
  "до на за під над між або але ще вже також лише тільки якщо щоб куди звідки який яка яке які якого якої яку будь хтось щось взяти " +
  "зробити бути буде маю має мають можу може можете скажіть підкажіть ласка дякую колеги колего привіт добрий день наш наша наше наші " +
  "свій своя своє свої все всі усі усе там тут так ось отже потім зараз сьогодні завтра вчора").split(" "));
const SUGGEST_FIELDS = [["topics", "звертатися", 5], ["adminQ", "адмінпитання", 4], ["faq", "часто питають", 4], ["adjacent", "суміжне", 3],
  ["comms", "комунікації", 2], ["tools", "інструменти", 2], ["now", "зараз працює над", 1], ["dirs", "напрям", 1]];
function suggestWords(text) {
  return norm(text).replace(/[«»"“”„.,!?:;()\[\]\/\\+=*&%#№_-]/g, " ").split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w)).map(stem).filter(w => w.length >= 3);
}
// Слово з початку: «акт» знаходить «акти», але не «контакти»
const LETTER = /[a-zа-яіїєґ'0-9]/;
function wordAt(hay, w) {
  for (let i = hay.indexOf(w); i >= 0; i = hay.indexOf(w, i + 1)) if (i === 0 || !LETTER.test(hay[i - 1])) return i;
  return -1;
}
function suggestPeople(text) {
  const words = suggestWords(text);
  if (!words.length || !S.people.length || !S.faq) return [];
  const rcByKey = new Map(arr(S.faq.recipients).map(r => [personKey(r.name), r]));
  const meKey = S.me && S.me.name ? personKey(S.me.name) : "";
  // «До кого» у схожих питаннях бази — сильна підказка
  const whoBoost = new Map();
  arr(S.faq.faq).forEach(f => {
    if (!f._q) return;
    let s = 0; words.forEach(w => { s += wordAt(f._q, w) >= 0 ? 2 : wordAt(f._all, w) >= 0 ? 1 : 0; });
    if (s >= Math.min(3, words.length + 1)) arr(f.who).forEach(n => { const k = personKey(n); whoBoost.set(k, Math.max(whoBoost.get(k) || 0, s)); });
  });
  const out = [];
  S.people.forEach(p => {
    const key = personKey(p.name), r = rcByKey.get(key);
    if (!r || key === meKey) return;
    const val = { topics: p.topics, adminQ: arr(p.adminQ).join("; "), faq: p.faq, adjacent: p.adjacent, comms: arr(p.comms).join("; "),
      tools: [p.adminTools, p.commsTools].filter(Boolean).join("; "), now: p.now, dirs: arr(p.dirs).map(d => DIR_SHORT[d] || d).concat(arr(p.dirsOther)).join("; ") };
    let s = 0, best = null;
    words.forEach(w => {
      for (const [k, label, wt] of SUGGEST_FIELDS) {
        const v = String(val[k] || "");
        if (v && wordAt(norm(v), w) >= 0) { s += wt; if (!best || wt > best.wt) best = { label, v, w, wt }; break; }
      }
    });
    const wb = whoBoost.get(key) || 0;
    if (wb) s += 6;
    if (s < 4 || (!wb && (!best || best.wt < 3))) return;
    out.push({ r, s, best, wb });
  });
  return out.sort((a, b) => b.s - a.s).slice(0, 4);
}
// Шматок поля, де знайшлося слово: «…Paperless, акти, табелі…»
function suggestWhy(x) {
  if (!x.best) return "у базі — «До кого» для схожого питання";
  const parts = x.best.v.split(/\s*(?:;|\n|•)\s*/).filter(Boolean);
  let part = parts.find(t => wordAt(norm(t), x.best.w) >= 0) || x.best.v;
  if (part.length > 90) { const i = Math.max(0, wordAt(norm(part), x.best.w) - 35); part = (i ? "…" : "") + part.slice(i, i + 85).trim() + "…"; }
  return x.best.label + ": " + part;
}
function askSuggest() {
  const box = $("askSuggest");
  if (!box) return;
  const list = suggestPeople($("askText").value);
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<div class="sg-h">Можливо, знають <small>(за картою експертиз)</small></div>` +
    list.map(x => `<div class="sg"><label><input type="checkbox" data-rc="${esc(x.r.id)}"${S.ask.to.has(x.r.id) ? " checked" : ""}> <strong>${esc(x.r.name)}</strong></label> <small>${esc(suggestWhy(x))}</small></div>`).join("") : "";
}

function openFaq(id, opts) {
  opts = opts || {};
  S.fq = { q: "", topic: "" }; $("fq").value = "";
  S.openQ.add(id);
  const t = arr(S.faq && S.faq.threads).find(x => x.id === id);
  if (t && opts.answer && t.canAnswer && !arr(t.answers).some(a => a.mine) && !t.mine) S.ans.open = id;
  renderFaqTopics(); renderFaqList(); switchTab("faq");
  const el = document.getElementById("faq-" + id);
  if (!el) return false;
  el.querySelector("details").open = true;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600);
  if (S.ans.open === id) { const ta = document.getElementById("ansText-" + id); if (ta) ta.focus({ preventScroll: true }); }
  return true;
}

// Посилання з листа: …/CPLR-Portal/#q=<id>
function readHash() {
  const h = String(location.hash || "");
  let m = h.match(/^#q=([A-Za-z0-9]+)$/);
  if (m && QID_RE.test(m[1])) { S.pendingQ = m[1]; return; }
  // 1.6: рядок календаря звітів (#r=<id>) або просто вкладка «Звіти» (#zvity)
  m = h.match(/^#r=([A-Za-z0-9]+)$/);
  if (m && RID_RE.test(m[1])) { S.pendingR = m[1]; return; }
  if (h === "#zvity") S.pendingR = "tab";
}
function clearHash() { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} }
function openPendingQ() {
  if (!S.pendingQ || !S.faq || !S.faq.ok) return;
  const id = S.pendingQ; S.pendingQ = ""; clearHash();
  if (!openFaq(id, { answer: true })) {
    switchTab("faq");
    const m = $("faqMine"); m.hidden = false;
    m.innerHTML = "<b>Цього питання на порталі немає:</b> можливо, його приховали адміни.";
  }
}

function askStatus(text, err) { const s = $("askStatus"); s.textContent = text || ""; s.className = "ask-status" + (err ? " err" : ""); }

async function sendQuestion() {
  if (S.ask.sending) return;
  const text = $("askText").value.trim();
  const max = (S.faq && S.faq.maxLen) || 2000;
  if (text.length < 5) { askStatus("Напишіть питання трохи докладніше.", true); $("askText").focus(); return; }
  if (text.length > max) { askStatus(`Питання задовге: до ${max} знаків.`, true); return; }
  const to = [...S.ask.to];
  if (!to.length) { askStatus("Позначте хоча б одного адресата.", true); return; }
  if (to.length > 20) { askStatus("Забагато адресатів: до 20.", true); return; }
  S.ask.sending = true; $("askSend").disabled = true; askStatus("Надсилаю…");
  let r;
  try { r = await api("askQuestion", { text, to }); } catch (e) { r = null; }
  S.ask.sending = false; $("askSend").disabled = false;
  if (r && r.ok) {
    askStatus("");
    if (r.thread && S.faq && S.faq.ok) { S.faq.threads = [r.thread].concat(arr(S.faq.threads).filter(t => t.id !== r.thread.id)); prepareFaq(); renderFaqTopics(); renderFaqList(); }
    $("askForm").hidden = true;
    const d = $("askDone");
    d.hidden = false;
    d.innerHTML = `<b>Готово, питання надіслано: ${esc(shortNames(r.sentTo).join(", "))}.</b> Воно вже в базі, у блоці «Чекають на відповідь». Відповідь прийде вам на пошту. Дякуємо: саме з таких питань база і росте. ` +
      `<button type="button" class="linkbtn" id="askAgain">Запитати ще</button>`;
    $("askText").value = ""; $("askSimilar").hidden = true; $("askSuggest").hidden = true; S.ask.to = new Set(); renderAsk(); askLenUpdate();
    return;
  }
  if (r && r.error === "AUTH_REQUIRED") {
    askStatus(r.denied ? "Цієї адреси немає в списку доступу." : "Сесія завершилася, питання не надіслано. Скопіюйте текст, натисніть «Оновити» вгорі й надішліть ще раз.", true);
    return;
  }
  askStatus((r && (r.error === "INVALID" || r.error === "LIMIT" || r.error === "NOT_READY") && r.message) || "Не вдалося надіслати. Спробуйте ще раз за хвилину.", true);
}

// ── відповіді на порталі ──
function topicValue(key) {
  if (S.ans.topic[key] !== undefined) return S.ans.topic[key];
  return null; // не чіпали — сервер лишить тему як є
}
function putThread(th) {
  if (!th || !S.faq) return;
  S.faq.threads = arr(S.faq.threads).map(t => t.id === th.id ? th : t);
  if (th.topic && !arr(S.faq.topics).includes(th.topic)) S.faq.topics = arr(S.faq.topics).concat([th.topic]);
  S.openQ.add(th.id);
}
function rerenderFaq() { const y = window.scrollY; prepareFaq(); renderFaqTopics(); renderFaqList(); window.scrollTo(0, y); }
function ansFail(key, r, what) {
  const msg = r && r.error === "AUTH_REQUIRED" ? "Сесія завершилася — текст не збережено. Скопіюйте його, натисніть «Оновити» вгорі й спробуйте ще раз."
    : (r && r.message) || `Не вдалося ${what}. Спробуйте ще раз за хвилину.`;
  S.ans.status[key] = { text: msg, err: true }; rerenderFaq();
}

async function sendAnswer(id) {
  if (S.ans.busy) return;
  const text = String(S.ans.draft[id] || "").trim();
  const max = (S.faq && S.faq.maxAnswer) || 5000;
  if (text.length < 2) { S.ans.status[id] = { text: "Напишіть відповідь.", err: true }; rerenderFaq(); return; }
  if (text.length > max) { S.ans.status[id] = { text: `Відповідь задовга: до ${max} знаків.`, err: true }; rerenderFaq(); return; }
  const tv = topicValue(id);
  S.ans.busy = true; S.ans.status[id] = { text: "Публікую…" }; rerenderFaq();
  let r;
  try { r = await api("answerQuestion", Object.assign({ id, text }, tv !== null ? { topic: tv } : {})); } catch (e) { r = null; }
  S.ans.busy = false;
  if (r && r.ok) {
    putThread(r.thread);
    delete S.ans.draft[id]; delete S.ans.topic[id]; delete S.ans.status[id]; S.ans.open = "";
    rerenderFaq();
    const el = document.getElementById("faq-" + id);
    if (el) { el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); el.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    return;
  }
  ansFail(id, r, "опублікувати");
}

async function saveAnswer(aid, remove) {
  if (S.ans.busy) return;
  const key = "e:" + aid;
  const payload = { answerId: aid };
  if (!remove) {
    const text = String(S.ans.draft[key] !== undefined ? S.ans.draft[key] : (document.getElementById("ansEdit-" + aid) || {}).value || "").trim();
    if (text.length < 2) { S.ans.status[aid] = { text: "Відповідь не може бути порожньою. Щоб прибрати її, натисніть «Видалити».", err: true }; rerenderFaq(); return; }
    payload.text = text;
    const tv = topicValue(key); if (tv !== null) payload.topic = tv;
  }
  S.ans.busy = true; S.ans.status[aid] = { text: remove ? "Видаляю…" : "Зберігаю…" }; rerenderFaq();
  let r;
  try { r = await api(remove ? "deleteAnswer" : "editAnswer", payload); } catch (e) { r = null; }
  S.ans.busy = false;
  if (r && r.ok) {
    putThread(r.thread);
    delete S.ans.draft[key]; delete S.ans.topic[key]; delete S.ans.status[aid]; S.ans.edit = ""; S.ans.del = "";
    rerenderFaq(); return;
  }
  ansFail(aid, r, remove ? "видалити" : "зберегти");
}

function renderFaqAll() { prepareFaq(); renderFaqTopics(); renderFaqList(); renderAsk(); }

async function loadFaq(promise) {
  let r;
  try { r = await (promise || api("getFaq")); } catch (e) { r = null; }
  if (!S.data) return; // поки чекали — вийшли
  if (r && r.ok) { S.faq = r; S.faqErr = false; }
  else if (r && r.error === "AUTH_REQUIRED") return;
  else if (!S.faq) S.faqErr = true;
  renderFaqAll();
  openPendingQ();
}

// ══ ЗВІТИ ДОНОРАМ (1.6) ═════════════════════════════════
// Календар дедлайнів з аркуша «Календар звітів». Сум тут немає: лише дати, події, відповідальні.
// Права («Подано», «Змінити», «Зняти позначку») перевіряє сервер; сторінка лише показує кнопки тим, кому сервер дозволив.
// 1.7: у позначці є дата подання — портал показує «вчасно» або «із запізненням на N днів». Рядок може мати частини
// (фінансовий звіт, змістовний звіт, запит на платіж): кожна позначається окремо, зі своєю датою й коментарем.
S.rep = null; S.repErr = false; S.repLoading = false;
S.repF = { project: "", all: false };
// open — яку форму відкрито: «<id рядка>» або «<id рядка>:<частина>»; edit — це «Змінити», а не нова позначка
S.repUi = { open: "", edit: false, note: {}, date: {}, busy: "", status: {}, missing: false };
S.pendingR = ""; // рядок із листа: …/CPLR-Portal/#r=<id>; "tab" — просто відкрити вкладку (#zvity)
S.repSet = null;
const RID_RE = /^r[A-Za-z0-9]{6,20}$/;
const WD_SHORT = ["нд", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
function plural(n, one, few, many) {
  n = Math.abs(n) % 100; const n1 = n % 10;
  if (n > 10 && n < 20) return many;
  if (n1 > 1 && n1 < 5) return few;
  return n1 === 1 ? one : many;
}
function repParts(ymd) { const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; }
function repDateTxt(ymd) { const p = repParts(ymd); return p ? `${String(p.d).padStart(2, "0")}.${String(p.m).padStart(2, "0")}.${p.y}` : String(ymd || ""); }
function repWeekday(ymd) { const p = repParts(ymd); return p ? WD_SHORT[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] : ""; }
// «rAbc123:fin» → { id, part }; ключ частини — лише малі латинські літери
function repKey(k) { k = String(k || ""); const i = k.indexOf(":"); return i < 0 ? { id: k, part: "" } : { id: k.slice(0, i), part: k.slice(i + 1) }; }
function repPartsOf(r) { return arr(r && r.parts).filter(p => p && /^[a-z]{1,12}$/.test(String(p.key))); }
function repToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function repLateTxt(late) { late = Math.max(0, Math.round(+late) || 0); return late > 0 ? `із запізненням на ${late} ${plural(late, "день", "дні", "днів")}` : "вчасно"; }
// «15.12.2026 · із запізненням на 8 днів»; дати подання немає (позначили до 1.7) — так і кажемо
function repSubHtml(date, late) {
  if (!repParts(date)) return `<span class="rep-sub none">дату подання не вказано</span>`;
  const n = Math.max(0, Math.round(+late) || 0);
  return `<span class="rep-sub">${esc(repDateTxt(date))} · <span class="${n > 0 ? "rep-late" : "rep-ontime"}">${esc(repLateTxt(n))}</span></span>`;
}
function repWhen(d) {
  d = +d || 0;
  if (d === 0) return "сьогодні";
  if (d === 1) return "завтра";
  if (d === -1) return "учора";
  const w = `${Math.abs(d)} ${plural(d, "день", "дні", "днів")}`;
  return d > 0 ? "через " + w : w + " тому";
}
// done — подано (зелений); closed — закрито автоматично (сірий); late — прострочено без позначки (червоний);
// soon — до дедлайну 14 днів і менше (помаранчевий); past — подія без позначки минула; plan — ще не скоро
function repState(r) {
  if (r.status === "done") return "done";
  if (r.status === "closed") return "closed";
  if (r.days < 0) return r.info ? "past" : "late";
  return r.days <= ((S.rep && S.rep.soonDays) || 14) ? "soon" : "plan";
}
// За умовчанням (1.6.1): усе, що попереду, — без обмеження в днях; усе прострочене без позначки і щойно подане (дедлайн не давніше 14 днів).
// «Показати й минулі» додає історію: давно подане, закрите автоматично, події, що минули. windowDays із сервера більше не використовується.
function repVisible(r) {
  if (S.repF.all) return true;
  const st = repState(r);
  if (st === "late") return true;
  if (r.days >= 0) return true;
  return st === "done" && r.days >= -((S.rep && S.rep.fadeDays) || 14);
}

async function loadReports() {
  if (S.repLoading) return;
  S.repLoading = true;
  if (!S.rep) $("repBody").innerHTML = `<div class="loading">Завантажую календар звітів…</div>`;
  let r;
  try { r = await api("getReports"); } catch (e) { r = null; }
  S.repLoading = false;
  if (!S.data) return; // поки чекали — вийшли
  if (r && r.error === "AUTH_REQUIRED") { forget(r.denied ? "Цієї адреси немає в списку доступу." : "Сесія завершилася. Увійдіть ще раз.", !!r.denied); return; }
  if (r && r.ok) { S.rep = r; S.repErr = false; } else S.repErr = true;
  renderReports();
  openPendingR();
}

function repStatusHtml(r, st) {
  const by = `${r.by ? esc(r.by) : ""}${r.at ? (r.by ? ", " : "") + esc(fmtDate(r.at)) : ""}`;
  const parts = repPartsOf(r), nDone = parts.filter(p => p.done).length;
  const some = nDone && nDone < parts.length ? `<span class="rep-badge part">подано ${nDone} з ${parts.length}</span>` : "";
  if (st === "done") return `<span class="rep-badge ok">✓ ${esc(r.label || "Подано")}</span>${parts.length ? "" : repSubHtml(r.sub, r.late)}${by ? `<span class="rep-by">позначка: ${by}</span>` : ""}`;
  if (st === "closed") return `<span class="rep-badge off">Не позначено</span>${some}<span class="rep-by">закрито автоматично${r.at ? " " + esc(fmtDate(r.at)) : ""}</span>`;
  if (some) return some;
  if (st === "late") return `<span class="rep-badge late">без позначки</span>`;
  if (st === "past") return `<span class="rep-badge off">минуло</span>`;
  return "";
}
// Частини рядка: назва, чи подано й коли, коментар, хто позначив; кнопки — тим, кому сервер дозволив
function repPartsHtml(r, parts, can) {
  const k = esc(r.id), dis = S.repUi.busy ? " disabled" : "", label = r.doneLabel || "Подано";
  return `<ul class="rep-parts">${parts.map(p => {
    const pk = `${k}:${esc(p.key)}`;
    const by = `${p.by ? esc(p.by) : ""}${p.at ? (p.by ? ", " : "") + esc(repDateTxt(p.at)) : ""}`;
    const act = !can ? "" : p.done
      ? `<button type="button" class="linkbtn small" data-repedit="${pk}"${dis}>Змінити</button><button type="button" class="linkbtn small" data-repunmark="${pk}"${dis}>Зняти</button>`
      : `<button type="button" class="btn" data-repopen="${pk}"${dis}>${esc(label)}</button>`;
    return `<li class="rp${p.done ? " done" : ""}"><span class="rp-n">${esc(p.name)}</span>
      <span class="rp-s">${p.done ? "✓ " + repSubHtml(p.date, p.late) : "не подано"}</span>
      ${p.done && p.note ? `<span class="rp-c">«${esc(p.note)}»</span>` : ""}${p.done && by ? `<span class="rp-by">позначка: ${by}</span>` : ""}
      ${act ? `<span class="rp-act">${act}</span>` : ""}</li>`;
  }).join("")}</ul>`;
}
// Форма позначки: дата подання (за умовчанням сьогодні) і необов'язковий коментар. Для «Змінити» — з тим, що вже записано.
function repFormHtml(r, parts) {
  const ui = S.repUi, key = ui.open, k = esc(key), part = repKey(key).part, msg = ui.status[r.id];
  const p = part ? parts.find(x => x.key === part) : null;
  const label = r.doneLabel || "Подано", today = repToday();
  const rowNote = ui.edit && !p && parts.length > 0; // у рядку з частинами «Змінити» без частини — лише загальний коментар
  const left = parts.filter(x => !x.done).map(x => String(x.name).toLowerCase());
  const head = p ? p.name : rowNote ? "Загальний коментар до рядка" : parts.length ? "Усі частини, які ще не подано: " + left.join(", ") : "";
  const date = ui.date[key] !== undefined ? ui.date[key] : today;
  const hint = ui.edit ? "Зміну буде записано в журнал."
    : "Позначку з вашим іменем побачить уся команда; вона запишеться в журнал. Якщо подано пізніше за дедлайн, портал покаже, на скільки днів. " +
      (p && left.length > 1 ? "Нагадування припиняться, коли буде подано всі частини." : "Нагадування про цей рядок припиняться.");
  return `<div class="rep-form">
      ${head ? `<div class="rep-form-h">${esc(head)}</div>` : ""}
      <div class="rep-form-row">
        ${rowNote ? "" : `<div><label class="fix-l" for="repDate-${k}">${label === "Подано" ? "Дата подання" : "Дата"}</label>
          <input id="repDate-${k}" type="date" data-repdate="${k}" max="${today}" value="${esc(date)}"></div>`}
        <div class="grow"><label class="fix-l" for="repNote-${k}">Коментар <small>(необов'язково)</small></label>
          <input id="repNote-${k}" type="text" data-repnote="${k}" maxlength="${(S.rep && S.rep.maxNote) || 500}" placeholder="Наприклад: надіслано донору, чекаємо підтвердження" value="${esc(ui.note[key] || "")}"></div>
      </div>
      <div class="ask-actions"><button type="button" class="btn primary" data-repsave="${k}"${ui.busy ? " disabled" : ""}>${ui.edit ? "Зберегти" : "Так, " + esc(label.toLowerCase())}</button>
        <button type="button" class="btn" data-repcancel>Скасувати</button>
        <span class="ask-status${msg && msg.err ? " err" : ""}" role="status">${esc(msg ? msg.text : "")}</span></div>
      <p class="ans-note">${hint}</p></div>`;
}
function repRowHtml(r) {
  const st = repState(r), k = esc(r.id), ui = S.repUi, msg = ui.status[r.id];
  const label = r.doneLabel || "Подано";
  const when = st === "done" || st === "closed" ? "" : repWhen(r.days);
  const who = arr(r.who).map(nameLink).join(", ");
  const meta = [esc(r.type || "Звіт")];
  if (r.period) meta.push("період: " + esc(r.period));
  if (who) meta.push((arr(r.who).length > 1 ? "відповідальні: " : "відповідальний: ") + who);
  const parts = r.info ? [] : repPartsOf(r), left = parts.filter(p => !p.done).length;
  const formOpen = !!ui.open && repKey(ui.open).id === r.id, can = !!r.canMark && !formOpen, dis = ui.busy ? " disabled" : "";
  let act = "";
  if (can) {
    const prim = st === "late" || st === "soon" ? " primary" : "";
    if (parts.length) {
      act = left ? `<button type="button" class="btn${prim}" data-repopen="${k}"${dis}>${esc(label)} ${left === parts.length ? "все" : "решту"}</button>`
        : `<span class="rep-acts"><button type="button" class="linkbtn small" data-repedit="${k}"${dis}>Коментар до рядка</button><button type="button" class="linkbtn small" data-repunmark="${k}"${dis}>Зняти всі позначки</button></span>`;
    } else if (st === "done") {
      act = `<span class="rep-acts"><button type="button" class="linkbtn small" data-repedit="${k}"${dis}>Змінити</button><button type="button" class="linkbtn small" data-repunmark="${k}"${dis}>Зняти позначку</button></span>`;
    } else act = `<button type="button" class="btn${prim}" data-repopen="${k}"${dis}>${esc(label)}</button>`;
  }
  return `<article class="rep s-${st}${r.mine ? " mine" : ""}" id="rep-${k}">
    <div class="rep-date"><b>${esc(repDateTxt(r.date))}</b><span>${esc(repWeekday(r.date))}${when ? " · " + esc(when) : ""}</span></div>
    <div class="rep-main"><div class="rep-ev"><span class="tag dir">${esc(r.project)}</span> ${esc(r.event)}${r.mine ? ` <span class="badge">ваш</span>` : ""}</div>
      <div class="rep-meta">${meta.join(" · ")}</div>
      ${r.note ? `<div class="rep-note">«${esc(r.note)}»</div>` : ""}
      ${parts.length ? repPartsHtml(r, parts, can) : ""}
      ${r.noMail ? `<div class="rep-note warn">Бачать лише адміни: пошти відповідального немає в «Команді» — нагадування нікому не надійдуть.</div>` : ""}${formOpen ? repFormHtml(r, parts) : ""}</div>
    <div class="rep-st">${repStatusHtml(r, st)}${act}${msg && !formOpen ? `<span class="ask-status${msg.err ? " err" : ""}" role="status">${esc(msg.text)}</span>` : ""}</div></article>`;
}

function renderReports() {
  const box = $("repBody");
  const lead = `<p class="lead">Дедлайни звітів донорам за всіма проєктами: лише дати й події, без сум. Відповідальний отримує лист за 14 днів, за 3 дні й наступного дня після дедлайну.
    Подали — натисніть «Подано» і вкажіть дату подання: це можуть керівник проєкту, члени Правління, виконавчий директор і адміни. Портал покаже, чи подано вчасно.
    Якщо фінансовий і змістовний звіти чи запит на платіж подають окремо, кожну частину позначають окремо. Якщо позначки немає, через 14 днів після дедлайну рядок закривається як «Не позначено».</p>`;
  if (!S.rep) {
    box.innerHTML = lead + (S.repErr ? `<div class="banner">Не вдалося завантажити календар звітів. Натисніть «Оновити» вгорі.</div>` : `<div class="loading">Завантажую календар звітів…</div>`);
    return;
  }
  const all = arr(S.rep.reports);
  if (S.rep.notReady || !all.length) {
    box.innerHTML = lead + `<div class="empty">Календар звітів ще порожній.${S.me && S.me.isAdmin ? " Адмінам: рядки додаються в аркуш «Календар звітів» таблиці «Запитай у Миколи»." : ""}</div>`;
    return;
  }
  const projects = [...new Set(all.map(r => r.project))].sort((a, b) => a.localeCompare(b, "uk"));
  if (S.repF.project && !projects.includes(S.repF.project)) S.repF.project = "";
  const list = all.filter(r => (!S.repF.project || r.project === S.repF.project) && repVisible(r));
  const mineLate = all.filter(r => r.mine && repState(r) === "late");
  const late = all.filter(r => repState(r) === "late").length;
  const recent = list.filter(r => repState(r) === "done").length; // щойно подані: видно ще 14 днів після дедлайну
  let html = "", month = "";
  list.forEach(r => {
    const p = repParts(r.date), key = p ? `${MONTHS[p.m - 1]} ${p.y}` : "";
    if (key !== month) { month = key; html += `<h2 class="rep-month">${esc(key)}</h2>`; }
    html += repRowHtml(r);
  });
  const sheet = S.me && S.me.isAdmin ? safeUrl(S.rep.sheetUrl) : "";
  box.innerHTML = lead +
    (S.repUi.missing ? `<div class="mine-banner"><b>Цього рядка в календарі немає:</b> можливо, його приховали або видалили.</div>` : "") +
    (mineLate.length ? `<div class="mine-banner"><b>Ваші рядки без позначки: ${mineLate.length}.</b> Якщо вже подано — натисніть «Подано», і нагадування припиняться.</div>` : "") +
    (S.me && S.me.isAdmin && S.rep.bad ? `<div class="adminnote"><b>Бачать лише адміни.</b> Рядків без дати, проєкту чи події: ${esc(S.rep.bad)} — портал їх не показує. Виправте в таблиці.</div>` : "") +
    `<div class="rep-tools">
      <label class="sr" for="repProject">Проєкт</label>
      <select id="repProject"><option value="">Усі проєкти</option>${projects.map(p => `<option value="${esc(p)}"${p === S.repF.project ? " selected" : ""}>${esc(p)}</option>`).join("")}</select>
      <button type="button" class="chip toggle" id="repAll" aria-pressed="${S.repF.all}">Показати й минулі</button>
      <span class="rep-count">${S.repF.all ? `Усі рядки: ${list.length}${late ? ` · прострочено без позначки: ${late}` : ""}`
        : `Попереду і без позначки: ${list.length - recent} з ${all.length}${late ? ` · з них прострочено: ${late}` : ""}${recent ? ` · щойно подані: ${recent}` : ""}`}</span>
      ${sheet ? `<a class="rep-sheet" href="${esc(sheet)}" target="_blank" rel="noopener noreferrer">Таблиця календаря</a>` : ""}
    </div>
    <div class="rep-legend"><span><i class="lg soon"></i>до 14 днів</span><span><i class="lg late"></i>прострочено без позначки</span><span><i class="lg done"></i>подано</span><span><i class="lg closed"></i>закрито автоматично</span></div>
    <div id="repList">${html || `<div class="empty">${S.repF.project ? "У цього проєкту попереду нічого немає." : "Попереду нічого немає."} <button type="button" class="linkbtn" data-repall>Показати й минулі</button></div>`}</div>`;
}

function putReport(rep) { if (S.rep) S.rep.reports = arr(S.rep.reports).map(r => r.id === rep.id ? rep : r); }
// Відкрити форму: нова позначка (дата — сьогодні) або «Змінити» (те, що вже записано)
function openRepForm(key, edit) {
  const ui = S.repUi, { id, part } = repKey(key);
  const r = arr(S.rep && S.rep.reports).find(x => x.id === id);
  if (!r) return;
  if (ui.open && ui.open !== key) { delete ui.note[ui.open]; delete ui.date[ui.open]; }
  ui.open = key; ui.edit = !!edit; delete ui.status[id];
  if (edit) {
    const p = part ? repPartsOf(r).find(x => x.key === part) : null;
    const d = p ? p.date : r.sub;
    ui.date[key] = repParts(d) ? d : "";
    ui.note[key] = String((p ? p.note : r.note) || "");
  } else { delete ui.note[key]; delete ui.date[key]; }
  const y = window.scrollY; renderReports(); window.scrollTo(0, y);
  const i = document.getElementById((edit ? "repNote-" : "repDate-") + key) || document.getElementById("repNote-" + key);
  if (i) i.focus({ preventScroll: true });
}
function closeRepForm() {
  const ui = S.repUi, k = ui.open;
  ui.open = ""; ui.edit = false;
  if (k) { delete ui.note[k]; delete ui.date[k]; }
}
// key — «<id рядка>» або «<id рядка>:<частина>». Нова позначка, «Змінити» (якщо відкрито форму зміни) або «Зняти позначку».
async function sendRepMark(key, unmark) {
  const ui = S.repUi;
  if (ui.busy || !S.rep) return;
  const { id, part } = repKey(key), edit = !unmark && ui.edit && ui.open === key;
  const body = { id };
  if (part) body.part = part;
  if (!unmark) {
    const note = String(ui.note[key] || "").trim(), date = ui.date[key] !== undefined ? String(ui.date[key]) : repToday();
    const r0 = arr(S.rep.reports).find(x => x.id === id);
    const rowNote = edit && !part && repPartsOf(r0).length > 0;
    const bad = rowNote ? "" : date && !repParts(date) ? "Перевірте дату подання." : date > repToday() ? "Дата подання не може бути в майбутньому."
      : !date && !edit ? "Вкажіть дату подання." : "";
    if (bad) { ui.status[id] = { err: true, text: bad }; const y0 = window.scrollY; renderReports(); window.scrollTo(0, y0); return; }
    if (date && !rowNote) body.date = date;
    if (edit) { body.edit = true; body.note = note; } else if (note) body.note = note;
  }
  ui.busy = id; ui.status[id] = { text: unmark ? "Знімаю позначку…" : "Записую…" };
  const y = window.scrollY; renderReports(); window.scrollTo(0, y);
  let r;
  try { r = await api(unmark ? "unmarkReport" : "markReport", body); } catch (e) { r = null; }
  ui.busy = "";
  if (r && r.ok && r.report) {
    putReport(r.report);
    if (!unmark) closeRepForm();
    ui.status[id] = { text: unmark ? "Позначку знято. Записано в журнал." : edit ? "Змінено ✓" : "Записано ✓" };
  } else {
    ui.status[id] = { err: true, text: r && r.error === "AUTH_REQUIRED" ? "Сесія завершилася — нічого не записано. Натисніть «Оновити» вгорі й спробуйте ще раз."
      : (r && r.message) || "Не вдалося записати. Спробуйте ще раз за хвилину." };
  }
  const y2 = window.scrollY; renderReports(); window.scrollTo(0, y2);
  if (r && r.ok) { const el = document.getElementById("rep-" + id); if (el) { el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); } }
}

// Посилання з листа: …/CPLR-Portal/#r=<id> — відкрити вкладку «Звіти» на цьому рядку
function openPendingR() {
  if (!S.pendingR || !S.rep) return;
  const id = S.pendingR; S.pendingR = ""; clearHash();
  S.repUi.missing = false;
  if (id !== "tab") {
    const r = arr(S.rep.reports).find(x => x.id === id);
    if (!r) S.repUi.missing = true;
    else { S.repF.project = ""; if (!repVisible(r)) S.repF.all = true; }
  }
  if (S.tab !== "reports") switchTab("reports"); else renderReports();
  const el = id !== "tab" && document.getElementById("rep-" + id);
  if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
}

// ── Налаштування календаря звітів (лише адміни; у вкладці «Команда») ──
function rsState(r) {
  return { digest: r.digest || "", markers: r.markers || "", auto: !!r.auto, leads: arr(r.leads), total: r.total || 0, rows: r.rows || 0, bad: r.bad || 0,
    daily: r.daily, sheetUrl: r.sheetUrl || "", dirty: false, status: null };
}
async function loadRepSettings() {
  $("repSetBody").innerHTML = `<div class="loading">Завантажую налаштування календаря звітів…</div>`;
  let r;
  try { r = await api("getReportSettings"); } catch (e) { r = null; }
  if (!r || !r.ok) { $("repSetBody").innerHTML = `<div class="banner">Не вдалося завантажити налаштування календаря звітів${r && r.error === "FORBIDDEN" ? ": немає прав адміністратора" : ""}.</div>`; return; }
  S.repSet = rsState(r);
  renderRepSettings();
}
function renderRepSettings(status) {
  const rs = S.repSet; if (!rs) return;
  if (status) rs.status = status;
  const st = rs.status, sheet = safeUrl(rs.sheetUrl);
  const leads = rs.leads.length ? rs.leads.map(l => `${esc(l.name)}${l.mail ? "" : ` <b class="rs-warn" title="Пошти немає в «Команді»: допишіть людину в «Команду» або пошту в стовпець «Відповідальний (пошта)»">⚠ без пошти</b>`}`).join(", ") : "нікого";
  $("repSetBody").innerHTML = `
    <h2 class="sec-h">Календар звітів: зведення і права</h2>
    <p class="lead">Вкладку «Звіти» бачить уся команда. Рядки ведуться в аркуші «Календар звітів»${sheet ? ` <a href="${esc(sheet)}" target="_blank" rel="noopener noreferrer">таблиці «Запитай у Миколи»</a>` : " таблиці «Запитай у Миколи»"}: зараз їх ${esc(rs.rows)}.
      Адреси з цих списків бачать лише адміни.</p>
    <div class="team-tools">
      <button type="button" class="btn primary" id="rsSave"${rs.dirty ? "" : " disabled"}>Зберегти</button>
      <span class="team-status${st && st.err ? " err" : ""}" id="rsStatus">${esc(st ? st.text : (rs.dirty ? "Є незбережені зміни" : `Зведення зараз отримають: ${rs.total} ${plural(rs.total, "адреса", "адреси", "адрес")}`))}</span>
    </div>
    <div class="rs-grid">
      <label>Кому надсилати щотижневе зведення про звіти (щопонеділка)
        <textarea id="rsDigest" rows="4" maxlength="5000" autocomplete="off" spellcheck="false" placeholder="адреси через кому або з нового рядка">${esc(rs.digest)}</textarea></label>
      <label>Хто може позначати звіти, крім керівника проєкту й адмінів (Правління, виконавчий директор)
        <textarea id="rsMarkers" rows="4" maxlength="5000" autocomplete="off" spellcheck="false" placeholder="адреси через кому або з нового рядка">${esc(rs.markers)}</textarea></label>
    </div>
    <label class="rs-check"><input type="checkbox" id="rsAuto"${rs.auto ? " checked" : ""}> Додавати до зведення керівників проєктів із календаря автоматично</label>
    <p class="team-hint">Відповідальні в календарі зараз: ${leads}. Новий керівник проєкту отримуватиме зведення без ручного додавання.</p>
    <p class="team-hint${rs.daily === false ? " err" : ""}">${rs.daily === true ? "Нагадування ввімкнено: листи відповідальним ідуть щодня зранку, зведення — щопонеділка." : rs.daily === false ? "Нагадування про звіти ще не ввімкнено: в Apps Script один раз запустіть ▶ setupReminders." : ""}
      ${rs.bad ? ` Рядків без дати, проєкту чи події: ${esc(rs.bad)} — портал їх не показує.` : ""}</p>`;
}
function rsMark(text, err) { const s = $("rsStatus"); if (s) { s.textContent = text; s.className = "team-status" + (err ? " err" : ""); } }
function rsDirty() { const rs = S.repSet; rs.status = null; if (!rs.dirty) { rs.dirty = true; const b = $("rsSave"); if (b) b.disabled = false; } rsMark("Є незбережені зміни"); }
async function saveRepSettings() {
  const rs = S.repSet;
  if (badList(rs.digest).length) { renderRepSettings({ text: "Перевірте адреси в полі «Кому надсилати зведення»: " + badList(rs.digest).slice(0, 3).join(", "), err: true }); return; }
  if (badList(rs.markers).length) { renderRepSettings({ text: "Перевірте адреси в полі «Хто може позначати»: " + badList(rs.markers).slice(0, 3).join(", "), err: true }); return; }
  rsMark("Зберігаю…"); const b = $("rsSave"); if (b) b.disabled = true;
  let r;
  try { r = await api("saveReportSettings", { digest: rs.digest.trim(), markers: rs.markers.trim(), auto: rs.auto }); } catch (e) { r = null; }
  if (r && r.ok) {
    S.repSet = rsState(r);
    renderRepSettings({ text: "Збережено ✓" });
    if (S.rep) loadReports(); // права на «Подано» могли змінитися
  } else if (r && r.error === "AUTH_REQUIRED") {
    forget("Сесія завершилася. Увійдіть ще раз — незбережені налаштування втрачено.");
  } else {
    renderRepSettings({ text: (r && r.message) || "Не вдалося зберегти. Спробуйте ще раз.", err: true });
    const b2 = $("rsSave"); if (b2) b2.disabled = false;
  }
}

// ══ ДОКУМЕНТИ ═══════════════════════════════════════════
S.docs = null; S.docsQ = "";
const EXT_CLS = { pdf: "pdf", doc: "doc", docx: "doc", gdoc: "doc", rtf: "doc", odt: "doc", xls: "xls", xlsx: "xls", gsheet: "xls", csv: "xls", ppt: "ppt", pptx: "ppt", gslides: "ppt", png: "img", jpg: "img", jpeg: "img", svg: "img", gif: "img", tif: "img", ai: "img" };
const EXT_TXT = { gdoc: "DOC", gsheet: "SHEET", gslides: "SLIDES", gform: "FORM" };
const baseName = (n, ext) => ext && !EXT_TXT[ext] ? String(n).replace(new RegExp("\\." + ext + "$", "i"), "") : String(n);

async function loadDocs(fresh) {
  $("docsBody").innerHTML = `<div class="loading">${fresh ? "Перечитую теки на Диску…" : "Завантажую перелік документів…"}</div>`;
  let r;
  try { r = await api("getDocs", fresh ? { fresh: true } : {}); } catch (e) { r = null; }
  if (S.tab !== "docs" && !S.docs) { /* відкриють — завантажимо знову */ }
  if (r && r.ok) { S.docs = r; renderDocs(); return; }
  if (r && r.error === "AUTH_REQUIRED") { forget("Сесія завершилася. Увійдіть ще раз."); return; }
  $("docsBody").innerHTML = `<div class="banner">Не вдалося завантажити перелік документів. Спробуйте «Оновити перелік» за хвилину.</div>` +
    `<button type="button" class="btn" id="docsFresh">Оновити перелік</button>`;
}

function docLi(d, locked) {
  const u = safeUrl(d.url), ext = String(d.ext || "").toLowerCase();
  const badge = `<span class="ext ${EXT_CLS[ext] || ""}">${esc((EXT_TXT[ext] || ext || "файл").toUpperCase().slice(0, 6))}</span>`;
  const name = hl(baseName(d.name, ext));
  const need = locked ? accessMailto(d.name) : "";
  return `<li>${u ? `<a class="doc" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(d.name)}">${badge}${name}</a>` : `<span class="doc">${badge}${name}</span>`}` +
    (need ? `<a class="need" href="${esc(need)}" title="Напишіть ${esc(accessWho())}: лист із назвою документа в темі">🔒 Потрібний доступ?</a>` : "") + `</li>`;
}

function renderDocs() {
  if (!S.docs) return;
  const terms = norm(S.docsQ).split(/\s+/).filter(Boolean);
  const saved = TERMS; TERMS = terms;
  const hit = d => terms.every(t => norm(d.name + " " + d.folder).indexOf(t) >= 0);
  let total = 0, shown = 0;
  const groups = arr(S.docs.groups).map(g => {
    const items = arr(g.items);
    total += items.length;
    const vis = items.filter(hit);
    shown += vis.length;
    const head = `<h2>${esc(g.title)} <small>${terms.length ? `знайдено ${vis.length} з ${items.length}` : `${items.length} файлів`}</small>` +
      (safeUrl(g.url) ? `<a href="${esc(safeUrl(g.url))}" target="_blank" rel="noopener noreferrer">Відкрити теку на Диску</a>` : "") + `</h2>`;
    const need = g.locked ? accessMailto(g.title) : "";
    const note = g.locked ? `<p class="doc-note">🔒 Доступ до цієї теки мають не всі. Потрібний доступ? ${need ? `<a href="${esc(need)}">Напишіть ${esc(accessWho())}</a>` : `Напишіть ${esc(accessWho())}`}.</p>` : "";
    if (g.missing || g.error) return `<div class="doc-group">${head}<div class="empty">${g.missing ? "Теку ще не під'єднано." : "Теку зараз не вдалося прочитати."}${S.me && S.me.isAdmin ? " Адмінам: перевірте ID теки у властивостях скрипта." : ""}</div></div>`;
    const byFolder = new Map();
    vis.forEach(d => { const k = d.folder || ""; if (!byFolder.has(k)) byFolder.set(k, []); byFolder.get(k).push(d); });
    const root = byFolder.get("") || [];
    const folders = [...byFolder.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, "uk"));
    const openAll = terms.length > 0;
    const body = (root.length ? `<ul class="docs">${root.map(d => docLi(d, g.locked)).join("")}</ul>` : "") +
      folders.map(f => `<details class="doc-folder"${openAll ? " open" : ""}><summary>${hl(f)}<small>${byFolder.get(f).length}</small></summary><ul class="docs">${byFolder.get(f).map(d => docLi(d, g.locked)).join("")}</ul></details>`).join("");
    if (terms.length && !vis.length) return "";
    return `<div class="doc-group${g.locked ? " locked" : ""}" data-group="${esc(g.key)}">${head}${note}${body || `<div class="empty">Тека порожня.</div>`}</div>`;
  }).join("");
  TERMS = saved;
  const at = S.docs.at ? new Date(S.docs.at) : null;
  $("docsBody").innerHTML = `<p class="lead">Документи з двох тек на Google Диску. Перелік оновлюється сам: те, що додали в теку, з'явиться тут протягом кількох хвилин${at && !isNaN(at) ? ` (перелік станом на ${at.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })})` : ""}.</p>
    <div class="doc-tools"><div class="search">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="dq" type="search" autocomplete="off" placeholder="Назва документа або теки: статут, акт, брендбук…" value="${esc(S.docsQ)}"></div>
      <button type="button" class="btn" id="docsFresh">Оновити перелік</button></div>
    <div id="docsGroups">${groups || `<div class="empty">Нічого не знайдено${terms.length ? ` за «${esc(S.docsQ)}»` : ""}.</div>`}</div>`;
}

// Під час набору перемальовуємо лише перелік, поле пошуку лишається з фокусом
function renderDocsGroupsOnly() {
  const q = $("dq"); const pos = q ? q.selectionStart : null;
  renderDocs();
  const n = $("dq"); if (n) { n.focus(); if (pos !== null) n.setSelectionRange(pos, pos); }
}

// ══ АДРЕСАТИ ПИТАНЬ (лише адміни) ═══════════════════════
S.rc = null;
async function loadRecipients() {
  $("rcptBody").innerHTML = `<div class="loading">Завантажую адресатів…</div>`;
  let r;
  try { r = await api("getRecipients"); } catch (e) { r = null; }
  if (!r || !r.ok) { $("rcptBody").innerHTML = `<div class="banner">Не вдалося завантажити адресатів${r && r.error === "FORBIDDEN" ? ": немає прав адміністратора" : ""}.</div>`; return; }
  S.rc = rcState(r);
  renderRecipients();
}

function rcState(r) {
  return { rows: arr(r.rows).map(x => ({ name: x.name, email: x.email, def: !!x.def })), accessEmail: r.accessEmail || "", limit: r.limit || 10, faqUrl: r.faqUrl || "",
    reviewEmail: r.reviewEmail || "", remindEmail: r.remindEmail || "", reminders: r.reminders, dirty: false, status: null };
}
const badList = v => String(v || "").split(/[\s,;]+/).filter(e => e && !EMAIL_RE.test(e.toLowerCase()));
function rcProblems() {
  const bad = new Set(), seen = {};
  S.rc.rows.forEach((r, i) => {
    const e = String(r.email || "").trim().toLowerCase(), n = String(r.name || "").trim();
    if (!n && !e) return;
    if (!n || !EMAIL_RE.test(e)) bad.add(i);
    if (e) { if (seen[e] !== undefined) { bad.add(i); bad.add(seen[e]); } else seen[e] = i; }
  });
  return bad;
}

function renderRecipients(status) {
  const rc = S.rc; if (!rc) return;
  if (status) rc.status = status;
  const st = rc.status;
  const bad = rcProblems();
  const faqUrl = safeUrl(rc.faqUrl);
  $("rcptBody").innerHTML = `
    <h2 class="sec-h">Адресати питань: «не знаєте, кого питати»</h2>
    <p class="lead">Запитати через форму «Не знайшли відповіді? Запитайте» можна будь-кого з «Команди», у кого є пошта. Галочок за умовчанням немає: портал підказує, хто знає тему, за картою експертиз. Ті, у кого тут позначено «Показувати першими», стоять у формі під написом «Не знаєте, кого питати». Адреси бачать лише адміни; колеги бачать імена.
      ${faqUrl ? `База питань і журнал надісланих — у <a href="${esc(faqUrl)}" target="_blank" rel="noopener noreferrer">таблиці «Запитай у Миколи»</a>.` : ""}</p>
    <div class="team-tools">
      <button type="button" class="btn primary" id="rcSave"${rc.dirty ? "" : " disabled"}>Зберегти</button>
      <button type="button" class="btn" id="rcAdd">+ Додати адресата</button>
      <span class="team-status${st && st.err ? " err" : ""}" id="rcStatus">${esc(st ? st.text : (rc.dirty ? "Є незбережені зміни" : `Адресатів: ${rc.rows.length}`))}</span>
    </div>
    <div class="mx-wrap"><table class="team">
      <thead><tr><th>Ім'я та прізвище</th><th>Пошта</th><th>Показувати першими</th><th></th></tr></thead>
      <tbody>${rc.rows.map((r, i) => `<tr class="${bad.has(i) ? "bad" : ""}">
        <td><input data-ri="${i}" data-rf="name" value="${esc(r.name)}" maxlength="120" placeholder="Ім'я Прізвище"></td>
        <td><input data-ri="${i}" data-rf="email" value="${esc(r.email)}" maxlength="200" placeholder="пошта" inputmode="email" autocomplete="off"></td>
        <td class="c"><input type="checkbox" data-ri="${i}" data-rf="def"${r.def ? " checked" : ""} aria-label="Показувати першими"></td>
        <td><button type="button" class="del" data-rdel="${i}" title="Видалити рядок" aria-label="Видалити рядок">✕</button></td></tr>`).join("")}</tbody>
    </table></div>
    ${bad.size ? `<p class="team-hint err">Позначені рядки: потрібне ім'я і правильна пошта; одна адреса — лише в одному рядку.</p>` : ""}
    <div class="rc-settings">
      <label>Кому писати про доступ до документів<input id="rcAccess" value="${esc(rc.accessEmail)}" maxlength="200" inputmode="email" autocomplete="off"></label>
      <label>Ліміт питань на день від однієї людини<input id="rcLimit" type="number" min="1" max="100" value="${esc(rc.limit)}"></label>
      <label>Хто переглядає базу: листи про позначки «застаріло» в базі, огляд раз на квартал, кнопка «Перевірено»<input id="rcReview" value="${esc(rc.reviewEmail)}" maxlength="500" inputmode="email" autocomplete="off" placeholder="пошта; кілька — через кому"></label>
      <label>Куди надсилати щомісячне нагадування про портал (перший понеділок; порожньо — не надсилати)<input id="rcRemind" value="${esc(rc.remindEmail)}" maxlength="500" inputmode="email" autocomplete="off" placeholder="centre@pravo.org.ua"></label>
    </div>
    <p class="team-hint">${rc.reminders === true ? "Нагадування ввімкнено: щомісяця й щокварталу листи йдуть самі." : rc.reminders === false ? "Нагадування ще не ввімкнено: в Apps Script один раз запустіть ▶ setupReminders." : ""}</p>`;
}

function rcMark(text, err) { const s = $("rcStatus"); if (s) { s.textContent = text; s.className = "team-status" + (err ? " err" : ""); } }
function rcDirty() { const rc = S.rc; rc.status = null; if (!rc.dirty) { rc.dirty = true; const b = $("rcSave"); if (b) b.disabled = false; } rcMark("Є незбережені зміни"); }

async function saveRecipients() {
  const rc = S.rc;
  if (rcProblems().size) { renderRecipients({ text: "Виправте позначені рядки", err: true }); return; }
  if (rc.accessEmail && !EMAIL_RE.test(rc.accessEmail.trim().toLowerCase())) { renderRecipients({ text: "Перевірте пошту для запитів на доступ", err: true }); return; }
  const lim = parseInt(rc.limit, 10);
  if (!(lim >= 1 && lim <= 100)) { renderRecipients({ text: "Ліміт — число від 1 до 100", err: true }); return; }
  if (badList(rc.reviewEmail).length) { renderRecipients({ text: "Перевірте пошту в полі «Хто переглядає базу»", err: true }); return; }
  if (badList(rc.remindEmail).length) { renderRecipients({ text: "Перевірте пошту для щомісячного нагадування", err: true }); return; }
  rcMark("Зберігаю…"); const b = $("rcSave"); if (b) b.disabled = true;
  let r;
  try { r = await api("saveRecipients", { rows: rc.rows, accessEmail: rc.accessEmail.trim(), limit: lim, reviewEmail: rc.reviewEmail.trim(), remindEmail: rc.remindEmail.trim() }); } catch (e) { r = null; }
  if (r && r.ok) {
    S.rc = rcState(r);
    renderRecipients({ text: "Збережено ✓" });
    S.ask.to = null; loadFaq();
  } else if (r && r.error === "AUTH_REQUIRED") {
    forget("Сесія завершилася. Увійдіть ще раз — незбережені зміни адресатів втрачено.");
  } else {
    renderRecipients({ text: (r && r.message) || "Не вдалося зберегти. Спробуйте ще раз.", err: true });
    const b2 = $("rcSave"); if (b2) b2.disabled = false;
  }
}

// ══ ПОДІЇ ═══════════════════════════════════════════════
let qTimer = null;
document.addEventListener("DOMContentLoaded", () => {
  // «Запитай у Миколи»
  let fqTimer = null;
  $("fq").addEventListener("input", e => { clearTimeout(fqTimer); fqTimer = setTimeout(() => { S.fq.q = e.target.value; renderFaqList(); }, 120); });
  $("faqTopics").addEventListener("click", e => {
    const b = e.target.closest("[data-topic]"); if (!b) return;
    S.fq.topic = b.dataset.topic; renderFaqTopics(); renderFaqList();
  });
  $("faqReset").addEventListener("click", () => { S.fq = { q: "", topic: "" }; $("fq").value = ""; renderFaqTopics(); renderFaqList(); });
  let simTimer = null;
  $("askText").addEventListener("input", () => { askLenUpdate(); askStatus(""); clearTimeout(simTimer); simTimer = setTimeout(() => { askSimilar(); askSuggest(); }, 250); });
  $("askText").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendQuestion(); } });
  $("ask").addEventListener("change", e => {
    const c = e.target.closest("[data-rc]"); if (!c) return;
    c.checked ? S.ask.to.add(c.dataset.rc) : S.ask.to.delete(c.dataset.rc); askStatus("");
    // позначені в «Можливо, знають» і «Запитати когось іще» з'являються нагорі; той самий колега в кількох списках — одна галочка
    const sel = 'input[data-rc="' + CSS.escape(c.dataset.rc) + '"]';
    $("ask").querySelectorAll(sel).forEach(x => { if (x !== c) x.checked = c.checked; });
    if (c.checked && !$("askTo").querySelector(sel)) {
      const r = arr(S.faq && S.faq.recipients).find(x => x.id === c.dataset.rc);
      if (r) { if (!$("askTo").querySelector(".rc-hint.mine")) $("askTo").insertAdjacentHTML("beforeend", `<span class="rc-hint mine">Ви позначили:</span>`); $("askTo").insertAdjacentHTML("beforeend", rcLabel(r)); }
    }
    const n = S.ask.to.size; askStatus(n > 20 ? "Забагато адресатів: до 20." : "", n > 20);
  });
  $("askFind").addEventListener("input", e => {
    S.ask.find = e.target.value; const f = norm(S.ask.find);
    document.querySelectorAll("#askMoreList .rc-item").forEach(x => x.hidden = !!f && x.dataset.rcname.indexOf(f) < 0);
  });
  $("askSend").addEventListener("click", sendQuestion);
  // відповіді на порталі (1.4)
  const faqTab = $("tab-faq");
  faqTab.addEventListener("click", e => {
    const g = k => { const b = e.target.closest("[data-" + k + "]"); return b ? b.getAttribute("data-" + k) : null; };
    let v;
    if ((v = g("goq")) !== null) { openFaq(v, { answer: true }); return; }
    if ((v = g("ansopen")) !== null) { S.ans.open = v; S.ans.edit = ""; S.ans.del = ""; S.openQ.add(v); rerenderFaq(); const ta = document.getElementById("ansText-" + v); if (ta) ta.focus(); return; }
    if (g("anscancel") !== null) { S.ans.open = ""; S.ans.edit = ""; S.ans.del = ""; rerenderFaq(); return; }
    if ((v = g("anssend")) !== null) { sendAnswer(v); return; }
    if ((v = g("ansedit")) !== null) { S.ans.edit = v; S.ans.open = ""; S.ans.del = ""; rerenderFaq(); const ta = document.getElementById("ansEdit-" + v); if (ta) ta.focus(); return; }
    if ((v = g("anssave")) !== null) { saveAnswer(v, false); return; }
    if ((v = g("ansdelyes")) !== null) { saveAnswer(v, true); return; }
    if ((v = g("ansdel")) !== null) { S.ans.del = v; rerenderFaq(); return; }
    if (g("ansdelno") !== null) { S.ans.del = ""; rerenderFaq(); return; }
    // «Це вже не так» (1.5)
    if ((v = g("fixopen")) !== null) { S.fix.open = v; S.ans.open = ""; S.ans.edit = ""; delete S.fix.status[v]; rerenderFaq(); const ta = document.getElementById("fixText-" + v); if (ta) ta.focus(); return; }
    if (g("fixcancel") !== null) { const k = S.fix.open; S.fix.open = ""; if (k) { delete S.fix.draft[k]; delete S.fix.note[k]; delete S.fix.status[k]; } rerenderFaq(); return; }
    if ((v = g("fixsave")) !== null) { sendFix(v, "fix"); return; }
    if ((v = g("fixflag")) !== null) { sendFix(v, "flag"); return; }
    if ((v = g("fixok")) !== null) { sendFix(v, "ok"); return; }
  });
  faqTab.addEventListener("input", e => {
    const el = e.target;
    if (el.dataset.ansdraft !== undefined) {
      const k = el.dataset.ansdraft; S.ans.draft[k] = el.value;
      const sk = k.indexOf("e:") === 0 ? k.slice(2) : k;
      if (S.ans.status[sk] && S.ans.status[sk].err) { delete S.ans.status[sk]; const st = el.closest(".ans-form, li.ans.editing").querySelector(".ask-status"); if (st) { st.textContent = ""; st.className = "ask-status"; } }
      return;
    }
    if (el.dataset.topicnew !== undefined) { S.ans.topic[el.dataset.topicnew] = el.value; return; }
    if (el.dataset.fixdraft !== undefined) { S.fix.draft[el.dataset.fixdraft] = el.value; return; }
    if (el.dataset.fixnote !== undefined) { S.fix.note[el.dataset.fixnote] = el.value; return; }
  });
  faqTab.addEventListener("change", e => {
    const el = e.target; if (el.dataset.topicsel === undefined) return;
    const key = el.dataset.topicsel, inp = faqTab.querySelector('[data-topicnew="' + CSS.escape(key) + '"]');
    if (el.value === "__new") { if (inp) { inp.hidden = false; inp.focus(); S.ans.topic[key] = inp.value; } }
    else { if (inp) inp.hidden = true; S.ans.topic[key] = el.value; }
  });
  faqTab.addEventListener("keydown", e => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
    const el = e.target; if (el.dataset.ansdraft === undefined) return;
    e.preventDefault();
    const k = el.dataset.ansdraft; k.indexOf("e:") === 0 ? saveAnswer(k.slice(2), false) : sendAnswer(k);
  });
  faqTab.addEventListener("toggle", e => {
    const d = e.target; if (!d.dataset || !d.dataset.qid) return;
    d.open ? S.openQ.add(d.dataset.qid) : S.openQ.delete(d.dataset.qid);
  }, true);
  document.addEventListener("click", e => {
    if (e.target.closest("[data-goask]")) { $("ask").scrollIntoView({ behavior: "smooth", block: "start" }); $("askText").focus({ preventScroll: true }); return; }
    if (e.target.closest("[data-askprefill]")) { $("askText").value = S.fq.q; askLenUpdate(); askSimilar(); askSuggest(); $("ask").scrollIntoView({ behavior: "smooth", block: "start" }); $("askText").focus({ preventScroll: true }); return; }
    const f = e.target.closest("[data-faq]"); if (f) { openFaq(f.dataset.faq); return; }
    if (e.target.closest("#askAgain")) { $("askDone").hidden = true; $("askForm").hidden = false; $("askText").focus(); }
  });
  // звіти донорам (1.6; 1.7 — «Змінити», частини, дата подання)
  $("repBody").addEventListener("click", e => {
    const g = k => { const b = e.target.closest("[data-" + k + "]"); return b ? b.getAttribute("data-" + k) : null; };
    const keep = () => { const y = window.scrollY; renderReports(); window.scrollTo(0, y); };
    let v;
    if (e.target.closest("#repAll") || g("repall") !== null) { S.repF.all = !S.repF.all; S.repUi.missing = false; renderReports(); return; }
    if ((v = g("repopen")) !== null) { openRepForm(v, false); return; }
    if ((v = g("repedit")) !== null) { openRepForm(v, true); return; }
    if (g("repcancel") !== null) { const k = S.repUi.open; closeRepForm(); if (k) delete S.repUi.status[repKey(k).id]; keep(); return; }
    if ((v = g("repsave")) !== null) { sendRepMark(v, false); return; }
    if ((v = g("repunmark")) !== null) { sendRepMark(v, true); return; }
  });
  $("repBody").addEventListener("change", e => { if (e.target.id === "repProject") { S.repF.project = e.target.value; S.repUi.missing = false; renderReports(); } });
  $("repBody").addEventListener("input", e => {
    const el = e.target; if (!el.dataset || (el.dataset.repnote === undefined && el.dataset.repdate === undefined)) return;
    const isDate = el.dataset.repdate !== undefined, key = isDate ? el.dataset.repdate : el.dataset.repnote, k = repKey(key).id;
    if (isDate) S.repUi.date[key] = el.value; else S.repUi.note[key] = el.value;
    if (S.repUi.status[k] && S.repUi.status[k].err) { delete S.repUi.status[k]; const st = el.closest(".rep-form").querySelector(".ask-status"); if (st) { st.textContent = ""; st.className = "ask-status"; } }
  });
  $("repBody").addEventListener("keydown", e => { const el = e.target; if (e.key === "Enter" && el.dataset && (el.dataset.repnote !== undefined || el.dataset.repdate !== undefined)) { e.preventDefault(); sendRepMark(el.dataset.repnote !== undefined ? el.dataset.repnote : el.dataset.repdate, false); } });
  // налаштування календаря звітів (адміни)
  $("repSetBody").addEventListener("input", e => {
    const el = e.target; if (!S.repSet) return;
    if (el.id === "rsDigest") { S.repSet.digest = el.value; rsDirty(); }
    else if (el.id === "rsMarkers") { S.repSet.markers = el.value; rsDirty(); }
  });
  $("repSetBody").addEventListener("change", e => { if (e.target.id === "rsAuto" && S.repSet) { S.repSet.auto = e.target.checked; rsDirty(); } });
  $("repSetBody").addEventListener("click", e => { if (e.target.closest("#rsSave")) saveRepSettings(); });
  // документи
  let dqTimer = null;
  $("docsBody").addEventListener("input", e => { if (e.target.id !== "dq") return; clearTimeout(dqTimer); dqTimer = setTimeout(() => { S.docsQ = e.target.value; renderDocsGroupsOnly(); }, 150); });
  $("docsBody").addEventListener("click", e => { if (e.target.closest("#docsFresh")) loadDocs(true); });
  // адресати (адміни)
  $("rcptBody").addEventListener("input", e => {
    const el = e.target;
    if (el.id === "rcAccess") { S.rc.accessEmail = el.value; rcDirty(); return; }
    if (el.id === "rcLimit") { S.rc.limit = el.value; rcDirty(); return; }
    if (el.id === "rcReview") { S.rc.reviewEmail = el.value; rcDirty(); return; }
    if (el.id === "rcRemind") { S.rc.remindEmail = el.value; rcDirty(); return; }
    const i = el.dataset.ri, f = el.dataset.rf;
    if (i === undefined || !f || !S.rc.rows[i]) return;
    S.rc.rows[i][f] = f === "def" ? el.checked : el.value; rcDirty();
  });
  $("rcptBody").addEventListener("change", e => {
    const el = e.target;
    if (el.dataset && el.dataset.rf === "def" && S.rc.rows[el.dataset.ri]) { S.rc.rows[el.dataset.ri].def = el.checked; rcDirty(); }
    if (S.rc) { const bad = rcProblems(); document.querySelectorAll("#rcptBody tbody tr").forEach((tr, i) => tr.classList.toggle("bad", bad.has(i))); }
  });
  $("rcptBody").addEventListener("click", e => {
    if (e.target.closest("#rcSave")) { saveRecipients(); return; }
    if (e.target.closest("#rcAdd")) {
      S.rc.rows.push({ name: "", email: "", def: false }); S.rc.dirty = true; renderRecipients();
      const ins = document.querySelectorAll('#rcptBody input[data-rf="name"]'); if (ins.length) ins[ins.length - 1].focus();
      return;
    }
    const d = e.target.closest("[data-rdel]");
    if (d) { S.rc.rows.splice(+d.dataset.rdel, 1); S.rc.dirty = true; renderRecipients(); }
  });

  $("q").addEventListener("input", e => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { S.f.q = e.target.value; TERMS = norm(S.f.q).split(/\s+/).filter(Boolean); renderPeople(); }, 120);
  });
  // таблиці: сортування
  $("secBody").addEventListener("click", e => {
    const b = e.target.closest("[data-sort]"); if (!b) return;
    const id = b.dataset.sort, col = b.dataset.col;
    S.sort[id] = S.sort[id] === col ? "" : col;
    const y = window.scrollY; renderSection(S.tab); window.scrollTo(0, y);
  });
  // команда
  $("teamBody").addEventListener("input", e => {
    const i = e.target.dataset.i, f = e.target.dataset.f;
    if (i === undefined || !f || !S.teamRows[i]) return;
    S.teamRows[i][f] = e.target.value;
    S.teamStatus = null;
    if (!S.teamDirty) { S.teamDirty = true; const b = $("teamSave"); if (b) b.disabled = false; }
    teamMark("Є незбережені зміни");
  });
  $("teamBody").addEventListener("change", () => { if (S.teamRows) { const bad = teamProblems(); document.querySelectorAll("#teamBody tbody tr").forEach((tr, i) => tr.classList.toggle("bad", bad.has(i))); } });
  $("teamBody").addEventListener("click", e => {
    if (e.target.closest("#teamSave")) { saveTeam(); return; }
    if (e.target.closest("#teamAdd")) {
      S.teamRows.push({ name: "", email: "", note: "" }); S.teamDirty = true; renderTeam();
      const ins = document.querySelectorAll('#teamBody input[data-f="name"]'); if (ins.length) ins[ins.length - 1].focus();
      return;
    }
    if (e.target.closest("#teamAddMap")) {
      const inList = new Set(S.teamRows.map(r => norm(r.name).split(/\s+/).sort().join(" ")));
      S.people.forEach(p => { if (!inList.has(norm(p.name).split(/\s+/).sort().join(" "))) S.teamRows.push({ name: p.name, email: p.email || "", note: "з карти" }); });
      S.teamDirty = true; renderTeam(); return;
    }
    const d = e.target.closest("[data-del]");
    if (d) { S.teamRows.splice(+d.dataset.del, 1); S.teamDirty = true; renderTeam(); }
  });
  $("dirChips").addEventListener("click", e => {
    const b = e.target.closest("[data-dir]"); if (!b) return;
    const k = b.dataset.dir; S.f.dirs.has(k) ? S.f.dirs.delete(k) : S.f.dirs.add(k);
    b.setAttribute("aria-pressed", String(S.f.dirs.has(k))); renderPeople();
  });
  $("toggleChips").addEventListener("click", e => {
    const b = e.target.closest("[data-toggle]"); if (!b) return;
    const k = b.dataset.toggle; S.f.toggles.has(k) ? S.f.toggles.delete(k) : S.f.toggles.add(k);
    b.setAttribute("aria-pressed", String(S.f.toggles.has(k))); renderPeople();
  });
  $("selects").addEventListener("change", e => { const s = e.target.closest("[data-sel]"); if (!s) return; S.f[s.dataset.sel] = s.value; renderPeople(); });
  $("reset").addEventListener("click", () => {
    S.f = { q: "", dirs: new Set(), toggles: new Set(), contact: "", donor: "", grantDone: "", grantReady: "", exp: "" };
    $("q").value = ""; TERMS = []; renderFilters(); renderPeople();
  });
  document.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { switchTab(b.dataset.tab); if (!b.closest("nav")) window.scrollTo(0, 0); } });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-open]"); if (b) { openPerson(b.dataset.open); return; }
    const m = e.target.closest("[data-more]");
    if (m) { const p = S.people.find(x => x._id === m.dataset.more); if (p) m.parentNode.innerHTML = tags(p.contacts); }
  });
  $("logout").addEventListener("click", () => forget("Ви вийшли. Дані з цього браузера прибрано."));
  $("refresh").addEventListener("click", () => {
    const t = loadToken();
    if (t) { S.token = t; loadMap(); } else forget("Сесія завершилася. Увійдіть ще раз.");
  });

  window.addEventListener("hashchange", () => {
    readHash();
    if (S.pendingQ && S.faq) openPendingQ();
    if (S.pendingR && S.data) { if (S.rep) openPendingR(); else loadReports(); }
  });
  readHash();
  const t = loadToken();
  if (t) { S.token = t; loadMap(); } else showGate(S.pendingQ ? "Увійдіть, щоб побачити питання й відповісти на нього." : S.pendingR ? "Увійдіть, щоб відкрити календар звітів." : "");
});
