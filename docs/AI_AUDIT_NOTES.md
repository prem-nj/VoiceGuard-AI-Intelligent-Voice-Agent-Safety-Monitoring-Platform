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
