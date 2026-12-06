// All calls go to /api/v1 on this origin. Writes carry the CSRF token the API gave us at sign-in.
let csrfToken = null;
export const setCsrf = (token) => { csrfToken = token; };

export class ApiError extends Error {
  constructor(status, error) {
    super(error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = error?.code ?? "UNKNOWN";
    this.details = error?.details;
  }
}

export async function api(path, { method = "GET", body, headers } = {}) {
  const writes = method !== "GET";
  let res;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(writes && csrfToken ? { "x-csrf-token": csrfToken } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { code: "NETWORK", message: "Could not reach the server. Is the API running?" });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error);
  return json?.data;
}

/** Send a picture file as raw bytes. Returns the stored picture. */
export async function upload(path, file) {
  let res;
  try {
    res = await fetch(`/api/v1${path}`, { method: "POST", credentials: "same-origin", headers: { "content-type": file.type, ...(csrfToken ? { "x-csrf-token": csrfToken } : {}) }, body: file });
  } catch {
    throw new ApiError(0, { code: "NETWORK", message: "Could not reach the server. Is the API running?" });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error);
  return json?.data;
}

/** "45s", "2m 05s", "1h 03m": how long something has been running. */
export function elapsed(fromIso, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

export const usd = (n) => (n == null ? "" : `$${Number(n).toFixed(n < 1 && n > 0 ? 3 : 2)}`);
export const when = (iso) => (iso ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");
export const kb = (bytes) => (bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);
