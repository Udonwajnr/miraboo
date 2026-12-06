import { randomUUID } from "node:crypto";
import rateLimit from "express-rate-limit";
import { safeEqual } from "@mirabo/db";
import { HttpError } from "../errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ROLE_RANK = { VIEWER: 1, EDITOR: 2, OWNER: 3 };
export const COOKIE_NAME = "mirabo_sid";

/** Every request gets an id, echoed in the response header and in error bodies. */
export function requestId(req, res, next) {
  const incoming = req.get("x-request-id");
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
}

export function accessLog(logger) {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      logger.info("request", { requestId: req.id, method: req.method, path: req.path, status: res.statusCode, ms: Number((process.hrtime.bigint() - started) / 1_000_000n) });
    });
    next();
  };
}

/**
 * Only the Studio may call the API from a browser. A mutating request from any other
 * origin is refused. Requests with no Origin header (curl, scripts) are allowed, because
 * they still need a valid session cookie and CSRF token.
 */
export function originPolicy(env) {
  const allowed = new Set([new URL(env.STUDIO_ORIGIN).origin, `http://localhost:${env.PORT}`, `http://127.0.0.1:${env.PORT}`]);
  return (req, res, next) => {
    const origin = req.get("origin");
    if (origin && allowed.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "content-type, x-csrf-token, idempotency-key, x-request-id");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") return res.status(204).end();
    if (origin && !allowed.has(origin) && !SAFE_METHODS.has(req.method)) {
      return next(new HttpError(403, "ORIGIN_NOT_ALLOWED", "This origin is not allowed to call the API."));
    }
    next();
  };
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

export function sessionCookieOptions(env, expiresAt) {
  return { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/", expires: expiresAt };
}

export function createAuth({ repos }) {
  /** Loads the session and user, or answers 401. */
  async function authenticate(req, _res, next) {
    const sid = readCookie(req, COOKIE_NAME);
    const session = sid ? await repos.sessions.find(sid) : null;
    const user = session ? await repos.users.findById(session.userId) : null;
    if (!session || !user) throw new HttpError(401, "UNAUTHENTICATED", "Please sign in.");
    req.auth = { sid, session, user, workspaceId: session.workspaceId };
    next();
  }

  /** Writes need a CSRF token that matches the session. Reads do not. */
  function csrf(req, _res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    const token = req.get("x-csrf-token");
    if (!token || !safeEqual(token, req.auth.session.csrfToken)) {
      throw new HttpError(403, "CSRF_FAILED", "Missing or invalid CSRF token.");
    }
    next();
  }

  const requireRole = (minimum) => (req, _res, next) => {
    if ((ROLE_RANK[req.auth.user.role] ?? 0) < ROLE_RANK[minimum]) throw new HttpError(403, "FORBIDDEN", "You do not have permission to do that.");
    next();
  };

  return { authenticate, csrf, requireRole, readCookie: (req) => readCookie(req, COOKIE_NAME) };
}

export function limiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message, requestId: req.id } });
    },
  });
}

/** Validate req.body (or another source) with a Zod schema and replace it with the parsed value. */
export const validate = (schema, source = "body") => (req, _res, next) => {
  req[source] = schema.parse(req[source] ?? {});
  next();
};
