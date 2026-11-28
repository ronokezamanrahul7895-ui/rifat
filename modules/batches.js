import { db, collection, doc, getDocs, setDoc, updateDoc, query, where, serverTimestamp } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, openModal, toast, errMsg, money, num, fmtTime, badge, empty, setBusy, errorCard } from "../core/ui.js";

export const DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];

export async function render(box, { profile }) {
  const canEdit = profile.role === "admin";
  box.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(t("batches.title"))}</h2>
    ${canEdit ? `<button class="btn btn-primary" id="addBtn">＋ ${esc(t("batches.add"))}</button>` : ""}</div>
    <div id="list"></div>`;

  async function load() {
    const list = $("#list", box);
    try {
      const [bs, ss] = await Promise.all([
        getDocs(collection(db, "batches")),
        getDocs(query(collection(db, "students"), where("status", "==", "active")))
      ]);
      const counts = {};
      ss.docs.forEach((d) => (d.data().batchIds || []).forEach((id) => (counts[id] = (counts[id] || 0) + 1)));
      const batches = bs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.active === true) - (a.active === true) || String(a.name).localeCompare(String(b.name)));
      if (!batches.length) { list.innerHTML = `<div class="card">${empty(t("batches.none"))}</div>`; return; }

      list.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
        <th>${esc(t("batches.name"))}</th><th>${esc(t("batches.teacher"))}</th><th>${esc(t("batches.schedule"))}</th>
        <th class="num">${esc(t("batches.monthlyFee"))}</th><th class="num">${esc(t("batches.students"))}</th><th>${esc(t("common.status"))}</th>${canEdit ? "<th></th>" : ""}</tr></thead><tbody>
        ${batches.map((b) => `<tr>
          <td><b>${esc(b.name)}</b><br><small class="muted">${esc(b.subject || "")}</small></td>
          <td>${esc(b.teacherName || "—")}</td>
          <td>${(b.days || []).map((d) => `<span class="chip">${esc(t("day." + d))}</span>`).join("")}<br>
            <small class="muted">${b.startTime ? esc(fmtTime(b.startTime)) + (b.endTime ? " – " + esc(fmtTime(b.endTime)) : "") : ""}</small></td>
          <td class="num">${money(b.monthlyFee || 0)}</td>
          <td class="num">${num(counts[b.id] || 0)}</td>
          <td>${badge(b.active ? t("common.active") : t("common.inactive"), b.active ? "ok" : "muted")}</td>
          ${canEdit ? `<td class="acts"><button class="btn btn-sm" data-edit="${esc(b.id)}">${esc(t("common.edit"))}</button></td>` : ""}
        </tr>`).join("")}</tbody></table></div>`;

      $$("[data-edit]", list).forEach((btn) => (btn.onclick = () => openForm(batches.find((b) => b.id === btn.dataset.edit))));
    } catch (e) {
      console.error(e);
      list.innerHTML = errorCard(e);
    }
  }

  async function openForm(b) {
    let teachers = [];
    try {
      teachers = (await getDocs(query(collection(db, "users"), where("role", "==", "teacher")))).docs
        .map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.active !== false);
    } catch (e) { toast(errMsg(e), "error"); }

    const v = (k, d = "") => esc(b?.[k] ?? d);
    const days = new Set(b?.days || []);
    const m = openModal({
      title: b ? t("batches.edit") : t("batches.add"),
      body: `<form id="bForm" class="form-grid">
        <div class="field span2"><label>${esc(t("batches.name"))} *</label><input name="name" value="${v("name")}" required></div>
        <div class="field"><label>${esc(t("batches.subject"))}</label><input name="subject" value="${v("subject")}"></div>
        <div class="field"><label>${esc(t("batches.teacher"))}</label><select name="teacherId">
          <option value="">${esc(t("batches.noTeacher"))}</option>
          ${teachers.map((u) => `<option value="${esc(u.id)}" ${b?.teacherId === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></div>
        <div class="field span2"><label>${esc(t("batches.days"))}</label><div class="checks">
          ${DAYS.map((d) => `<label><input type="checkbox" name="day" value="${d}" ${days.has(d) ? "checked" : ""}>${esc(t("day." + d))}</label>`).join("")}</div></div>
        <div class="field"><label>${esc(t("batches.startTime"))}</label><input type="time" name="startTime" value="${v("startTime")}"></div>
        <div class="field"><label>${esc(t("batches.endTime"))}</label><input type="time" name="endTime" value="${v("endTime")}"></div>
        <div class="field"><label>${esc(t("batches.monthlyFee"))}</label><input type="number" min="0" step="any" name="monthlyFee" value="${v("monthlyFee", 0)}"></div>
        <div class="field"><label>${esc(t("batches.yearlyFee"))} (${esc(t("common.optional"))})</label><input type="number" min="0" step="any" name="yearlyFee" value="${v("yearlyFee", 0)}"></div>
        <div class="field span2"><label class="checks"><input type="checkbox" name="active" ${b?.active === false ? "" : "checked"}> ${esc(t("common.active"))}</label></div>
        <div class="form-actions span2"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-primary">${esc(t("common.save"))}</button></div></form>`
    });
    $("[data-cancel]", m.root).onclick = m.close;
    $("#bForm", m.root).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const btn = $("button[type=submit]", f);
      const teacherId = f.teacherId.value;
      const data = {
        name: f.name.value.trim(),
        subject: f.subject.value.trim(),
        teacherId,
        teacherName: teachers.find((u) => u.id === teacherId)?.name || "",
        days: $$("input[name=day]:checked", f).map((x) => x.value),
        startTime: f.startTime.value,
        endTime: f.endTime.value,
        monthlyFee: Number(f.monthlyFee.value) || 0,
        yearlyFee: Number(f.yearlyFee.value) || 0,
        active: f.active.checked,
        updatedAt: serverTimestamp()
      };
      if (!data.name) return;
      setBusy(btn, true);
      try {
        if (b) await updateDoc(doc(db, "batches", b.id), data);
        else await setDoc(doc(collection(db, "batches")), { ...data, createdAt: serverTimestamp() });
        toast(t("common.saved"), "success");
        m.close();
        load();
      } catch (err) {
        toast(errMsg(err), "error");
        setBusy(btn, false);
      }
    };
  }

  if (canEdit) $("#addBtn", box).onclick = () => openForm(null);
  load();
}
