import { Router } from "express";
import { loginSchema } from "@mirabo/contracts";
import { hashPassword, verifyPassword } from "@mirabo/db";
import { HttpError } from "../errors.js";
import { COOKIE_NAME, sessionCookieOptions, validate, limiter } from "../middleware/security.js";
import { presentUser } from "../presenters.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// A throwaway hash, so a wrong email takes as long to reject as a wrong password.
let dummyHash;

export function authRoutes({ env, repos, auth, limits }) {
  const router = Router();

  router.post(
    "/login",
    limiter({ windowMs: limits.login.windowMs, limit: limits.login.limit, message: "Too many sign-in attempts. Try again later." }),
    validate(loginSchema),
    async (req, res) => {
      const { email, password } = req.body;
      const user = await repos.users.findByEmail(email);
      dummyHash ??= await hashPassword("not-a-real-password");
      const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash);
      const workspace = ok && user ? await repos.workspaces.findFirstForUser(user.id) : null;
      if (!ok || !user || !workspace) throw new HttpError(401, "UNAUTHENTICATED", "Email or password is incorrect.");

      const session = await repos.sessions.create({ userId: user.id, workspaceId: workspace.id, ttlMs: SESSION_TTL_MS });
      res.cookie(COOKIE_NAME, session.sid, sessionCookieOptions(env, session.expiresAt));
      res.json({ data: { user: presentUser(user), csrfToken: session.csrfToken }, meta: { requestId: req.id } });
    },
  );

  // Lets the Studio recover its session after a page reload. The CSRF token is only readable by the allowed origin.
  router.get("/me", auth.authenticate, async (req, res) => {
    res.json({ data: { user: presentUser(req.auth.user), csrfToken: req.auth.session.csrfToken }, meta: { requestId: req.id } });
  });

  router.post("/logout", auth.authenticate, auth.csrf, async (req, res) => {
    await repos.sessions.destroy(req.auth.sid);
    res.clearCookie(COOKIE_NAME, { path: "/" });
    res.json({ data: { signedOut: true }, meta: { requestId: req.id } });
  });

  return router;
}
