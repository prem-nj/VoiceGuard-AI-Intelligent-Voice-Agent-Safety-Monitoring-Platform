# VoiceGuard AI API Specification

All authenticated endpoints require `Authorization: Bearer <jwt>`.

## Health
- `GET /health` — Server, database, and analyzer configuration status.
- `GET /api/health` — Same health payload under `/api`.

## Authentication (`/api/auth`)
- `GET /api/auth/setup-status` — Returns `{ adminClaimed, adminEmail }`.
- `POST /api/auth/bootstrap-admin` — One-time first-run admin password claim (`{ email?, password }`). Returns `{ token, user }`. Locked once claimed (`409`).
- `POST /api/auth/register` — Registers a new `analyst` account (`{ name, email, password }`). Returns `201` with `{ token, user }`.
- `POST /api/auth/login` — Authenticates email/password and returns `{ token, user }`.
- `GET /api/auth/me` — Authenticated. Returns `{ user }` from database.

## Policies (`/api/policies`)
- `GET /api/policies` — Authenticated. Query: `category`, `severity`, `enabled`, `search`, `page`, `limit`.
- `GET /api/policies/:id` — Authenticated. Lookup by Mongo `_id` or policy `code`.
- `POST /api/policies` — **Admin only**. Creates a policy (`name`, `code`, `category`, `severity`, `description`, `patterns[]`, `guidance`, `enabled`) and logs `POLICY_CREATE`.
- `PATCH /api/policies/:id` — **Admin only**. Updates policy fields and validates regex patterns.
- `PATCH /api/policies/:id/toggle` — **Admin only**. Enables or disables a policy.
- `DELETE /api/policies/:id` — **Admin only**. Deletes a policy and logs `POLICY_DELETE`.

## Conversations (`/api/conversations`)
- `GET /api/conversations` — Authenticated. Query: `search`, `scenario`, `status`, `fromDate`, `toDate`, `page`, `limit`.
- `POST /api/conversations` — Authenticated. Normalizes transcript, computes `contentHash`, deduplicates identical transcripts (`200` with `deduplicated: true` or `201` on create).
- `POST /api/conversations/generate-sample` — Authenticated. Generates a synthetic voice-agent conversation for a chosen `scenario`.
- `GET /api/conversations/:id` — Authenticated. Lookup by `_id` or `conversationId`, returning `{ conversation, latestAnalysis }`.
- `DELETE /api/conversations/:id` — **Admin only**. Deletes conversation and logs `CONVERSATION_DELETE`.

## Analyses & Job Queue (`/api/analyses`)
- `POST /api/analyses/run` — Authenticated. Runs or queues analysis (`{ conversationId?, transcript?, title?, agentName?, scenario?, mode?, async? }`). Returns `201` (or `200` when deduplicated, `202` when `async: true`).
- `POST /api/analyses/batch` — Authenticated. Enqueues up to 100 `conversationIds` in the MongoDB job queue (`202`).
- `GET /api/analyses` — Authenticated. Server-side paginated history filtered by `riskLevel`, `status`, `provider`, `isSafe`, `fromDate`, `toDate`, `search`.
- `GET /api/analyses/queue/stats` — Authenticated. Returns queue counts (`queued`, `processing`, `completed`, `failed`, `concurrency`, `workerRunning`).
- `GET /api/analyses/:id` — Authenticated. Lookup by analysis `_id` or `conversationId`, returning `{ analysis, conversation, alerts }`.

## Alerts (`/api/alerts`)
- `GET /api/alerts` — Authenticated. Paginated alerts filtered by `severity`, `acknowledged`, `type`.
- `PATCH /api/alerts/:id/ack` — Authenticated. Marks an alert acknowledged and records `ALERT_ACKNOWLEDGE` in `AuditLog`.

*(Dashboard Analytics, Monitoring Simulation, and Invariant Runner endpoints will be added in Phases 5–6.)*
