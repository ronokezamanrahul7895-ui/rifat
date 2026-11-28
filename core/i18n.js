import { CFG } from "./cfg.js";
import { STRINGS } from "./strings.js";

const KEY = "cc_lang";
let lang = "bn";
try { lang = localStorage.getItem(KEY) || CFG.defaultLanguage || "bn"; } catch { lang = CFG.defaultLanguage || "bn"; }
if (!STRINGS[lang]) lang = "bn";
document.documentElement.lang = lang;

export const getLang = () => lang;

// Dates / month names follow the language, but digits are ALWAYS English (0-9): "-u-nu-latn".
export const locale = () => (lang === "bn" ? "bn-BD-u-nu-latn" : "en-GB");
// Number grouping: Bangladeshi/Indian style (1,00,000) in both languages, always Latin digits.
export const numLocale = () => (lang === "bn" ? "bn-BD-u-nu-latn" : "en-IN");

export function setLang(l) {
  if (!STRINGS[l]) return;
  lang = l;
  document.documentElement.lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
  document.title = centerName();
}

export function t(key, vars) {
  let s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

// Picks the right language from a {bn, en} object in config.js (or returns a plain string as-is).
export const L = (v) => (v && typeof v === "object" ? v[lang] || v.en || v.bn || "" : v ?? "");

export function centerName() {
  const n = CFG.center?.name;
  if (!n) return "Coaching Center";
  if (typeof n === "string") return n;
  return n[lang] || n.en || n.bn || "Coaching Center";
}
