import { requireFirebaseUser } from "../../api/_auth.js";
import { cloudinaryConfig, signCloudinary, userPhotoPrefix } from "../../api/_cloudinary.js";
import { errorResponse, json, requestJson } from "./_response.mjs";

export default async function handler(request) {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  try {
    const user = await requireFirebaseUser(request);
    const body = await requestJson(request);
    const publicId = String(body?.publicId || "").trim();
    if (!publicId || !publicId.startsWith(userPhotoPrefix(user.uid))) {
      return json(403, { error: "That photo does not belong to this collection." });
    }

    const config = cloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const parameters = { invalidate: "true", public_id: publicId, timestamp };
    const cloudinaryBody = new URLSearchParams({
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
        body: cloudinaryBody,
      }
    );
    const result = await cloudinaryResponse.json();
    if (!cloudinaryResponse.ok || !["ok", "not found"].includes(result.result)) {
      throw Object.assign(
        new Error(result?.error?.message || "The photo could not be removed."),
        { status: 502 }
      );
    }
    return json(200, { removed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
