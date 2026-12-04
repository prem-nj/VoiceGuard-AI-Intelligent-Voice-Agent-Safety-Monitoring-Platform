import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Play, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Skeleton } from '../components/ui/fields.tsx';
import { formatDateTime } from '../lib/format.ts';
import { extractApiError, invariantsApi } from '../services/api.ts';
import { InvariantVerificationRun } from '../types/index.ts';

type FilterTab = 'all' | 'PASS' | 'FAIL';

export function InvariantsPage() {
  const [run, setRun] = useState<InvariantVerificationRun | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [running, setRunning] = useState(false);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [error, setError] = useState<string | null>(null);

  const fetchLatest = useCallback(async () => {
    setLoadingInitial(true);
    try {
      const res = await invariantsApi.latest();
      setRun(res.run);
      setError(null);
    } catch (err) {
      setError(extractApiError(err, 'Failed to fetch latest invariant verification run'));
    } finally {
      setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void fetchLatest();
  }, [fetchLatest]);

  const handleRunVerification = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await invariantsApi.verify();
      setRun(res.run);
      setFilterTab('all');
    } catch (err) {
      setError(extractApiError(err, 'Failed to execute live invariant verification'));
    } finally {
      setRunning(false);
    }
  };

  const filteredResults = run
    ? run.results.filter((r) => (filterTab === 'all' ? true : r.status === filterTab))
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Live System Invariants Runner
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Execute live runtime checks across all 8 safety, schema, index, RBAC, and concurrency invariants
          </p>
        </div>

        <Button onClick={() => void handleRunVerification()} disabled={running}>
          <Play className="h-4 w-4" />
          <span>{running ? 'Running Live Checks...' : 'Run Live Verification'}</span>
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {loadingInitial ? (
        <div className="space-y-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : !run ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <ShieldCheck className="h-10 w-10 mx-auto text-slate-400 dark:text-slate-500" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              No Live Verification Run Yet
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
              Results are never pre-populated or hardcoded. Click <strong>Run Live Verification</strong> to execute
              all 8 real invariant checks against the live validators, MongoDB indexes, RBAC middleware, and pipeline.
            </p>
            <div className="pt-2">
              <Button onClick={() => void handleRunVerification()} disabled={running}>
                <Play className="h-4 w-4" />
                <span>{running ? 'Running Live Checks...' : 'Run Live Verification Now'}</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Checks Passed</div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {run.totalPassed}
                    <span className="text-base font-normal text-slate-400"> / {run.results.length}</span>
                  </span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {run.totalFailed} failed
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Execution Duration</div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {run.durationMs}
                    <span className="text-base font-normal text-slate-400"> ms</span>
                  </span>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Real runtime</span>
                </div>
              </CardContent>
            </Card>

            <Card className="sm:col-span-2">
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Executed Timestamp &amp; Run ID</span>
                </div>
                <div className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {formatDateTime(run.executedAt)}
                </div>
                <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 break-all">
                  {run.executedAt} · {run.runId}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Filter Bar & Detailed Results */}
          <Card>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-4">
              <div>
                <CardTitle>Invariant Verification Results</CardTitle>
                <CardDescription>
                  Observed outcomes from live execution run <span className="font-mono">{run.runId}</span>
                </CardDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant={filterTab === 'all' ? 'default' : 'outline'}
                  onClick={() => setFilterTab('all')}
                >
                  All ({run.results.length})
                </Button>
                <Button
                  size="sm"
                  variant={filterTab === 'PASS' ? 'default' : 'outline'}
                  onClick={() => setFilterTab('PASS')}
                >
                  Passed ({run.totalPassed})
                </Button>
                <Button
                  size="sm"
                  variant={filterTab === 'FAIL' ? 'destructive' : 'outline'}
                  onClick={() => setFilterTab('FAIL')}
                >
                  Failed ({run.totalFailed})
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-200 dark:divide-slate-800">
              {filteredResults.length === 0 ? (
                <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                  No checks match the selected filter.
                </div>
              ) : (
                filteredResults.map((item) => (
                  <div key={item.invariantNumber} className="p-5 flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          INV-{item.invariantNumber}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.invariantTitle}
                        </span>
                      </div>
                      <div className="font-mono text-xs text-slate-600 dark:text-slate-400">
                        Test: {item.testName}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.detail}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {item.durationMs} ms
                      </span>
                      {item.status === 'PASS' ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                          <XCircle className="h-3.5 w-3.5" />
                          FAIL
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
