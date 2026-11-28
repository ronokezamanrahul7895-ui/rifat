import { db, collection, doc, getDoc, getDocs, query, where, limit, runTransaction, serverTimestamp } from "../core/firebase.js";
import { CFG } from "../core/cfg.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, pad, openModal, toast, errMsg, money, num, fmtDate, todayISO, badge, empty, setBusy, spinner, errorCard, copyText } from "../core/ui.js";
import { dueOf } from "../core/feeutil.js";

const TABS = ["pending", "approved", "rejected"];
const STATUS = { pending: "pending", approved: "approved", rejected: "rejected" };
const when = (ts) => {
  if (!ts?.seconds) return "";
  const d = new Date(ts.seconds * 1000);
  return `${fmtDate(d.toISOString())} ${d.toTimeString().slice(0, 5)}`;
};

export async function render(box, { profile, params }) {
  const tab = TABS.includes(params[0]) ? params[0] : "pending";
  box.innerHTML = `<h2 class="page-title">${esc(t("req.title"))}</h2>
    <div class="tabs">${TABS.map((x) => `<a href="#/requests/${x}" class="${x === tab ? "active" : ""}">${esc(t("req.tab." + x))}</a>`).join("")}</div>
    <div id="list">${spinner()}</div>`;
  const el = $("#list", box);

  async function load() {
    el.innerHTML = spinner();
    try {
      const r = await getDocs(query(collection(db, "payRequests"), where("status", "==", STATUS[tab]), limit(200)));
      // pending: oldest first (fair queue); verified / rejected: newest first
      const dir = tab === "pending" ? 1 : -1;
      const rows = r.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => dir * ((a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)));
      if (!rows.length) { el.innerHTML = `<div class="card">${empty(t("req.none"))}</div>`; return; }
      el.innerHTML = rows.map((q) => `<div class="card req-card">
        <div class="page-head" style="margin-bottom:4px"><div><a href="#/students/${esc(q.studentId)}"><b>${esc(q.studentName)}</b></a>
          <small class="muted"> ${esc(q.studentCode || "")}</small></div>
          ${q.status === "approved" ? badge("✓ " + t("pf.verified"), "ok") : q.status === "rejected" ? badge(t("pf.rejected"), "bad") : badge(t("pf.pending"), "warn")}</div>
        <div class="req-grid">
          <div><small>${esc(t("req.sent"))}</small><b style="font-size:19px">${money(q.amount)}</b></div>
          <div><small>${esc(t("pay.method"))}</small><b>${esc(t("method." + q.method))}</b></div>
          <div><small>${esc(t("req.trx"))}</small><b class="mono">${esc(q.trxId)}</b> <button class="icon-btn" data-copy="${esc(q.trxId)}" aria-label="copy" style="padding:2px">⧉</button></div>
          <div><small>${esc(t("req.sender"))}</small><b>${esc(q.senderNumber || "—")}</b></div></div>
        <div class="req-items"><small class="muted">${esc(t("req.for"))}</small>${(q.items || []).map((i) => `<div><span>${esc(i.label)}${i.batchName ? ` · ${esc(i.batchName)}` : ""}</span><b>${money(i.due)}</b></div>`).join("")}</div>
        ${q.note ? `<p class="muted" style="margin:6px 0">“${esc(q.note)}”</p>` : ""}
        <small class="muted">${esc(t("req.submittedBy", { name: q.createdByName || "" }))} · ${esc(when(q.createdAt))}</small>
        ${q.status === "approved" ? `<br><small class="muted">${esc(t("req.verifiedBy", { name: q.reviewedByName || "" }))} · ${esc(when(q.reviewedAt))} · ${money(q.approvedAmount ?? q.amount)}</small>` : ""}
        ${q.status === "rejected" ? `<br><small style="color:var(--bad)">${esc(t("req.rejectedBy", { name: q.reviewedByName || "" }))}${q.reason ? ` — ${esc(q.reason)}` : ""}</small>` : ""}
        ${q.status === "pending" ? `<div class="form-actions"><button class="btn" data-rej="${esc(q.id)}">${esc(t("req.reject"))}</button>
          <button class="btn btn-ok" data-ok="${esc(q.id)}">${esc(t("req.approve"))}</button></div>` : ""}</div>`).join("");

      $$("[data-copy]", el).forEach((b) => (b.onclick = () => copyText(b.dataset.copy)));
      $$("[data-ok]", el).forEach((b) => (b.onclick = () => openApprove(rows.find((x) => x.id === b.dataset.ok), profile, done)));
      $$("[data-rej]", el).forEach((b) => (b.onclick = () => openReject(rows.find((x) => x.id === b.dataset.rej), profile, done)));
    } catch (e) { console.error(e); el.innerHTML = errorCard(e); }
  }
  const done = () => { window.dispatchEvent(new Event("cc:requests")); load(); };
  load();
}

/* ------------------------------ APPROVE ------------------------------ */

async function openApprove(req, profile, onDone) {
  // Look at the CURRENT dues (they may have changed since the parent submitted).
  let charges = [];
  try {
    const snaps = await Promise.all((req.chargeIds || []).map((id) => getDoc(doc(db, "charges", id))));
    charges = snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...s.data() }));
  } catch (e) { toast(errMsg(e), "error"); return; }
  const totalDue = charges.reduce((a, c) => a + dueOf(c), 0);
  const amount = Math.min(req.amount, totalDue);

  const m = openModal({
    title: t("req.approveTitle"),
    body: `<div class="notice-soft">${esc(t("req.approveHelp"))}</div>
      <div class="summary-box"><div><small>${esc(t("req.trx"))}</small><b class="mono">${esc(req.trxId)}</b></div>
        <div><small>${esc(t("req.sent"))}</small><b>${money(req.amount)}</b></div>
        <div><small>${esc(t("pay.method"))}</small><b>${esc(t("method." + req.method))}</b></div></div>
      <div class="req-items">${charges.map((c) => `<div><span>${esc((req.items || []).find((i) => i.chargeId === c.id)?.label || c.title || "")}</span>
        <span>${esc(t("req.currentDue"))}: <b>${money(dueOf(c))}</b></span></div>`).join("")}</div>
      ${totalDue <= 0 ? `<div class="form-error">${esc(t("req.nothing"))}</div>` : ""}
      <form id="apForm"><div class="field"><label>${esc(t("req.approveAmount"))}</label>
        <input type="number" name="amount" min="1" max="${totalDue}" step="any" value="${amount}" required ${totalDue <= 0 ? "disabled" : ""}></div>
        <div class="form-actions"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-ok" ${totalDue <= 0 ? "disabled" : ""}>${esc(t("req.approve"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;

  $("#apForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    const approved = Math.max(0, Number(f.amount.value) || 0);
    if (approved <= 0) return;
    setBusy(btn, true);
    try {
      await runTransaction(db, async (tx) => {
        const rRef = doc(db, "payRequests", req.id);
        const kRef = doc(db, "meta", "counters");
        // ---- all reads first ----
        const rs = await tx.get(rRef);
        if (!rs.exists() || rs.data().status !== "pending") throw new Error(t("req.alreadyDone"));
        const r = rs.data();
        const ks = await tx.get(kRef);
        const cSnaps = await Promise.all((r.chargeIds || []).map((id) => tx.get(doc(db, "charges", id))));

        // ---- allocate the money to the selected fees, oldest first ----
        let remaining = approved;
        let seq = ks.exists() ? ks.data().receipt || 0 : 0;
        const allocations = [];
        const writes = [];
        for (const cs of cSnaps) {
          if (!cs.exists() || remaining <= 0) continue;
          const c = cs.data();
          const due = Math.max(0, (c.amount || 0) - (c.discount || 0) - (c.paid || 0));
          const take = Math.min(due, remaining);
          if (take <= 0) continue;
          remaining -= take;
          const paid = (c.paid || 0) + take;
          const balance = Math.max(0, (c.amount || 0) - (c.discount || 0) - paid);
          seq += 1;
          const receiptNo = `${CFG.center?.receiptPrefix ?? "R"}${pad(seq, 6)}`;
          allocations.push({ chargeId: cs.id, amount: take, receiptNo });
          writes.push({ cRef: cs.ref, charge: { paid, status: balance <= 0 ? "paid" : "partial", updatedAt: serverTimestamp() },
            payment: {
              receiptSeq: seq, receiptNo, chargeId: cs.id, studentId: c.studentId, studentName: c.studentName, studentCode: c.studentCode || "",
              type: c.type, period: c.period || null, title: c.title || "", batchName: c.batchName || "",
              amount: take, discount: 0, method: r.method, trxId: r.trxId, requestId: rs.id, source: "online", date: todayISO(),
              note: r.note || "", balanceAfter: balance, receivedBy: profile.uid, receivedByName: profile.name, createdAt: serverTimestamp()
            } });
        }
        if (!allocations.length) throw new Error(t("req.nothing"));

        // ---- then all writes ----
        writes.forEach((w) => { tx.update(w.cRef, w.charge); tx.set(doc(collection(db, "payments")), w.payment); });
        tx.set(kRef, { receipt: seq }, { merge: true });
        tx.update(rRef, { status: "approved", approvedAmount: approved - remaining, allocations,
          reviewedBy: profile.uid, reviewedByName: profile.name, reviewedAt: serverTimestamp() });
      });
      toast(t("req.approvedOk"), "success");
      m.close();
      onDone();
    } catch (err) {
      console.error(err);
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}

/* ------------------------------ REJECT ------------------------------ */

function openReject(req, profile, onDone) {
  const m = openModal({
    title: t("req.rejectTitle"),
    body: `<div class="summary-box"><div><small>${esc(t("req.trx"))}</small><b class="mono">${esc(req.trxId)}</b></div><div><small>${esc(t("req.sent"))}</small><b>${money(req.amount)}</b></div></div>
      <form id="rjForm"><div class="field"><label>${esc(t("req.reason"))}</label><input name="reason" placeholder="${esc(t("req.reasonHint"))}" required></div>
        <div class="form-actions"><button type="button" class="btn" data-cancel>${esc(t("common.cancel"))}</button>
          <button type="submit" class="btn btn-danger">${esc(t("req.reject"))}</button></div></form>`
  });
  $("[data-cancel]", m.root).onclick = m.close;
  $("#rjForm", m.root).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $("button[type=submit]", f);
    setBusy(btn, true);
    try {
      await runTransaction(db, async (tx) => {
        const rRef = doc(db, "payRequests", req.id);
        const rs = await tx.get(rRef);
        if (!rs.exists() || rs.data().status !== "pending") throw new Error(t("req.alreadyDone"));
        tx.update(rRef, { status: "rejected", reason: f.reason.value.trim(), reviewedBy: profile.uid, reviewedByName: profile.name, reviewedAt: serverTimestamp() });
      });
      toast(t("req.rejectedOk"), "success");
      m.close();
      onDone();
    } catch (err) {
      toast(errMsg(err), "error");
      setBusy(btn, false);
    }
  };
}
