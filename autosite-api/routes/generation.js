import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { buildGeneratedSite } from "../ai-service-stub.js";
import { validateJobCreate } from "../validation.js";
import { scheduleJobWorker } from "../generationWorker.js";

export const generationRouter = Router();

generationRouter.post("/", (req, res) => {
  const parsed = validateJobCreate(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const job = store.createJob({
    workspaceId: req.workspaceId,
    prompt: parsed.value.prompt,
    pages: parsed.value.pages,
    addOns: parsed.value.addOns,
  });
  // Opt-in server-side background execution unless client passes manualAdvance: true (useful for deterministic step tests).
  if (req.body?.manualAdvance !== true) {
    scheduleJobWorker(job.id, req.workspaceId);
  }
  res.status(201).json(job);
});

generationRouter.get("/:id", (req, res) => {
  const job = store.getJob(req.params.id, req.workspaceId);
  if (!job) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(job);
});

generationRouter.post("/:id/advance", (req, res) => {
  const job = store.getJob(req.params.id, req.workspaceId);
  if (!job) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const next = store.advanceJob(job.id, req.workspaceId, buildGeneratedSite);
  res.json(next || job);
});
