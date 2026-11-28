import { db, collection, doc, getDoc, getDocs } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { esc, fmtTime, badge, empty, errorCard } from "../core/ui.js";

const WEEK = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export async function render(box, { profile }) {
  try {
    const [ss, bs] = await Promise.all([getDoc(doc(db, "students", profile.studentId)), getDocs(collection(db, "batches"))]);
    const ids = ss.exists() ? ss.data().batchIds || [] : [];
    const mine = bs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((b) => ids.includes(b.id) && b.active !== false);
    if (!mine.length) { box.innerHTML = `<div class="card">${empty(t("rt.none"))}</div>`; return; }
    const today = DAY_KEYS[new Date().getDay()];

    box.innerHTML = `<h2 class="page-title">${esc(t("nav.routine"))}</h2><div class="list">` + WEEK.map((d) => {
      const classes = mine.filter((b) => (b.days || []).includes(d)).sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
      return `<div class="card" style="margin:0 0 4px;${d === today ? "border-color:var(--primary)" : ""}">
        <div class="page-head" style="margin-bottom:8px"><b>${esc(t("day." + d))}</b>${d === today ? badge(t("common.today"), "ok") : ""}</div>
        ${classes.length ? classes.map((b) => `<div class="row-card" style="box-shadow:none;margin-bottom:8px"><div class="main-col"><b>${esc(b.name)}</b>
          <small>${esc([b.subject, b.teacherName].filter(Boolean).join(" · "))}</small></div>
          <div class="end"><b>${b.startTime ? esc(fmtTime(b.startTime)) : ""}</b><small>${b.endTime ? esc(fmtTime(b.endTime)) : ""}</small></div></div>`).join("")
          : `<small class="muted">${esc(t("rt.noClass"))}</small>`}</div>`;
    }).join("") + `</div>`;
  } catch (e) {
    console.error(e);
    box.innerHTML = errorCard(e);
  }
}
