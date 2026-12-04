import { useEffect, useState } from 'react';
import { ShieldCheck, Database, Activity, Cpu } from 'lucide-react';
import { apiClient } from './services/api.ts';

interface HealthResponse {
  status: string;
  service: string;
  version: string;
  uptimeSec: number;
  timestamp: string;
  db: {
    connected: boolean;
    mode: string;
    name: string;
  };
  analyzer: {
    geminiConfigured: boolean;
    defaultMode: string;
    geminiModel: string;
  };
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .get<HealthResponse>('/health')
      .then((res) => setHealth(res.data))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to connect to backend'));
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-2xl w-full rounded-xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">VoiceGuard AI</h1>
            <p className="text-sm text-slate-400">
              AI Voice Agent Safety &amp; Invariant Verification Platform — Phase 1 Foundation
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
            Health check failed: {error}
          </div>
        )}

        {health && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                Server
              </div>
              <div className="text-lg font-medium text-emerald-400 uppercase">{health.status}</div>
              <div className="text-xs text-slate-500">Uptime: {health.uptimeSec}s</div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                <Database className="h-3.5 w-3.5 text-sky-400" />
                Database
              </div>
              <div className="text-lg font-medium text-slate-100">
                {health.db.connected ? 'Connected' : 'Disconnected'}
              </div>
              <div className="text-xs text-slate-500">
                {health.db.mode} ({health.db.name})
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
                <Cpu className="h-3.5 w-3.5 text-amber-400" />
                Analyzer Mode
              </div>
              <div className="text-lg font-medium text-slate-100">{health.analyzer.defaultMode}</div>
              <div className="text-xs text-slate-500">
                {health.analyzer.geminiConfigured ? health.analyzer.geminiModel : 'Offline Rule Engine ready'}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
