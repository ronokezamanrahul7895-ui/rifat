import { db, collection, doc, getDoc, getDocs, setDoc, query, where, serverTimestamp } from "../core/firebase.js";
import { CFG } from "../core/cfg.js";
import { t, L } from "../core/i18n.js";
import { $, $$, esc, openModal, toast, errMsg, money, num, fmtDate, badge, empty, setBusy, spinner, errorCard, copyText } from "../core/ui.js";
import { dueOf, chargeLabel, statusBadge } from "../core/feeutil.js";
import { icon } from "../core/icons.js";

const MOBILE_METHODS = ["bkash", "nagad", "rocket"];

// Payment numbers come from config.js. A placeholder like 01XXXXXXXXX counts as "not set up".
const paymentMethods = () =>
  (CFG.payment?.enabled === false ? [] : CFG.payment?.methods || []).filter((m) => m && m.number && !/x{3,}/i.test(String(m.number)));

const when = (ts) => {
  if (!ts?.seconds) return "";
  const d = new Date(ts.seconds * 1000);
  return `${fmtDate(d.toISOString())}`;
};

export async function render(box, { profile, params }) {
  const isG = profile.role === "guardian";
  const sid = profile.studentId;
  const tab = params[0] === "history" ? "history" : "dues";
  const methods = paymentMethods();

  box.innerHTML = `<h2 class="page-title">${esc(t("nav.pfees"))}</h2>
    <div class="tabs"><a href="#/pfees" class="${tab === "dues" ? "active" : ""}">${esc(t("pf.tab.dues"))}</a>
    <a href="#/pfees/history" class="${tab === "history" ? "active" : ""}">${esc(t("pf.tab.history"))}</a></div><div id="tabBody">${spinner()}</div>`;
  const el = $("#tabBody", box);

  try {
    const [ss, cs, ps, rs] = await Promise.all([
      getDoc(doc(db, "students", sid)),
      getDocs(query(collection(db, "charges"), where("studentId", "==", sid))),
      getDocs(query(collection(db, "payments"), where("studentId", "==", sid))),
      isG ? getDocs(query(collection(db, "payRequests"), where("studentId", "==", sid))) : Promise.resolve(null)
    ]);
    const student = { id: sid, ...(ss.exists() ? ss.data() : {}) };
    const charges = cs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
    const payments = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.receiptSeq || 0) - (a.receiptSeq || 0));
    const requests = rs ? rs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)) : [];
    const reload = () => render(box, { profile, params });

    if (tab === "dues") renderDues(el, { isG, charges, requests, methods, student, profile, reload });
    else renderHistory(el, { isG, payments, requests });
  } catch (e) {
    console.error(e);
    el.innerHTML = errorCard(e);
  }
}

/* ------------------------------ DUES ------------------------------ */

function renderDues(el, { isG, charges, requests, methods, student, profile, reload }) {
  const unpaid = charges.filter((c) => dueOf(c) > 0);
  const inPending = new Set(requests.filter((r) => r.status === "pending").flatMap((r) => r.chargeIds || []));
  const canPay = isG && methods.length > 0;
  const selected = new Set();

  if (!unpaid.length) { el.innerHTML = `<div class="card">${empty(t("pf.noDues"))}</div>`; return; }

  const total = unpaid.reduce((a, c) => a + dueOf(c), 0);
  el.innerHTML = `
    <div class="cards"><div class="stat warn"><small>${esc(t("ph.due"))}</small><b>${money(total)}</b></div></div>
    ${!isG ? `<div class="notice-soft">${esc(t("pf.studentView"))}</div>` : !canPay ? `<div class="notice-soft">${esc(t("pay.disabled"))}</div>` : ""}
    ${canPay ? `<div class="page-head" style="margin-bottom:8px"><span class="muted">${esc(t("pf.select"))}</span><button class="btn btn-sm btn-ghost" id="selAll">${esc(t("pf.selectAll"))}</button></div>` : ""}
    <div class="list" id="dues">${unpaid.map((c) => {
      const locked = inPending.has(c.id);
      return `<${canPay ? "label" : "div"} class="pcard ${locked ? "dim" : ""}" data-card="${esc(c.id)}">
        ${canPay ? `<input type="checkbox" data-c="${esc(c.id)}" ${locked ? "disabled" : ""}>` : ""}
        <div class="pc-main"><b>${esc(chargeLabel(c))}</b><small>${esc(c.batchName || "")}</small>${locked ? `<div style="margin-top:4px">${badge(t("pf.pendingBadge"), "warn")}</div>` : ""}</div>
        <div class="pc-amt"><b>${money(dueOf(c))}</b>${statusBadge(c)}</div></${canPay ? "label" : "div"}>`;
    }).join("")}</div>
    ${canPay ? `<div class="paybar" id="paybar" hidden><div><small>${esc(t("pay.total"))}</small><b id="paySum"></b></div>
      <button class="btn btn-primary btn-lg" id="payBtn">${esc(t("pay.title"))}</button></div>` : ""}`;

  if (!canPay) return;
  const sync = () => {
    const sum = unpaid.filter((c) => selected.has(c.id)).reduce((a, c) => a + dueOf(c), 0);
    $("#paybar", el).hidden = selected.size === 0;
    $("#paySum", el).textContent = money(sum);
    $$("[data-card]", el).forEach((c) => c.classList.toggle("sel", selected.has(c.dataset.card)));
  };
  $$("input[data-c]", el).forEach((cb) => (cb.onchange = () => { cb.checked ? selected.add(cb.dataset.c) : selected.delete(cb.dataset.c); sync(); }));
  $("#selAll", el).onclick = () => {
    const free = unpaid.filter((c) => !inPending.has(c.id));
    const all = free.every((c) => selected.has(c.id));
    free.forEach((c) => (all ? selected.delete(c.id) : selected.add(c.id)));
    $$("input[data-c]:not(:disabled)", el).forEach((cb) => (cb.checked = selected.has(cb.dataset.c)));
    sync();
  };
  $("#payBtn", el).onclick = () => {
    const items = unpaid.filter((c) => selected.has(c.id));
    if (items.length) openPaySheet({ items, methods, student, profile, onDone: reload });
  };
}

/* ------------------------------ PAY SHEET ------------------------------ */

function openPaySheet({ items, methods, student, profile, onDone }) {
  const total = items.reduce((a, c) => a + dueOf(c), 0);
  let cur = methods[0];
  const extra = L(CFG.payment?.instructions);

  const m = openModal({
    title: t("pay.title"),
    body: `<div class="notice-soft">${esc(t("pay.instructions"))}${extra ? `<br><b>${esc(extra)}</b>` : ""}</div>
      <div class="summary-box"><div style="grid-column:1/-1"><small>${esc(t("pay.total"))}</small>
        ${items.map((c) => `<div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(chargeLabel(c))}</span><b>${money(dueOf(c))}</b></div>`).join("")}</div></div>
      <div class="field"><label>${esc(t("pay.method"))}</label><div class="radios" id="mChips">
        ${methods.map((x, i) => `<label><input type="radio" name="m" value="${i}" ${i === 0 ? "checked" : ""}>${esc(t("method." + x.type))}</label>`).join("")}</div></div>
      <div class="numcard" id="numCard"></div>
      <form id="payForm" class="form-grid">
        <div class="field"><label>${esc(t("pay.amount"))}</label><input type="number" name="amount" min="1" max="${total}" step="any" value="${total}" inputmode="decimal" required></div>
        <div class="field"><label id="senderLbl">${esc(t("pay.sender"))}</label><input type="tel" name="sender" inputmode="tel" autocomplete="off" placeholder="01XXXXXXXXX"></div>
        <div class="field span2"><label>${esc(t("pay.trx"))}</label><input name="trx" class="mono" autocapitalize="characters" autocomplete="off" spellcheck="false" required><small class="muted">${esc(t("pay.trxHint"))}</small></div>
        <div class="field span2"><label>${esc(t("pay.note"))}</label><input name="note"></div>
        <div class="form-actions span2"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-primary">${esc(t("pay.submit"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;

  const paintNumber = () => {
    $("#numCard", m.root).innerHTML = `<small>${esc(t("pay.sendTo"))} (${esc(t("method." + cur.type))})</small>
      <b class="big-num">${esc(cur.number)}</b>${cur.accountType ? `<small>${esc(t("pay.accountType"))}: ${esc(L(cur.accountType))}</small><br>` : ""}
      <button type="button" class="btn btn-sm" data-copy>${icon("copy", 15)} ${esc(t("common.copy"))}</button>`;
    $("[data-copy]", m.root).onclick = () => copyText(String(cur.number));
  };
  $$("input[name=m]", m.root).forEach((r) => (r.onchange = () => { cur = methods[Number(r.value)]; paintNumber(); }));
  paintNumber();

  $("#payForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const amount = Number(f.amount.value) || 0;
    const trx = f.trx.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const sender = f.sender.value.replace(/[\s-]/g, "").replace(/^\+?88/, "");

    if (amount <= 0) return toast(t("fees.enterAmount"), "error");
    if (amount > total + 1e-9) return toast(t("pay.tooMuch", { due: money(total) }), "error");
    if (trx.length < 6) return toast(t("pay.invalidTrx"), "error");
    if (MOBILE_METHODS.includes(cur.type) && !/^01\d{9}$/.test(sender)) return toast(t("pay.invalidSender"), "error");

    setBusy(btn, true);
    try {
      // Document id = TrxID, so the same transaction can never be submitted twice (rules block overwriting).
      await setDoc(doc(db, "payRequests", `trx_${trx}`), {
        studentId: student.id, studentName: student.name || profile.name, studentCode: student.studentId || "",
        chargeIds: items.map((c) => c.id),
        items: items.map((c) => ({ chargeId: c.id, label: chargeLabel(c), batchName: c.batchName || "", due: dueOf(c) })),
        amount, method: cur.type, toNumber: String(cur.number), senderNumber: sender, trxId: trx, note: f.note.value.trim(),
        status: "pending", createdBy: profile.uid, createdByName: profile.name, createdAt: serverTimestamp()
      });
      toast(t("pay.submitted"), "success");
      m.close();
      onDone?.();
    } catch (err) {
      console.error(err);
      const denied = String(err.code || "").includes("permission-denied");
      toast(denied ? t("pay.trxUsed") : errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}

/* ------------------------------ HISTORY ------------------------------ */

function renderHistory(el, { isG, payments, requests }) {
  const statusBadgeOf = (s) =>
    s === "approved" ? badge("✓ " + t("pf.verified"), "ok") : s === "rejected" ? badge(t("pf.rejected"), "bad") : badge(t("pf.pending"), "warn");

  el.innerHTML = `${isG ? `<h3 class="sec-title" style="margin-top:0">${esc(t("pf.requests"))}</h3>
    <div class="list">${requests.length ? requests.map((r) => `<div class="row-card"><div class="main-col"><b>${money(r.amount)}</b> · ${esc(t("method." + r.method))}
      <small class="mono">${esc(r.trxId)}</small><small>${esc((r.items || []).map((i) => i.label).join(", "))}</small>
      <small>${esc(when(r.createdAt))}</small>${r.status === "rejected" && r.reason ? `<small style="color:var(--bad)">${esc(t("pf.reason"))}: ${esc(r.reason)}</small>` : ""}</div>
      <div class="end">${statusBadgeOf(r.status)}</div></div>`).join("") : `<div class="card">${empty(t("pf.noRequests"))}</div>`}</div>` : ""}
    <h3 class="sec-title" ${isG ? "" : 'style="margin-top:0"'}>${esc(t("pf.receipts"))}</h3>
    <div class="list">${payments.length ? payments.map((p) => `<div class="row-card"><div class="main-col"><b>${esc(chargeLabel(p))}</b>
      <small>${esc(fmtDate(p.date))} · ${esc(p.receiptNo)}${p.trxId ? ` · ${esc(p.trxId)}` : ""}</small></div>
      <div class="end"><b>${money(p.amount)}</b><br>${badge("✓ " + t("pf.verified"), "ok")}<br>
      <button class="btn btn-sm" style="margin-top:6px" data-rc="${esc(p.id)}">${esc(t("pf.viewReceipt"))}</button></div></div>`).join("")
      : `<div class="card">${empty(t("ph.noPayments"))}</div>`}</div>`;

  $$("[data-rc]", el).forEach((b) => (b.onclick = async () => {
    const { showReceipt } = await import("../modules/fees.js");
    showReceipt(payments.find((p) => p.id === b.dataset.rc));
  }));
}
