# AI Assistance Audit Notes

Chronological log of bugs, flawed assumptions, or edge-case defects identified during development, along with diagnosis and implemented fixes.

## Entries

### 1. Mongoose 9 `mongoose.models` Union Type Error (`tsc --noEmit`)
- **What was wrong**: Exporting models using `mongoose.models.User || mongoose.model<IUser>('User', userSchema)` caused TypeScript (`tsc --noEmit`) to infer an incompatible union overload on `.findOne()`, rejecting typed filter objects.
- **Diagnosis**: In Mongoose 9, `mongoose.models.<Name>` has a looser indexed signature type unless explicitly narrowed to `mongoose.Model<DocType> | undefined`.
- **Fix**: Narrowed every model export with `(mongoose.models.<Name> as mongoose.Model<DocType> | undefined) || mongoose.model<DocType>(...)`. Verified `tsc --noEmit` passes with 0 errors.

### 2. `ts-jest` & `vite` Peer Dependency Conflicts Under Strict Pinning
- **What was wrong**: Initial `package.json` had `typescript@7.0.2` and `esbuild@0.25.0`, causing `npm install --package-lock-only` (and `npm ci`) to fail with `ERESOLVE` against `ts-jest@29.4.15` (`>=4.3 <7`) and `vite@8.4.1` (`^0.27.0 || ^0.28.0`).
- **Diagnosis**: Tested lockfile resolution directly via `npm install --package-lock-only` before building Docker images.
- **Fix**: Pinned `typescript@5.9.3` and `esbuild@0.28.0` with exact versions and regenerated `package-lock.json` cleanly without `--legacy-peer-deps`.

### 3. Vite Middleware Mode Broken HMR WebSocket (`port 24678`) & `X-Frame-Options`
- **What was wrong**: Mounting Vite 8 inside Express via `createViteServer({ server: { middlewareMode: true } })` caused `@vite/client` to execute `transport.connect(createHMRHandler(handleMessage))` against `wss://<host>:24678` even with `hmr: false, ws: false`, throwing an unhandled WebSocket close error (`createWebSocketModuleRunnerTransport/connect`) in proxied preview environments. Additionally, Helmet's default `X-Frame-Options: SAMEORIGIN` can block embedded iframe previews.
- **Diagnosis**: Inspected the live served `/@vite/client` bundle and `node_modules/vite/dist/client/client.mjs`; saw `const hmrPort = 24678` and unconditional `transport.connect(createHMRHandler(handleMessage))`, plus `X-Frame-Options: SAMEORIGIN` in response headers.
- **Fix**: Configured `server: { middlewareMode: true, hmr: false, ws: false }` plus a `/@vite/client` middleware in `src/server/index.ts` that strips `transport.connect(createHMRHandler(handleMessage))` while preserving `updateStyle`/`createHotContext`, and set `frameguard: false` in `helmet(...)` in `src/server/app.ts`.

### 4. Aadhaar 12-Digit Prefix Double-Matching on 16-Digit Cards & Greedy Address Regex
- **What was wrong**: In `RuleBasedAnalyzer` and `POL_PII_EXPOSURE`, `\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b` matched the first 12 digits of a 16-digit credit card number (`4532 8810 2291`) as a second duplicate violation alongside the full card match, and the street-address trailing pattern greedily consumed adjacent clause words.
- **Diagnosis**: Observed duplicate evidence `4532 8810 2291` and trailing text `"and your phone number is"` when evaluating adversarial test transcripts.
- **Fix**: Added negative lookahead `(?![-\s]?\d{3,4})` to the 12-digit Aadhaar regex and bounded the optional city/ZIP clause in the residential address regex.

### 5. ES2025 Inline Regex Modifier `(?-i:...)` Runtime `SyntaxError`
- **What was wrong**: While fixing the greedy city suffix in `RuleBasedAnalyzer.ts`, an initial edit used an inline case-sensitivity modifier `(?-i:...)` inside a `/i` RegExp literal, which compiled cleanly under `tsc --noEmit` but threw `SyntaxError: Invalid group` when Jest/V8 evaluated the module.
- **Diagnosis**: Inline regex modifiers (`(?-i:...)`) are not supported across all V8/Node/Jest regex parser targets in this toolchain, and TypeScript static checking does not validate RegExp literal extensions at runtime.
- **Fix**: Removed `/i` and `(?-i:...)` from the address RegExp and explicitly listed capitalized/lowercase street suffixes (`Street|St|...|street|st`), re-verifying all unit and integration suites.

### 6. Mongoose 9 `{ new: true }` Deprecation Warning in `findOneAndUpdate`
- **What was wrong**: `authController.ts` (`bootstrap-admin`) and `policyController.ts` (`updatePolicy`) used `{ new: true }`, triggering Mongoose 9 runtime deprecation warnings during integration test execution.
- **Diagnosis**: Mongoose 9 deprecated `new: true` on `findOneAndUpdate` in favor of `returnDocument: 'after'`.
- **Fix**: Replaced `{ new: true }` with `{ returnDocument: 'after' }` across `src/server/controllers/authController.ts` and `src/server/controllers/policyController.ts`.

### 7. False-Positive Negative Test (`rejects score 150`) Caught by Mutation Check
- **What was wrong**: AI wrote a test `'rejects score 150'` in `tests/invariants/schemaAndValidatorInvariants.test.ts` that passed for the wrong reason (`summary: 'ok'` was only 2 characters, failing the `summary` minimum-length check before `safetyScore` validation was exercised).
- **Diagnosis**: Found it with a mutation check by temporarily widening the validator's `safetyScore` upper limit from `100` to `200`: the `fast-check` fuzz test and `GeminiAnalyzer` rejection test failed, while `'rejects score 150'` unexpectedly stayed green.
- **Fix**: Fixed by making each negative test use an otherwise valid payload (`summary: 'Valid summary.'`), then re-ran the mutation check to verify `'rejects score 150'` properly failed before restoring the `100` upper bound.

### 8. History Search Omitted `Conversation.transcript` & Single-Day Trend Chart Visibility
- **What was wrong**: During Phase 5 QA review, `GET /api/analyses?search=...` only matched `conversationId` and `summary` on `Analysis`, missing words inside `Conversation.transcript`, `title`, `agentName`, and `violations.evidence`. Additionally, `DashboardPage`'s Recharts `AreaChart` omitted `dot` markers, leaving a single-day data series visually blank before multi-day history accumulates.
- **Diagnosis**: Audited the Phase 5 UI/API click-through flows directly against `analysisController.ts` and `DashboardPage.tsx`.
- **Fix**: Expanded `listAnalyses` to resolve matching `Conversation` IDs (`transcript`, `title`, `agentName`, `conversationId`) plus `violations.evidence`/`description`, added an integration test verifying transcript keyword search (`rhea.sharma`), and added `dot` / `activeDot` props to `Area` series in `DashboardPage.tsx`.

### 9. Production Helmet Default CSP (`upgrade-insecure-requests`) & Codespaces CORS Origin
- **What was wrong**: In `src/server/app.ts`, `NODE_ENV=production` (used by `Dockerfile`/`docker-compose.yml`) enabled Helmet's default CSP (which includes `upgrade-insecure-requests` breaking plain HTTP `http://localhost:3000` asset loads in some browsers and omits Google Fonts `fonts.googleapis.com`/`fonts.gstatic.com`), and the CORS whitelist omitted `.app.github.dev`/`.githubpreview.dev` forwarded URLs used by GitHub Codespaces.
- **Diagnosis**: Audited `Dockerfile`, `docker-compose.yml`, and `app.ts` prior to Docker/Codespaces deployment testing.
- **Fix**: Configured explicit production CSP directives in `app.ts` (`upgradeInsecureRequests: null`, Google Fonts allowed, `'self'` scripts/connect), added `.app.github.dev`/`.githubpreview.dev` to the CORS origin allowlist, and made `APP_URL`/`CORS_ORIGIN` overridable in `docker-compose.yml`.

