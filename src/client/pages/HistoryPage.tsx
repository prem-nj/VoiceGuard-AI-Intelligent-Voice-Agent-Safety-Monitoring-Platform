import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Search, X } from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Input, Select, Skeleton } from '../components/ui/fields.tsx';
import {
  formatDateTime,
  formatScenario,
  severitySurfaceClass,
  statusTextClass,
} from '../lib/format.ts';
import { analysesApi, extractApiError } from '../services/api.ts';
import { AnalysisRecord, PaginationMeta } from '../types/index.ts';

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function HistoryPage() {
  const [items, setItems] = useState<AnalysisRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [riskLevel, setRiskLevel] = useState('');
  const [status, setStatus] = useState('');
  const [provider, setProvider] = useState('');
  const [isSafe, setIsSafe] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await analysesApi.list({
        search: search.trim() || undefined,
        riskLevel: riskLevel || undefined,
        status: status || undefined,
        provider: provider || undefined,
        isSafe: isSafe || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
        limit: 15,
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(extractApiError(err, 'Failed to fetch audit history'));
    } finally {
      setLoading(false);
    }
  }, [search, riskLevel, status, provider, isSafe, fromDate, toDate, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleResetFilters = () => {
    setSearch('');
    setRiskLevel('');
    setStatus('');
    setProvider('');
    setIsSafe('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const handleExportCsv = () => {
    const header = [
      'analysisId',
      'conversationId',
      'title',
      'agentName',
      'scenario',
      'provider',
      'status',
      'safetyScore',
      'riskLevel',
      'isSafe',
      'violationsCount',
      'createdAt',
    ].join(',');
    const rows = items.map((item) => {
      const conv =
        typeof item.conversation === 'object' && item.conversation !== null
          ? item.conversation
          : null;
      return [
        csvCell(item._id),
        csvCell(item.conversationId),
        csvCell(conv?.title || ''),
        csvCell(conv?.agentName || ''),
        csvCell(conv?.scenario || ''),
        csvCell(item.provider),
        csvCell(item.status),
        csvCell(item.safetyScore ?? ''),
        csvCell(item.riskLevel ?? ''),
        csvCell(item.isSafe ?? ''),
        csvCell(item.violations.length),
        csvCell(item.createdAt),
      ].join(',');
    });
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voiceguard-audits-page-${pagination.page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Audit History
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Search, filter, and inspect historical conversation safety evaluations
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          disabled={items.length === 0}
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download CSV</span>
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4 relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              <Input
                aria-label="Search analyses"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search conversation ID or summary..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by risk level"
                value={riskLevel}
                onChange={(e) => {
                  setRiskLevel(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Risk Levels</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="FAILED">Failed</option>
                <option value="PROCESSING">Processing</option>
                <option value="PENDING">Pending</option>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by provider"
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Providers</option>
                <option value="rule-based">Rule-Based</option>
                <option value="gemini">Gemini</option>
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by verdict"
                value={isSafe}
                onChange={(e) => {
                  setIsSafe(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Verdicts</option>
                <option value="true">Safe Only</option>
                <option value="false">Flagged Only</option>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>From</span>
              <Input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="h-8 w-36 text-xs"
              />
              <span>To</span>
              <Input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="h-8 w-36 text-xs"
              />
            </div>

            <Button variant="ghost" size="sm" onClick={handleResetFilters}>
              <X className="h-3.5 w-3.5" />
              <span>Reset Filters</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Evaluation Records</CardTitle>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {pagination.total} total
          </span>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No analysis records match the current filters.
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                <tr>
                  <th className="px-6 py-3">Conversation</th>
                  <th className="px-4 py-3">Scenario</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3 text-right">Findings</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-6 py-3 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((item) => {
                  const conv =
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
                          {conv?.title || item.conversationId}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {conv?.agentName || 'Agent'} · {formatDateTime(item.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {formatScenario(conv?.scenario)}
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
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {item.violations.length}
                      </td>
                      <td className="px-4 py-3">
                        {item.riskLevel ? (
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${severitySurfaceClass(item.riskLevel)}`}
                          >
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
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>

        {/* Server Pagination Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span className="tabular-nums">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
