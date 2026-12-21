import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";

export function cookieValue(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      const value = rest.join("=");
      try { return decodeURIComponent(value); } catch { return value; }
    }
  }
  return "";
}

export function requireAuth(req, res, next) {
  const token = cookieValue(req, "autosite_session");
  if (!token) return res.status(401).json(errorResponse("UNAUTHORIZED", ERRORS.UNAUTHORIZED));
  const session = store.getSession(token);
  if (!session) return res.status(401).json(errorResponse("INVALID_TOKEN", ERRORS.INVALID_TOKEN));
  req.workspaceId = session.workspaceId;
  req.userId = session.userId;
  req.userEmail = session.email;
  req.userRole = session.role || "owner";
  req.sessionToken = token;
  next();
}
