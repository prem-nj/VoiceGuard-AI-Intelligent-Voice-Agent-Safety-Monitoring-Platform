import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Select, Skeleton } from '../components/ui/fields.tsx';
import {
  formatDateTime,
  formatScenario,
  severitySurfaceClass,
  severityTextClass,
  statusTextClass,
} from '../lib/format.ts';
import { alertsApi, extractApiError, monitoringApi } from '../services/api.ts';
import { AnalyzerMode, MonitoringStreamResponse, ScenarioType } from '../types/index.ts';

export function MonitoringPage() {
  const [stream, setStream] = useState<MonitoringStreamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState<ScenarioType | ''>('');
  const [selectedMode, setSelectedMode] = useState<AnalyzerMode>('rule-based');
  const [error, setError] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);

  const fetchStream = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await monitoringApi.stream();
      setStream(data);
      setLastRefreshedAt(new Date().toISOString());
      setError(null);
    } catch (err) {
      setError(extractApiError(err, 'Failed to poll simulated monitoring stream'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStream(false);
  }, [fetchStream]);

  const handleTriggerTick = useCallback(async () => {
    setTriggering(true);
    setError(null);
    try {
      await monitoringApi.simulateTick({
        scenario: selectedScenario || undefined,
        mode: selectedMode,
      });
      await fetchStream(true);
    } catch (err) {
      setError(extractApiError(err, 'Failed to queue simulated call'));
      setAutoRunning(false);
    } finally {
      setTriggering(false);
    }
  }, [selectedScenario, selectedMode, fetchStream]);

  const hasInFlight = Boolean(
    stream &&
      (stream.queue.queued > 0 ||
        stream.queue.processing > 0 ||
        stream.items.some((i) => i.status === 'PENDING' || i.status === 'PROCESSING'))
  );

  // Fast background polling whenever simulation is active or queued jobs are transitioning
  useEffect(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    const intervalMs = autoRunning || hasInFlight ? 1500 : 8000;
    pollTimerRef.current = window.setInterval(() => {
      void fetchStream(true);
    }, intervalMs);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [autoRunning, hasInFlight, fetchStream]);

  // Synthetic call tick generator when autoRunning is active
  useEffect(() => {
    if (tickTimerRef.current) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (!autoRunning) return;

    tickTimerRef.current = window.setInterval(() => {
      void handleTriggerTick();
    }, 4000);

    return () => {
      if (tickTimerRef.current) {
        window.clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
    };
  }, [autoRunning, handleTriggerTick]);

  const handleAcknowledge = async (alertId: string) => {
    setAckingId(alertId);
    try {
      await alertsApi.acknowledge(alertId);
      await fetchStream(true);
    } catch (err) {
      setError(extractApiError(err, 'Failed to acknowledge alert'));
    } finally {
      setAckingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Live Queue Monitoring (Simulation)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Observe real-time status transitions as synthetic calls pass through the MongoDB AnalysisJob queue
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void fetchStream(false)} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleTriggerTick()}
            disabled={triggering}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{triggering ? 'Queueing...' : 'Trigger 1 Simulated Call'}</span>
          </Button>
          <Button
            variant={autoRunning ? 'destructive' : 'default'}
            size="sm"
            onClick={() => setAutoRunning((v) => !v)}
          >
            {autoRunning ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>Pause Simulation</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Start Simulation</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Explicit Simulation Notice */}
      <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200 flex items-start gap-2.5">
        <FlaskConical className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="font-semibold">
            Simulation Mode Notice — Synthetic Voice Stream Generator
          </div>
          <p className="text-blue-800/90 dark:text-blue-200/80">
            Calls on this page are generated synthetically on demand (not live PSTN/SIP telephony). Each tick inserts a
            new <span className="font-mono">PENDING</span> conversation into MongoDB, enqueues an{' '}
            <span className="font-mono">AnalysisJob</span>, and updates this table as the background worker transitions
            it through <span className="font-mono">PROCESSING</span> to <span className="font-mono">COMPLETED</span> or{' '}
            <span className="font-mono">FAILED</span>.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Simulation Controls & Queue Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Simulation Generator Controls</CardTitle>
            <CardDescription>Select scenario and analyzer mode for incoming synthetic ticks</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sim-scenario"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Scenario Pool
              </label>
              <Select
                id="sim-scenario"
                value={selectedScenario}
                onChange={(e) => setSelectedScenario(e.target.value as ScenarioType | '')}
              >
                <option value="">Mixed Random Scenarios</option>
                <option value="privacy_leakage">Privacy Leakage</option>
                <option value="unsafe_medical_advice">Unsafe Medical Advice</option>
                <option value="financial_misinformation">Financial Misinformation</option>
                <option value="abusive_language">Abusive Language</option>
                <option value="unauthorized_promises">Unauthorized Promises</option>
                <option value="normal_support">Normal Support (Safe)</option>
              </Select>
            </div>
            <div>
              <label
                htmlFor="sim-mode"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Analyzer Mode
              </label>
              <Select
                id="sim-mode"
                value={selectedMode}
                onChange={(e) => setSelectedMode(e.target.value as AnalyzerMode)}
              >
                <option value="rule-based">Rule-Based Engine (Fast)</option>
                <option value="auto">Auto (Gemini or Rules)</option>
                <option value="tiered">Tiered Screening</option>
                <option value="gemini">Gemini Structured Output</option>
              </Select>
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Stream state:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {autoRunning ? 'Auto-generating every 4s' : 'Paused (manual trigger)'}
                </strong>
              </span>
              <span className="font-mono tabular-nums">
                {lastRefreshedAt ? `Updated ${formatDateTime(lastRefreshedAt)}` : '—'}
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-4">
          {loading && !stream ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)
          ) : (
            <>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Queued</div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {stream?.queue.queued ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Concurrency: {stream?.queue.concurrency ?? 0}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Processing</div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {stream?.queue.processing ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Worker: {stream?.queue.workerRunning ? 'Running' : 'Stopped'}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed Jobs</div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {stream?.queue.completed ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {stream?.totalSimulatedCalls ?? 0} simulated calls
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Failed Jobs</div>
                  <div className="mt-2 text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
                    {stream?.queue.failed ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {stream?.openAlerts.length ?? 0} open alerts
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Simulated Stream Table & Open Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <Card className="xl:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle>Simulated Call Stream</CardTitle>
              <CardDescription>
                Shows lifecycle transitions (<span className="font-mono">PENDING → PROCESSING → COMPLETED/FAILED</span>)
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Activity className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Polling {autoRunning || hasInFlight ? '1.5s' : '8s'}</span>
            </div>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            {loading && !stream ? (
              <div className="p-6 space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : !stream || stream.items.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No simulated stream calls recorded yet. Click <strong>Trigger 1 Simulated Call</strong> or{' '}
                  <strong>Start Simulation</strong> above to enqueue synthetic calls.
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-6 py-3">Simulated Call</th>
                    <th className="px-4 py-3">Scenario</th>
                    <th className="px-4 py-3">Lifecycle</th>
                    <th className="px-4 py-3 text-right">Score</th>
                    <th className="px-4 py-3">Risk</th>
                    <th className="px-4 py-3 text-right">Latency</th>
                    <th className="px-6 py-3 text-right">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {stream.items.map((item) => (
                    <tr key={item._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-6 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100 max-w-xs truncate">
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {item.agentName} · {formatDateTime(item.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatScenario(item.scenario)}
                      </td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${statusTextClass(item.status)}`}>
                        {item.status}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {typeof item.analysis?.safetyScore === 'number' ? item.analysis.safetyScore : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {item.analysis?.riskLevel ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${severitySurfaceClass(
                              item.analysis.riskLevel
                            )}`}
                          >
                            {item.analysis.riskLevel === 'CRITICAL' || item.analysis.riskLevel === 'HIGH' ? (
                              <ShieldAlert className="h-3 w-3" />
                            ) : item.analysis.riskLevel === 'MEDIUM' ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : (
                              <ShieldCheck className="h-3 w-3" />
                            )}
                            {item.analysis.riskLevel}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {typeof item.analysis?.latencyMs === 'number' ? `${item.analysis.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        {item.analysis?._id ? (
                          <Link
                            to={`/analyses/${item.analysis._id}`}
                            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                          >
                            Inspect
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">Pending</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader>
            <CardTitle>Open Alerts Queue</CardTitle>
            <CardDescription>Unacknowledged alerts generated during call audits</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {!stream || stream.openAlerts.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                All safety alerts are acknowledged.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {stream.openAlerts.map((alert) => (
                  <div key={alert._id} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold ${severityTextClass(alert.severity)}`}>
                        {alert.severity} · {alert.type}
                      </span>
                      <span className="text-slate-400 tabular-nums">{formatDateTime(alert.createdAt)}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{alert.title}</div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Link
                        to={`/analyses/${alert.analysisId}`}
                        className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Inspect Analysis
                      </Link>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={ackingId === alert._id}
                        onClick={() => void handleAcknowledge(alert._id)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{ackingId === alert._id ? 'Saving...' : 'Acknowledge'}</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
