import { requireFirebaseUser, sendError, sendJson } from "./_auth.js";
import {
  cloudinaryConfig,
  safeEntryId,
  signCloudinary,
  userPhotoPrefix,
} from "./_cloudinary.js";

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }
  try {
    const user = await requireFirebaseUser(request);
    const entryId = safeEntryId(request.body?.entryId);
    if (!entryId) {
      sendJson(response, 400, { error: "The catalog entry identifier was invalid." });
      return;
    }
    const config = cloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = `${userPhotoPrefix(user.uid)}${entryId}`;
    const parameters = {
      invalidate: "true",
      overwrite: "true",
      public_id: publicId,
      timestamp,
    };
    sendJson(response, 200, {
      cloudName: config.cloudName,
      apiKey: config.apiKey,
      timestamp,
      publicId,
      signature: signCloudinary(parameters, config.apiSecret),
    });
  } catch (error) {
    sendError(response, error);
  }
}
