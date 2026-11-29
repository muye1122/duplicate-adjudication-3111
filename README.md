# Suspected Duplicate Adjudication — Runnable Demo

A runnable adjudication console for suspected duplicate groups in one import staging batch. It implements a manual decision interface, a rehearsal (dry-run) that applies decisions, and a side-by-side comparison page whose differing cells are highlighted.

## Honest scope statement

This repository is a **runnable demonstration built with the requested stack**: Node 22 + Express + an in-memory data layer + React 18 / Vite 6, with Playwright driving Microsoft Edge. It is **not** a production FastAPI / PostgreSQL / Alembic implementation, and it does not merge committed member CRM records. The upstream ticket's `import_dedup_decision` table is represented as an in-memory decision record with the same business fields and semantics; the migration step is therefore represented by the seed/migration-equivalent initializer in `mock-server/duplicates.js`. The workbench framework dependency is represented by local interface stubs; no client account, external service, or overseas SDK is contacted.

All records are **fictional synthetic examples** generated locally. No real personal information, real enterprise information, or client name appears in this deliverable.

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- Microsoft Edge installed (Playwright uses `channel: 'msedge'`; no Chromium is downloaded)

## Run it

```bash
npm install
npm run build
npm start
```

Open `http://127.0.0.1:4188/data/imports/batch-imp-8821/duplicates`.

For development with Vite hot reload, run `npm start` in one terminal and `npm run dev` in another; the Vite dev server proxies `/api` to port 4188.

## Test it

```bash
npm test
```

This runs, in order:

1. `npm run test:unit` — `node --test tests/duplicates.test.js` (7 assertions-based tests)
2. `npm run test:e2e` — `npm run build` then `playwright test` (4 browser/HTTP tests on Microsoft Edge)

The browser test for the highlight criterion writes `test-results/comparison-highlight.png`, a real full-page screenshot of the comparison table.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/imports/{id}/dedup-groups?level=&status=` | List groups with level, similarity, adjudication status, and each member's field values; unadjudicated first. `level` = 1/2/3, `status` = `adjudicated`/`unadjudicated`/`all`. |
| `PUT` | `/api/imports/{id}/dedup-groups/{group_id}/decision` | Save a decision: `{ "decision": "merge"\|"distinct"\|"defer", "master_ref": "...", "field_choices": { ... }, "decided_by": "..." }`. Returns 409 after commit and for read-only level-1 groups. |
| `POST` | `/api/imports/{id}/dry-run` | Rehearsal: apply all saved decisions to staging rows. |
| `GET` | `/api/imports/{id}/dry-run` | Read the most recent rehearsal result. |
| `POST` | `/api/imports/{id}/commit` | Commit the batch; later decision changes return 409. |
| `GET` | `/api/imports/{id}` | Batch metadata. |
| `GET` | `/api/state` | Read-only full state snapshot for verification. |
| `POST` | `/api/test/reset` | Restore the fictional seed data. |
| `GET` | `/api/health` | Health check used by the Playwright web server. |

### Decision semantics at rehearsal

- `merge`: every row in the group receives `target_id = master_ref` and `status = merged`; each field value is taken from `field_choices[field]`.
- `distinct`: every row gets its own new member record and `status = distinct`; the conclusion is written to the external reference table so later imports do not re-prompt. Rehearsal is repeatable.
- `defer`: every row in the group becomes `DEDUP_PENDING` with a null `target_id`.
- Level 1 (same credit code) is auto-determined at import time, shown read-only, and cannot be re-decided.
- After commit, any decision change returns HTTP 409 with code `BATCH_ALREADY_COMMITTED`.

## Decision record fields

`mock-server/duplicates.js` stores each decision with `id`, `org_id`, `site_id`, `created_at`, `created_by`, `updated_at`, `deleted_at`, `batch_id`, `group_id`, `decision`, `master_ref`, `field_choices`, `decided_by`, `decided_at`, and `auto_determined`. Monetary values are integers in cents (`registered_capital_fen`). Configuration is read from environment variables where applicable (`PORT`).

## Acceptance criteria mapping

| # | Criterion | Where verified |
| --- | --- | --- |
| 1 | Merge rehearsal points all rows to the primary record | `tests/duplicates.test.js` AC1; `tests/flow.spec.js` HTTP case |
| 2 | Deferred rows become `DEDUP_PENDING` after rehearsal | `tests/duplicates.test.js` AC2; `tests/flow.spec.js` HTTP and UI cases |
| 3 | Decision change after commit returns 409 | `tests/duplicates.test.js` AC3; `tests/flow.spec.js` HTTP case |
| 4 | Differing comparison cells have a highlight style | `tests/flow.spec.js` browser assertion on computed `background-color` + `test-results/comparison-highlight.png`; style in `src/styles.css` (`.diff-cell`) |

## Integration points

- The workbench shell (upstream S2-WB) is represented by the React demo shell in `src/App.jsx`; routing uses the browser path `/data/imports/:id/duplicates`.
- Identity/actor is supplied through the `decided_by` field as a local stub; no IAM service is contacted.
- The external reference table for distinct conclusions is `external_refs` in the in-memory store.

## Files

- `server.js` — Express entry point, API + built static demo
- `mock-server/duplicates.js` — in-memory store, fictional seed data, decision and rehearsal logic
- `mock-server/index.js` — API routes and error mapping
- `src/App.jsx`, `src/main.jsx`, `src/styles.css` — React comparison page
- `tests/duplicates.test.js`, `tests/flow.spec.js` — executable tests
- `验证记录.md` — actual command results and evidence
