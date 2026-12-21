import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";

export function requireAuth(req, res, next) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json(errorResponse("UNAUTHORIZED", ERRORS.UNAUTHORIZED));
  const session = store.getSession(token);
  if (!session) return res.status(401).json(errorResponse("INVALID_TOKEN", ERRORS.INVALID_TOKEN));
  req.workspaceId = session.workspaceId;
  req.userId = session.userId;
  next();
}
