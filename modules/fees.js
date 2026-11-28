import { db, collection, doc, getDocs, query, where, limit, runTransaction, writeBatch, deleteDoc, serverTimestamp } from "../core/firebase.js";
import { CFG, center } from "../core/cfg.js";
import { t, centerName } from "../core/i18n.js";
import { $, $$, esc, pad, openModal, confirmBox, toast, errMsg, money, num, fmtDate, fmtMonth, todayISO, monthISO,
  badge, empty, setBusy, spinner, debounce, exportCSV, errorCard } from "../core/ui.js";
import { dueOf, chargeKey, chargeLabel, statusBadge, METHODS } from "../core/feeutil.js";

const col = (n) => collection(db, n);
const byNewest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);

export async function render(box, ctx) {
  const tab = ["dues", "generate", "payments"].includes(ctx.params[0]) ? ctx.params[0] : "dues";
  box.innerHTML = `<h2 class="page-title">${esc(t("fees.title"))}</h2>
    <div class="tabs">${["dues", "generate", "payments"].map((x) => `<a href="#/fees/${x}" class="${x === tab ? "active" : ""}">${esc(t("fees.tab." + x))}</a>`).join("")}</div>
    <div id="tabBody"></div>`;
  const el = $("#tabBody", box);
  if (tab === "dues") return renderDues(el, ctx);
  if (tab === "generate") return renderGenerate(el, ctx);
  return renderPayments(el, ctx);
}

/* ============================ DUES ============================ */

async function renderDues(el, ctx) {
  const isAdmin = ctx.profile.role === "admin";
  let charges = [];
  let batches = [];
  const f = { q: "", status: "unpaid", type: "", batch: "", month: "" };

  el.innerHTML = `<div class="toolbar">
      <input class="grow" id="q" placeholder="${esc(t("fees.searchStudent"))}">
      <select id="fStatus"><option value="unpaid">${esc(t("fees.status.unpaid"))}</option><option value="paid">${esc(t("fees.status.paid"))}</option><option value="all">${esc(t("common.all"))}</option></select>
      <select id="fType"><option value="">${esc(t("fees.type.all"))}</option><option value="monthly">${esc(t("fees.type.monthly"))}</option><option value="yearly">${esc(t("fees.type.yearly"))}</option><option value="onetime">${esc(t("fees.type.onetime"))}</option></select>
      <select id="fBatch"></select>
      <input type="month" id="fMonth" title="${esc(t("fees.period"))}" style="max-width:170px">
      <button class="btn" id="csvBtn">⬇ ${esc(t("common.export"))}</button></div>
    <div class="cards" id="sum"></div><div id="list"></div>`;

  function paint() {
    const q = f.q.toLowerCase();
    let rows = charges.filter((c) =>
      (f.status === "all" || (f.status === "unpaid" ? c.status !== "paid" : c.status === "paid")) &&
      (!f.type || c.type === f.type) && (!f.batch || c.batchId === f.batch) &&
      (!q || [c.studentName, c.studentCode].some((x) => String(x || "").toLowerCase().includes(q)))
    );
    rows = f.status === "unpaid" ? rows.sort((a, b) => String(a.studentName).localeCompare(String(b.studentName))) : rows.sort(byNewest);
    const totalDue = rows.reduce((s, c) => s + dueOf(c), 0);
    $("#sum", el).innerHTML = `<div class="stat warn"><small>${esc(t("dash.totalDue"))}</small><b>${money(totalDue)}</b></div>
      <div class="stat"><small>${esc(t("fees.records"))}</small><b>${num(rows.length)}</b></div>`;
    const list = $("#list", el);
    if (!rows.length) { list.innerHTML = `<div class="card">${empty(t("common.noData"))}</div>`; return; }
    list.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${esc(t("fees.student"))}</th><th>${esc(t("fees.item"))}</th><th class="num">${esc(t("common.amount"))}</th><th class="num">${esc(t("fees.discount"))}</th>
      <th class="num">${esc(t("fees.paid"))}</th><th class="num">${esc(t("fees.due"))}</th><th>${esc(t("common.status"))}</th><th></th></tr></thead><tbody>
      ${rows.map((c) => `<tr><td><a href="#/students/${esc(c.studentId)}"><b>${esc(c.studentName)}</b></a><br><small class="muted">${esc(c.studentCode || "")}</small></td>
        <td>${esc(chargeLabel(c))}<br><small class="muted">${esc(c.batchName || "")}</small></td>
        <td class="num">${money(c.amount)}</td><td class="num">${money(c.discount || 0)}</td><td class="num">${money(c.paid || 0)}</td>
        <td class="num"><b>${money(dueOf(c))}</b></td><td>${statusBadge(c)}</td>
        <td class="acts">${dueOf(c) > 0 ? `<button class="btn btn-sm btn-primary" data-pay="${esc(c.id)}">${esc(t("fees.collect"))}</button>` : ""}
          ${isAdmin && !(c.paid > 0) ? `<button class="btn btn-sm" data-del="${esc(c.id)}">${esc(t("common.delete"))}</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>`;
    $$("[data-pay]", list).forEach((b) => (b.onclick = () => openCollectModal(charges.find((c) => c.id === b.dataset.pay), ctx.profile, load)));
    $$("[data-del]", list).forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox(t("fees.deleteConfirm"), { danger: true, okText: t("common.delete") }))) return;
      try { await deleteDoc(doc(db, "charges", b.dataset.del)); toast(t("common.deleted"), "success"); load(); } catch (e) { toast(errMsg(e), "error"); }
    }));
  }

  async function load() {
    $("#list", el).innerHTML = spinner();
    try {
      let q;
      if (f.month) q = query(col("charges"), where("period", "==", f.month));
      else if (f.status === "unpaid") q = query(col("charges"), where("status", "in", ["due", "partial"]));
      else if (f.status === "paid") q = query(col("charges"), where("status", "==", "paid"), limit(500));
      else q = query(col("charges"), limit(1000));
      charges = (await getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
      paint();
    } catch (e) { console.error(e); $("#list", el).innerHTML = errorCard(e); }
  }

  try {
    batches = (await getDocs(col("batches"))).docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch { /* filter simply stays empty */ }
  $("#fBatch", el).innerHTML = `<option value="">${esc(t("students.allBatches"))}</option>` + batches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("");

  $("#q", el).oninput = debounce((e) => { f.q = e.target.value.trim(); paint(); }, 150);
  $("#fStatus", el).onchange = (e) => { f.status = e.target.value; load(); };
  $("#fType", el).onchange = (e) => { f.type = e.target.value; paint(); };
  $("#fBatch", el).onchange = (e) => { f.batch = e.target.value; paint(); };
  $("#fMonth", el).onchange = (e) => { f.month = e.target.value; load(); };
  $("#csvBtn", el).onclick = () => {
    const rows = [[t("fees.student"), t("students.id"), t("fees.item"), t("students.batches"), t("common.amount"), t("fees.discount"), t("fees.paid"), t("fees.due"), t("common.status")]];
    charges.forEach((c) => rows.push([c.studentName, c.studentCode, chargeLabel(c), c.batchName, c.amount, c.discount || 0, c.paid || 0, dueOf(c), c.status]));
    exportCSV(`dues-${todayISO()}.csv`, rows);
  };
  load();
}

/* ============================ COLLECT ============================ */

export function openCollectModal(charge, profile, onDone) {
  if (!charge) return;
  const due = dueOf(charge);
  const m = openModal({
    title: t("fees.collect"),
    body: `<div class="summary-box">
        <div><small>${esc(t("fees.student"))}</small><b>${esc(charge.studentName)}</b></div>
        <div><small>${esc(t("fees.item"))}</small><b>${esc(chargeLabel(charge))}</b></div>
        <div><small>${esc(t("fees.due"))}</small><b>${money(due)}</b></div></div>
      <form id="payForm" class="form-grid">
        <div class="field"><label>${esc(t("fees.payAmount"))}</label><input type="number" name="amount" min="0" max="${due}" step="any" value="${due}" required></div>
        <div class="field"><label>${esc(t("common.date"))}</label><input type="date" name="date" value="${todayISO()}" max="${todayISO()}" required></div>
        <div class="field"><label>${esc(t("fees.method"))}</label><select name="method">${METHODS.map((x) => `<option value="${x}">${esc(t("method." + x))}</option>`).join("")}</select></div>
        <div class="field"><label>${esc(t("fees.extraDiscount"))}</label><input type="number" name="discount" min="0" step="any" value="0"></div>
        <div class="field span2"><label>${esc(t("common.note"))}</label><input name="note"></div>
        <div class="form-actions span2"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-primary">${esc(t("fees.collect"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;

  $("#payForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const amount = Math.max(0, Number(f.amount.value) || 0);
    const extra = Math.max(0, Number(f.discount.value) || 0);
    if (amount + extra <= 0) { toast(t("fees.enterAmount"), "error"); return; }
    setBusy(btn, true);
    try {
      let payment = null;
      await runTransaction(db, async (tx) => {
        payment = null; // transaction may retry
        const cRef = doc(db, "charges", charge.id);
        const kRef = doc(db, "meta", "counters");
        const [cs, ks] = await Promise.all([tx.get(cRef), tx.get(kRef)]);
        if (!cs.exists()) throw new Error(t("err.generic"));
        const c = cs.data();
        const discount = (c.discount || 0) + extra;
        const currentDue = Math.max(0, c.amount - discount - (c.paid || 0));
        if (amount > currentDue + 1e-9) throw new Error(t("fees.tooMuch", { due: money(currentDue) }));
        const paid = (c.paid || 0) + amount;
        const balance = Math.max(0, c.amount - discount - paid);
        const status = balance <= 0 ? "paid" : paid > 0 ? "partial" : "due";
        tx.update(cRef, { paid, discount, status, updatedAt: serverTimestamp() });
        if (amount > 0) {
          const seq = (ks.exists() ? ks.data().receipt || 0 : 0) + 1;
          tx.set(kRef, { receipt: seq }, { merge: true });
          payment = {
            receiptSeq: seq, receiptNo: `${CFG.center?.receiptPrefix ?? "R"}${pad(seq, 6)}`,
            chargeId: charge.id, studentId: c.studentId, studentName: c.studentName, studentCode: c.studentCode || "",
            type: c.type, period: c.period || null, title: c.title || "", batchName: c.batchName || "",
            amount, discount: extra, method: f.method.value, date: f.date.value, note: f.note.value.trim(),
            balanceAfter: balance, receivedBy: profile.uid, receivedByName: profile.name, createdAt: serverTimestamp()
          };
          tx.set(doc(col("payments")), payment);
        }
      });
      toast(t("fees.collected"), "success");
      m.close();
      if (payment) showReceipt(payment);
      onDone?.();
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}

/* ============================ RECEIPT ============================ */

export function showReceipt(p) {
  const c = center();
  const row = (k, v) => `<div class="rc-row"><span>${esc(k)}</span><b>${v}</b></div>`;
  const m = openModal({
    title: t("fees.receipt"),
    body: `<div class="receipt">
        <div class="rc-head">${c.logo ? `<img src="${esc(c.logo)}" alt="">` : ""}<div><div class="rc-name">${esc(centerName())}</div>
          <div class="rc-sub">${esc([c.address, c.phone].filter(Boolean).join(" · "))}</div></div></div>
        <div class="rc-title">${esc(t("fees.receipt"))}</div>
        ${row(t("fees.receiptNo"), esc(p.receiptNo))}${row(t("common.date"), esc(fmtDate(p.date)))}
        ${row(t("fees.student"), esc(p.studentName) + (p.studentCode ? ` (${esc(p.studentCode)})` : ""))}
        ${row(t("fees.item"), esc(chargeLabel(p)))}${p.batchName ? row(t("students.batches"), esc(p.batchName)) : ""}
        ${row(t("fees.method"), esc(t("method." + p.method)))}
        ${p.trxId ? row(t("fees.trxId"), `<span class="mono">${esc(p.trxId)}</span>`) : ""}
        ${p.discount ? row(t("fees.extraDiscount"), money(p.discount)) : ""}
        ${row(t("fees.balance"), money(p.balanceAfter || 0))}
        <div class="rc-row rc-total"><span>${esc(t("fees.amountPaid"))}</span><span>${money(p.amount)}</span></div>
        <div class="rc-sign"><span>${esc(t("fees.receivedBy"))}: ${esc(p.receivedByName || "")}</span><span>${esc(t("fees.signature"))}</span></div>
      </div>
      <div class="form-actions"><button class="btn" data-close2>${esc(t("common.close"))}</button>
        <button class="btn btn-primary" data-print>🖨 ${esc(t("common.print"))}</button></div>`
  });
  $("[data-close2]", m.root).onclick = m.close;
  $("[data-print]", m.root).onclick = () => window.print();
}

/* ============================ GENERATE ============================ */

async function renderGenerate(el, ctx) {
  let batches = [];
  let students = [];
  try {
    const [bs, ss] = await Promise.all([getDocs(col("batches")), getDocs(query(col("students"), where("status", "==", "active")))]);
    batches = bs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((b) => b.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    students = ss.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  } catch (e) { el.innerHTML = errorCard(e); return; }

  const label = (s) => `${s.studentId || ""} — ${s.name}`;
  el.innerHTML = `<div class="card"><p class="muted" style="margin-top:0">${esc(t("fees.generateHelp"))}</p>
    <form id="genForm" class="form-grid">
      <div class="field span2"><label>${esc(t("fees.feeType"))}</label><div class="radios">
        ${["monthly", "yearly", "onetime"].map((x, i) => `<label><input type="radio" name="type" value="${x}" ${i === 0 ? "checked" : ""}>${esc(t("fees.type." + x))}</label>`).join("")}</div></div>
      <div class="field span2"><label>${esc(t("fees.applyTo"))}</label><div class="radios">
        <label><input type="radio" name="scope" value="batch" checked>${esc(t("fees.scopeBatch"))}</label>
        <label><input type="radio" name="scope" value="student">${esc(t("fees.scopeStudent"))}</label></div></div>
      <div class="field" id="studentWrap" hidden><label>${esc(t("fees.student"))}</label>
        <input name="student" list="stuList" autocomplete="off"><datalist id="stuList">${students.map((s) => `<option value="${esc(label(s))}">`).join("")}</datalist></div>
      <div class="field" id="batchWrap"><label id="batchLabel">${esc(t("fees.batch"))}</label>
        <select name="batch"><option value="">—</option>${batches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>
      <div class="field" id="monthWrap"><label>${esc(t("fees.month"))}</label><input type="month" name="month" value="${monthISO()}"></div>
      <div class="field" id="yearWrap" hidden><label>${esc(t("fees.year"))}</label><input type="number" name="year" min="2000" max="2100" value="${new Date().getFullYear()}"></div>
      <div class="field" id="titleWrap" hidden><label>${esc(t("fees.feeTitle"))}</label><input name="title" placeholder="${esc(t("fees.feeTitleHint"))}"></div>
      <div class="field"><label>${esc(t("common.amount"))}</label><input type="number" name="amount" min="0" step="any" required></div>
      <div class="field" id="dueWrap" hidden><label>${esc(t("fees.dueDate"))} (${esc(t("common.optional"))})</label><input type="date" name="dueDate"></div>
      <div class="form-actions span2"><button type="submit" class="btn btn-primary">${esc(t("fees.generate"))}</button></div>
    </form></div>`;

  const f = $("#genForm", el);
  let touched = false;
  const val = (n) => f.querySelector(`input[name=${n}]:checked`)?.value;
  const studentOf = () => students.find((s) => label(s) === f.student.value.trim());
  const batchOf = () => batches.find((b) => b.id === f.batch.value);
  const show = (id, on) => { $(id, el).hidden = !on; };

  function sync() {
    const type = val("type");
    const scope = val("scope");
    show("#studentWrap", scope === "student");
    show("#monthWrap", type === "monthly");
    show("#yearWrap", type === "yearly");
    show("#titleWrap", type === "onetime");
    show("#dueWrap", type === "onetime");
    f.title.required = type === "onetime";
    // For one-time fees a batch is only needed when applying to a whole batch.
    $("#batchWrap", el).hidden = scope === "student" && type === "onetime";
    if (!touched) {
      const b = batchOf();
      f.amount.value = b ? (type === "yearly" ? b.yearlyFee || "" : type === "monthly" ? b.monthlyFee || "" : "") : "";
    }
  }
  $$("input[type=radio]", f).forEach((r) => r.addEventListener("change", () => { touched = false; sync(); }));
  f.batch.onchange = () => { touched = false; sync(); };
  f.amount.oninput = () => { touched = true; };
  sync();

  f.onsubmit = async (e) => {
    e.preventDefault();
    const type = val("type");
    const scope = val("scope");
    const amount = Number(f.amount.value) || 0;
    const batch = batchOf();
    const period = type === "monthly" ? f.month.value : type === "yearly" ? String(f.year.value) : null;
    if (amount <= 0) return toast(t("fees.enterAmount"), "error");
    if (type !== "onetime" && !period) return toast(t("err.required"), "error");

    let targets = [];
    if (scope === "batch") {
      if (!batch) return toast(t("fees.pickBatch"), "error");
      targets = students.filter((s) => (s.batchIds || []).includes(batch.id));
    } else {
      const s = studentOf();
      if (!s) return toast(t("fees.pickStudent"), "error");
      if (type !== "onetime" && !batch) return toast(t("fees.pickBatch"), "error");
      targets = [s];
    }
    if (!targets.length) return toast(t("fees.noStudentsInBatch"), "error");

    const btn = $("button[type=submit]", f);
    setBusy(btn, true, t("common.loading"));
    try {
      // Skip duplicates (same student + batch + period) so nobody is ever charged twice.
      let existing = new Set();
      if (type !== "onetime") {
        existing = new Set((await getDocs(query(col("charges"), where("period", "==", period)))).docs.map((d) => d.id));
      }
      const bid = scope === "student" && type === "onetime" ? "" : batch?.id || "";
      const todo = targets.filter((s) => type === "onetime" || !existing.has(chargeKey(s.id, type, period, bid)));
      const skipped = targets.length - todo.length;
      if (!todo.length) { toast(t("fees.allExist"), "error"); setBusy(btn, false); return; }
      if (!(await confirmBox(t("fees.confirmGen", { n: num(todo.length), s: num(skipped), amount: money(amount) })))) { setBusy(btn, false); return; }

      const base = {
        type, period, title: type === "onetime" ? f.title.value.trim() : "",
        batchId: bid, batchName: bid ? batch?.name || "" : "", amount, dueDate: f.dueDate.value || null,
        paid: 0, status: "due", createdBy: ctx.profile.uid
      };
      for (let i = 0; i < todo.length; i += 400) {
        const wb = writeBatch(db);
        todo.slice(i, i + 400).forEach((s) => {
          const ref = type === "onetime" ? doc(col("charges")) : doc(db, "charges", chargeKey(s.id, type, period, bid));
          const discount = type === "monthly" ? Math.min(amount, s.monthlyDiscount || 0) : 0;
          wb.set(ref, { ...base, studentId: s.id, studentName: s.name, studentCode: s.studentId || "", discount, createdAt: serverTimestamp() });
        });
        await wb.commit();
      }
      toast(t("fees.generated", { n: num(todo.length) }), "success");
      location.hash = "#/fees/dues";
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}

/* ============================ PAYMENTS ============================ */

async function renderPayments(el, ctx) {
  const isAdmin = ctx.profile.role === "admin";
  let rows = [];
  const first = `${monthISO()}-01`;
  el.innerHTML = `<div class="toolbar">
      <label class="muted">${esc(t("common.from"))}</label><input type="date" id="from" value="${first}" style="max-width:170px">
      <label class="muted">${esc(t("common.to"))}</label><input type="date" id="to" value="${todayISO()}" style="max-width:170px">
      <input class="grow" id="q" placeholder="${esc(t("fees.searchStudent"))}">
      <button class="btn" id="csvBtn">⬇ ${esc(t("common.export"))}</button></div>
    <div class="cards" id="sum"></div><div id="list"></div>`;

  function paint() {
    const q = $("#q", el).value.trim().toLowerCase();
    const list = rows.filter((p) => !q || [p.studentName, p.studentCode, p.receiptNo].some((x) => String(x || "").toLowerCase().includes(q)));
    $("#sum", el).innerHTML = `<div class="stat"><small>${esc(t("fees.totalCollected"))}</small><b>${money(list.reduce((s, p) => s + p.amount, 0))}</b></div>
      <div class="stat"><small>${esc(t("fees.records"))}</small><b>${num(list.length)}</b></div>`;
    const box = $("#list", el);
    if (!list.length) { box.innerHTML = `<div class="card">${empty(t("common.noData"))}</div>`; return; }
    box.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>
      <th>${esc(t("common.date"))}</th><th>${esc(t("fees.receiptNo"))}</th><th>${esc(t("fees.student"))}</th><th>${esc(t("fees.item"))}</th>
      <th>${esc(t("fees.method"))}</th><th class="num">${esc(t("common.amount"))}</th><th>${esc(t("fees.receivedBy"))}</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr><td>${esc(fmtDate(p.date))}</td><td>${esc(p.receiptNo)}</td>
        <td><b>${esc(p.studentName)}</b><br><small class="muted">${esc(p.studentCode || "")}</small></td><td>${esc(chargeLabel(p))}</td>
        <td>${esc(t("method." + p.method))}${p.trxId ? `<br><small class="muted mono">${esc(p.trxId)}</small>` : ""}</td><td class="num"><b>${money(p.amount)}</b></td><td>${esc(p.receivedByName || "")}</td>
        <td class="acts"><button class="btn btn-sm" data-rc="${esc(p.id)}">${esc(t("fees.receipt"))}</button>
          ${isAdmin ? `<button class="btn btn-sm" data-void="${esc(p.id)}">${esc(t("fees.void"))}</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>`;
    $$("[data-rc]", box).forEach((b) => (b.onclick = () => showReceipt(rows.find((p) => p.id === b.dataset.rc))));
    $$("[data-void]", box).forEach((b) => (b.onclick = () => voidPayment(rows.find((p) => p.id === b.dataset.void))));
  }

  async function voidPayment(p) {
    if (!(await confirmBox(t("fees.voidConfirm", { no: p.receiptNo }), { danger: true, okText: t("fees.void") }))) return;
    try {
      await runTransaction(db, async (tx) => {
        const cRef = doc(db, "charges", p.chargeId);
        const cs = await tx.get(cRef);
        if (cs.exists()) {
          const c = cs.data();
          const paid = Math.max(0, (c.paid || 0) - p.amount);
          const discount = Math.max(0, (c.discount || 0) - (p.discount || 0));
          const balance = c.amount - discount - paid;
          tx.update(cRef, { paid, discount, status: balance <= 0 ? "paid" : paid > 0 ? "partial" : "due", updatedAt: serverTimestamp() });
        }
        tx.delete(doc(db, "payments", p.id));
      });
      toast(t("fees.voided"), "success");
      load();
    } catch (e) { toast(errMsg(e), "error"); }
  }

  async function load() {
    const from = $("#from", el).value, to = $("#to", el).value;
    $("#list", el).innerHTML = spinner();
    try {
      const r = await getDocs(query(col("payments"), where("date", ">=", from), where("date", "<=", to)));
      rows = r.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.receiptSeq || 0) - (a.receiptSeq || 0));
      paint();
    } catch (e) { console.error(e); $("#list", el).innerHTML = errorCard(e); }
  }

  $("#from", el).onchange = load;
  $("#to", el).onchange = load;
  $("#q", el).oninput = debounce(paint, 150);
  $("#csvBtn", el).onclick = () => {
    const out = [[t("common.date"), t("fees.receiptNo"), t("fees.student"), t("students.id"), t("fees.item"), t("fees.method"), t("common.amount"), t("fees.receivedBy")]];
    rows.forEach((p) => out.push([p.date, p.receiptNo, p.studentName, p.studentCode, chargeLabel(p), p.method, p.amount, p.receivedByName]));
    exportCSV(`payments-${$("#from", el).value}_${$("#to", el).value}.csv`, out);
  };
  load();
}
