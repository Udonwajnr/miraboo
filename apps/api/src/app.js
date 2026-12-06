import express from "express";
import helmet from "helmet";
import { createAdapter, createLedger, ratesFromEnv } from "@mirabo/ai";
import { HttpError, errorHandler } from "./errors.js";
import { createLogger } from "./logger.js";
import { requestId, accessLog, originPolicy, createAuth, limiter } from "./middleware/security.js";
import { authRoutes } from "./routes/auth.js";
import { bookRoutes } from "./routes/books.js";
import { jobRoutes } from "./routes/jobs.js";
import { assetRoutes } from "./routes/assets.js";
import { exportRoutes } from "./routes/exports.js";
import { presentUser, presentCategory } from "./presenters.js";

const DEFAULT_LIMITS = {
  global: { windowMs: 60_000, limit: 300 },
  login: { windowMs: 15 * 60_000, limit: 10 },
};

/**
 * Builds the Express app from injected parts, so tests can pass in-memory repositories
 * and a fake queue, and production passes MongoDB and Redis.
 *
 *   repos    repository bundle from @mirabo/db
 *   queue    { enqueue({queue, jobKey, payload, delayMs}), ping() }
 *   storage  { healthCheck() }
 *   ai       provider adapter (mock in demo mode, Gemini in live mode)
 */
export function createApp({ env, repos, queue, storage, ai = createAdapter(env), logger = createLogger({ silent: true }), limits = {} }) {
  const ledger = createLedger({ repos, rates: ratesFromEnv(env) });
  const rate = { global: { ...DEFAULT_LIMITS.global, ...limits.global }, login: { ...DEFAULT_LIMITS.login, ...limits.login } };
  const auth = createAuth({ repos });
  const app = express();
  app.disable("x-powered-by");

  app.use(requestId);
  app.use(helmet());
  app.use(accessLog(logger));
  app.use(originPolicy(env));

  // Liveness and readiness sit outside /api/v1 and need no sign-in.
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/ready", async (_req, res) => {
    const settle = (p) => p.catch((err) => ({ ok: false, detail: err.message }));
    const [db, queueCheck, store] = await Promise.all([settle(repos.ping()), settle(queue.ping()), settle(storage.healthCheck())]);
    const checks = { database: db, queue: queueCheck, storage: store };
    const ready = Object.values(checks).every((c) => c.ok);
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", checks });
  });

  app.use(limiter({ ...rate.global, message: "Too many requests. Slow down." }));
  app.use(express.json({ limit: "1mb" }));

  const api = express.Router();
  api.use("/auth", authRoutes({ env, repos, auth, limits: rate }));

  // Everything below needs a signed-in session, and every write needs a CSRF token.
  api.use(auth.authenticate, auth.csrf);
  api.get("/me", (req, res) =>
    res.json({ data: { user: presentUser(req.auth.user), workspaceId: req.auth.workspaceId, csrfToken: req.auth.session.csrfToken }, meta: { requestId: req.id } }),
  );
  api.get("/categories", async (req, res) => {
    const list = (await repos.categories.list()).sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
    res.json({ data: list.map(presentCategory), meta: { requestId: req.id } });
  });
  api.use("/books", bookRoutes({ env, repos, queue, auth, ai, ledger, storage }));
  api.use("/jobs", jobRoutes({ repos, queue, auth }));
  api.use("/assets", assetRoutes({ repos, storage }));
  api.use("/exports", exportRoutes({ repos, storage }));
  app.use("/api/v1", api);

  app.use((_req, _res, next) => next(new HttpError(404, "NOT_FOUND", "No such route.")));
  app.use(errorHandler(logger));
  return app;
}
