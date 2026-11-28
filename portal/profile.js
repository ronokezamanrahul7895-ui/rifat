import { db, doc, getDoc } from "../core/firebase.js";
import { t, getLang, setLang } from "../core/i18n.js";
import { $, esc, toast, errMsg, setBusy, fmtDate, errorCard } from "../core/ui.js";
import { thumb } from "../core/cloudinary.js";
import { usernameOf, changePassword, logout } from "../core/auth.js";
import { canInstall } from "../core/pwa.js";
import { icon } from "../core/icons.js";

export async function render(box, { profile }) {
  try {
    const ss = await getDoc(doc(db, "students", profile.studentId));
    const s = ss.exists() ? ss.data() : {};
    const kv = (k, v) => `<dt>${esc(k)}</dt><dd>${v ? esc(v) : "—"}</dd>`;
    const av = s.photoUrl
      ? `<img class="profile-photo" src="${esc(thumb(s.photoUrl, 240))}" alt="">`
      : `<div class="profile-photo">${esc((s.name || "?").trim().charAt(0).toUpperCase())}</div>`;

    box.innerHTML = `<h2 class="page-title">${esc(t("nav.profile"))}</h2>
      <div class="card">${av}<h3 style="text-align:center;margin-bottom:14px">${esc(s.name || profile.name)}</h3>
        <dl class="kv">${kv(t("students.id"), s.studentId)}${kv(t("common.class"), s.class)}${kv(t("students.institution"), s.institution)}${kv(t("common.phone"), s.phone)}
          ${kv(t("students.guardianName"), s.guardianName)}${kv(t("students.guardianPhone"), s.guardianPhone)}${kv(t("students.admissionDate"), s.admissionDate ? fmtDate(s.admissionDate) : "")}</dl></div>
      <div class="card"><h3 style="margin-bottom:12px">${esc(t("pr.account"))}</h3>
        <dl class="kv" style="margin-bottom:14px">${kv(t("pr.username"), usernameOf(profile.email))}${kv(t("users.role"), t("role." + profile.role))}</dl>
        <div class="toolbar"><button class="btn" id="lang">${icon("globe", 18)} ${esc(getLang() === "bn" ? "English" : "বাংলা")}</button>
          <button class="btn" data-install ${canInstall() ? "" : "hidden"}>${icon("download", 18)} ${esc(t("pwa.install"))}</button></div></div>
      <div class="card"><h3 style="margin-bottom:12px">${esc(t("pr.changePassword"))}</h3>
        <form id="pw"><div class="field"><label>${esc(t("pr.newPassword"))}</label><input type="password" name="pw" minlength="6" required autocomplete="new-password"></div>
        <div class="form-error" id="pwErr"></div><button class="btn btn-primary" type="submit">${esc(t("common.save"))}</button></form></div>
      <button class="btn btn-danger btn-block btn-lg" id="out">${icon("logout", 20)} ${esc(t("auth.logout"))}</button>`;

    $("#lang", box).onclick = () => { setLang(getLang() === "bn" ? "en" : "bn"); location.reload(); };
    $("#out", box).onclick = logout;
    $("#pw", box).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target; const btn = $("button[type=submit]", f); $("#pwErr", box).textContent = "";
      setBusy(btn, true);
      try {
        await changePassword(f.pw.value);
        toast(t("pr.passwordChanged"), "success");
        f.reset();
      } catch (err) {
        $("#pwErr", box).textContent = String(err.code || "").includes("requires-recent-login") ? t("pr.needRelogin") : errMsg(err);
      }
      setBusy(btn, false);
    };
  } catch (e) {
    console.error(e);
    box.innerHTML = errorCard(e);
  }
}
