# Autosite Person A/B Contracts

Frozen from the PRD for the local Person A slice. These shapes are the shared boundary between Person A (platform, sites, SEO, publishing, dashboard) and Person B (events, automation, leads, messaging, AI service).

## Authentication and tenancy

- `POST /auth/login` → `{ token, workspace: { id, name } }`
- Every protected request carries `Authorization: Bearer <token>`.
- Every event carries `workspaceId`.
- Data from another workspace is treated as `404`.

## A-owned endpoints

- `GET /api/dashboard/summary` → `{ websites, leads, whatsapp, chatbot, seoScore, blog, uptime, events: [] }`
- `GET /api/sites` → `[{ id, name, description, status, published, pageCount }]`
- `POST /generation-jobs`
  - Request: `{ prompt, pages, addOns }`
  - Response: `{ id, status, step, totalSteps: 9 }`
- `GET /generation-jobs/:id` → the job shape above, plus `siteId` and `pageId` when done
- `GET /sites/:siteId/pages/:pageId` → page JSON
- `PUT /sites/:siteId/pages/:pageId` → saved page JSON
- `GET /pages/:pageId/versions` → `[{ version, content, createdAt }]`, newest first
- `POST /sites/:siteId/pages/:pageId/restore/:version` → restored page JSON
- `POST /sites/:siteId/publish` → `{ id, published, publishedAt }`
- `GET /published/:siteId` → static HTML
- `GET /sites/:siteId/seo/report` → `{ siteId, score, issues: [{ key, message, pageId }] }`
- `POST /sites/:siteId/seo/fix-all` → the updated report shape

## B-owned seams

These paths remain B-owned and are not implemented in the Person A core-loop branch:

- `POST /ai/rewrite`
- `POST /ai/alt-text`
- `POST /public/forms/:formId/submit`
- Workflow and messaging endpoints from the PRD

A local AI stub generates deterministic site content in this branch. It is replaced by B's `generate-site`, `rewrite`, `seo-tags`, `score-lead`, and `chat` API when the services integrate.

## Events

- `form.submitted`
- `lead.created`
- `page.saved`
- `site.published`
- `booking.created`
- `order.paid`

## Errors

Non-2xx responses use `{ error: { code, message } }`.
