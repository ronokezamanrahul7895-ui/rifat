import { auth, db, doc, getDoc, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, getAuth } from "./firebase.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { CFG } from "./cfg.js";

export const portalDomain = () => CFG.portal?.emailDomain || "portal.example.com";

// Staff sign in with a real email. Students/guardians sign in with a short username
// (e.g. s260001) which maps to a private pseudo-email on the portal domain.
export const toEmail = (id) => {
  const v = String(id || "").trim();
  return v.includes("@") ? v : `${v.toLowerCase()}@${portalDomain()}`;
};
export const usernameOf = (email) => String(email || "").split("@")[0];

export const login = (id, password) => signInWithEmailAndPassword(auth, toEmail(id), password);
export const logout = () => signOut(auth);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const changePassword = (newPassword) => updatePassword(auth.currentUser, newPassword);

export async function loadProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}

// Creates a login WITHOUT signing the current admin out: uses a throw-away second Firebase app.
// No Cloud Functions needed, so the client can stay on the free Spark plan.
export async function createAuthUser(email, password) {
  const secondary = initializeApp(CFG.firebase, `secondary-${Date.now()}`);
  try {
    const sAuth = getAuth(secondary);
    const cred = await createUserWithEmailAndPassword(sAuth, email, password);
    await signOut(sAuth);
    return cred.user.uid;
  } finally {
    await deleteApp(secondary);
  }
}
