import { createRemoteJWKSet, jwtVerify } from "jose";

const GOOGLE_FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  )
);

function allowedEmails() {
  return String(process.env.ALLOWED_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export async function requireFirebaseUser(request) {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw Object.assign(new Error("Firebase is not configured."), { status: 503 });
  const authorization =
    request.headers?.get?.("authorization") ||
    request.headers?.authorization ||
    "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) throw Object.assign(new Error("Sign in to manage photos."), { status: 401 });

  let payload;
  try {
    ({ payload } = await jwtVerify(token, GOOGLE_FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    }));
  } catch {
    throw Object.assign(new Error("Your login has expired. Sign in again."), { status: 401 });
  }

  const email = String(payload.email || "").trim().toLowerCase();
  const allowlist = allowedEmails();
  if (!payload.sub || !email || !allowlist.length || !allowlist.includes(email)) {
    throw Object.assign(new Error("This email is not approved for this collection."), {
      status: 403,
    });
  }
  return { uid: payload.sub, email };
}

export function sendJson(response, status, value) {
  response.setHeader("Cache-Control", "no-store");
  response.status(status).json(value);
}

export function sendError(response, error) {
  const status = Number(error?.status) || 500;
  const message =
    status >= 500 && !error?.message
      ? "The photo service encountered an unexpected problem."
      : error?.message || "The request could not be completed.";
  sendJson(response, status, { error: message });
}
