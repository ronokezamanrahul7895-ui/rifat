import { db, collection, getDocs, getCountFromServer, query, where } from "../core/firebase.js";
import { t } from "../core/i18n.js";
import { esc, money, num, todayISO, monthISO, fmtTime, badge, errorCard } from "../core/ui.js";
import { feature } from "../core/cfg.js";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const sumDue = (docs) => docs.reduce((s, d) => { const c = d.data(); return s + Math.max(0, (c.amount || 0) - (c.discount || 0) - (c.paid || 0)); }, 0);
const sumAmt = (docs) => docs.reduce((s, d) => s + (d.data().amount || 0), 0);

export async function render(box, { profile }) {
  const role = profile.role;
  const finance = role !== "teacher" && feature("fees");
  const attOn = feature("attendance") && role !== "accountant";
  const today = todayISO();
  const month = monthISO();

  box.innerHTML = `<h2 class="page-title">${esc(t("dash.title"))}</h2><div class="cards" id="cards"></div><div id="below"></div>`;

  try {
    const jobs = {
      students: getCountFromServer(query(collection(db, "students"), where("status", "==", "active"))),
      batches: getDocs(query(collection(db, "batches"), where("active", "==", true)))
    };
    if (finance) {
      jobs.today = getDocs(query(collection(db, "payments"), where("date", "==", today)));
      jobs.month = getDocs(query(collection(db, "payments"), where("date", ">=", `${month}-01`), where("date", "<=", `${month}-31`)));
      jobs.due = getDocs(query(collection(db, "charges"), where("status", "in", ["due", "partial"])));
      jobs.req = getCountFromServer(query(collection(db, "payRequests"), where("status", "==", "pending")));
    }
    if (attOn) jobs.att = getDocs(query(collection(db, "attendance"), where("date", "==", today)));

    const keys = Object.keys(jobs);
    const res = await Promise.all(keys.map((k) => jobs[k]));
    const r = Object.fromEntries(keys.map((k, i) => [k, res[i]]));

    let batches = r.batches.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (role === "teacher") batches = batches.filter((b) => b.teacherId === profile.uid);

    const stat = (label, value, cls = "") => `<div class="stat ${cls}"><small>${esc(label)}</small><b>${value}</b></div>`;
    const cards = [];
    cards.push(stat(t("dash.activeStudents"), num(r.students.data().count)));
    cards.push(stat(role === "teacher" ? t("dash.myBatches") : t("dash.activeBatches"), num(batches.length)));
    if (finance) {
      cards.push(stat(t("dash.todayCollection"), money(sumAmt(r.today.docs))));
      cards.push(stat(t("dash.monthCollection"), money(sumAmt(r.month.docs))));
      cards.push(stat(t("dash.totalDue"), money(sumDue(r.due.docs)), "warn"));
      cards.push(`<a class="stat ${r.req.data().count ? "warn" : ""}" href="#/requests"><small>${esc(t("dash.pendingRequests"))}</small><b>${num(r.req.data().count)}</b></a>`);
    }
    box.querySelector("#cards").innerHTML = cards.join("");

    if (attOn) {
      const taken = new Map(r.att.docs.map((d) => [d.data().batchId, d.data()]));
      const dayKey = DAY_KEYS[new Date().getDay()];
      let list = batches.filter((b) => (b.days || []).includes(dayKey));
      const noneScheduled = list.length === 0;
      if (noneScheduled) list = batches;
      const rows = list.map((b) => {
        const a = taken.get(b.id);
        const status = a
          ? `${badge(t("dash.attendanceTaken"), "ok")} <small class="muted">${t("att.P")}: ${num(a.counts?.P || 0)} · ${t("att.A")}: ${num(a.counts?.A || 0)} · ${t("att.L")}: ${num(a.counts?.L || 0)}</small>`
          : badge(t("dash.attendanceNotYet"), "warn");
        return `<tr><td><b>${esc(b.name)}</b><br><small class="muted">${esc(b.subject || "")}</small></td>
          <td>${b.startTime ? esc(fmtTime(b.startTime)) + (b.endTime ? " – " + esc(fmtTime(b.endTime)) : "") : "—"}</td>
          <td>${status}</td>
          <td class="acts"><a class="btn btn-sm" href="#/attendance/${esc(b.id)}">${esc(a ? t("common.view") : t("dash.takeAttendance"))}</a></td></tr>`;
      }).join("");
      box.querySelector("#below").innerHTML = `<h3 class="section-title" style="margin:6px 0 10px">${esc(t("dash.todaysClasses"))}</h3>
        ${list.length ? `<div class="table-wrap"><table class="tbl"><tbody>${rows}</tbody></table></div>` : `<div class="card empty">${esc(t("dash.noClasses"))}</div>`}
        ${noneScheduled && list.length ? `<p class="muted" style="margin-top:8px">${esc(t("dash.noScheduleHint"))}</p>` : ""}`;
    }
  } catch (e) {
    console.error(e);
    box.innerHTML += errorCard(e);
  }
}
