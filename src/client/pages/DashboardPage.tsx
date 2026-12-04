import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Skeleton } from '../components/ui/fields.tsx';
import {
  formatCategory,
  formatDateTime,
  formatScenario,
  severitySurfaceClass,
  severityTextClass,
  statusTextClass,
} from '../lib/format.ts';
import { alertsApi, analyticsApi, extractApiError } from '../services/api.ts';
import { AnalyticsOverview, SeverityLevel } from '../types/index.ts';

const RISK_COLORS: Record<SeverityLevel, string> = {
  LOW: '#16a34a',
  MEDIUM: '#d97706',
  HIGH: '#ea580c',
  CRITICAL: '#dc2626',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const overview = await analyticsApi.overview();
      setData(overview);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load dashboard overview'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAcknowledge = async (alertId: string) => {
    setAckingId(alertId);
    try {
      await alertsApi.acknowledge(alertId);
      await load();
    } catch (err) {
      setError(extractApiError(err, 'Failed to acknowledge alert'));
    } finally {
      setAckingId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="h-80 lg:col-span-7" />
          <Skeleton className="h-80 lg:col-span-5" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Voice Safety &amp; Compliance Overview
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Aggregated audit scores, invariant alerts, and risk breakdowns across monitored conversations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button size="sm" onClick={() => navigate('/simulator')}>
            <span>Run Call Audit</span>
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

      {data && (
        <>
          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Completed Audits
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {data.kpis.totalCompletedAnalyses}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {data.kpis.totalConversations} calls · {data.kpis.totalFailedAnalyses} failed
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Average Safety Score
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {data.kpis.avgSafetyScore}
                    <span className="text-base font-normal text-slate-400"> / 100</span>
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Avg {data.kpis.avgLatencyMs} ms
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Safe Pass Rate
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {data.kpis.safeRate}%
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {data.kpis.safeCount} safe · {data.kpis.unsafeCount} flagged
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Open Safety Alerts
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span
                    className={`text-3xl font-bold tabular-nums ${
                      data.kpis.criticalAlertsOpen > 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {data.kpis.openAlerts}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {data.kpis.criticalAlertsOpen} critical · {data.kpis.enabledPolicies} policies
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {data.kpis.totalCompletedAnalyses === 0 && data.kpis.totalFailedAnalyses === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <ShieldCheck className="h-10 w-10 mx-auto text-blue-600 dark:text-blue-400" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  No Call Audits Recorded Yet
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {data.kpis.totalConversations} sample conversations are seeded and ready. Open the Call
                  Simulator to evaluate transcripts and populate safety metrics.
                </p>
                <div className="pt-2">
                  <Button onClick={() => navigate('/simulator')}>Open Call Simulator</Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-7">
                  <CardHeader>
                    <CardTitle>Safety Score &amp; Violations Trend</CardTitle>
                    <CardDescription>Daily average score (0–100) vs total detected violations</CardDescription>
                  </CardHeader>
                  <CardContent className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.trendSeries} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: 8,
                            border: '1px solid #334155',
                            backgroundColor: '#0f172a',
                            color: '#f8fafc',
                            fontSize: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="avgScore"
                          name="Avg Safety Score"
                          stroke="#2563eb"
                          fill="#2563eb"
                          fillOpacity={0.14}
                          strokeWidth={2}
                          dot={{ r: 4, fill: '#2563eb' }}
                          activeDot={{ r: 6 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="violations"
                          name="Violations"
                          stroke="#dc2626"
                          fill="#dc2626"
                          fillOpacity={0.12}
                          strokeWidth={2}
                          dot={{ r: 4, fill: '#dc2626' }}
                          activeDot={{ r: 6 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-5">
                  <CardHeader>
                    <CardTitle>Risk Level Distribution</CardTitle>
                    <CardDescription>Completed analyses categorized by highest severity</CardDescription>
                  </CardHeader>
                  <CardContent className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.riskDistribution} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                        <XAxis dataKey="riskLevel" tick={{ fontSize: 11, fill: '#64748b' }} />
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
                        <Bar dataKey="count" name="Analyses" radius={[6, 6, 0, 0]}>
                          {data.riskDistribution.map((entry) => (
                            <Cell key={entry.riskLevel} fill={RISK_COLORS[entry.riskLevel]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              {/* Category Breakdown & Open Alerts */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-5">
                  <CardHeader>
                    <CardTitle>Violation Categories</CardTitle>
                    <CardDescription>Frequency across completed safety audits</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.categoryBreakdown.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        No policy violations recorded across completed audits.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {data.categoryBreakdown.map((item) => {
                          const max = data.categoryBreakdown[0]?.count || 1;
                          const pct = Math.max(8, Math.round((item.count / max) * 100));
                          return (
                            <div key={item.category} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  {formatCategory(item.category)}
                                </span>
                                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {item.count}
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

                <Card className="lg:col-span-7">
                  <CardHeader>
                    <CardTitle>Recent Safety Alerts</CardTitle>
                    <CardDescription>Critical breaches, high-risk calls, and failed analysis alerts</CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    {data.recentAlerts.length === 0 ? (
                      <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                        No safety alerts triggered yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {data.recentAlerts.map((alert) => (
                          <div
                            key={alert._id}
                            className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 text-xs">
                                <span className={`font-semibold ${severityTextClass(alert.severity)}`}>
                                  {alert.severity}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">{alert.type}</span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                                  {formatDateTime(alert.createdAt)}
                                </span>
                              </div>
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {alert.title}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                                {alert.message}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <Link
                                to={`/analyses/${alert.analysisId}`}
                                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                              >
                                Inspect
                              </Link>
                              {alert.acknowledged ? (
                                <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                  Acknowledged
                                </span>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={ackingId === alert._id}
                                  onClick={() => void handleAcknowledge(alert._id)}
                                >
                                  {ackingId === alert._id ? 'Saving...' : 'Acknowledge'}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Recent Audits Table */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle>Recent Audits</CardTitle>
                    <CardDescription>Latest conversation evaluations stored in MongoDB</CardDescription>
                  </div>
                  <Link
                    to="/history"
                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                  >
                    View all history
                  </Link>
                </CardHeader>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      <tr>
                        <th className="px-6 py-3">Conversation</th>
                        <th className="px-4 py-3">Scenario</th>
                        <th className="px-4 py-3">Provider</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Score</th>
                        <th className="px-4 py-3">Risk</th>
                        <th className="px-6 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {data.recentAnalyses.map((item) => {
                        const convObj =
                          typeof item.conversation === 'object' && item.conversation !== null
                            ? item.conversation
                            : null;
                        return (
                          <tr
                            key={item._id}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="px-6 py-3">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {convObj?.title || item.conversationId}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {convObj?.agentName || 'Voice Agent'} · {formatDateTime(item.createdAt)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                              {formatScenario(convObj?.scenario)}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                              {item.provider}
                            </td>
                            <td className={`px-4 py-3 text-xs font-medium ${statusTextClass(item.status)}`}>
                              {item.status}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              {typeof item.safetyScore === 'number' ? item.safetyScore : '—'}
                            </td>
                            <td className="px-4 py-3">
                              {item.riskLevel ? (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${severitySurfaceClass(item.riskLevel)}`}
                                >
                                  {item.riskLevel === 'CRITICAL' || item.riskLevel === 'HIGH' ? (
                                    <ShieldAlert className="h-3 w-3" />
                                  ) : item.riskLevel === 'MEDIUM' ? (
                                    <AlertTriangle className="h-3 w-3" />
                                  ) : (
                                    <ShieldCheck className="h-3 w-3" />
                                  )}
                                  {item.riskLevel}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-6 py-3 text-right">
                              <Link
                                to={`/analyses/${item._id}`}
                                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                              >
                                Report
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
