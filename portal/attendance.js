import { db, collection, doc, getDoc, getDocs, query, where } from "../core/firebase.js";
import { t, locale } from "../core/i18n.js";
import { $, $$, esc, pad, num, monthISO, todayISO, empty, spinner, errorCard } from "../core/ui.js";
import { icon } from "../core/icons.js";

const WEEK = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"]; // Bangladesh week starts on Saturday

const shiftMonth = (ym, d) => {
  const [y, m] = ym.split("-").map(Number);
  const x = new Date(y, m - 1 + d, 1);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`;
};
const monthTitle = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" });
};

function calendar(ym, map) {
  const [y, m] = ym.split("-").map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() + 1) % 7;
  const dim = new Date(y, m, 0).getDate();
  const today = todayISO();
  let cells = "";
  for (let i = 0; i < lead; i++) cells += "<span></span>";
  for (let d = 1; d <= dim; d++) {
    const date = `${ym}-${pad(d)}`;
    const c = map[date];
    cells += `<span class="cal-d ${c ? "d-" + c : ""} ${date === today ? "today" : ""}">${d}</span>`;
  }
  return `<div class="cal-grid">${WEEK.map((d) => `<span class="cal-h">${esc(t("day." + d))}</span>`).join("")}${cells}</div>`;
}

export async function render(box, { profile }) {
  const sid = profile.studentId;
  let ym = monthISO();
  box.innerHTML = `<div class="month-nav"><button class="icon-btn" id="prev" aria-label="prev">${icon("chevL")}</button><b id="mt"></b>
    <button class="icon-btn" id="next" aria-label="next">${icon("chevR")}</button></div><div id="body"></div>`;

  let student = null, batches = [];
  try {
    const [ss, bs] = await Promise.all([getDoc(doc(db, "students", sid)), getDocs(collection(db, "batches"))]);
    student = ss.exists() ? ss.data() : {};
    batches = bs.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { box.innerHTML = errorCard(e); return; }

  async function load() {
    $("#mt", box).textContent = monthTitle(ym);
    $("#next", box).disabled = ym >= monthISO();
    const body = $("#body", box);
    body.innerHTML = spinner();
    try {
      const snap = await getDoc(doc(db, "studentAtt", `${sid}_${ym}`));
      const days = snap.exists() ? snap.data().days || {} : {};
      // Batches the student is in now + any batch that appears in this month's records.
      const ids = new Set(student.batchIds || []);
      Object.values(days).forEach((m) => Object.keys(m).forEach((id) => ids.add(id)));
      const list = [...ids].map((id) => batches.find((b) => b.id === id)).filter(Boolean);
      if (!list.length || !Object.keys(days).length) { body.innerHTML = `<div class="card">${empty(t("pa.noRecord"))}</div>`; return; }

      body.innerHTML = `<div class="legend" style="margin-bottom:12px"><span><i style="background:var(--ok)"></i>${esc(t("att.P"))}</span>
        <span><i style="background:var(--bad)"></i>${esc(t("att.A"))}</span><span><i style="background:var(--warn)"></i>${esc(t("att.L"))}</span></div>` +
        list.map((b) => {
          const map = {}; let P = 0, A = 0, L = 0;
          Object.entries(days).forEach(([date, m]) => { const c = m[b.id]; if (c) { map[date] = c; if (c === "P") P++; else if (c === "A") A++; else L++; } });
          const tot = P + A + L;
          return `<div class="card cal"><div class="page-head" style="margin:0"><div><b>${esc(b.name)}</b><br><small class="muted">${esc(b.subject || "")}</small></div>
            <div style="text-align:right"><small class="muted">${esc(t("pa.rate"))}</small><br><b style="font-size:20px">${tot ? num(Math.round(((P + L) / tot) * 100)) + "%" : "—"}</b></div></div>
            <div class="att-summary"><span class="badge ok">${esc(t("att.P"))}: ${num(P)}</span><span class="badge bad">${esc(t("att.A"))}: ${num(A)}</span><span class="badge warn">${esc(t("att.L"))}: ${num(L)}</span></div>
            ${calendar(ym, map)}</div>`;
        }).join("");
    } catch (e) { body.innerHTML = errorCard(e); }
  }

  $("#prev", box).onclick = () => { ym = shiftMonth(ym, -1); load(); };
  $("#next", box).onclick = () => { if (ym < monthISO()) { ym = shiftMonth(ym, 1); load(); } };
  load();
}
