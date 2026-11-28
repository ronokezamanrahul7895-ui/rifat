// Firebase is initialised ONLY from config.js. Nothing project-specific lives in code.
// To change the Firebase SDK version, replace "10.14.1" in the lines below (and in sw.js).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { CFG, firebaseReady } from "./cfg.js";

// Re-export the SDK so every module imports from one place.
export * from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
export * from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

export const app = initializeApp(CFG.firebase || {});
export const auth = firebaseReady() ? getAuth(app) : null;

// Local cache = instant screens and the app keeps opening when the connection drops.
function makeDb() {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    return getFirestore(app); // older browsers / private mode
  }
}
export const db = firebaseReady() ? makeDb() : null;
