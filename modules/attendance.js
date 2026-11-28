import { db, collection, doc, getDoc, getDocs, setDoc, writeBatch, query, where, documentId, serverTimestamp } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, toast, errMsg, num, fmtDate, todayISO, monthISO, empty, setBusy, spinner, errorCard } from "../core/ui.js";

const CODES = ["P", "A", "L"];

export async function render(box, { profile, params }) {
  let batches = [];
  let students = [];
  try {
    const [bs, ss] = await Promise.all([
      getDocs(query(collection(db, "batches"), where("active", "==", true))),
      getDocs(query(collection(db, "students"), where("status", "==", "active")))
    ]);
    batches = bs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    students = ss.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  } catch (e) { box.innerHTML = errorCard(e); return; }

  if (profile.role === "teacher") batches = batches.filter((b) => b.teacherId === profile.uid);

  box.innerHTML = `<h2 class="page-title">${esc(t("att.title"))}</h2>`;
  if (!batches.length) { box.innerHTML += `<div class="card">${empty(t("att.noBatches"))}</div>`; return; }

  let batchId = batches.some((b) => b.id === params[0]) ? params[0] : batches[0].id;
  let date = todayISO();
  let marks = {};

  box.insertAdjacentHTML("beforeend", `<div class="toolbar">
      <select id="batchSel" style="max-width:280px">${batches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select>
      <input type="date" id="dateSel" max="${todayISO()}" style="max-width:190px">
    </div><div id="sheet"></div><h3 style="margin:26px 0 10px">${esc(t("att.history"))}</h3>
    <div class="toolbar"><input type="month" id="monthSel" style="max-width:190px"></div><div id="history"></div>`);
  $("#batchSel", box).value = batchId;
  $("#dateSel", box).value = date;
  $("#monthSel", box).value = monthISO();

  const docId = () => `${batchId}_${date}`;
  const batchStudents = () => students.filter((s) => (s.batchIds || []).includes(batchId));

  function counts() {
    const c = { P: 0, A: 0, L: 0 };
    batchStudents().forEach((s) => { c[marks[s.id] || "P"]++; });
    return c;
  }

  function paintCounts() {
    const c = counts();
    const el = $("#counts", box);
    if (el) el.innerHTML = `<span class="badge ok">${esc(t("att.P"))}: ${num(c.P)}</span><span class="badge bad">${esc(t("att.A"))}: ${num(c.A)}</span><span class="badge warn">${esc(t("att.L"))}: ${num(c.L)}</span>`;
  }

  async function loadSheet() {
    const sheet = $("#sheet", box);
    sheet.innerHTML = spinner();
    const list = batchStudents();
    try {
      const snap = await getDoc(doc(db, "attendance", docId()));
      const saved = snap.exists() ? snap.data().records || {} : {};
      marks = {};
      list.forEach((s) => { marks[s.id] = saved[s.id] || "P"; }); // new sheet: everyone present, flip the absentees
      if (!list.length) { sheet.innerHTML = `<div class="card">${empty(t("att.noStudents"))}</div>`; return; }

      sheet.innerHTML = `<div class="card" style="padding:12px 16px">
        <div class="page-head" style="margin:0">
          <div><b>${esc(fmtDate(date))}</b> ${snap.exists() ? `<span class="badge ok">${esc(t("att.alreadySaved"))}</span>` : ""}</div>
          <button class="btn btn-sm" id="allP">${esc(t("att.markAll"))}</button></div>
        <div class="att-summary" id="counts"></div></div>
        <div class="table-wrap"><table class="tbl" style="min-width:0"><tbody>
        ${list.map((s, i) => `<tr data-sid="${esc(s.id)}"><td style="width:36px" class="muted">${num(i + 1)}</td>
          <td><b>${esc(s.name)}</b><br><small class="muted">${esc(s.studentId || "")}</small></td>
          <td class="acts"><div class="seg">${CODES.map((c) => `<button type="button" data-c="${c}" class="${marks[s.id] === c ? "on-" + c : ""}">${esc(t("att." + c))}</button>`).join("")}</div></td></tr>`).join("")}
        </tbody></table></div>
        <div class="sticky-save"><button class="btn btn-primary" id="saveBtn">${esc(t("att.save"))}</button></div>`;
      paintCounts();

      $$("tr[data-sid]", sheet).forEach((tr) => {
        tr.querySelectorAll("button[data-c]").forEach((b) => (b.onclick = () => {
          marks[tr.dataset.sid] = b.dataset.c;
          tr.querySelectorAll("button[data-c]").forEach((x) => (x.className = x.dataset.c === b.dataset.c ? "on-" + x.dataset.c : ""));
          paintCounts();
        }));
      });
      $("#allP", sheet).onclick = () => {
        list.forEach((s) => (marks[s.id] = "P"));
        $$("tr[data-sid] button[data-c]", sheet).forEach((x) => (x.className = x.dataset.c === "P" ? "on-P" : ""));
        paintCounts();
      };
      $("#saveBtn", sheet).onclick = async (ev) => {
        const btn = ev.currentTarget;
        const b = batches.find((x) => x.id === batchId);
        const records = Object.fromEntries(list.map((s) => [s.id, marks[s.id] || "P"]));
        setBusy(btn, true);
        try {
          await setDoc(doc(db, "attendance", docId()), {
            batchId, batchName: b.name, date, records, counts: counts(),
            // "source" lets a future fingerprint / NFC device write the same document shape.
            source: "manual", takenBy: profile.uid, takenByName: profile.name, updatedAt: serverTimestamp()
          });
          // Mirror each student's mark into a small per-student monthly doc, so the student/guardian portal
          // can read ONLY their own attendance (it never touches the other students' records).
          const month = date.slice(0, 7);
          for (let i = 0; i < list.length; i += 400) {
            const wb = writeBatch(db);
            list.slice(i, i + 400).forEach((s) => wb.set(doc(db, "studentAtt", `${s.id}_${month}`),
              { studentId: s.id, month, days: { [date]: { [batchId]: records[s.id] } } }, { merge: true }));
            await wb.commit();
          }
          toast(t("att.saved"), "success");
          loadHistory();
          loadSheet();
        } catch (e) { toast(errMsg(e), "error"); setBusy(btn, false); }
      };
    } catch (e) { sheet.innerHTML = errorCard(e); }
  }

  async function loadHistory() {
    const el = $("#history", box);
    const m = $("#monthSel", box).value || monthISO();
    el.innerHTML = spinner();
    try {
      const r = await getDocs(query(collection(db, "attendance"),
        where(documentId(), ">=", `${batchId}_${m}-01`), where(documentId(), "<=", `${batchId}_${m}-31`)));
      const rows = r.docs.map((d) => d.data()).sort((a, b) => b.date.localeCompare(a.date));
      el.innerHTML = rows.length
        ? `<div class="table-wrap"><table class="tbl" style="min-width:0"><thead><tr><th>${esc(t("common.date"))}</th><th class="num">${esc(t("att.P"))}</th><th class="num">${esc(t("att.A"))}</th><th class="num">${esc(t("att.L"))}</th><th></th></tr></thead><tbody>
          ${rows.map((x) => `<tr><td>${esc(fmtDate(x.date))}</td><td class="num">${num(x.counts?.P || 0)}</td><td class="num">${num(x.counts?.A || 0)}</td><td class="num">${num(x.counts?.L || 0)}</td>
            <td class="acts"><button class="btn btn-sm" data-d="${esc(x.date)}">${esc(t("common.view"))}</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="card">${empty(t("common.noData"))}</div>`;
      $$("[data-d]", el).forEach((b) => (b.onclick = () => {
        date = b.dataset.d;
        $("#dateSel", box).value = date;
        loadSheet();
        $("#sheet", box).scrollIntoView({ behavior: "smooth" });
      }));
    } catch (e) { el.innerHTML = errorCard(e); }
  }

  $("#batchSel", box).onchange = (e) => { batchId = e.target.value; loadSheet(); loadHistory(); };
  $("#dateSel", box).onchange = (e) => { if (e.target.value) { date = e.target.value; loadSheet(); } };
  $("#monthSel", box).onchange = loadHistory;
  loadSheet();
  loadHistory();
}
