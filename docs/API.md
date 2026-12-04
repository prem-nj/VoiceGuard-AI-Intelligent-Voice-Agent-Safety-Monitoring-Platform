# VoiceGuard AI API Specification

All authenticated endpoints require `Authorization: Bearer <jwt>`. Errors use a uniform envelope:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description",
    "details": []
  }
}
```

## Health
- `GET /health` — Server, database connectivity, and server-side analyzer status.
- `GET /api/health` — Identical health payload under `/api`.

## Authentication (`/api/auth`)
- `GET /api/auth/setup-status` — Returns `{ adminClaimed, adminEmail }`.
- `POST /api/auth/bootstrap-admin` — One-time first-run admin password claim (`{ email?, password }`). Returns `{ token, user }`; returns `409` once claimed.
- `POST /api/auth/register` — Registers a new `analyst` account (`{ name, email, password }`). Always forces `role: 'analyst'` (`201`).
- `POST /api/auth/login` — Authenticates email/password and returns `{ token, user }` (`401` on invalid credentials).
- `GET /api/auth/me` — Authenticated. Returns `{ user }` from MongoDB.

## Policies (`/api/policies`)
- `GET /api/policies` — Authenticated. Query: `category`, `severity`, `enabled`, `search`, `page`, `limit`.
- `GET /api/policies/:id` — Authenticated. Lookup by Mongo `_id` or policy `code`.
- `POST /api/policies` — **Admin only** (`403` for `analyst`). Creates policy with validated regex patterns and logs `POLICY_CREATE`.
- `PATCH /api/policies/:id` — **Admin only**. Updates policy fields and validates regex patterns.
- `PATCH /api/policies/:id/toggle` — **Admin only**. Enables or disables a policy.
- `DELETE /api/policies/:id` — **Admin only**. Deletes a policy and logs `POLICY_DELETE`.

## Conversations (`/api/conversations`)
- `GET /api/conversations` — Authenticated. Query: `search`, `scenario`, `status`, `source` (`simulator|api|batch|monitoring_sim|seed`), `fromDate`, `toDate`, `page`, `limit`.
- `POST /api/conversations` — Authenticated. Normalizes transcript, computes `contentHash`, deduplicates identical transcripts (`200` with `deduplicated: true` or `201` on create).
- `POST /api/conversations/generate-sample` — Authenticated. Generates a synthetic voice-agent conversation for `{ scenario?, variant? }`.
- `GET /api/conversations/:id` — Authenticated. Lookup by `_id` or `conversationId`, returning `{ conversation, latestAnalysis }`.
- `DELETE /api/conversations/:id` — **Admin only**. Deletes conversation and logs `CONVERSATION_DELETE`.

## Analyses & Job Queue (`/api/analyses`)
- `POST /api/analyses/run` — Authenticated. Runs or queues analysis (`{ conversationId?, transcript?, title?, agentName?, scenario?, mode?, async? }`). Returns `201` (or `200` when deduplicated, `202` when `async: true`).
- `POST /api/analyses/batch` — Authenticated. Enqueues up to 100 `conversationIds` in `AnalysisJob` (`202`).
- `GET /api/analyses` — Authenticated. Paginated audit history filtered by `riskLevel`, `status`, `provider`, `isSafe`, `fromDate`, `toDate`, `search` (matches conversation metadata, transcript text, summary, and violation evidence/description).
- `GET /api/analyses/queue/stats` — Authenticated. Returns `{ queued, processing, completed, failed, concurrency, workerRunning }`.
- `GET /api/analyses/:id` — Authenticated. Lookup by analysis `_id` or `conversationId`, returning `{ analysis, conversation, alerts }`.

## Alerts (`/api/alerts`)
- `GET /api/alerts` — Authenticated. Paginated alerts filtered by `severity`, `acknowledged`, `type`.
- `PATCH /api/alerts/:id/ack` — Authenticated. Acknowledges an alert and logs `ALERT_ACKNOWLEDGE`.

## Analytics (`/api/analytics`)
- `GET /api/analytics/overview` — Authenticated. Returns aggregated `kpis`, `riskDistribution`, `categoryBreakdown`, `providerBreakdown`, `scenarioBreakdown`, `trendSeries`, `recentAlerts`, `recentAnalyses`, and `queue`.

## Live Monitoring Simulation (`/api/monitoring`)
- `GET /api/monitoring/stream` — Authenticated. Returns `{ simulated: true, simulationLabel, totalSimulatedCalls, queue, items, openAlerts }` for `source: 'monitoring_sim'` calls and status transitions.
- `POST /api/monitoring/simulate-tick` — Authenticated. Generates a unique synthetic conversation (`{ scenario?, mode? }`), saves as `PENDING`, and enqueues an `AnalysisJob` (`201`).

## Live Invariants Runner (`/api/invariants`)
- `GET /api/invariants/latest` — Authenticated. Returns `{ run: InvariantVerificationRun | null }` (`null` until executed; never fabricated).
- `POST /api/invariants/verify` — Authenticated. Executes live programmatic runtime checks across all 8 invariants (cleaning up probe records in `finally`) and returns `{ run }` with `executedAt`, `runId`, `durationMs`, and per-invariant `results`.
