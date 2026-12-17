# Person B Contract Stubs

This branch does not implement Person B runtime features. It records the ownership boundary so Person A can build against stable seams.

## Owned endpoints

- `POST /ai/rewrite`
- `POST /ai/alt-text`
- `POST /public/forms/:formId/submit`
- `GET/POST /workflows`
- `POST /workflows/:id/test`
- `GET /workflows/:id/runs`
- `POST /webhooks/whatsapp`

## Owned events

- `form.submitted`
- `lead.created`
- `page.saved`
- `site.published`
- `booking.created`
- `order.paid`

## Integration seam

Person A's local `ai-service-stub.js` returns deterministic pages and SEO fields. Person B replaces it with the FastAPI service exposing `generate-site`, `rewrite`, `seo-tags`, `score-lead`, and `chat`.

Every B endpoint and event must carry or resolve `workspaceId`. No B module reads A-owned tables directly; it consumes `page.saved` and `site.published` events instead.
