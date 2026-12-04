# VoiceGuard AI

**VoiceGuard AI** is an AI Voice Agent Safety & Invariant Verification Platform that audits autonomous voice-agent conversations against configurable compliance policies, enforces formal runtime and database invariants, and alerts operators on high-risk or failed evaluations.

> **Verification Note**: The in-app `/invariants` page runs live runtime checks; the Jest suite (`make test`, 11 suites / 57 tests plus mutation checks) is the full authoritative proof.

## Architecture Summary

- **Frontend (`src/client`)**: React 19, TypeScript, Vite 8, Tailwind CSS v4, shadcn-style UI primitives, React Router DOM v7, Axios (in-memory JWT session), Recharts v3, Lucide React.
- **Backend (`src/server`)**: Node.js 22, Express.js REST API, MongoDB + Mongoose 9, JWT + bcryptjs authentication, Zod schema validation, and a MongoDB-backed `AnalysisJob` polling queue (`concurrency: 4`).
- **Analyzers (`src/server/services/analyzers`)**:
  - `GeminiAnalyzer`: Server-side `@google/genai` structured JSON output with retry/exponential backoff + jitter and strict cross-field/grounded-evidence validation.
  - `RuleBasedAnalyzer`: Deterministic offline engine driven by active `Policy` regex rules + built-in safety heuristics.
  - `tiered`: Fast `RuleBasedAnalyzer` pre-screen with configurable escalation to Gemini on flagged or sampled calls.

## Quick Start

### 1. Docker Compose (Single-Command Production Run)
```bash
docker compose up --build
```
Serves the built app on `http://localhost:3000` backed by pinned `mongo:7.0.16` with auto-seeded default policies, sample conversations, and demo accounts.

#### Demo Credentials (`docker-compose.yml` defaults only)
> **Security Notice**: These credentials are for **local evaluation only**. Override `SEED_ADMIN_PASSWORD`, `SEED_ANALYST_PASSWORD`, and `JWT_SECRET` in `.env` or environment variables for any shared deployment.

| Role | Email | Demo Password |
| --- | --- | --- |
| `admin` | `admin@voiceguard.local` | `VoiceGuardAdmin!2026` |
| `analyst` | `analyst@voiceguard.local` | `VoiceGuardAnalyst!2026` |

### 2. Local Development
```bash
cp .env.example .env   # never commit .env
npm install
npm run dev
```
Set `MONGODB_URI` in `.env` (keep `USE_IN_MEMORY_DB=false` when using external MongoDB, or `USE_IN_MEMORY_DB=true` for zero-setup local runs without `mongod`).

## Make Targets & Scripts

| Command | Purpose |
| --- | --- |
| `make run` | Build and run production container + `mongo:7.0.16` via Docker Compose |
| `make dev` | Start development server (Express + Vite middleware) on port 3000 |
| `make lint` | TypeScript static typecheck (`tsc --noEmit`) |
| `make build` | Build production frontend (`dist/`) and server bundle (`dist-server/index.mjs`) |
| `make test` | Run all 11 Jest unit, integration, and invariant suites (`57` tests) |
| `make bench` | Run workload generator benchmarks and write `docs/BENCHMARK_RESULTS.md` |
| `make eval` | Evaluate detection Precision/Recall/F1 against `data/evaluation_dataset.json` and write `docs/EVALUATION_RESULTS.md` |
| `make seed` | Run idempotent database seed (`DEFAULT_POLICIES`, sample calls, admin setup) |
| `npm run demo:analyze` | Submit all 6 scenario presets against a running server and display output + alert tables |

## Documentation

- [`SUBMISSION.md`](./SUBMISSION.md) — Challenge submission summary (architecture, invariants, measured benchmarks, 10x scaling plan)
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — System design, data lifecycle, queue concurrency, and scaling bottlenecks
- [`docs/API.md`](./docs/API.md) — Complete REST API specification
- [`docs/BENCHMARK_RESULTS.md`](./docs/BENCHMARK_RESULTS.md) — Measured load benchmark report (`make bench`)
- [`docs/EVALUATION_RESULTS.md`](./docs/EVALUATION_RESULTS.md) — Measured Precision/Recall/F1 evaluation (`make eval`)
- [`docs/AI_AUDIT_NOTES.md`](./docs/AI_AUDIT_NOTES.md) — Chronological log of real bugs caught and resolved
- [`data/README.md`](./data/README.md) — Representative and unseen held-out evaluation splits
