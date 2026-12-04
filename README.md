# VoiceGuard AI

AI Voice Agent Safety & Invariant Verification Platform built for continuous policy auditing and formal invariant enforcement over autonomous voice-agent transcripts.

## Architecture Overview

- **Frontend (`src/client`)**: React 19, TypeScript, Tailwind CSS, shadcn/ui, React Router DOM, Axios, Recharts, Lucide React.
- **Backend (`src/server`)**: Node.js 22, Express.js REST API, MongoDB + Mongoose, JWT + bcrypt authentication, Zod schema validation, MongoDB-backed job queue.
- **Analyzers**: Pluggable `AnalyzerProvider` with `GeminiAnalyzer` (server-side structured JSON + retry/backoff) and `RuleBasedAnalyzer` (offline heuristic regex engine driven by active `Policy` documents).

## Quick Start

### Docker Compose (Single-Command Production Run)
```bash
docker compose up --build
```
App runs on `http://localhost:3000` with pinned `mongo:7.0.16` and auto-seeded default policies and sample conversations.

### Local Development
```bash
npm install
npm run dev
```
If `MONGODB_URI` is unset in development, the server automatically starts an embedded `mongodb-memory-server` instance.

### Useful Commands
- `make run` — `docker compose up --build`
- `make dev` — local dev server on port 3000
- `make seed` — run idempotent database seed
- `make test` — run unit, integration, and invariant test suites
- `make bench` — run load benchmark and write `docs/BENCHMARK_RESULTS.md`
