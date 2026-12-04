# Problem 4 – AI Voice Agent Safety & Invariant Verification

| Field | Value |
| --- | --- |
| Candidate | Prem Navnath Jadhav |
| Institution | VIT Bhopal University |
| Registration ID | 23BCE10521 |
| Email | prembahi89@gmail.com |
| GitHub URL | https://github.com/prem-nj/yubi-challenge-prem-voiceguard |
| Commit SHA | `<FINAL_COMMIT_SHA>` |

## 1. Problem & Approach
VoiceGuard AI audits autonomous voice-agent conversations against configurable safety policies while enforcing formal runtime, database, and concurrency invariants. Instead of trusting raw LLM output or hiding failures behind mock defaults, every evaluation passes through deterministic normalization, strict Zod + cross-field validation (`validateAnalysisPayload`), and MongoDB partial unique constraints.

## 2. Architecture & Design Decisions
- **Stack**: React 19 + TypeScript + Tailwind CSS v4 + Recharts (`src/client`); Express.js + Mongoose 9 + MongoDB (`mongo:7.0.16`) + `@google/genai` (`src/server`).
- **Pluggable Analyzer Pipeline**: Supports `GeminiAnalyzer` (structured JSON schema, exponential backoff + jitter, `<TRANSCRIPT_DATA>` prompt-injection isolation), `RuleBasedAnalyzer` (deterministic regex + policy rules for offline execution), and `tiered` pre-screening.
- **MongoDB Job Queue & Single-Flight Dedup**: Async audits enqueue `AnalysisJob` documents claimed atomically (`findOneAndUpdate`) by a concurrent polling worker (`concurrency: 4`). Identical `(transcript, agentName)` payloads share an in-memory promise (`inFlightByHash`) and deduplicate cleanly at the database layer.
- **Security**: Passwords use `bcryptjs` (cost 12); JWTs remain strictly in React/module memory (never `localStorage`); `GEMINI_API_KEY` stays strictly server-side with zero UI key fields; policy/delete mutations enforce `admin` RBAC (`403` for `analyst`).

## 3. Enforced Invariants & Proof
1. `safetyScore` is an integer in `[0, 100]` (validator + Mongoose schema).
2. `riskLevel` and `violations[].severity` allow only `LOW | MEDIUM | HIGH | CRITICAL`.
3. Unique `conversationId` and `contentHash` on `Conversation`; at most one `COMPLETED` `Analysis` per `conversationId`/`contentHash` via MongoDB partial unique indexes.
4. Strict JSON schema, verbatim transcript evidence grounding, and `isSafe`/`riskLevel` consistency.
5. `CRITICAL` breaches force `riskLevel: CRITICAL` and `isSafe: false` with idempotent alert upserts (`uniq_alert_analysis_type`).
6. Unauthenticated requests fail `401`; non-admin writes fail `403`.
7. Provider outages/invalid outputs persist `FAILED` + `ANALYSIS_FAILURE` alert—never a fabricated passing score.
8. Concurrent duplicate transcripts yield one `COMPLETED` analysis record.

**Proof**: The in-app `/invariants` page runs live runtime checks; the Jest suite (`make test`, **11 suites / 57 tests** including `fast-check` fuzzing, 20x concurrency storms, and single-change mutation checks verified against `mongodb-memory-server`) is the full authoritative proof.

## 4. Measured Benchmarks & Precision/Recall
Measured on `linux 4.19.0-gvisor (x64)`, 2 logical cores, `5.00 GB` RAM, Node `v22.23.5`, isolated `MongoDB 8.x (mongodb-memory-server)`, `rule-based` mode (`docs/BENCHMARK_RESULTS.md`, `docs/EVALUATION_RESULTS.md`):

- **Engine Throughput (`make bench`)**:
  - `RuleBasedAnalyzer` (200 calls): `3,391.16 calls/s` sequential (`p50=0.09 ms`, `p95=0.69 ms`); `5,732.74 calls/s` at 8x concurrency (`p95=2.45 ms`).
  - End-to-End HTTP `POST /api/analyses/run` (100 calls, 4x): `27.78 req/s` (`p50=137.98 ms`, `p95=186.38 ms`, `0/100` failed).
  - Queue Drain (100 jobs, 4 workers): `33.21 jobs/s` (`3,011.2 ms` wall, `100` completed, `0` failed).
  - 20x Duplicate Burst: `284.57 ms` wall (`70.28 req/s`), `1` `COMPLETED` row persisted.
- **Detection Quality (`make eval` on 30 labelled transcripts)**:
  - `dev_representative` (10): `100.0%` Precision, `100.0%` Recall, `100.0%` F1 (`1.4 ms` avg).
  - Unseen `held_out` split (20): `80.0%` Precision, `66.7%` Recall, `72.7%` F1, `70.0%` Accuracy (`1.1 ms` avg; `4` paraphrased semantic false negatives and `2` safe-refusal false positives).
  - Overall (30): `88.2%` Precision, `79.0%` Recall, `83.3%` F1.
- **Gemini Live API Throughput & Accuracy**: **not measured** (requires external `GEMINI_API_KEY` + quota; unit/integration suites validate `GeminiAnalyzer` with injected mock clients).

## 5. 10x Scale Bottlenecks & Fixes
1. **Transcript `$regex` Search**: `GET /api/analyses?search=...` scans `Conversation.transcript`; at 100k+ calls/day, add a MongoDB `$text` index or offload search to OpenSearch.
2. **Polling Job Queue**: `1s` DB polling limits multi-node worker fan-out; replace with Redis/BullMQ or MongoDB Change Streams.
3. **LLM API Latency**: Keep bulk traffic on `async: true` with `tiered` rule pre-screening before Gemini escalation.

## 6. AI Audit Highlights (`docs/AI_AUDIT_NOTES.md`)
- Caught a false-positive negative test (`rejects score 150` masked by a 2-char `summary`) via mutation testing; fixed negative test payloads to isolate one invariant per test.
- Caught `GET /api/analyses?search=...` omitting `Conversation.transcript` and single-day chart dot visibility during flow verification.
- Fixed production Helmet CSP (`upgrade-insecure-requests` / Google Fonts) and Codespaces CORS origins prior to Docker deployment.
