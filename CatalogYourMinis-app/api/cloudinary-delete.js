import { requireFirebaseUser, sendError, sendJson } from "./_auth.js";
import { cloudinaryConfig, signCloudinary, userPhotoPrefix } from "./_cloudinary.js";

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }
  try {
    const user = await requireFirebaseUser(request);
    const publicId = String(request.body?.publicId || "").trim();
    if (!publicId || !publicId.startsWith(userPhotoPrefix(user.uid))) {
      sendJson(response, 403, { error: "That photo does not belong to this collection." });
      return;
    }
    const config = cloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const parameters = { invalidate: "true", public_id: publicId, timestamp };
    const body = new URLSearchParams({
      public_id: publicId,
      timestamp: String(timestamp),
      invalidate: "true",
      api_key: config.apiKey,
      signature: signCloudinary(parameters, config.apiSecret),
    });
    const cloudinaryResponse = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/destroy`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }
    );
    const result = await cloudinaryResponse.json();
    if (!cloudinaryResponse.ok || !["ok", "not found"].includes(result.result)) {
      throw Object.assign(
        new Error(result?.error?.message || "The photo could not be removed."),
        { status: 502 }
      );
    }
    sendJson(response, 200, { removed: true });
  } catch (error) {
    sendError(response, error);
  }
}
