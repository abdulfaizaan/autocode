import { Router } from "express";
import { ERRORS, errorResponse, GENERATION_STEPS } from "../contracts.js";
import { store } from "../store.js";
import { buildGeneratedSite } from "../ai-service-stub.js";

export const generationRouter = Router();

generationRouter.post("/", (req, res) => {
  const { prompt, pages, addOns } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json(errorResponse("VALIDATION", "Prompt is required"));
  }
  if (prompt.trim().length > 2000) {
    return res.status(400).json(errorResponse("VALIDATION", "Prompt is too long"));
  }
  const safePages = Array.isArray(pages) ? pages.filter((p) => typeof p === "string").slice(0, 20) : [];
  const safeAddOns = Array.isArray(addOns) ? addOns.filter((a) => typeof a === "string").slice(0, 20) : [];
  const job = store.createJob({
    workspaceId: req.workspaceId,
    prompt: prompt.trim(),
    pages: safePages,
    addOns: safeAddOns,
  });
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
