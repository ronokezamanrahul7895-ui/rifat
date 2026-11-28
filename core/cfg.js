// Reads the one-and-only per-client configuration (../config.js).
export const CFG = window.APP_CONFIG || {};

const placeholder = (v) => !v || /^(YOUR_|PASTE_|xxx)/i.test(String(v));

export const firebaseReady = () => {
  const f = CFG.firebase || {};
  return !placeholder(f.apiKey) && !placeholder(f.projectId) && !placeholder(f.appId);
};

export const cloudinaryReady = () => {
  const c = CFG.cloudinary || {};
  return !placeholder(c.cloudName) && !placeholder(c.uploadPreset);
};

export const feature = (name) => !CFG.features || CFG.features[name] !== false;
export const center = () => CFG.center || {};
