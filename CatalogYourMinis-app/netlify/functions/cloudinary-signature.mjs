import { requireFirebaseUser } from "../../api/_auth.js";
import {
  cloudinaryConfig,
  safeEntryId,
  signCloudinary,
  userPhotoPrefix,
} from "../../api/_cloudinary.js";
import { errorResponse, json, requestJson } from "./_response.mjs";

export default async function handler(request) {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  try {
    const user = await requireFirebaseUser(request);
    const body = await requestJson(request);
    const entryId = safeEntryId(body?.entryId);
    if (!entryId) return json(400, { error: "The catalog entry identifier was invalid." });

    const config = cloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `${userPhotoPrefix(user.uid)}${entryId}`;
    const parameters = {
      invalidate: "true",
      overwrite: "true",
      public_id: publicId,
      timestamp,
    };

    return json(200, {
      cloudName: config.cloudName,
      apiKey: config.apiKey,
      timestamp,
      publicId,
      signature: signCloudinary(parameters, config.apiSecret),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
