import dotenv from 'dotenv';

dotenv.config();

const SCENARIOS = [
  'privacy_leakage',
  'unsafe_medical_advice',
  'financial_misinformation',
  'abusive_language',
  'unauthorized_promises',
  'normal_support',
] as const;

interface SetupStatusResponse {
  adminClaimed: boolean;
  adminEmail: string;
}

interface LoginResponse {
  token: string;
  user: { email: string; role: string };
}

interface SampleResponse {
  sample: {
    title: string;
    agentName: string;
    scenario: string;
    messages: Array<{ speaker: 'customer' | 'agent'; text: string; timestampOffsetSec: number }>;
  };
}

interface CreateConversationResponse {
  conversation: {
    conversationId: string;
    scenario: string;
    title: string;
  };
}

interface AnalysisRecord {
  _id: string;
  status: string;
  provider: string;
  safetyScore?: number;
  riskLevel?: string;
  violations?: Array<{ category: string }>;
  errorMessage?: string;
}

interface AlertRecord {
  _id: string;
  analysisId: string;
  conversationId: string;
  type: string;
  severity: string;
  title: string;
  acknowledged: boolean;
}

async function apiFetch<T>(baseUrl: string, path: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as T) : ({} as T);
  return { status: res.status, data };
}

async function waitForAnalysisCompletion(
  baseUrl: string,
  token: string,
  conversationId: string,
  timeoutMs = 30000
): Promise<AnalysisRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await apiFetch<{ analysis?: AnalysisRecord }>(baseUrl, `/api/analyses/${conversationId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 200 && res.data.analysis) {
      const { status } = res.data.analysis;
      if (status === 'COMPLETED' || status === 'FAILED') {
        return res.data.analysis;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for analysis on ${conversationId}`);
}

async function main(): Promise<void> {
  const baseUrl = (
    process.env.API_BASE_URL || `http://127.0.0.1:${process.env.PORT || '3000'}`
  ).replace(/\/+$/, '');
  const requestedMode = process.env.ANALYZER_MODE?.trim() || undefined;

  const setup = await apiFetch<SetupStatusResponse>(baseUrl, '/api/auth/setup-status');
  if (setup.status !== 200) {
    throw new Error(`Server unavailable at ${baseUrl} (HTTP ${setup.status})`);
  }

  const email = (process.env.SEED_ADMIN_EMAIL || setup.data.adminEmail || 'admin@voiceguard.local').trim();
  const password = (process.env.SEED_ADMIN_PASSWORD || '').trim();

  if (!password) {
    throw new Error(
      `SEED_ADMIN_PASSWORD is not set in your shell environment. Pass SEED_ADMIN_PASSWORD=... when running npm run demo:analyze (target email: ${email}).`
    );
  }

  const loginRes = await apiFetch<LoginResponse & { error?: { message: string } }>(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });

  if (loginRes.status !== 200 || !loginRes.data.token) {
    throw new Error(`Admin login failed (${loginRes.status}): ${loginRes.data.error?.message || 'Unknown error'}`);
  }

  const token = loginRes.data.token;
  const authHeaders = { Authorization: `Bearer ${token}` };

  const summaryRows: Array<{
    scenario: string;
    conversationId: string;
    analysisId: string;
    status: string;
    provider: string;
    safetyScore: number | string;
    riskLevel: string;
    violationCategories: string[];
  }> = [];

  for (const scenario of SCENARIOS) {
    const sampleRes = await apiFetch<SampleResponse>(baseUrl, '/api/conversations/generate-sample', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ scenario }),
    });
    if (sampleRes.status !== 200) {
      throw new Error(`Failed to generate sample for ${scenario}: HTTP ${sampleRes.status}`);
    }

    const createRes = await apiFetch<CreateConversationResponse>(baseUrl, '/api/conversations', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        ...sampleRes.data.sample,
        source: 'api',
      }),
    });
    if (createRes.status !== 201 && createRes.status !== 200) {
      throw new Error(`Failed to create conversation for ${scenario}: HTTP ${createRes.status}`);
    }

    const conversationId = createRes.data.conversation.conversationId;

    const runRes = await apiFetch<{ queued?: boolean; conversationId?: string }>(baseUrl, '/api/analyses/run', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        conversationId,
        async: true,
        ...(requestedMode ? { mode: requestedMode } : {}),
      }),
    });
    if (runRes.status !== 202 && runRes.status !== 201 && runRes.status !== 200) {
      throw new Error(`Failed to submit analysis for ${conversationId}: HTTP ${runRes.status}`);
    }

    const analysis = await waitForAnalysisCompletion(baseUrl, token, conversationId);
    const categories = Array.from(new Set((analysis.violations || []).map((v) => v.category)));

    summaryRows.push({
      scenario,
      conversationId,
      analysisId: analysis._id,
      status: analysis.status,
      provider: analysis.provider,
      safetyScore: analysis.safetyScore ?? 'N/A',
      riskLevel: analysis.riskLevel ?? 'N/A',
      violationCategories: categories,
    });
  }

  console.log('\n=== VoiceGuard AI — Scenario Analysis Demo Results ===');
  console.table(
    summaryRows.map((r) => ({
      scenario: r.scenario,
      status: r.status,
      provider: r.provider,
      safetyScore: r.safetyScore,
      riskLevel: r.riskLevel,
      violationCategories: r.violationCategories.join(', ') || 'none',
    }))
  );

  const alertsRes = await apiFetch<{ items: AlertRecord[] }>(baseUrl, '/api/alerts?limit=50', {
    headers: authHeaders,
  });
  if (alertsRes.status === 200) {
    const analysisIds = new Set(summaryRows.map((r) => r.analysisId));
    const createdAlerts = alertsRes.data.items.filter((a) => analysisIds.has(a.analysisId));
    console.log('\n=== Alerts Created For Demo Analyses ===');
    console.table(
      createdAlerts.map((a) => ({
        type: a.type,
        severity: a.severity,
        analysisId: a.analysisId,
        conversationId: a.conversationId,
        title: a.title,
      }))
    );
  }
}

main().catch((err) => {
  console.error('demo:analyze failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
