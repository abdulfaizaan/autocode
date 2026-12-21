import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { createRateLimiter } from "../rateLimit.js";
import { parsePagination, validateLeadCreate, validateLeadPatch } from "../validation.js";

export const leadsRouter = Router();
export const publicLeadsRouter = Router();

const publicFormLimiter = createRateLimiter({ windowMs: 60_000, max: 15, maxKeys: 10_000 });

leadsRouter.get("/", (req, res) => {
  const { limit, offset } = parsePagination(req.query, 100, 500);
  const search = typeof req.query.search === "string" ? req.query.search : "";
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const result = store.listLeads(req.workspaceId, { search, status, limit, offset });
  res.json(result);
});

leadsRouter.post("/", (req, res) => {
  const parsed = validateLeadCreate(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const lead = store.createLead({ workspaceId: req.workspaceId, ...parsed.value });
  res.status(201).json(lead);
});

leadsRouter.patch("/:leadId", (req, res) => {
  const parsed = validateLeadPatch(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const lead = store.updateLead(req.params.leadId, req.workspaceId, parsed.value);
  if (!lead) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(lead);
});

leadsRouter.delete("/:leadId", (req, res) => {
  const ok = store.deleteLead(req.params.leadId, req.workspaceId);
  if (!ok) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ ok: true });
});

// Public contact form endpoint for published sites (supports both JSON and form-urlencoded).
publicLeadsRouter.post(
  "/sites/:siteId/leads",
  publicFormLimiter.middleware((req) => req.ip || "unknown", "Too many submissions"),
  (req, res) => {
    const site = store.getPublishedSite(req.params.siteId);
    if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
    const parsed = validateLeadCreate({ ...(req.body || {}), source: "form" });
    if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
    const lead = store.createLead({
      workspaceId: site.workspaceId,
      siteId: site.id,
      ...parsed.value,
      source: "form",
    });
    const acceptsHtml = (req.get("accept") || "").includes("text/html") && !(req.get("content-type") || "").includes("json");
    if (acceptsHtml) {
      res.setHeader("content-security-policy", "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      return res.status(201).type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Message received</title><link rel="stylesheet" href="/published/${encodeURIComponent(site.id)}/styles.css"></head><body><main class="container"><section class="card"><h1>Thank you!</h1><p>Your message has been received.</p><a class="btn" href="/published/${encodeURIComponent(site.id)}">Back to site</a></section></main></body></html>`);
    }
    res.status(201).json({ ok: true, id: lead.id });
  }
);
