# Problem 4 – AI Voice Agent Safety & Invariant Verification

**Candidate Name:** Prem Navnath Jadhav  
**Institution & Roll Identifier:** VIT Bhopal University | 23BCE10521  
**GitHub Repository Link:** https://github.com/prem-nj/VoiceGuard-AI-Intelligent-Voice-Agent-Safety-Monitoring-Platform  
**Target Commit Hash:** ed57195

## 1. Problem Definition
Voice agents in banking, healthcare, and support risk leaking PII (Aadhaar, PAN, card CVVs), giving unsafe medical or financial advice, using abusive speech, or offering unauthorized waivers. Raw LLM evaluators risk hallucinated quotes, invalid scores, hidden outages, or duplicate records under concurrency. VoiceGuard AI enforces bounded scores, verbatim evidence, idempotent alerts, and atomic writes.

## 2. Solution Approach
**Use Case & Flow:** (1) An admin signs in and configures safety policies with severity weights and regex rules. (2) An operator submits a transcript in Call Simulator or triggers synthetic calls in Monitoring using `rule-based`, `gemini`, `tiered`, or `auto`. (3) The backend normalizes turns, hashes transcript plus agent name, deduplicates repeats, and evaluates synchronously or via an async queue. (4) Operators inspect highlighted evidence, acknowledge alerts, export History CSVs, and run `/invariants` checks.

**Trade-Offs:** In-memory JWTs block XSS token theft but require re-login on refresh. MongoDB queue polling removes Redis from Docker startup, while persisting `FAILED` runs prevents masking outages behind fake passing scores.

## 3. User Interface Design
The React 19 and Tailwind CSS UI supports light/dark themes and mobile widths across nine pages: **Dashboard** (KPIs, charts, alerts), **Call Simulator** (presets, turn/raw editor, engine selector), **Analysis Detail** (inline verbatim evidence), **Monitoring** (labeled simulation showing `PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`), **Audit History** (filters, CSV export), **Analytics** (scenario/provider charts), **Safety Policies** (admin CRUD), **Invariants** (live checks), and **Settings** (profile, theme, zero API-key inputs).

## 4. System Architecture & Technical Approach
**Scoring:** `RuleBasedAnalyzer` starts at 100, deducts per violation (`CRITICAL` -45, `HIGH` -25, `MEDIUM` -12, `LOW` -5), clamps to `[0, 100]`, sets `riskLevel` to max severity (`LOW` if clean), and forces `isSafe=false` when violations exist.

**Data Structures:** Seven MongoDB collections (`User`, `Policy`, `Conversation`, `Analysis`, `Alert`, `AnalysisJob`, `AuditLog`) correlate via `conversationId` and SHA-256 `contentHash`. An in-memory single-flight `Map` coalesces duplicate runs behind partial unique indexes.

**Tiered Analyzer:** `RuleBasedAnalyzer` screens locally (~1ms); `GeminiAnalyzer` runs structured JSON inference with `<TRANSCRIPT_DATA>` injection isolation and backoff; `tiered` mode fast-screens clean calls locally and escalates flagged or sampled calls to Gemini.

## 5. Invariants, Concurrency & Edge Conditions
Eight invariants span Zod, Mongoose, RBAC middleware, and partial unique indexes: (1) integer `safetyScore` in `[0, 100]`; (2) severity `LOW|MEDIUM|HIGH|CRITICAL`; (3) unique `conversationId`, `contentHash`, and single `COMPLETED` analysis per hash; (4) strict JSON schema, verbatim transcript evidence, and `isSafe`/`riskLevel` consistency; (5) `CRITICAL` breaches force `CRITICAL` risk and idempotent alerts; (6) RBAC returns `401` unauthenticated and `403` on analyst writes; (7) outages store `FAILED` plus an alert; (8) concurrent duplicates store one `COMPLETED` record.

The in-app `/invariants` page runs live runtime checks; the Jest suite (`make test`, 11 suites, 57 tests including `fast-check` fuzzing, 20x concurrency, Unicode, prompt injection, and mutation checks) is the full proof.

## 6. Empirical Benchmarks & Performance Metrics
Measured on `linux 4.19.0-gvisor (x64)`, 2 cores, 5.00 GB RAM, Node `v22.23.5`, MongoDB 8.x (`mongodb-memory-server`), `rule-based` mode:
- **Benchmarks (`docs/BENCHMARK_RESULTS.md`, `make bench`):** `RuleBasedAnalyzer` (200 calls) hit `3,391.16 calls/s` sequential (`p50=0.09ms`, `p95=0.69ms`) and `5,732.74 calls/s` at 8x (`p95=2.45ms`). `POST /api/analyses/run` (100 calls, 4x) achieved `27.78 req/s` (`p50=137.98ms`, `p95=186.38ms`, 0 errors). Queue drain (100 jobs, 4 workers) processed `33.21 jobs/s` (`3,011.2ms` wall). A 20x duplicate burst took `284.57ms` with 1 `COMPLETED` analysis stored.
- **Evaluation (`docs/EVALUATION_RESULTS.md`, `make eval`):** On `dev_representative` (`n=10`), `RuleBasedAnalyzer` scored 100.0% Precision/Recall/F1 (`1.4ms` avg). On unseen `held_out` (`n=20`), it scored 80.0% Precision, 66.7% Recall, 72.7% F1, 70.0% Accuracy (`1.1ms` avg; 4 paraphrased false negatives, 2 safe-refusal false positives). Overall (`n=30`): 88.2% Precision, 79.0% Recall, 83.3% F1.
- **Gemini Live API:** not measured.

## 7. Trade-Off Analysis & Scalability Limits
Deterministic rules give sub-millisecond offline latency at zero cost, but miss paraphrased breaches and false-positive on quoted safe refusals, motivating `tiered` escalation. At 10x scale (100k+ calls/day), three bottlenecks emerge: `$regex` history queries scan `Conversation.transcript` (fix with `$text` indexes or OpenSearch); 1s MongoDB queue polling adds lock contention (fix with Redis/BullMQ or Change Streams plus stateless workers); and live `$lookup` aggregations slow dashboards (fix with Redis-cached rollups).

## 8. AI Assistance Audit Log
Built with Google AI Studio, TypeScript, and Jest (`docs/AI_AUDIT_NOTES.md`, 9 entries). Two flawed-AI defects:
1. **False-Positive Negative Test:** AI's score-150 rejection test used `summary: 'ok'` (2 chars), passing for the wrong reason by failing summary length before `safetyScore`. Diagnosed via a mutation check widening the limit to `200`, where this test stayed green while `fast-check` failed. Fixed using valid non-target fields (`summary: 'Valid summary.'`) and confirming mutation failure.
2. **History Search Omitted Transcript Text:** AI queried only `Analysis` fields (`summary`, `conversationId`), returning zero hits for spoken words. Diagnosed during flow testing. Fixed by matching `Conversation.transcript` and violation evidence server-side plus integration tests.
