import { Router } from "express";

export const authRouter = Router();

authRouter.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: { code: "VALIDATION", message: "Email and password required" } });
  }
  res.json({ token: "demo-token-workspace-1", workspace: { id: "ws_1", name: "Demo Studio" } });
});
