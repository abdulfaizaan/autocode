import { ERRORS, errorResponse } from "../contracts.js";

export function requireAuth(req, res, next) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json(errorResponse("UNAUTHORIZED", ERRORS.UNAUTHORIZED));
  if (token !== "demo-token-workspace-1") {
    return res.status(401).json(errorResponse("INVALID_TOKEN", ERRORS.INVALID_TOKEN));
  }
  req.workspaceId = "ws_1";
  next();
}
