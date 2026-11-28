// Image upload — uses ONLY cloudName + unsigned uploadPreset from config.js.
import { CFG, cloudinaryReady } from "./cfg.js";

async function resizeImage(file, max = 800, quality = 0.82) {
  try {
    if (!file.type.startsWith("image/")) return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
    return blob || file;
  } catch {
    return file; // old browsers: upload original
  }
}

export async function uploadImage(file) {
  if (!cloudinaryReady()) throw new Error("Cloudinary is not configured in config.js");
  const { cloudName, uploadPreset, folder } = CFG.cloudinary;
  const body = new FormData();
  body.append("file", await resizeImage(file));
  body.append("upload_preset", uploadPreset);
  if (folder) body.append("folder", folder);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: "POST", body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || "Image upload failed");
  return data.secure_url;
}

// Small cropped thumbnail via Cloudinary URL transformation.
export const thumb = (url, size = 96) =>
  url && url.includes("/upload/") ? url.replace("/upload/", `/upload/c_fill,g_auto,w_${size},h_${size},f_auto,q_auto/`) : url || "";
