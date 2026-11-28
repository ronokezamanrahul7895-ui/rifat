import { db, collection, doc, getDoc, getDocs, query, orderBy, where, documentId, runTransaction, updateDoc, setDoc,
  deleteDoc, serverTimestamp } from "../core/firebase.js";
import { CFG, feature, cloudinaryReady } from "../core/cfg.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, pad, openModal, confirmBox, toast, errMsg, money, num, fmtDate, todayISO, monthISO, badge, empty,
  setBusy, debounce, exportCSV, errorCard } from "../core/ui.js";
import { uploadImage, thumb } from "../core/cloudinary.js";
import { dueOf, chargeLabel, statusBadge } from "../core/feeutil.js";
import { createAuthUser, usernameOf, portalDomain } from "../core/auth.js";
import { copyText } from "../core/ui.js";

const initial = (name) => esc((name || "?").trim().charAt(0).toUpperCase());
const avatar = (s) => s.photoUrl
  ? `<img class="avatar" src="${esc(thumb(s.photoUrl, 80))}" alt="" loading="lazy">`
  : `<span class="avatar">${initial(s.name)}</span>`;

export async function render(box, ctx) {
  if (ctx.params[0]) return renderDetail(box, ctx, ctx.params[0]);
  return renderList(box, ctx);
}

/* ============================== LIST ============================== */

async function renderList(box, { profile }) {
  const canEdit = profile.role === "admin" || profile.role === "accountant";
  let students = [];
  let batches = [];
  const f = { q: "", cls: "", batch: "", status: "active" };

  box.innerHTML = `<div class="page-head"><h2 class="page-title">${esc(t("students.title"))}</h2>
    <div class="toolbar" style="margin:0">
      <button class="btn" id="csvBtn">⬇ ${esc(t("common.export"))}</button>
      ${canEdit ? `<button class="btn btn-primary" id="addBtn">＋ ${esc(t("students.add"))}</button>` : ""}</div></div>
    <div class="toolbar">
      <input class="grow" id="q" placeholder="${esc(t("students.search"))}">
      <select id="fCls"></select><select id="fBatch"></select>
      <select id="fStatus"><option value="active">${esc(t("common.active"))}</option><option value="inactive">${esc(t("common.inactive"))}</option><option value="">${esc(t("common.all"))}</option></select>
    </div>
    <div id="count" class="muted" style="margin-bottom:8px"></div><div id="list"></div>`;

  const batchName = (id) => batches.find((b) => b.id === id)?.name;

  function paint() {
    const q = f.q.toLowerCase();
    const rows = students.filter((s) =>
      (!f.status || s.status === f.status) &&
      (!f.cls || s.class === f.cls) &&
      (!f.batch || (s.batchIds || []).includes(f.batch)) &&
      (!q || [s.name, s.studentId, s.phone, s.guardianPhone].some((x) => String(x || "").toLowerCase().includes(q)))
    );
    $("#count", box).textContent = t("students.count", { n: num(rows.length) });
    const list = $("#list", box);
    if (!rows.length) { list.innerHTML = `<div class="card">${empty(t("common.noData"))}</div>`; return; }
    list.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${esc(t("common.name"))}</th><th>${esc(t("students.id"))}</th><th>${esc(t("common.class"))}</th><th>${esc(t("students.batches"))}</th>
      <th>${esc(t("common.phone"))}</th><th>${esc(t("common.status"))}</th><th></th></tr></thead><tbody>
      ${rows.map((s) => `<tr>
        <td><a class="cell-user" href="#/students/${esc(s.id)}">${avatar(s)}<b>${esc(s.name)}</b></a></td>
        <td>${esc(s.studentId || "")}</td><td>${esc(s.class || "—")}</td>
        <td>${(s.batchIds || []).map((id) => batchName(id)).filter(Boolean).map((n) => `<span class="chip">${esc(n)}</span>`).join("") || "—"}</td>
        <td>${esc(s.guardianPhone || s.phone || "—")}</td>
        <td>${badge(s.status === "active" ? t("common.active") : t("common.inactive"), s.status === "active" ? "ok" : "muted")}</td>
        <td class="acts"><a class="btn btn-sm" href="#/students/${esc(s.id)}">${esc(t("common.view"))}</a>
          ${canEdit ? `<button class="btn btn-sm" data-edit="${esc(s.id)}">${esc(t("common.edit"))}</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>`;
    $$("[data-edit]", list).forEach((b) => (b.onclick = () => openStudentForm(students.find((s) => s.id === b.dataset.edit), batches, classesOf(students), load)));
  }

  const classesOf = (arr) => [...new Set(arr.map((s) => s.class).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));

  async function load() {
    $("#list", box).innerHTML = `<div class="spinner-wrap"><div class="spinner"></div></div>`;
    try {
      const [ss, bs] = await Promise.all([
        getDocs(query(collection(db, "students"), orderBy("createdAt", "desc"))),
        getDocs(collection(db, "batches"))
      ]);
      students = ss.docs.map((d) => ({ id: d.id, ...d.data() }));
      batches = bs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      $("#fCls", box).innerHTML = `<option value="">${esc(t("students.allClasses"))}</option>` + classesOf(students).map((c) => `<option>${esc(c)}</option>`).join("");
      $("#fBatch", box).innerHTML = `<option value="">${esc(t("students.allBatches"))}</option>` + batches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("");
      $("#fCls", box).value = f.cls; $("#fBatch", box).value = f.batch;
      paint();
    } catch (e) {
      console.error(e);
      $("#list", box).innerHTML = errorCard(e);
    }
  }

  $("#q", box).oninput = debounce((e) => { f.q = e.target.value.trim(); paint(); }, 150);
  $("#fCls", box).onchange = (e) => { f.cls = e.target.value; paint(); };
  $("#fBatch", box).onchange = (e) => { f.batch = e.target.value; paint(); };
  $("#fStatus", box).onchange = (e) => { f.status = e.target.value; paint(); };
  $("#csvBtn", box).onclick = () => {
    const rows = [[t("students.id"), t("common.name"), t("common.class"), t("students.institution"), t("common.phone"), t("students.guardianName"), t("students.guardianPhone"), t("students.address"), t("students.admissionDate"), t("students.batches"), t("common.status")]];
    students.forEach((s) => rows.push([s.studentId, s.name, s.class, s.institution, s.phone, s.guardianName, s.guardianPhone, s.address, s.admissionDate,
      (s.batchIds || []).map(batchName).filter(Boolean).join(" | "), s.status]));
    exportCSV(`students-${todayISO()}.csv`, rows);
  };
  if (canEdit) $("#addBtn", box).onclick = () => openStudentForm(null, batches, classesOf(students), load);
  load();
}

/* ============================== FORM ============================== */

function openStudentForm(s, batches, classes, onSaved) {
  const v = (k, d = "") => esc(s?.[k] ?? d);
  const chosen = new Set(s?.batchIds || []);
  const activeBatches = batches.filter((b) => b.active !== false || chosen.has(b.id));
  const m = openModal({
    title: s ? t("students.edit") : t("students.add"),
    wide: true,
    body: `<form id="sForm" class="form-grid">
      <div class="field span2"><label>${esc(t("common.name"))} *</label><input name="name" value="${v("name")}" required></div>
      <div class="field"><label>${esc(t("common.class"))}</label><input name="class" list="clsList" value="${v("class")}">
        <datalist id="clsList">${classes.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div>
      <div class="field"><label>${esc(t("students.institution"))}</label><input name="institution" value="${v("institution")}"></div>
      <div class="field"><label>${esc(t("common.phone"))}</label><input type="tel" name="phone" value="${v("phone")}"></div>
      <div class="field"><label>${esc(t("students.guardianName"))}</label><input name="guardianName" value="${v("guardianName")}"></div>
      <div class="field"><label>${esc(t("students.guardianPhone"))}</label><input type="tel" name="guardianPhone" value="${v("guardianPhone")}"></div>
      <div class="field"><label>${esc(t("students.admissionDate"))}</label><input type="date" name="admissionDate" value="${v("admissionDate", todayISO())}"></div>
      <div class="field span2"><label>${esc(t("students.address"))}</label><input name="address" value="${v("address")}"></div>
      <div class="field span2"><label>${esc(t("students.batches"))}</label><div class="checks">
        ${activeBatches.length ? activeBatches.map((b) => `<label><input type="checkbox" name="batch" value="${esc(b.id)}" ${chosen.has(b.id) ? "checked" : ""}>${esc(b.name)}</label>`).join("") : `<span class="muted">${esc(t("students.noBatches"))}</span>`}</div></div>
      <div class="field"><label>${esc(t("students.discount"))}</label><input type="number" min="0" step="any" name="monthlyDiscount" value="${v("monthlyDiscount", 0)}">
        <small class="muted">${esc(t("students.discountHint"))}</small></div>
      <div class="field"><label>${esc(t("common.status"))}</label><select name="status">
        <option value="active" ${s?.status !== "inactive" ? "selected" : ""}>${esc(t("common.active"))}</option>
        <option value="inactive" ${s?.status === "inactive" ? "selected" : ""}>${esc(t("common.inactive"))}</option></select></div>
      <div class="field span2"><label>${esc(t("students.photo"))}</label>
        <div class="cell-user">${s?.photoUrl ? `<img class="avatar" id="prev" src="${esc(thumb(s.photoUrl, 80))}">` : `<span class="avatar" id="prevPh">📷</span>`}
        <input type="file" name="photo" accept="image/*" ${cloudinaryReady() ? "" : "disabled"}></div>
        ${cloudinaryReady() ? "" : `<small class="muted">${esc(t("students.noCloudinary"))}</small>`}</div>
      <div class="field span2"><label>${esc(t("common.note"))}</label><input name="note" value="${v("note")}"></div>
      <div class="form-actions span2"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
        <button type="submit" class="btn btn-primary">${esc(t("common.save"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;

  $("#sForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const data = {
      name: f.name.value.trim(),
      class: f.class.value.trim(),
      institution: f.institution.value.trim(),
      phone: f.phone.value.trim(),
      guardianName: f.guardianName.value.trim(),
      guardianPhone: f.guardianPhone.value.trim(),
      address: f.address.value.trim(),
      admissionDate: f.admissionDate.value,
      batchIds: $$("input[name=batch]:checked", f).map((x) => x.value),
      monthlyDiscount: Math.max(0, Number(f.monthlyDiscount.value) || 0),
      status: f.status.value,
      note: f.note.value.trim(),
      photoUrl: s?.photoUrl || "",
      updatedAt: serverTimestamp()
    };
    if (!data.name) return;
    setBusy(btn, true);
    try {
      const file = f.photo.files?.[0];
      if (file) data.photoUrl = await uploadImage(file);

      if (s) {
        await updateDoc(doc(db, "students", s.id), data);
      } else {
        // The student ID comes from a counter inside the same transaction — no gaps, no duplicates.
        await runTransaction(db, async (tx) => {
          const cRef = doc(db, "meta", "counters");
          const snap = await tx.get(cRef);
          const n = (snap.exists() ? snap.data().student || 0 : 0) + 1;
          const yy = String(new Date().getFullYear()).slice(2);
          tx.set(cRef, { student: n }, { merge: true });
          tx.set(doc(collection(db, "students")), {
            ...data, studentId: `${CFG.center?.idPrefix ?? "S"}${yy}${pad(n, 4)}`, createdAt: serverTimestamp()
          });
        });
      }
      toast(t("common.saved"), "success");
      m.close();
      onSaved?.();
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}

/* ============================== DETAIL ============================== */

async function renderDetail(box, { profile }, id) {
  const canEdit = profile.role === "admin" || profile.role === "accountant";
  const showFees = canEdit && feature("fees");
  box.innerHTML = `<div class="page-head"><a href="#/students">← ${esc(t("common.back"))}</a><div id="topActs"></div></div><div id="body"></div>`;
  try {
    const snap = await getDoc(doc(db, "students", id));
    if (!snap.exists()) { $("#body", box).innerHTML = `<div class="card">${empty(t("students.notFound"))}</div>`; return; }
    const s = { id, ...snap.data() };
    const bs = await getDocs(collection(db, "batches"));
    const batches = bs.docs.map((d) => ({ id: d.id, ...d.data() }));
    const mine = (s.batchIds || []).map((bid) => batches.find((b) => b.id === bid)).filter(Boolean);

    if (canEdit) {
      $("#topActs", box).innerHTML = `<button class="btn" id="editBtn">${esc(t("common.edit"))}</button>
        ${profile.role === "admin" ? `<button class="btn btn-danger" id="delBtn">${esc(t("common.delete"))}</button>` : ""}`;
      $("#editBtn", box).onclick = () => openStudentForm(s, batches, [], () => render(box, { profile, params: [id] }));
      const del = $("#delBtn", box);
      if (del) del.onclick = async () => {
        const has = await getDocs(query(collection(db, "charges"), where("studentId", "==", id)));
        if (!has.empty) { toast(t("students.hasFees"), "error"); return; }
        if (!(await confirmBox(t("students.deleteConfirm"), { danger: true, okText: t("common.delete") }))) return;
        try { await deleteDoc(doc(db, "students", id)); toast(t("common.deleted"), "success"); location.hash = "#/students"; }
        catch (e) { toast(errMsg(e), "error"); }
      };
    }

    const kv = (k, val) => `<dt>${esc(k)}</dt><dd>${val || "—"}</dd>`;
    $("#body", box).innerHTML = `<div class="profile">
      <div class="card">
        ${s.photoUrl ? `<img class="profile-photo" src="${esc(thumb(s.photoUrl, 240))}" alt="">` : `<div class="profile-photo">${initial(s.name)}</div>`}
        <h3 style="text-align:center">${esc(s.name)}</h3>
        <p style="text-align:center;margin:4px 0 14px" class="muted">${esc(s.studentId || "")} · ${badge(s.status === "active" ? t("common.active") : t("common.inactive"), s.status === "active" ? "ok" : "muted")}</p>
        <dl class="kv">
          ${kv(t("common.class"), esc(s.class))}${kv(t("students.institution"), esc(s.institution))}${kv(t("common.phone"), esc(s.phone))}
          ${kv(t("students.guardianName"), esc(s.guardianName))}${kv(t("students.guardianPhone"), esc(s.guardianPhone))}
          ${kv(t("students.address"), esc(s.address))}${kv(t("students.admissionDate"), s.admissionDate ? esc(fmtDate(s.admissionDate)) : "")}
          ${kv(t("students.discount"), s.monthlyDiscount ? money(s.monthlyDiscount) : "")}${kv(t("common.note"), esc(s.note))}
        </dl></div>
      <div>
        <div class="card"><h3 style="margin-bottom:10px">${esc(t("students.batches"))}</h3>
          ${mine.length ? mine.map((b) => `<span class="chip">${esc(b.name)}</span>`).join("") : `<span class="muted">${esc(t("students.noBatches"))}</span>`}</div>
        ${feature("attendance") && mine.length ? `<div class="card" id="attCard"><h3 style="margin-bottom:10px">${esc(t("students.attendanceMonth"))}</h3><div class="spinner-wrap"><div class="spinner"></div></div></div>` : ""}
        ${canEdit ? `<div class="card" id="portalCard"><div class="spinner-wrap"><div class="spinner"></div></div></div>` : ""}
        ${showFees ? `<div class="card" id="feeCard"><h3 style="margin-bottom:10px">${esc(t("students.feeHistory"))}</h3><div class="spinner-wrap"><div class="spinner"></div></div></div>` : ""}
      </div></div>`;

    if (feature("attendance") && mine.length) loadAttendance(box, s, mine);
    if (showFees) loadFees(box, profile, s);
    if (canEdit) loadPortal(box, s);
  } catch (e) {
    console.error(e);
    $("#body", box).innerHTML = errorCard(e);
  }
}

async function loadAttendance(box, s, mine) {
  const el = $("#attCard", box);
  try {
    const m = monthISO();
    const rows = await Promise.all(mine.map(async (b) => {
      const r = await getDocs(query(collection(db, "attendance"),
        where(documentId(), ">=", `${b.id}_${m}-01`), where(documentId(), "<=", `${b.id}_${m}-31`)));
      let P = 0, A = 0, L = 0;
      r.docs.forEach((d) => { const x = d.data().records?.[s.id]; if (x === "P") P++; else if (x === "A") A++; else if (x === "L") L++; });
      return { b, P, A, L };
    }));
    el.innerHTML = `<h3 style="margin-bottom:10px">${esc(t("students.attendanceMonth"))}</h3>
      <div class="table-wrap" style="box-shadow:none"><table class="tbl" style="min-width:0"><tbody>${rows.map(({ b, P, A, L }) => {
        const tot = P + A + L;
        return `<tr><td><b>${esc(b.name)}</b></td><td>${esc(t("att.P"))}: ${num(P)}</td><td>${esc(t("att.A"))}: ${num(A)}</td><td>${esc(t("att.L"))}: ${num(L)}</td>
          <td class="num">${tot ? num(Math.round(((P + L) / tot) * 100)) + "%" : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  } catch (e) { el.innerHTML = errorCard(e); }
}

async function loadFees(box, profile, s) {
  const el = $("#feeCard", box);
  try {
    const r = await getDocs(query(collection(db, "charges"), where("studentId", "==", s.id)));
    const charges = r.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    const due = charges.reduce((x, c) => x + dueOf(c), 0);
    el.innerHTML = `<div class="page-head" style="margin-bottom:8px"><h3>${esc(t("students.feeHistory"))}</h3>
      <div>${esc(t("fees.due"))}: <b style="color:${due ? "var(--bad)" : "var(--ok)"}">${money(due)}</b></div></div>
      ${charges.length ? `<div class="table-wrap" style="box-shadow:none"><table class="tbl" style="min-width:0"><thead><tr>
        <th>${esc(t("fees.item"))}</th><th class="num">${esc(t("common.amount"))}</th><th class="num">${esc(t("fees.paid"))}</th><th class="num">${esc(t("fees.due"))}</th><th></th><th></th></tr></thead><tbody>
        ${charges.map((c) => `<tr><td>${esc(chargeLabel(c))}<br><small class="muted">${esc(c.batchName || "")}</small></td>
          <td class="num">${money((c.amount || 0) - (c.discount || 0))}</td><td class="num">${money(c.paid || 0)}</td><td class="num">${money(dueOf(c))}</td>
          <td>${statusBadge(c)}</td>
          <td class="acts">${dueOf(c) > 0 ? `<button class="btn btn-sm btn-primary" data-pay="${esc(c.id)}">${esc(t("fees.collect"))}</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div>` : empty(t("common.noData"))}`;
    el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = async () => {
      const { openCollectModal } = await import("./fees.js");
      openCollectModal(charges.find((c) => c.id === b.dataset.pay), profile, () => loadFees(box, profile, s));
    }));
  } catch (e) { el.innerHTML = errorCard(e); }
}

/* ============================ PORTAL LOGINS ============================ */

async function loadPortal(box, s) {
  const el = $("#portalCard", box);
  if (!el) return;
  try {
    const r = await getDocs(query(collection(db, "users"), where("studentId", "==", s.id), where("role", "in", ["student", "guardian"])));
    const all = r.docs.map((d) => ({ id: d.id, ...d.data() }));
    const listOf = (role) => all.filter((u) => u.role === role).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    const row = (role) => {
      const cur = listOf(role).find((u) => u.active !== false);
      return `<div class="pt-row"><div><b>${esc(t("pt." + role))}</b><br>
        <small class="muted">${cur ? `${esc(t("pt.username"))}: <b>${esc(cur.username || usernameOf(cur.email))}</b>` : esc(t("pt.none"))}</small></div>
        <button class="btn btn-sm ${cur ? "" : "btn-primary"}" data-pt="${role}">${esc(cur ? t("pt.reset") : t("pt.create"))}</button></div>`;
    };
    el.innerHTML = `<h3 style="margin-bottom:6px">${esc(t("pt.title"))}</h3><p class="muted" style="margin:0 0 8px">${esc(t("pt.help"))}</p>
      ${row("student")}${row("guardian")}<small class="muted">${esc(t("pt.resetHint"))}</small>`;
    $$("[data-pt]", el).forEach((b) => (b.onclick = () => openPortalForm(b.dataset.pt, s, listOf(b.dataset.pt), () => loadPortal(box, s))));
  } catch (e) { el.innerHTML = errorCard(e); }
}

function randomPassword(n = 6) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike characters
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}

function openPortalForm(role, s, existing, onDone) {
  const base = (role === "guardian" ? "g" : "") + String(s.studentId || s.id).toLowerCase().replace(/[^a-z0-9]/g, "");
  const first = existing.length; // 0 => plain username, else base-2, base-3 ...
  const m = openModal({
    title: `${t("pt." + role)} — ${s.name}`,
    body: `<form id="ptForm">
      <div class="field"><label>${esc(t("pt.username"))}</label><input value="${esc(first ? `${base}-${first + 1}` : base)}" readonly></div>
      <div class="field"><label>${esc(t("pt.password"))}</label><input name="pw" class="mono" value="${esc(randomPassword())}" minlength="6" required autocomplete="off"><small class="muted">${esc(t("pt.passwordHint"))}</small></div>
      ${existing.length ? `<small class="muted">${esc(t("pt.resetHint"))}</small>` : ""}
      <div class="form-actions"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
        <button type="submit" class="btn btn-primary">${esc(existing.length ? t("pt.reset") : t("pt.create"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;

  $("#ptForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const pw = f.pw.value;
    setBusy(btn, true);
    try {
      let uid = null, username = "";
      // If a username was half-created earlier (login exists, profile missing), step to the next one.
      for (let k = first; k < first + 5 && !uid; k++) {
        username = k ? `${base}-${k + 1}` : base;
        try { uid = await createAuthUser(`${username}@${portalDomain()}`, pw); }
        catch (err) { if (!String(err.code || "").includes("email-already-in-use")) throw err; }
      }
      if (!uid) throw new Error(t("err.emailInUse"));
      const who = role === "guardian" ? `${s.guardianName || t("role.guardian")} (${s.name})` : s.name;
      await setDoc(doc(db, "users", uid), {
        name: who, email: `${username}@${portalDomain()}`, username, role, studentId: s.id, active: true, createdAt: serverTimestamp()
      });
      // switch off the previous login(s) of this role
      await Promise.all(existing.filter((u) => u.active !== false).map((u) => updateDoc(doc(db, "users", u.id), { active: false })));

      const link = location.origin + location.pathname.replace(/[^/]*$/, "");
      m.body.innerHTML = `<div class="notice-soft">✅ ${esc(t("pt.created"))}. ${esc(t("pt.share", { who: t("role." + role) }))}</div>
        <div class="summary-box"><div style="grid-column:1/-1"><small>${esc(t("pt.link"))}</small><b style="word-break:break-all">${esc(link)}</b></div>
          <div><small>${esc(t("pt.username"))}</small><b class="mono">${esc(username)}</b></div><div><small>${esc(t("pt.password"))}</small><b class="mono">${esc(pw)}</b></div></div>
        <div class="form-actions"><button class="btn" data-copyall>${esc(t("pt.copyAll"))}</button><button class="btn btn-primary" data-done>${esc(t("common.close"))}</button></div>`;
      $("[data-copyall]", m.body).onclick = () => copyText([link, `${t("pt.username")}: ${username}`, `${t("pt.password")}: ${pw}`].join("\n"));
      $("[data-done]", m.body).onclick = () => { m.close(); onDone?.(); };
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}
