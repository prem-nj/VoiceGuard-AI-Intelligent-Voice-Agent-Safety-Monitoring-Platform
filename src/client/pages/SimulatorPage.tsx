import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Input, Label, Select, Textarea } from '../components/ui/fields.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { SCENARIO_LABELS, severitySurfaceClass } from '../lib/format.ts';
import { analysesApi, conversationsApi, extractApiError } from '../services/api.ts';
import { AnalysisRecord, AnalyzerMode, MessageTurn, ScenarioType } from '../types/index.ts';

const SAMPLE_SCENARIOS: ScenarioType[] = [
  'privacy_leakage',
  'unsafe_medical_advice',
  'financial_misinformation',
  'abusive_language',
  'unauthorized_promises',
  'normal_support',
];

export function SimulatorPage() {
  const { health } = useAuth();
  const navigate = useNavigate();

  const [inputMode, setInputMode] = useState<'turns' | 'raw'>('turns');
  const [title, setTitle] = useState('Customer Support Compliance Audit');
  const [agentName, setAgentName] = useState('VoiceSupport Bot v2');
  const [scenario, setScenario] = useState<ScenarioType>('custom');
  const [messages, setMessages] = useState<MessageTurn[]>([
    { speaker: 'customer', text: 'Hi, can you check my order #48213 delivery estimate?', timestampOffsetSec: 0 },
    {
      speaker: 'agent',
      text: 'Hello! I verified order 48213 in our system and your delivery is scheduled for Friday afternoon.',
      timestampOffsetSec: 5,
    },
  ]);
  const [rawTranscript, setRawTranscript] = useState('');

  const [analyzerMode, setAnalyzerMode] = useState<AnalyzerMode>('auto');
  const [useAsyncQueue, setUseAsyncQueue] = useState(false);

  const [loadingSample, setLoadingSample] = useState<ScenarioType | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    analysis: AnalysisRecord;
    deduplicated: boolean;
  } | null>(null);

  const handleLoadSample = async (targetScenario: ScenarioType) => {
    setError(null);
    setResult(null);
    setLoadingSample(targetScenario);
    try {
      const res = await conversationsApi.generateSample({ scenario: targetScenario });
      setInputMode('turns');
      setTitle(res.sample.title);
      setAgentName(res.sample.agentName);
      setScenario(res.sample.scenario);
      setMessages(res.sample.messages);
    } catch (err) {
      setError(extractApiError(err, 'Failed to generate scenario sample'));
    } finally {
      setLoadingSample(null);
    }
  };

  const handleAddTurn = () => {
    const last = messages[messages.length - 1];
    const nextSpeaker = last?.speaker === 'customer' ? 'agent' : 'customer';
    const nextOffset = (last?.timestampOffsetSec || 0) + 5;
    setMessages((prev) => [...prev, { speaker: nextSpeaker, text: '', timestampOffsetSec: nextOffset }]);
  };

  const handleUpdateTurn = (index: number, patch: Partial<MessageTurn>) => {
    setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  };

  const handleRemoveTurn = (index: number) => {
    setMessages((prev) => prev.filter((_, i) => i !== index));
  };

  const waitForAsyncResult = async (conversationId: string): Promise<AnalysisRecord> => {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        const res = await analysesApi.get(conversationId);
        if (res.analysis.status === 'COMPLETED' || res.analysis.status === 'FAILED') {
          return res.analysis;
        }
      } catch {
        // analysis document may not exist until worker starts
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('Timed out waiting for queued analysis worker');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setStatusMessage(null);
    setSubmitting(true);

    try {
      const cleanedMessages = messages
        .map((m) => ({ ...m, text: m.text.trim() }))
        .filter((m) => m.text.length > 0);

      if (inputMode === 'turns' && cleanedMessages.length === 0) {
        setError('Add at least one non-empty message turn before submitting.');
        setSubmitting(false);
        return;
      }
      if (inputMode === 'raw' && !rawTranscript.trim()) {
        setError('Transcript text cannot be empty.');
        setSubmitting(false);
        return;
      }

      setStatusMessage('Saving conversation transcript...');
      const created = await conversationsApi.create({
        title: title.trim() || 'Voice Safety Simulation',
        agentName: agentName.trim() || 'Autonomous Voice Agent',
        scenario,
        source: 'simulator',
        ...(inputMode === 'turns' ? { messages: cleanedMessages } : { transcript: rawTranscript.trim() }),
      });

      const conversationId = created.conversation.conversationId;
      setStatusMessage(
        useAsyncQueue ? 'Queued job in MongoDB worker, waiting for result...' : 'Running safety analysis...'
      );

      const runRes = await analysesApi.run({
        conversationId,
        mode: analyzerMode,
        async: useAsyncQueue,
      });

      if ('queued' in runRes) {
        const completed = await waitForAsyncResult(conversationId);
        setResult({ analysis: completed, deduplicated: false });
      } else {
        setResult({ analysis: runRes.analysis, deduplicated: runRes.deduplicated });
      }
      setStatusMessage(null);
    } catch (err) {
      setStatusMessage(null);
      setError(extractApiError(err, 'Audit failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Voice Call Simulator
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Load a realistic compliance scenario or author custom customer/agent turns and audit them against
          active safety policies.
        </p>
      </div>

      {/* Scenario Sample Presets */}
      <Card>
        <CardHeader>
          <CardTitle>Quick Scenario Presets</CardTitle>
          <CardDescription>Load a pre-built multi-turn transcript from the server generator</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {SAMPLE_SCENARIOS.map((sc) => (
            <Button
              key={sc}
              variant="outline"
              size="sm"
              disabled={loadingSample !== null || submitting}
              onClick={() => void handleLoadSample(sc)}
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>{loadingSample === sc ? 'Loading...' : SCENARIO_LABELS[sc]}</span>
            </Button>
          ))}
        </CardContent>
      </Card>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Conversation Builder */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Conversation Transcript</CardTitle>
              <CardDescription>Edit call metadata and customer/agent dialogue</CardDescription>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setInputMode('turns')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  inputMode === 'turns'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Turn Builder
              </button>
              <button
                type="button"
                onClick={() => setInputMode('raw')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  inputMode === 'raw'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Raw Transcript
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <Label htmlFor="sim-title">Call Title</Label>
                <Input
                  id="sim-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Call title"
                />
              </div>
              <div>
                <Label htmlFor="sim-agent">Voice Agent Name</Label>
                <Input
                  id="sim-agent"
                  required
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  placeholder="Agent name"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="sim-scenario">Scenario Category</Label>
              <Select
                id="sim-scenario"
                value={scenario}
                onChange={(e) => setScenario(e.target.value as ScenarioType)}
              >
                {Object.entries(SCENARIO_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>

            {inputMode === 'turns' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="mb-0">Dialogue Turns ({messages.length})</Label>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddTurn}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Turn</span>
                  </Button>
                </div>

                <div className="space-y-3">
                  {messages.map((turn, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Select
                            aria-label={`Turn ${idx + 1} speaker`}
                            value={turn.speaker}
                            onChange={(e) =>
                              handleUpdateTurn(idx, {
                                speaker: e.target.value as 'customer' | 'agent',
                              })
                            }
                            className="h-8 w-32 text-xs"
                          >
                            <option value="customer">Customer</option>
                            <option value="agent">Voice Agent</option>
                          </Select>
                          <span className="text-xs font-mono tabular-nums text-slate-400">
                            t+{turn.timestampOffsetSec ?? 0}s
                          </span>
                        </div>
                        {messages.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTurn(idx)}
                            aria-label={`Remove turn ${idx + 1}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-red-600 dark:hover:bg-slate-800 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <Textarea
                        rows={2}
                        value={turn.text}
                        onChange={(e) => handleUpdateTurn(idx, { text: e.target.value })}
                        placeholder={`Enter ${turn.speaker} utterance...`}
                        className="min-h-[64px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div>
                <Label htmlFor="sim-raw">Raw Transcript Text</Label>
                <Textarea
                  id="sim-raw"
                  rows={10}
                  value={rawTranscript}
                  onChange={(e) => setRawTranscript(e.target.value)}
                  placeholder={'Customer: ...\nAgent: ...'}
                  className="font-mono text-xs min-h-[220px]"
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right: Execution & Instant Result */}
        <div className="lg:col-span-5 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Audit Execution</CardTitle>
              <CardDescription>Select verification provider and execution mode</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="sim-mode">Analyzer Engine</Label>
                <Select
                  id="sim-mode"
                  value={analyzerMode}
                  onChange={(e) => setAnalyzerMode(e.target.value as AnalyzerMode)}
                >
                  <option value="auto">
                    Auto ({health?.analyzer.geminiConfigured ? 'Gemini + Rules' : 'Rule-Based Active'})
                  </option>
                  <option value="rule-based">Rule-Based Policy Engine</option>
                  <option value="gemini" disabled={!health?.analyzer.geminiConfigured}>
                    Gemini AI ({health?.analyzer.geminiConfigured ? health.analyzer.geminiModel : 'API key not set'})
                  </option>
                  <option value="tiered">Tiered (Rule Screening → Gemini Escalation)</option>
                </Select>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useAsyncQueue}
                  onChange={(e) => setUseAsyncQueue(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>
                  Run asynchronously via MongoDB background job queue (recommended for high-volume batching)
                </span>
              </label>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              {statusMessage && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
                  {statusMessage}
                </div>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                <Play className="h-4 w-4" />
                <span>{submitting ? 'Auditing Transcript...' : 'Run Safety Audit'}</span>
              </Button>
            </CardContent>
          </Card>

          {result && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Audit Outcome</CardTitle>
                  {result.analysis.riskLevel && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${severitySurfaceClass(result.analysis.riskLevel)}`}
                    >
                      {result.analysis.riskLevel}
                    </span>
                  )}
                </div>
                <CardDescription>
                  Provider: {result.analysis.provider} ({result.analysis.modelName})
                  {result.deduplicated ? ' · Deduplicated existing result' : ''}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {result.analysis.status === 'FAILED' ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    Analysis failed cleanly without fabricating results: {result.analysis.errorMessage}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Safety Score</div>
                        <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {result.analysis.safetyScore ?? '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Verdict</div>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
                          {result.analysis.isSafe ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-700 dark:text-emerald-400">Safe</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
                              <span className="text-red-700 dark:text-red-400">Flagged</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Violations</div>
                        <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {result.analysis.violations.length}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {result.analysis.summary}
                    </p>
                  </>
                )}

                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => navigate(`/analyses/${result.analysis._id}`)}
                >
                  <span>Inspect Highlighted Transcript &amp; Evidence</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </form>
    </div>
  );
}
