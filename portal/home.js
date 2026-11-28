import { db, collection, doc, getDoc, getDocs, query, where } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { $, $$, esc, money, num, fmtDate, fmtTime, monthISO, badge, empty, errorCard } from "../core/ui.js";
import { thumb } from "../core/cloudinary.js";
import { dueOf, chargeLabel } from "../core/feeutil.js";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export async function render(box, { profile }) {
  const sid = profile.studentId;
  const isG = profile.role === "guardian";
  try {
    const [ss, bs, cs, ps, rs, att] = await Promise.all([
      getDoc(doc(db, "students", sid)),
      getDocs(collection(db, "batches")),
      getDocs(query(collection(db, "charges"), where("studentId", "==", sid))),
      getDocs(query(collection(db, "payments"), where("studentId", "==", sid))),
      isG ? getDocs(query(collection(db, "payRequests"), where("studentId", "==", sid))) : Promise.resolve(null),
      getDoc(doc(db, "studentAtt", `${sid}_${monthISO()}`))
    ]);
    if (!ss.exists()) { box.innerHTML = `<div class="card">${empty(t("students.notFound"))}</div>`; return; }

    const s = { id: sid, ...ss.data() };
    const batches = bs.docs.map((d) => ({ id: d.id, ...d.data() }));
    const mine = (s.batchIds || []).map((id) => batches.find((b) => b.id === id)).filter(Boolean);
    const due = cs.docs.reduce((a, d) => a + dueOf(d.data()), 0);
    const payments = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.receiptSeq || 0) - (a.receiptSeq || 0));
    const pendingReq = rs ? rs.docs.filter((d) => d.data().status === "pending").length : 0;

    let P = 0, A = 0, L = 0;
    const days = att.exists() ? att.data().days || {} : {};
    Object.values(days).forEach((m) => Object.values(m).forEach((c) => { if (c === "P") P++; else if (c === "A") A++; else if (c === "L") L++; }));
    const tot = P + A + L;
    const rate = tot ? `${num(Math.round(((P + L) / tot) * 100))}%` : "—";
    const today = DAY_KEYS[new Date().getDay()];

    const av = s.photoUrl
      ? `<img class="avatar" src="${esc(thumb(s.photoUrl, 120))}" alt="">`
      : `<span class="avatar">${esc((s.name || "?").trim().charAt(0).toUpperCase())}</span>`;

    box.innerHTML = `
      <div class="hero"><div class="hero-top">${av}<div><h2>${esc(t("ph.hello", { name: s.name }))}</h2>
        <p>${esc(s.studentId || "")}${s.class ? ` · ${esc(t("common.class"))} ${esc(s.class)}` : ""}</p></div></div>
        ${mine.length ? `<div class="chips">${mine.map((b) => `<span class="chip">${esc(b.name)}</span>`).join("")}</div>` : ""}</div>
      <div class="cards">
        <a class="stat ${due > 0 ? "warn" : "good"}" href="#/pfees"><small>${esc(t("ph.due"))}</small><b>${money(due)}</b></a>
        <a class="stat" href="#/pattendance"><small>${esc(t("ph.attendance"))}</small><b>${rate}</b></a>
        ${isG ? `<a class="stat" href="#/pfees/history"><small>${esc(t("ph.pendingPay"))}</small><b>${num(pendingReq)}</b></a>` : ""}
      </div>
      ${isG && due > 0 ? `<a class="btn btn-primary btn-lg btn-block cta" href="#/pfees">${esc(t("ph.payNow"))} · ${money(due)}</a>` : ""}
      ${due === 0 ? `<div class="notice-soft">✅ ${esc(t("ph.allClear"))}</div>` : ""}
      <h3 class="sec-title">${esc(t("ph.classes"))}</h3>
      <div class="list">${mine.length ? mine.map((b) => {
        const isToday = (b.days || []).includes(today);
        return `<div class="row-card ${isToday ? "today" : ""}"><div class="main-col"><b>${esc(b.name)}</b>
          <small>${esc([b.subject, b.teacherName].filter(Boolean).join(" · "))}</small>
          <div>${(b.days || []).map((d) => `<span class="chip">${esc(t("day." + d))}</span>`).join("")}</div></div>
          <div class="end">${isToday ? badge(t("common.today"), "ok") + "<br>" : ""}<small>${b.startTime ? esc(fmtTime(b.startTime)) : ""}${b.endTime ? " – " + esc(fmtTime(b.endTime)) : ""}</small></div></div>`;
      }).join("") : `<div class="card">${empty(t("ph.noClasses"))}</div>`}</div>
      <h3 class="sec-title">${esc(t("ph.recent"))}</h3>
      <div class="list" id="recent">${payments.length ? payments.slice(0, 5).map((p) => `<div class="row-card"><div class="main-col"><b>${esc(chargeLabel(p))}</b>
        <small>${esc(fmtDate(p.date))} · ${esc(p.receiptNo)}</small></div>
        <div class="end"><b>${money(p.amount)}</b><br><button class="btn btn-sm" data-rc="${esc(p.id)}">${esc(t("pf.viewReceipt"))}</button></div></div>`).join("")
        : `<div class="card">${empty(t("ph.noPayments"))}</div>`}</div>`;

    $$("[data-rc]", box).forEach((b) => (b.onclick = async () => {
      const { showReceipt } = await import("../modules/fees.js");
      showReceipt(payments.find((p) => p.id === b.dataset.rc));
    }));
  } catch (e) {
    console.error(e);
    box.innerHTML = errorCard(e);
  }
}
