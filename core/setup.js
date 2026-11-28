// First-run wizard: creates the very first admin. Locks itself once meta/setup exists.
import { auth, db, doc, getDoc, writeBatch, serverTimestamp, createUserWithEmailAndPassword,
  signInWithEmailAndPassword } from "./firebase.js";
import { firebaseReady, CFG } from "./cfg.js";
import { t, getLang, setLang, centerName } from "./i18n.js";
import { $, esc, errMsg, setBusy } from "./ui.js";

const root = document.getElementById("app");
document.title = `${centerName()} — Setup`;
if (CFG.center?.primaryColor) document.documentElement.style.setProperty("--primary", CFG.center.primaryColor);

const shell = (inner) => `<div class="auth-wrap"><div class="auth-card">
  <div class="auth-lang"><button class="btn btn-sm btn-ghost" id="langBtn">${getLang() === "bn" ? "English" : "বাংলা"}</button></div>
  <div class="auth-brand"><span class="brand-emoji">🛠️</span><h1>${esc(centerName())}</h1><p>${esc(t("setup.title"))}</p></div>
  ${inner}</div></div>`;

function bindLang() {
  $("#langBtn").onclick = () => { setLang(getLang() === "bn" ? "en" : "bn"); start(); };
}

async function start() {
  if (!firebaseReady()) {
    root.innerHTML = shell(`<div class="form-error">${esc(t("app.notConfigured.body"))}</div>`);
    return bindLang();
  }
  let done = false;
  try {
    done = (await getDoc(doc(db, "meta", "setup"))).exists();
  } catch (e) {
    root.innerHTML = shell(`<div class="form-error">${esc(t("setup.rulesHint"))}<br><small>${esc(errMsg(e))}</small></div>`);
    return bindLang();
  }
  if (done) {
    root.innerHTML = shell(`<p>${esc(t("setup.done"))}</p><a class="btn btn-primary btn-block" href="index.html">${esc(t("auth.login"))}</a>`);
    return bindLang();
  }

  root.innerHTML = shell(`<p class="muted">${esc(t("setup.intro"))}</p>
    <form id="setupForm">
      <div class="field"><label>${esc(t("users.name"))}</label><input name="name" required></div>
      <div class="field"><label>${esc(t("auth.email"))}</label><input type="email" name="email" required autocomplete="username"></div>
      <div class="field"><label>${esc(t("auth.password"))}</label><input type="password" name="password" minlength="6" required autocomplete="new-password"></div>
      <div class="field"><label>${esc(t("setup.confirm"))}</label><input type="password" name="confirm" minlength="6" required autocomplete="new-password"></div>
      <div class="form-error" id="err"></div>
      <button class="btn btn-primary btn-block" type="submit">${esc(t("setup.create"))}</button>
    </form>`);
  bindLang();

  $("#setupForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const err = $("#err");
    err.textContent = "";
    if (f.password.value !== f.confirm.value) { err.textContent = t("setup.mismatch"); return; }
    setBusy(btn, true, t("common.loading"));
    try {
      let cred;
      try {
        cred = await createUserWithEmailAndPassword(auth, f.email.value.trim(), f.password.value);
      } catch (ex) {
        // Retry after a half-finished earlier attempt (account exists, profile missing).
        if (ex.code === "auth/email-already-in-use") cred = await signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value);
        else throw ex;
      }
      const uid = cred.user.uid;
      const batch = writeBatch(db);
      batch.set(doc(db, "users", uid), {
        name: f.name.value.trim(), email: cred.user.email, role: "admin", active: true, createdAt: serverTimestamp()
      });
      batch.set(doc(db, "meta", "setup"), { done: true, adminUid: uid, createdAt: serverTimestamp() });
      await batch.commit();
      location.href = "index.html";
    } catch (ex) {
      err.textContent = errMsg(ex);
      setBusy(btn, false);
    }
  };
}

start();
