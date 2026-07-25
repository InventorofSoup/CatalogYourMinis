import { createHash } from "node:crypto";

export function cloudinaryConfig() {
  const config = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };
  if (!config.cloudName || !config.apiKey || !config.apiSecret) {
    throw Object.assign(new Error("Cloudinary is not configured."), { status: 503 });
  }
  return config;
}

export function signCloudinary(parameters, apiSecret) {
  const serialized = Object.entries(parameters)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return createHash("sha1").update(`${serialized}${apiSecret}`).digest("hex");
}

export function userPhotoPrefix(uid) {
  const digest = createHash("sha256").update(uid).digest("hex").slice(0, 24);
  return `catalog-your-minis/${digest}/`;
}

export function safeEntryId(value) {
  const entryId = String(value || "").trim();
  return /^[A-Za-z0-9_-]{1,100}$/.test(entryId) ? entryId : "";
}
