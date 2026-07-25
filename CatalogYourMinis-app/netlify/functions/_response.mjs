export function json(status, value) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function errorResponse(error) {
  const status = Number(error?.status) || 500;
  const message =
    status >= 500 && !error?.message
      ? "The photo service encountered an unexpected problem."
      : error?.message || "The request could not be completed.";
  return json(status, { error: message });
}

export async function requestJson(request) {
  try {
    return await request.json();
  } catch {
    throw Object.assign(new Error("The request body was invalid."), { status: 400 });
  }
}
