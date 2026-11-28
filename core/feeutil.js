import { t } from "./i18n.js";
import { fmtMonth, badge } from "./ui.js";

export const dueOf = (c) => Math.max(0, (c.amount || 0) - (c.discount || 0) - (c.paid || 0));

const slug = (s) => String(s ?? "").replace(/[^a-zA-Z0-9_-]/g, "");

// Deterministic id => the same monthly/yearly fee can never be created twice for the same student+batch+period.
export const chargeKey = (studentId, type, period, batchId) =>
  [studentId, type, period, batchId || "x"].map(slug).join("__");

// Language-neutral storage, translated at display time.
export function chargeLabel(c) {
  if (c.type === "monthly" && c.period) return `${t("fees.type.monthly")} · ${fmtMonth(c.period)}`;
  if (c.type === "yearly" && c.period) return `${t("fees.type.yearly")} · ${c.period}`;
  return c.title || t("fees.type.onetime");
}

export function statusBadge(c) {
  const s = c.status || "due";
  const kind = s === "paid" ? "ok" : s === "partial" ? "warn" : "bad";
  return badge(t(`fees.status.${s}`), kind);
}

export const METHODS = ["cash", "bkash", "nagad", "rocket", "bank", "other"];
