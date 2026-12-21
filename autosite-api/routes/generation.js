import { Router } from "express";
import { ERRORS, errorResponse, GENERATION_STEPS } from "../contracts.js";
import { readStore, writeStore } from "../store.js";
import { buildGeneratedSite } from "../ai-service-stub.js";

export const generationRouter = Router();

generationRouter.post("/", (req, res) => {
  const { prompt, pages, addOns } = req.body || {};
  if (typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json(errorResponse("VALIDATION", "Prompt is required"));
  }
  const store = readStore();
  const job = {
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    workspaceId: req.workspaceId,
    status: "running",
    step: 0,
    totalSteps: GENERATION_STEPS.length,
    prompt,
    pages: Array.isArray(pages) ? pages : [],
    addOns: Array.isArray(addOns) ? addOns : [],
    siteId: null,
    pageId: null,
  };
  store.generationJobs.push(job);
  writeStore(store);
  res.status(201).json(job);
});

generationRouter.get("/:id", (req, res) => {
  const store = readStore();
  const job = store.generationJobs.find((item) => item.id === req.params.id && item.workspaceId === req.workspaceId);
  if (!job) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));

  if (job.status !== "done") {
    job.step += 1;
    if (job.step >= job.totalSteps) {
      const site = buildGeneratedSite(job.prompt, job.pages);
      site.workspaceId = job.workspaceId;
      site.pages.forEach((page) => { page.workspaceId = job.workspaceId; page.siteId = site.id; });
      store.sites.push(site);
      store.pages.push(...site.pages);
      store.events.push({ id: `event_${Date.now()}`, type: "site.generated", workspaceId: job.workspaceId, siteId: site.id });
      job.siteId = site.id;
      job.pageId = site.pages[0]?.id || null;
      job.status = "done";
    }
    writeStore(store);
  }

  res.json(job);
});
