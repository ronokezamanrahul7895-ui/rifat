import { db, collection, doc, getDocs, setDoc, updateDoc, query, where, serverTimestamp } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, openModal, toast, errMsg, badge, empty, setBusy, errorCard, confirmBox } from "../core/ui.js";
import { createAuthUser, resetPassword } from "../core/auth.js";

const ROLES = ["admin", "accountant", "teacher"];

export async function render(box, { profile }) {
  box.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(t("users.title"))}</h2>
    <button class="btn btn-primary" id="addBtn">＋ ${esc(t("users.add"))}</button></div><div id="list"></div>`;

  async function load() {
    const list = $("#list", box);
    try {
      const users = (await getDocs(query(collection(db, "users"), where("role", "in", ROLES)))).docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));
      if (!users.length) { list.innerHTML = `<div class="card">${empty(t("common.noData"))}</div>`; return; }
      list.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
        <th>${esc(t("users.name"))}</th><th>${esc(t("auth.email"))}</th><th>${esc(t("users.role"))}</th><th>${esc(t("common.status"))}</th><th></th></tr></thead><tbody>
        ${users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.id === profile.uid ? ` <span class="chip">${esc(t("users.you"))}</span>` : ""}</td>
          <td>${esc(u.email || "")}</td><td>${esc(t("role." + u.role))}</td>
          <td>${badge(u.active === false ? t("common.inactive") : t("common.active"), u.active === false ? "muted" : "ok")}</td>
          <td class="acts"><button class="btn btn-sm" data-edit="${esc(u.id)}">${esc(t("common.edit"))}</button>
            <button class="btn btn-sm" data-reset="${esc(u.id)}">${esc(t("users.resetPassword"))}</button></td></tr>`).join("")}
        </tbody></table></div>`;
      $$("[data-edit]", list).forEach((b) => (b.onclick = () => openForm(users.find((u) => u.id === b.dataset.edit))));
      $$("[data-reset]", list).forEach((b) => (b.onclick = async () => {
        const u = users.find((x) => x.id === b.dataset.reset);
        if (!u.email || !(await confirmBox(t("users.resetConfirm", { email: u.email })))) return;
        try { await resetPassword(u.email); toast(t("users.resetSent"), "success"); } catch (e) { toast(errMsg(e), "error"); }
      }));
    } catch (e) { console.error(e); list.innerHTML = errorCard(e); }
  }

  function openForm(u) {
    const self = u?.id === profile.uid;
    const m = openModal({
      title: u ? t("common.edit") : t("users.add"),
      body: `<form id="uForm" class="form-grid">
        <div class="field span2"><label>${esc(t("users.name"))} *</label><input name="name" value="${esc(u?.name || "")}" required></div>
        <div class="field span2"><label>${esc(t("auth.email"))} *</label><input type="email" name="email" value="${esc(u?.email || "")}" ${u ? "disabled" : "required"}></div>
        ${u ? "" : `<div class="field span2"><label>${esc(t("auth.password"))} *</label><input type="text" name="password" minlength="6" required autocomplete="off"><small class="muted">${esc(t("users.passwordHint"))}</small></div>`}
        <div class="field"><label>${esc(t("users.role"))}</label><select name="role" ${self ? "disabled" : ""}>
          ${ROLES.map((r) => `<option value="${r}" ${(u?.role || "teacher") === r ? "selected" : ""}>${esc(t("role." + r))}</option>`).join("")}</select></div>
        <div class="field"><label>${esc(t("common.status"))}</label><select name="active" ${self ? "disabled" : ""}>
          <option value="1" ${u?.active === false ? "" : "selected"}>${esc(t("common.active"))}</option>
          <option value="0" ${u?.active === false ? "selected" : ""}>${esc(t("common.inactive"))}</option></select></div>
        <div class="form-actions span2"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-primary">${esc(t("common.save"))}</button></div></form>`
    });
    $("[data-cancel]", m.root).onclick = m.close;
    $("#uForm", m.root).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = $("button[type=submit]", f);
      setBusy(btn, true);
      try {
        if (u) {
          const patch = { name: f.name.value.trim() };
          if (!self) { patch.role = f.role.value; patch.active = f.active.value === "1"; }
          await updateDoc(doc(db, "users", u.id), patch);
        } else {
          const email = f.email.value.trim();
          const uid = await createAuthUser(email, f.password.value);
          await setDoc(doc(db, "users", uid), {
            name: f.name.value.trim(), email, role: f.role.value, active: f.active.value === "1", createdAt: serverTimestamp()
          });
        }
        toast(t("common.saved"), "success");
        m.close();
        load();
      } catch (err) { console.error(err); toast(errMsg(err), "error"); setBusy(btn, false); }
    };
  }

  $("#addBtn", box).onclick = () => openForm(null);
  load();
}
