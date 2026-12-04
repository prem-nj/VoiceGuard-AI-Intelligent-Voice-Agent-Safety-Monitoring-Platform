# VoiceGuard AI Architecture

## 1. High-Level System Architecture

```text
+-------------------------------------------------------------------+
| React 19 SPA (src/client)                                         |
|  - In-Memory JWT Auth (React Context + Axios interceptors)        |
|  - Pages: Dashboard, Simulator, Monitoring (Sim), History,        |
|           Analytics, Policies (Admin RBAC), Invariants, Settings  |
+---------------------------------+---------------------------------+
                                  | REST / JSON (Bearer JWT)
                                  v
+-------------------------------------------------------------------+
| Express.js API (src/server/app.ts)                                |
|  - Helmet CSP, CORS allowlist, Rate Limiting, Request ID logging  |
|  - Zod request validation + RBAC middleware (requireAuth / Role)  |
+----+----------------------------+----------------------------+----+
     |                            |                            |
     v                            v                            v
+----+-------------+   +----------+-----------+   +------------+----+
| analysisPipeline |   | AnalysisJob Worker   |   | Invariants Probe|
|  - inFlightByHash|   |  - Poll interval 1s  |   |  - Live runtime |
|  - Dedup lookup  |   |  - Concurrency: 4    |   |    checks (clean|
|  - Alert upsert  |   |  - Atomic claim lock |   |    probe docs)  |
+----+-------------+   +----------+-----------+   +-----------------+
     |                            |
     +------------+---------------+
                  |
                  v
     +------------+--------------------------+
     | Pluggable AnalyzerProvider            |
     |  - GeminiAnalyzer (@google/genai)     |
     |  - RuleBasedAnalyzer (offline/tiered) |
     |  -> Strict validateAnalysisPayload()  |
     +------------+--------------------------+
                  |
                  v
     +------------+--------------------------+
     | MongoDB 7 (Mongoose 9)                |
     |  - Users, Policies, Conversations     |
     |  - Analyses (partial unique indexes)  |
     |  - Alerts (compound unique index)     |
     |  - AnalysisJobs, AuditLogs            |
     +---------------------------------------+
```

## 2. Data Model & Deduplication Lifecycle

1. **Transcript Normalization & Hashing**: Incoming multi-turn messages or raw text are normalized (`normalizeTranscript`) and SHA-256 hashed with `agentName` (`computeContentHash`). `Conversation` enforces unique `conversationId` and `contentHash`.
2. **Single-Flight + Partial Unique Indexes (Invariant 8)**:
   - Concurrent in-process evaluations on the same `contentHash` share a single promise in `inFlightByHash`.
   - Across processes/workers, `Analysis` enforces two MongoDB partial unique indexes (`partialFilterExpression: { status: 'COMPLETED' }`) on `conversationId` and `contentHash`. Only `COMPLETED` analyses are unique, allowing clean `FAILED` audit history and retries without blocking future completion.
3. **Ordered Write & Idempotent Alerts (Invariant 5)**:
   - Pipeline reserves a `PROCESSING` `Analysis` document, runs the selected provider, upserts alerts (`CRITICAL_VIOLATION`, `HIGH_RISK`) via `{ $setOnInsert }` with unique index `uniq_alert_analysis_type`, and then transitions `Analysis` and `Conversation` to `COMPLETED`.
   - On provider outage or validation failure (`GeminiProviderError`, `AnalysisValidationError`), `Analysis` and `Conversation` record `FAILED` with an `ANALYSIS_FAILURE` alert and never fabricate passing safety scores (Invariant 7).

## 3. Background Queue (`src/server/queue/analysisQueue.ts`)

- Async requests (`POST /api/analyses/run` with `async: true`, `POST /api/analyses/batch`, `POST /api/monitoring/simulate-tick`) enqueue `AnalysisJob` records (`status: 'QUEUED'`).
- Worker loop claims jobs atomically with `findOneAndUpdate({ status: 'QUEUED' }, { $set: { status: 'PROCESSING', lockedAt, workerId } })` and recovers stale locks older than 2 minutes.

## 4. Security Architecture

- **JWT in Memory Only**: Frontend holds access tokens strictly in React/module memory (zero `localStorage`/`sessionStorage` token persistence) to neutralize XSS token exfiltration.
- **Server-Side AI Keys**: `GEMINI_API_KEY` never leaves the backend environment and has zero UI input surface.
- **Prompt Injection Defense**: `GeminiAnalyzer` wraps transcripts inside `<TRANSCRIPT_DATA>` delimiters with explicit untrusted-data system instructions, and `validateAnalysisPayload` verifies all outputs against transcript-grounded evidence and cross-field invariants.
- **RBAC**: Policy mutations and conversation deletion require `role === 'admin'`; analysts receive `403 FORBIDDEN` on write routes.

## 5. 10x Scale Bottlenecks & Remediation

| Bottleneck at 10x Scale (100k+ calls/day) | Current Implementation | Remediation Plan |
| --- | --- | --- |
| **Transcript Full-Text Search** | `listAnalyses` / `listConversations` execute case-insensitive `$regex` scans across `Conversation.transcript` and `violations.evidence`. | Add MongoDB `$text` / Atlas Search index on `transcript` & `summary`, or sync finalized audits to OpenSearch/Elasticsearch. |
| **Polling Job Queue** | Single-process `setInterval` polling `AnalysisJob` every `1000 ms`. | Move queue dispatch to Redis/BullMQ or MongoDB Change Streams with horizontally scaled stateless worker pods. |
| **External LLM Tail Latency** | Synchronous Gemini calls block request threads up to `15s` + retries. | Default bulk ingestion to `async: true` queue processing paired with `tiered` screening (`RuleBasedAnalyzer` fast-path + Gemini escalation). |
| **Analytics Aggregations** | Real-time `$lookup` + `$unwind` aggregations across all `Analysis` documents on every `/api/analytics/overview` load. | Maintain pre-aggregated daily rollups (`$merge` or incremental counters) cached in Redis with short TTL. |
