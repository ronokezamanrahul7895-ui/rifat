import { CFG, firebaseReady, feature } from "./cfg.js";
import { auth, db, doc, getDoc, onAuthStateChanged, collection, query, where, getCountFromServer } from "./firebase.js";
import { t, getLang, setLang, centerName } from "./i18n.js";
import { $, $$, esc, toast, errMsg, setBusy, errorCard, spinner, openModal } from "./ui.js";
import { login, logout, loadProfile } from "./auth.js";
import { icon } from "./icons.js";
import { canInstall, promptInstall, onInstallChange } from "./pwa.js";

const appEl = document.getElementById("app");
const STAFF = ["admin", "accountant", "teacher"];
const PORTAL = ["student", "guardian"];

// One entry per menu item. `roles` = who sees it. `feature` = switch in config.js.
// ORDER MATTERS: on phones the first 4 become bottom tabs, the rest go under "More".
const ROUTES = [
  { id: "dashboard",   ic: "home",     roles: STAFF,                         load: () => import("../modules/dashboard.js") },
  { id: "students",    ic: "users",    roles: STAFF,                         load: () => import("../modules/students.js") },
  { id: "attendance",  ic: "check",    roles: ["admin", "teacher"],          load: () => import("../modules/attendance.js"), feature: "attendance" },
  { id: "fees",        ic: "card",     roles: ["admin", "accountant"],       load: () => import("../modules/fees.js"),       feature: "fees" },
  { id: "requests",    ic: "inbox",    roles: ["admin", "accountant"],       load: () => import("../modules/requests.js"),   feature: "fees", badge: true },
  { id: "batches",     ic: "book",     roles: STAFF,                         load: () => import("../modules/batches.js") },
  { id: "users",       ic: "shield",   roles: ["admin"],                     load: () => import("../modules/users.js") },
  // student / guardian portal
  { id: "home",        ic: "home",     roles: PORTAL,                        load: () => import("../portal/home.js") },
  { id: "pattendance", ic: "check",    roles: PORTAL,                        load: () => import("../portal/attendance.js") },
  { id: "pfees",       ic: "card",     roles: PORTAL,                        load: () => import("../portal/fees.js") },
  { id: "routine",     ic: "calendar", roles: PORTAL,                        load: () => import("../portal/routine.js") },
  { id: "profile",     ic: "user",     roles: PORTAL,                        load: () => import("../portal/profile.js") }
];

let session = null; // { uid, name, email, role, studentId }
let pending = 0;    // payment requests waiting for staff (badge)
let moreIds = [];
let lastBadgeAt = 0;

const isPortal = () => PORTAL.includes(session?.role);
const canVerify = () => ["admin", "accountant"].includes(session?.role) && feature("fees");

function applyTheme() {
  const c = CFG.center?.primaryColor;
  if (c) {
    document.documentElement.style.setProperty("--primary", c);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", c));
  }
  document.title = centerName();
}

const logoHtml = () =>
  CFG.center?.logo ? `<img class="brand-logo" src="${esc(CFG.center.logo)}" alt="">` : `<span class="brand-emoji">🎓</span>`;
const langLabel = () => (getLang() === "bn" ? "English" : "বাংলা");
const installBtn = (cls = "btn btn-sm") =>
  `<button type="button" class="${cls}" data-install ${canInstall() ? "" : "hidden"}>${icon("download", 16)} ${esc(t("pwa.install"))}</button>`;

function switchLang(rerender) {
  setLang(getLang() === "bn" ? "en" : "bn");
  rerender();
}

/* ---------------- screens ---------------- */

function renderNotConfigured() {
  appEl.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <h2>⚙️ ${esc(t("app.notConfigured.title"))}</h2>
    <p>${esc(t("app.notConfigured.body"))}</p></div></div>`;
}

function renderLoading() {
  appEl.innerHTML = `<div class="boot"><div class="boot-logo">${logoHtml()}</div><div class="spinner"></div></div>`;
}

function renderLogin() {
  appEl.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <div class="auth-lang"><button class="btn btn-sm btn-ghost" id="langBtn">${esc(langLabel())}</button></div>
    <div class="auth-brand">${logoHtml()}<h1>${esc(centerName())}</h1><p>${esc(t("auth.subtitle"))}</p></div>
    <form id="loginForm" autocomplete="on">
      <div class="field"><label>${esc(t("auth.identifier"))}</label><input type="text" name="email" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" inputmode="email"></div>
      <div class="field"><label>${esc(t("auth.password"))}</label><input type="password" name="password" required autocomplete="current-password"></div>
      <div class="form-error" id="loginErr"></div>
      <button class="btn btn-primary btn-block btn-lg" type="submit">${esc(t("auth.login"))}</button>
    </form>
    <div class="auth-install">${installBtn("btn btn-block")}</div>
    <div id="setupHint"></div></div></div>`;

  $("#langBtn").onclick = () => switchLang(renderLogin);
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    $("#loginErr").textContent = "";
    setBusy(btn, true, t("common.loading"));
    try {
      await login(f.email.value, f.password.value);
    } catch (err) {
      $("#loginErr").textContent = errMsg(err);
      setBusy(btn, false);
    }
  };

  // First run on a brand-new Firebase project? Point to the setup page.
  getDoc(doc(db, "meta", "setup"))
    .then((s) => {
      if (!s.exists()) {
        const el = $("#setupHint");
        if (el) el.innerHTML = `<div class="notice">${esc(t("auth.setupHint"))} <a href="setup.html">${esc(t("auth.setupLink"))}</a></div>`;
      }
    })
    .catch(() => {});
}

function renderNoAccess(kind) {
  appEl.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <h2>${esc(t("auth.noAccess.title"))}</h2>
    <p>${esc(t(kind === "inactive" ? "auth.noAccess.inactive" : "auth.noAccess.noprofile"))}</p>
    <button class="btn btn-block" id="outBtn">${esc(t("auth.logout"))}</button></div></div>`;
  $("#outBtn").onclick = logout;
}

function allowedRoutes() {
  return ROUTES.filter((r) => r.roles.includes(session.role) && (!r.feature || feature(r.feature)));
}

const badgeHtml = (id) => `<i class="nav-badge" data-badge="${id}" hidden></i>`;

function renderShell() {
  const routes = allowedRoutes();
  // Phones: portal users (5 pages) get all five as tabs. Staff get 4 tabs + "More" (which also holds sign-out).
  const tabs = isPortal() && routes.length <= 5 ? routes : routes.slice(0, 4);
  const more = isPortal() && routes.length <= 5 ? [] : routes.slice(4);
  moreIds = more.map((r) => r.id);
  const hasMore = !isPortal() || routes.length > 5;

  appEl.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar">
      <div class="side-brand">${logoHtml()}<span>${esc(centerName())}</span></div>
      <nav>${routes.map((r) => `<a href="#/${r.id}" data-route="${r.id}">${icon(r.ic, 20)}<span>${esc(t("nav." + r.id))}</span>${r.badge ? badgeHtml(r.id) : ""}</a>`).join("")}</nav>
      <div class="side-extra">${installBtn("btn btn-sm btn-block side-btn")}</div>
      <div class="side-foot"><div class="who"><b>${esc(session.name)}</b><small>${esc(t("role." + session.role))}</small></div>
        <button class="icon-btn" id="outBtn" title="${esc(t("auth.logout"))}" aria-label="${esc(t("auth.logout"))}">${icon("logout", 20)}</button></div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="top-brand">${logoHtml()}</div>
        <div class="top-title" id="pageTitle"></div>
        <button class="btn btn-sm btn-ghost" id="langBtn">${esc(langLabel())}</button>
      </header>
      <main class="view" id="view"></main>
    </div>
    <nav class="tabbar" id="tabbar" aria-label="Main">
      ${tabs.map((r) => `<a href="#/${r.id}" class="tab" data-route="${r.id}">${icon(r.ic, 22)}<span>${esc(t("nav." + r.id))}</span>${r.badge ? badgeHtml(r.id) : ""}</a>`).join("")}
      ${hasMore ? `<button type="button" class="tab" id="moreBtn" data-more>${icon("grid", 22)}<span>${esc(t("nav.more"))}</span>${badgeHtml("more")}</button>` : ""}
    </nav></div>`;

  $("#outBtn").onclick = logout;
  $("#langBtn").onclick = () => switchLang(renderShell);
  const mb = $("#moreBtn");
  if (mb) mb.onclick = openMore;
  $$("#tabbar a.tab").forEach((a) => a.addEventListener("click", () => navigator.vibrate?.(8)));
  paintBadges();
  route();
  refreshBadge(true);
}

function openMore() {
  const routes = allowedRoutes().filter((r) => moreIds.includes(r.id));
  const m = openModal({
    title: t("more.title"),
    body: `<div class="more-list">${routes.map((r) => `<a class="more-item" href="#/${r.id}" data-route="${r.id}">${icon(r.ic, 22)}<span>${esc(t("nav." + r.id))}</span>${r.badge ? badgeHtml(r.id) : ""}${icon("chevR", 18)}</a>`).join("")}</div>
      <div class="more-actions">
        <button type="button" class="btn" id="mLang">${icon("globe", 18)} ${esc(langLabel())}</button>
        ${installBtn("btn")}
        <button type="button" class="btn btn-danger" id="mOut">${icon("logout", 18)} ${esc(t("auth.logout"))}</button>
      </div>
      <p class="muted center-text" style="margin:14px 0 0"><b>${esc(session.name)}</b> · ${esc(t("role." + session.role))}</p>`
  });
  $$("a.more-item", m.root).forEach((a) => a.addEventListener("click", () => m.close()));
  $("#mLang", m.root).onclick = () => { m.close(); switchLang(renderShell); };
  $("#mOut", m.root).onclick = () => { m.close(); logout(); };
  paintBadges();
}

function paintBadges() {
  $$("[data-badge]").forEach((el) => {
    const id = el.dataset.badge;
    const n = id === "more" ? (moreIds.includes("requests") ? pending : 0) : id === "requests" ? pending : 0;
    el.hidden = !n;
    el.textContent = id === "more" ? "" : n > 99 ? "99+" : String(n);
    el.classList.toggle("dot", id === "more");
  });
  const mb = $("#moreBtn");
  if (mb) {
    const cur = location.hash.replace(/^#\/?/, "").split("/")[0];
    mb.classList.toggle("active", moreIds.includes(cur));
  }
}

async function refreshBadge(force) {
  if (!session || !canVerify()) return;
  if (!force && Date.now() - lastBadgeAt < 15000) return;
  lastBadgeAt = Date.now();
  try {
    const c = await getCountFromServer(query(collection(db, "payRequests"), where("status", "==", "pending")));
    pending = c.data().count;
    paintBadges();
  } catch { /* offline or no permission: keep last value */ }
}

function route() {
  if (!session) return;
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [id, ...params] = parts;
  const routes = allowedRoutes();
  const r = routes.find((x) => x.id === id);
  if (!r) { location.replace("#/" + routes[0].id); return; }

  $$("[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === r.id));
  const pt = $("#pageTitle");
  if (pt) pt.textContent = t("nav." + r.id);
  document.title = `${t("nav." + r.id)} · ${centerName()}`;
  paintBadges();
  refreshBadge();

  const view = $("#view");
  if (!view) return;
  // Each page renders into its own detached box, so a slow page can never overwrite a newer one.
  const box = document.createElement("div");
  box.className = "page";
  box.innerHTML = spinner();
  view.replaceChildren(box);
  window.scrollTo(0, 0);
  r.load()
    .then((mod) => mod.render(box, { profile: session, params }))
    .catch((e) => { console.error(e); box.innerHTML = errorCard(e); });
}

/* ---------------- boot ---------------- */

applyTheme();
window.addEventListener("hashchange", route);
window.addEventListener("cc:requests", () => refreshBadge(true));
setInterval(() => refreshBadge(), 60000);

// "Install app" buttons (login, sidebar, More sheet, profile) — wired once, work wherever they appear.
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-install]");
  if (!b) return;
  const r = await promptInstall();
  if (r === "ios") toast(t("pwa.iosHint"));
});
onInstallChange(() => $$("[data-install]").forEach((b) => (b.hidden = !canInstall())));

if (!firebaseReady()) {
  renderNotConfigured();
} else {
  renderLoading();
  onAuthStateChanged(auth, async (user) => {
    if (!user) { session = null; pending = 0; renderLogin(); return; }
    renderLoading();
    try {
      const p = await loadProfile(user.uid);
      if (!p) return renderNoAccess("noprofile");
      if (p.active === false) return renderNoAccess("inactive");
      if (PORTAL.includes(p.role) && !p.studentId) return renderNoAccess("noprofile");
      session = { uid: user.uid, name: p.name || user.email, email: user.email, role: p.role, studentId: p.studentId || null };
      renderShell();
    } catch (e) {
      console.error(e);
      toast(errMsg(e), "error");
      appEl.innerHTML = `<div class="auth-wrap"><div class="auth-card">${errorCard(e)}<button class="btn btn-block" id="outBtn">${esc(t("auth.logout"))}</button></div></div>`;
      $("#outBtn").onclick = logout;
    }
  });
}
