# TASKS.md — execution state

The live board is Plane: workspace `ironhawks-tech`, project **Internship**. This file is the index Claude and the team read at session start; Plane is where state changes. Every ticket references `docs/api/api-contracts-v1.md` and plan §11 in `docs/planning/2026-09-15-initial-repository-plan.md`.

Cycle **Slice 1 — vertical slice**: 2026-10-06 → 2026-11-14 (one-week re-baseline to 2026-11-21 proposed, not applied). Demo on the golden project in week 6.

Team: Vinay = all backend. Priya = frontend. Claude = architecture, contract owner, reviews, repository memory.

PR rules: branch from `develop`, PR into `develop` (never `main`), CI green, review findings addressed, tests for every feature (CLAUDE.md §39). Stacked branches must be rebased with `git rebase --onto origin/develop <old-base>` after the base PR is squash-merged.

## Ready (state Todo)
| Code | Plane | Title | Owner | Target |
|---|---|---|---|---|
| (none) | | | | |

## Backlog — slice 1
| Code | Plane | Title | Owner | Week |
|---|---|---|---|---|
| B-07 | INTERNSHIP-26 | Golden project fixture | Vinay | Week 2 |
| B-08 | INTERNSHIP-27 | PDF extraction and document metadata | Vinay | Week 3 |
| B-09 | INTERNSHIP-28 | Page-aware chunking | Vinay | Week 3 |
| B-10 | INTERNSHIP-29 | Embeddings and pgvector storage | Vinay | Week 3 |
| B-11 | INTERNSHIP-30 | Ingestion task ingest_pdf | Vinay | Week 3 |
| B-12 | INTERNSHIP-31 | LLM gateway, providers, routing and cost | Vinay | Week 4 |
| B-13 | INTERNSHIP-32 | Prompt management and Introduction prompt v1 | Vinay | Week 4 |
| B-14 | INTERNSHIP-33 | Built-in template and deterministic planner | Vinay | Week 4 |
| B-15 | INTERNSHIP-34 | Project-scoped retrieval service | Vinay | Week 4 |
| B-16 | INTERNSHIP-35 | Introduction generation worker with citation gate | Vinay | Week 5 |
| B-17 | INTERNSHIP-36 | Section review endpoints (edit, approve, regenerate) | Vinay | Week 5 |
| B-18 | INTERNSHIP-37 | DOCX export compiler | Vinay | Week 6 |
| B-19 | INTERNSHIP-38 | Usage and cost telemetry | Vinay | Week 6 |
| F-07 | INTERNSHIP-52 | Report plan | Priya | Week 3 |
| F-08 | INTERNSHIP-53 | Chapter editor | Priya | Week 4 |
| F-09 | INTERNSHIP-54 | Export | Priya | Week 5 |
| F-10 | INTERNSHIP-55 | Integration and end-to-end test | Priya | Week 5 |

## Backlog — slice 2+ (no dates)
| Code | Plane | Title | Owner |
|---|---|---|---|
| B-20 | INTERNSHIP-39 | [Slice 2+] College format parsing → ReportTemplateSpec | Vinay |
| B-21 | INTERNSHIP-40 | [Slice 2+] Paper links: resolve DOI / arXiv / URL | Vinay |
| B-22 | INTERNSHIP-41 | [Slice 2+] Source code static analysis | Vinay |
| B-23 | INTERNSHIP-42 | [Slice 2+] Screenshot analysis and figures | Vinay |
| B-24 | INTERNSHIP-43 | [Slice 2+] Final review pipeline | Vinay |
| B-25 | INTERNSHIP-44 | [Slice 2+] PDF export via LibreOffice headless | Vinay |
| B-26 | INTERNSHIP-45 | [Slice 2+] Plan editing | Vinay |
| F-11 | INTERNSHIP-56 | [Slice 2+] Rich text editor with Markdown round-trip | Priya |
| F-12 | INTERNSHIP-57 | [Slice 2+] Final review screen | Priya |
| F-13 | INTERNSHIP-58 | [Slice 2+] Plan editing | Priya |
| F-14 | INTERNSHIP-59 | [Slice 2+] Figures: screenshots as numbered figures | Priya |

## In Progress
- F-07 Report plan (Priya) — next; also attach the logo in F-05 via `PATCH logo_asset_id` now that B-05 is merged.

## In Review
- B-06 Sources API (Vinay) — PR #24, changes requested 2026-11-30: `SOURCE_TOO_LARGE` code, populate `Project.source_counts` / `template_name`, auth on `GET /templates/library`, regenerate OpenAPI + types. F-06 is merged against mocks and waits for it.

## Blocked
- Embedding provider and vector dimension (founder decision D-4) — blocks B-10 beyond FakeProvider.
- Schedule re-baseline (+1 week) — founder decision, not applied on Plane.

## Done
| Code | PR | Merged |
|---|---|---|
| Foundation scaffold (B-01 / F-01 base) | #1 | 2026-10-12 |
| F-04 Projects list and New project | #3 | 2026-10-21 |
| B-02 Authentication with cookie sessions | #4 | 2026-10-22 |
| Contract: auth rows | #5 | 2026-10-21 |
| F-01 Frontend foundation and mocks (+ fixes #13) | #6, #13 | 2026-10-30, 2026-11-02 |
| B-03 Projects and report details | #7 | 2026-10-30 |
| F-02 App shell and project navigation (+ fixes #14) | #8, #14 | 2026-10-30, 2026-11-02 |
| GTM decision doc | #9 | 2026-10-30 |
| F-03 Sign in and register | #10 | 2026-10-30 |
| B-04 Jobs framework (+ `GET /projects/{id}/jobs`) | #11 | 2026-11-02 |
| Contract: idempotency, jobs list, semester int, organisations | #12 | 2026-10-30 |
| F-05 Setup — report details | #15 | 2026-11-06 |
| Housekeeping: contract `logo_asset_id`, CI BOM guard | #16 | 2026-11-02 |
| B-03a Organisations and membership-based ownership | #17 | 2026-11-06 |
| B-05 Object storage adapter, project assets, `PATCH logo_asset_id` | #19 | 2026-11-26 |
| F-06 Sources and evidence (mock-backed; real ingestion needs B-06) | #20 | 2026-11-26 |
| Staging deployment: Vercel + Railway + S3, ADR-009, runbook (smoke test passed end to end) | #23 | 2026-11-27 |
| Onboarding INTERNSHIP-1, 2, 3 | — | — |

## Follow-ups (small, no ticket)
- Backend: `app/db/models.py` should import `OperationReceipt` from `jobs.models`, not `jobs.idempotency` (LOW, from PR #11).
- Backend (from PR #17): the membership predicate is written three times (`deps`, `jobs.get_job`, `projects.list_projects`); extract one `user_organization_ids(user_id)` subquery. `conftest.py` re-implements personal-organisation creation; extract `create_personal_organization(db, user)`.
- Frontend (from PR #15): B-05 is merged — send `logo_asset_id` in the Setup save PATCH and preview the existing logo via `GET /assets/{aid}/url`.
- Frontend: add a Playwright/MSW smoke for register → login → create project against the real backend (part of F-10).
- Backend (from PR #19): `get_asset_url` is the fourth copy of the membership predicate and uses a lazy import to dodge a cycle; fold into the `user_organization_ids()` extraction above. `create_asset` commits the PENDING row before presigning (orphan on presign failure). No cleanup of PENDING assets or replaced logos yet.
- Backend (from PR #19): the `use_alter` FK on `projects.logo_asset_id` makes `drop_all` fail once on a local `*_test` database created before #19 — drop and recreate `acamedia_test`. Add this to `docs/runbooks/local-setup.md` when it is next touched.
- Contract (2026-11-26): `GET /projects/{id}/jobs` returns a bare `Job[]` in B-04 and F-06; the contract row was corrected to match rather than changing two merged implementations.
- Frontend (from PR #24 review): mock `POST /projects/:id/template/select` returns `FORMAT_ALREADY_SELECTED` / `VALIDATION_ERROR`; the contract now names `TEMPLATE_ALREADY_SELECTED` (409) and `TEMPLATE_NOT_FOUND` (422). Align the mock when F-07 touches `resource-handlers.ts`.
- Backend (for B-11, from PR #24 review): a retried `complete` returns the latest `ingest_pdf` job even when FAILED (no re-ingest path); deleting a source with a QUEUED/RUNNING job must be a clean no-op in the task.
- Frontend (from PR #20): `SourcesPage.tsx` is 770 lines; split the source card and the upload panel when F-07 touches it. Consider deleting the `UPLOAD_PENDING` source when a PUT is cancelled or fails.

- **Founder, dashboard-only (from the 2026-11-27 deployment):** (1) AWS IAM → deactivate the account **root** access
  keys used for provisioning; the app runs on `acamedia-staging-app`. (2) Railway `api` and `worker` → Settings →
  Deploy → enable "Wait for CI". (3) Railway workspace → usage alert at $25. (4) Optional: Railway `api` healthcheck
  path `/api/v1/health`. (5) Delete `~/.aws/acamedia-staging-app-key.json` and `~/.aws/fitiq-aws-creds-imported.txt`
  once confirmed working.
- Team: staging URLs are in `docs/runbooks/deploy-staging.md`; use `@acamedia-smoke.io`-style addresses for test
  accounts (reserved TLDs such as `.test` are rejected by the email validator). Priya: verify F-03/F-05/F-06 on
  staging, not only on mocks.

_Regenerated 2026-11-30 after the B-06 review (PR #24, changes requested); previous regeneration 2026-11-27 after #19, #20, #23. Previous tickets 4–18 archived in `docs/reviews/plane-backup-2026-10-06.json`._
