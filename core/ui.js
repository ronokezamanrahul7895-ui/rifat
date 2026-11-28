import { t, locale, numLocale } from "./i18n.js";
import { CFG } from "./cfg.js";

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const pad = (n, w = 2) => String(n).padStart(w, "0");

// Dates are stored as local "YYYY-MM-DD" strings (device time, e.g. Asia/Dhaka).
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const monthISO = () => todayISO().slice(0, 7);

export const num = (n) => new Intl.NumberFormat(numLocale()).format(Number(n) || 0);
export const money = (n) => `${CFG.center?.currency ?? "৳"}${num(n)}`;

export const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(String(iso).length <= 10 ? `${iso}T00:00:00` : iso);
  if (isNaN(d)) return esc(iso);
  return d.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
};

export const fmtMonth = (ym) => {
  if (!ym) return "—";
  const [y, m] = String(ym).split("-");
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" });
};

export const fmtTime = (hhmm) => {
  if (!hhmm) return "";
  const d = new Date(`1970-01-01T${hhmm}:00`);
  return isNaN(d) ? hhmm : d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
};

export const badge = (text, kind = "muted") => `<span class="badge ${kind}">${esc(text)}</span>`;
export const empty = (text) => `<div class="empty">${esc(text)}</div>`;
// Shimmer skeleton instead of a spinner: feels faster and more "app-like".
export const spinner = () => `<div class="skel-wrap"><div class="skel skel-title"></div><div class="skel skel-card"></div><div class="skel skel-card"></div><div class="skel skel-line"></div></div>`;

export function debounce(fn, ms = 200) {
  let id;
  return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); };
}

export function toast(msg, type = "info") {
  const host = document.getElementById("toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.classList.add("hide"), 3200);
  setTimeout(() => el.remove(), 3700);
}

export function setBusy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = label || t("common.saving");
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

export function errMsg(e) {
  const c = String(e?.code || "");
  if (c.includes("permission-denied")) return t("err.permission");
  if (c.includes("unavailable") || c.includes("network")) return t("err.network");
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return t("err.login");
  if (c.includes("email-already-in-use")) return t("err.emailInUse");
  if (c.includes("weak-password")) return t("err.weakPassword");
  if (c.includes("invalid-email")) return t("err.invalidEmail");
  if (c.includes("too-many-requests")) return t("err.tooMany");
  return e?.message || t("err.generic");
}

export function openModal({ title, body = "", wide = false, onClose } = {}) {
  const root = document.createElement("div");
  root.className = "modal-backdrop";
  root.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">
    <span class="sheet-handle"></span>
    <div class="modal-head"><h3>${esc(title)}</h3>
      <button type="button" class="icon-btn" data-close aria-label="${esc(t("common.close"))}">✕</button></div>
    <div class="modal-body">${body}</div></div>`;
  document.body.appendChild(root);
  let closed = false;
  const onKey = (e) => { if (e.key === "Escape") close(); };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    root.remove();
    if (onClose) onClose();
  }
  document.addEventListener("keydown", onKey);
  $("[data-close]", root).addEventListener("click", close);
  root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
  return { root, body: $(".modal-body", root), close };
}

export function confirmBox(message, { okText, danger = false } = {}) {
  return new Promise((resolve) => {
    const m = openModal({
      title: t("common.confirm"),
      body: `<p class="confirm-text">${esc(message)}</p>
        <div class="form-actions">
          <button type="button" class="btn" data-no>${esc(t("common.cancel"))}</button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-yes>${esc(okText || t("common.confirm"))}</button>
        </div>`,
      onClose: () => resolve(false)
    });
    $("[data-no]", m.root).onclick = () => m.close();
    $("[data-yes]", m.root).onclick = () => { resolve(true); m.close(); };
  });
}

export function exportCSV(filename, rows) {
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function errorCard(e) {
  return `<div class="card error-card"><b>${esc(t("err.generic"))}</b><p>${esc(errMsg(e))}</p></div>`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch { /* ignore */ }
    ta.remove();
  }
  toast(t("common.copied"), "success");
}
