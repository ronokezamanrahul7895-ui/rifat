// Install-to-home-screen support (Android/desktop Chrome prompt, iOS hint).
let deferred = null;
const listeners = new Set();
const ping = () => listeners.forEach((f) => { try { f(); } catch { /* ignore */ } });

window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; ping(); });
window.addEventListener("appinstalled", () => { deferred = null; ping(); });

export const isStandalone = () =>
  (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
export const canInstall = () => !isStandalone() && (!!deferred || isIOS());
export const onInstallChange = (f) => listeners.add(f);

export async function promptInstall() {
  if (deferred) {
    deferred.prompt();
    try { await deferred.userChoice; } catch { /* dismissed */ }
    deferred = null;
    ping();
    return "prompted";
  }
  return isIOS() ? "ios" : "none";
}
