import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { requireAuth, cookieValue } from "../middleware/auth.js";
import { config } from "../config.js";
import { createRateLimiter } from "../rateLimit.js";
import { validateLogin, validatePasswordChange, validateRegister } from "../validation.js";

export const authRouter = Router();
const COOKIE = "autosite_session";

function cookieOptions(req) {
  const appConfig = req.app.locals.appConfig || config;
  return { httpOnly: true, secure: appConfig.secureCookies, sameSite: "strict", path: "/" };
}

// ponytail: bounded in-memory limiters for single-node MVP; replace with shared store when scaled horizontally.
export const ipLoginLimiter = createRateLimiter({ windowMs: 60_000, max: 20, maxKeys: 10_000 });
export const failedPairLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 8, maxKeys: 10_000 });
export const registerLimiter = createRateLimiter({ windowMs: 60_000, max: 10, maxKeys: 10_000 });
export const passwordChangeLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, maxKeys: 10_000 });
export const accountDeleteLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 5, maxKeys: 10_000 });
export const exportLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, maxKeys: 10_000 });

export function resetAuthRateLimits() {
  ipLoginLimiter.clear();
  failedPairLimiter.clear();
  registerLimiter.clear();
  passwordChangeLimiter.clear();
  accountDeleteLimiter.clear();
  exportLimiter.clear();
}

authRouter.post(
  "/register",
  registerLimiter.middleware((req) => req.ip || "unknown", "Too many registration attempts"),
  async (req, res, next) => {
    try {
      const appConfig = req.app.locals.appConfig || config;
      const minLen = appConfig.isProduction ? 12 : 8;
      const parsed = validateRegister(req.body, minLen);
      if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
      const result = await store.registerAccount(parsed.value);
      if (result.error === "CONFLICT") {
        return res.status(409).json(errorResponse("CONFLICT", "An account with this email already exists"));
      }
      const session = store.createSession(result.user, appConfig.sessionMaxAgeMs);
      res.cookie(COOKIE, session.token, { ...cookieOptions(req), maxAge: appConfig.sessionMaxAgeMs });
      return res.status(201).json({
        workspace: result.workspace,
        expiresAt: session.expiresAt,
        user: { email: result.user.email, role: result.user.role },
      });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post(
  "/login",
  ipLoginLimiter.middleware((req) => req.ip || "unknown", "Too many login attempts"),
  async (req, res, next) => {
    try {
      const parsed = validateLogin(req.body);
      if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", ERRORS.VALIDATION));
      const { email, password } = parsed.value;
      const pairKey = `${req.ip || "unknown"}:${email}`;
      // Short-circuit BEFORE running expensive scrypt when (ip, email) is already locked out.
      const preCheck = failedPairLimiter.isBlocked(pairKey);
      if (preCheck.blocked) {
        res.setHeader("retry-after", String(preCheck.retryAfterSeconds));
        return res.status(429).json(errorResponse("RATE_LIMITED", "Too many failed login attempts"));
      }
      const user = await store.verifyLoginAsync(email, password);
      if (!user) {
        const check = failedPairLimiter.check(pairKey);
        if (!check.allowed) {
          res.setHeader("retry-after", String(check.retryAfterSeconds));
          return res.status(429).json(errorResponse("RATE_LIMITED", "Too many failed login attempts"));
        }
        return res.status(401).json(errorResponse("INVALID_CREDENTIALS", ERRORS.INVALID_CREDENTIALS));
      }
      failedPairLimiter.resetKey(pairKey);
      const appConfig = req.app.locals.appConfig || config;
      const session = store.createSession(user, appConfig.sessionMaxAgeMs);
      const workspace = store.getWorkspace(user.workspaceId);
      res.cookie(COOKIE, session.token, { ...cookieOptions(req), maxAge: appConfig.sessionMaxAgeMs });
      return res.json({ workspace, expiresAt: session.expiresAt, user: { email: user.email, role: user.role || "owner" } });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.get("/me", requireAuth, (req, res) => {
  const workspace = store.getWorkspace(req.workspaceId);
  res.json({ userId: req.userId, workspaceId: req.workspaceId, email: req.userEmail, role: req.userRole || "owner", workspace });
});

authRouter.post(
  "/change-password",
  requireAuth,
  passwordChangeLimiter.middleware((req) => req.userId, "Too many password change attempts"),
  async (req, res, next) => {
    try {
      const appConfig = req.app.locals.appConfig || config;
      const minLen = appConfig.isProduction ? 12 : 8;
      const parsed = validatePasswordChange(req.body, minLen);
      if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
      const result = await store.changePassword(req.userId, parsed.value.currentPassword, parsed.value.newPassword, req.sessionToken);
      if (result.error === "INVALID_CREDENTIALS") {
        return res.status(401).json(errorResponse("INVALID_CREDENTIALS", "Current password is incorrect"));
      }
      if (result.error) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.get(
  "/export",
  requireAuth,
  exportLimiter.middleware((req) => req.userId, "Too many export requests"),
  (req, res) => {
    const data = store.exportWorkspaceData(req.workspaceId);
    res.setHeader("content-disposition", `attachment; filename="autosite-export-${req.workspaceId}.json"`);
    res.json(data);
  }
);

authRouter.delete(
  "/account",
  requireAuth,
  accountDeleteLimiter.middleware((req) => req.userId, "Too many account deletion attempts"),
  async (req, res, next) => {
    try {
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!password) return res.status(400).json(errorResponse("VALIDATION", "Password confirmation is required"));
      const result = await store.deleteAccount(req.userId, req.workspaceId, password);
      if (result.error === "INVALID_CREDENTIALS") {
        return res.status(401).json(errorResponse("INVALID_CREDENTIALS", "Password is incorrect"));
      }
      if (result.error) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
      res.clearCookie(COOKIE, cookieOptions(req));
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  }
);

authRouter.post("/logout", (req, res) => {
  const token = cookieValue(req, COOKIE);
  if (token) store.deleteSession(token);
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
});
