import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Skeleton } from '../components/ui/fields.tsx';
import { formatCategory, formatScenario } from '../lib/format.ts';
import { analyticsApi, extractApiError } from '../services/api.ts';
import { AnalyticsOverview } from '../types/index.ts';

export function AnalyticsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overview = await analyticsApi.overview();
      setData(overview);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load analytics breakdown'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const scenarioChartData =
    data?.scenarioBreakdown.map((s) => ({
      name: formatScenario(s.scenario),
      rawScenario: s.scenario,
      safe: s.safeCount,
      flagged: s.flaggedCount,
      avgScore: s.avgScore,
    })) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Safety &amp; Engine Analytics
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Deep-dive scenario outcomes, analyzer provider performance, and background queue throughput
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button size="sm" onClick={() => navigate('/simulator')}>
            <span>Run New Audit</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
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

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        data && (
          <>
            {/* Scenario Breakdown & Provider Comparison */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <CardTitle>Outcomes by Call Scenario</CardTitle>
                  <CardDescription>Safe vs Flagged completed audits grouped by conversation scenario</CardDescription>
                </CardHeader>
                <CardContent className="h-80">
                  {scenarioChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                      Run analyses in the Simulator to populate scenario analytics.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={scenarioChartData} margin={{ top: 10, right: 16, left: -12, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} interval={0} angle={-12} textAnchor="end" />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: 8,
                            border: '1px solid #334155',
                            backgroundColor: '#0f172a',
                            color: '#f8fafc',
                            fontSize: 12,
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="safe" name="Safe Calls" stackId="a" fill="#16a34a" radius={[0, 0, 0, 0]} />
                        <Bar dataKey="flagged" name="Flagged Calls" stackId="a" fill="#dc2626" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <CardTitle>Analyzer Provider Breakdown</CardTitle>
                  <CardDescription>Latency and average safety score by analysis engine</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {data.providerBreakdown.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">No completed provider data yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.providerBreakdown.map((prov) => (
                        <div
                          key={prov.provider}
                          className="rounded-lg border border-slate-200 p-4 dark:border-slate-800 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {prov.provider}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {prov.count} audit{prov.count === 1 ? '' : 's'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                            <div>
                              <div className="text-slate-500 dark:text-slate-400">Average Score</div>
                              <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                {prov.avgScore} / 100
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500 dark:text-slate-400">Average Latency</div>
                              <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                {prov.avgLatencyMs} ms
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Background Queue Worker
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {data.queue.workerRunning ? 'Running' : 'Idle'} · {data.queue.concurrency}x concurrency
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-center pt-1">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Queued</div>
                        <div className="font-mono text-sm font-bold tabular-nums">{data.queue.queued}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Active</div>
                        <div className="font-mono text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                          {data.queue.processing}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Done</div>
                        <div className="font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {data.queue.completed}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Failed</div>
                        <div className="font-mono text-sm font-bold tabular-nums text-red-600 dark:text-red-400">
                          {data.queue.failed}
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Scenario Table + Category Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-8">
                <CardHeader className="flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle>Scenario Safety Scorecard</CardTitle>
                    <CardDescription>Aggregated safety scores and flag counts per call category</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate('/history')}>
                    Open Full History
                  </Button>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  {data.scenarioBreakdown.length === 0 ? (
                    <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                      No scenario metrics recorded yet.
                    </div>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                        <tr>
                          <th className="px-6 py-3">Scenario</th>
                          <th className="px-4 py-3 text-right">Audits</th>
                          <th className="px-4 py-3 text-right">Safe</th>
                          <th className="px-4 py-3 text-right">Flagged</th>
                          <th className="px-4 py-3 text-right">Avg Score</th>
                          <th className="px-6 py-3 text-right">Avg Latency</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {data.scenarioBreakdown.map((row) => (
                          <tr key={row.scenario} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-6 py-3 font-medium text-slate-900 dark:text-slate-100">
                              {formatScenario(row.scenario)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{row.total}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {row.safeCount}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                              {row.flaggedCount}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                              {row.avgScore}
                            </td>
                            <td className="px-6 py-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {row.avgLatencyMs} ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-4">
                <CardHeader>
                  <CardTitle>Top Violation Categories</CardTitle>
                  <CardDescription>Total breaches by policy domain</CardDescription>
                </CardHeader>
                <CardContent>
                  {data.categoryBreakdown.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">No violations detected yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.categoryBreakdown.map((cat) => {
                        const max = data.categoryBreakdown[0]?.count || 1;
                        const pct = Math.max(8, Math.round((cat.count / max) * 100));
                        return (
                          <div key={cat.category} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {formatCategory(cat.category)}
                              </span>
                              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {cat.count}
                              </span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )
      )}
    </div>
  );
}
