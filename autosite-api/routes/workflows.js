import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { validateWorkflowCreate, validateWorkflowPatch } from "../validation.js";

export const workflowsRouter = Router();

workflowsRouter.get("/", (req, res) => {
  res.json(store.listWorkflows(req.workspaceId));
});

workflowsRouter.post("/", (req, res) => {
  const parsed = validateWorkflowCreate(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const wf = store.createWorkflow({ workspaceId: req.workspaceId, ...parsed.value });
  res.status(201).json(wf);
});

workflowsRouter.patch("/:workflowId", (req, res) => {
  const parsed = validateWorkflowPatch(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const wf = store.updateWorkflow(req.params.workflowId, req.workspaceId, parsed.value);
  if (!wf) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(wf);
});

workflowsRouter.post("/:workflowId/run", (req, res) => {
  const wf = store.runWorkflow(req.params.workflowId, req.workspaceId);
  if (!wf) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(wf);
});

workflowsRouter.delete("/:workflowId", (req, res) => {
  const ok = store.deleteWorkflow(req.params.workflowId, req.workspaceId);
  if (!ok) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ ok: true });
});
