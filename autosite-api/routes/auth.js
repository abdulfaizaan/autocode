import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { requireAuth } from "../middleware/auth.js";

export const authRouter = Router();

// ponytail: in-memory per-IP login limiter for single-node MVP; replace with shared store when scaled horizontally.
const attempts = new Map();
function rateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, reset: now + 60_000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60_000; }
  entry.count += 1;
  attempts.set(key, entry);
  if (entry.count > 20) return res.status(429).json(errorResponse("RATE_LIMITED", "Too many login attempts"));
  next();
}

authRouter.post("/login", rateLimit, (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json(errorResponse("INVALID_CREDENTIALS", ERRORS.INVALID_CREDENTIALS));
  }
  const user = store.verifyLogin(email, password);
  if (!user) {
    return res.status(401).json(errorResponse("INVALID_CREDENTIALS", ERRORS.INVALID_CREDENTIALS));
  }
  const session = store.createSession(user);
  const workspace = store.getWorkspace(user.workspaceId);
  return res.json({ token: session.token, workspace, expiresAt: session.expiresAt });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ userId: req.userId, workspaceId: req.workspaceId });
});

authRouter.post("/logout", (req, res) => {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token) store.deleteSession(token);
  res.json({ ok: true });
});
