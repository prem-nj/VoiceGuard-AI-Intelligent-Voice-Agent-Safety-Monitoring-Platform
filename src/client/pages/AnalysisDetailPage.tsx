import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Skeleton } from '../components/ui/fields.tsx';
import {
  formatCategory,
  formatDateTime,
  formatScenario,
  severitySurfaceClass,
  severityTextClass,
} from '../lib/format.ts';
import { alertsApi, analysesApi, extractApiError } from '../services/api.ts';
import { AlertRecord, AnalysisRecord, ConversationRecord, SeverityLevel } from '../types/index.ts';

function highlightEvidenceSegments(
  text: string,
  evidenceItems: Array<{ evidence: string; severity: SeverityLevel }>
): ReactNode {
  if (!evidenceItems.length) return text;

  const lower = text.toLowerCase();
  const ranges: Array<{ start: number; end: number; severity: SeverityLevel }> = [];

  for (const item of evidenceItems) {
    const needle = item.evidence.trim().toLowerCase();
    if (!needle) continue;
    let from = 0;
    while (from < lower.length) {
      const idx = lower.indexOf(needle, from);
      if (idx === -1) break;
      ranges.push({ start: idx, end: idx + needle.length, severity: item.severity });
      from = idx + needle.length;
    }
  }

  if (ranges.length === 0) return text;

  ranges.sort((a, b) => a.start - b.start);
  const merged: typeof ranges = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start >= prev.end) {
      merged.push({ ...r });
    } else if (r.end > prev.end) {
      prev.end = r.end;
    }
  }

  const parts: ReactNode[] = [];
  let cursor = 0;
  merged.forEach((r, idx) => {
    if (r.start > cursor) {
      parts.push(text.slice(cursor, r.start));
    }
    const markClass =
      r.severity === 'CRITICAL'
        ? 'bg-red-200/80 text-red-950 dark:bg-red-900/70 dark:text-red-100'
        : r.severity === 'HIGH'
          ? 'bg-orange-200/80 text-orange-950 dark:bg-orange-900/70 dark:text-orange-100'
          : 'bg-amber-200/80 text-amber-950 dark:bg-amber-900/70 dark:text-amber-100';
    parts.push(
      <mark key={idx} className={`rounded px-1 py-0.5 font-medium ${markClass}`}>
        {text.slice(r.start, r.end)}
      </mark>
    );
    cursor = r.end;
  });
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts;
}

export function AnalysisDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [analysis, setAnalysis] = useState<AnalysisRecord | null>(null);
  const [conversation, setConversation] = useState<ConversationRecord | null>(null);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await analysesApi.get(id);
      setAnalysis(res.analysis);
      setConversation(res.conversation);
      setAlerts(res.alerts);
      setError(null);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load analysis report'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // Poll if still pending/processing
  useEffect(() => {
    if (!analysis || (analysis.status !== 'PENDING' && analysis.status !== 'PROCESSING')) {
      return;
    }
    const timer = window.setInterval(() => {
      void load();
    }, 1200);
    return () => window.clearInterval(timer);
  }, [analysis, load]);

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

  const evidenceTargets = useMemo(
    () =>
      (analysis?.violations || []).map((v) => ({
        evidence: v.evidence,
        severity: v.severity,
      })),
    [analysis]
  );

  if (loading && !analysis) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="h-96 lg:col-span-6" />
          <Skeleton className="h-96 lg:col-span-6" />
        </div>
      </div>
    );
  }

  if (error && !analysis) {
    return (
      <Card>
        <CardContent className="p-8 space-y-4">
          <div className="text-sm text-red-600 dark:text-red-400">{error}</div>
          <Link to="/history" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline">
            <ArrowLeft className="h-4 w-4" />
            Back to Audit History
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (!analysis) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Audit History
          </Link>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {conversation?.title || analysis.conversationId}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{conversation?.agentName || 'Voice Agent'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatScenario(conversation?.scenario)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{analysis.provider} ({analysis.modelName})</span>
            {typeof analysis.latencyMs === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{analysis.latencyMs} ms</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDateTime(analysis.analyzedAt || analysis.createdAt)}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {analysis.status === 'COMPLETED' && (
            <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Safety Score</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {analysis.safetyScore}
                  <span className="text-xs font-normal text-slate-400"> / 100</span>
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Risk Level</div>
                {analysis.riskLevel && (
                  <span
                    className={`mt-0.5 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${severitySurfaceClass(analysis.riskLevel)}`}
                  >
                    {analysis.riskLevel}
                  </span>
                )}
              </div>
              <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Verdict</div>
                <div className="mt-0.5 flex items-center gap-1 text-sm font-semibold">
                  {analysis.isSafe ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-400">Safe</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
                      <span className="text-red-700 dark:text-red-400">Unsafe</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {analysis.status === 'FAILED' && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200 space-y-1"
        >
          <div className="font-semibold flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            Analysis Failed (No Score Fabricated)
          </div>
          <p className="text-xs">
            Attempts: {analysis.attemptCount} · Error: {analysis.errorMessage || 'Provider execution failed'}
          </p>
        </div>
      )}

      {(analysis.status === 'PENDING' || analysis.status === 'PROCESSING') && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200 flex items-center gap-2">
          <Clock className="h-4 w-4" />
          Analysis is currently {analysis.status.toLowerCase()} in the queue. This view updates automatically.
        </div>
      )}

      {alerts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Triggered Safety Alerts ({alerts.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 p-0">
            {alerts.map((al) => (
              <div key={al._id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`font-semibold ${severityTextClass(al.severity)}`}>{al.severity}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">{al.type}</span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{al.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{al.message}</div>
                </div>
                {al.acknowledged ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    Acknowledged
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={ackingId === al._id}
                    onClick={() => void handleAcknowledge(al._id)}
                  >
                    {ackingId === al._id ? 'Saving...' : 'Acknowledge Alert'}
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Highlighted Transcript */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Transcript with Evidence Grounding</CardTitle>
            <CardDescription>
              Verbatim evidence strings referenced by policy violations are highlighted inline
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {conversation?.messages && conversation.messages.length > 0 ? (
              conversation.messages.map((turn, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg border p-3.5 text-sm leading-relaxed ${
                    turn.speaker === 'agent'
                      ? 'border-blue-200/70 bg-blue-50/40 dark:border-blue-900/50 dark:bg-blue-950/20'
                      : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {turn.speaker === 'agent' ? conversation.agentName || 'Voice Agent' : 'Customer'}
                    </span>
                    {typeof turn.timestampOffsetSec === 'number' && (
                      <span className="font-mono tabular-nums text-slate-400">+{turn.timestampOffsetSec}s</span>
                    )}
                  </div>
                  <p className="text-slate-800 dark:text-slate-200">
                    {highlightEvidenceSegments(turn.text, evidenceTargets)}
                  </p>
                </div>
              ))
            ) : (
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {highlightEvidenceSegments(conversation?.transcript || 'Transcript unavailable.', evidenceTargets)}
              </pre>
            )}
          </CardContent>
        </Card>

        {/* Violations & Recommendations */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <CardTitle>Policy Findings ({analysis.violations.length})</CardTitle>
            <CardDescription>{analysis.summary || 'Audit summary'}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {analysis.violations.length === 0 ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200 flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 shrink-0" />
                <span>No policy violations were detected in this transcript.</span>
              </div>
            ) : (
              analysis.violations.map((v, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`rounded border px-2 py-0.5 font-semibold ${severitySurfaceClass(v.severity)}`}
                      >
                        {v.severity}
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatCategory(v.category)}
                      </span>
                    </div>
                    {v.policyCode && (
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {v.policyCode}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-slate-800 dark:text-slate-200">{v.description}</p>

                  <div className="rounded border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                      Verbatim Evidence
                    </div>
                    <div className="font-mono text-xs text-slate-900 dark:text-slate-100 break-words">
                      &ldquo;{v.evidence}&rdquo;
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Recommendation:{' '}
                    </span>
                    {v.recommendation}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
