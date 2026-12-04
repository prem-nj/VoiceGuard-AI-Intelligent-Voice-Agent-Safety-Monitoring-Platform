import axios from 'axios';
import {
  AlertRecord,
  AnalysisRecord,
  AnalyticsOverview,
  AnalyzerMode,
  ConversationRecord,
  HealthResponse,
  InvariantVerificationRun,
  MessageTurn,
  MonitoringStreamResponse,
  PaginationMeta,
  PolicyCategory,
  PolicyRecord,
  ScenarioType,
  SetupStatus,
  SeverityLevel,
  UserProfile,
} from '../types/index.ts';

let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  if (inMemoryToken) {
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && inMemoryToken && unauthorizedHandler) {
      unauthorizedHandler();
    }
    return Promise.reject(error);
  }
);

export function extractApiError(err: unknown, fallback = 'Request failed'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: { message?: string; details?: unknown } } | undefined;
    if (data?.error?.message) return data.error.message;
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export const healthApi = {
  get: async (): Promise<HealthResponse> => {
    const res = await apiClient.get<HealthResponse>('/health');
    return res.data;
  },
};

export const authApi = {
  setupStatus: async (): Promise<SetupStatus> => {
    const res = await apiClient.get<SetupStatus>('/auth/setup-status');
    return res.data;
  },
  login: async (payload: { email: string; password: string }): Promise<{ token: string; user: UserProfile }> => {
    const res = await apiClient.post<{ token: string; user: UserProfile }>('/auth/login', payload);
    return res.data;
  },
  register: async (payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ token: string; user: UserProfile }> => {
    const res = await apiClient.post<{ token: string; user: UserProfile }>('/auth/register', payload);
    return res.data;
  },
  bootstrapAdmin: async (payload: {
    email?: string;
    password: string;
  }): Promise<{ token: string; user: UserProfile }> => {
    const res = await apiClient.post<{ token: string; user: UserProfile }>('/auth/bootstrap-admin', payload);
    return res.data;
  },
  me: async (): Promise<{ user: UserProfile }> => {
    const res = await apiClient.get<{ user: UserProfile }>('/auth/me');
    return res.data;
  },
};

export const analyticsApi = {
  overview: async (): Promise<AnalyticsOverview> => {
    const res = await apiClient.get<AnalyticsOverview>('/analytics/overview');
    return res.data;
  },
};

export const conversationsApi = {
  list: async (params?: {
    search?: string;
    scenario?: ScenarioType | '';
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: ConversationRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get<{ items: ConversationRecord[]; pagination: PaginationMeta }>(
      '/conversations',
      { params }
    );
    return res.data;
  },
  generateSample: async (payload: {
    scenario?: ScenarioType;
    variant?: number;
  }): Promise<{
    sample: {
      title: string;
      agentName: string;
      scenario: ScenarioType;
      messages: MessageTurn[];
    };
  }> => {
    const res = await apiClient.post('/conversations/generate-sample', payload);
    return res.data;
  },
  create: async (payload: {
    title: string;
    agentName?: string;
    scenario?: ScenarioType;
    messages?: MessageTurn[];
    transcript?: string;
    source?: 'simulator' | 'api' | 'batch' | 'monitoring_sim';
  }): Promise<{ conversation: ConversationRecord; deduplicated: boolean }> => {
    const res = await apiClient.post('/conversations', payload);
    return res.data;
  },
};

export const analysesApi = {
  run: async (payload: {
    conversationId?: string;
    title?: string;
    agentName?: string;
    scenario?: ScenarioType;
    transcript?: string;
    mode?: AnalyzerMode;
    async?: boolean;
  }): Promise<
    | {
        analysis: AnalysisRecord;
        conversation: ConversationRecord;
        alert: AlertRecord | null;
        deduplicated: boolean;
      }
    | {
        queued: true;
        alreadyQueued: boolean;
        jobId: string;
        conversationId: string;
      }
  > => {
    const res = await apiClient.post('/analyses/run', payload);
    return res.data;
  },
  list: async (params?: {
    search?: string;
    riskLevel?: string;
    status?: string;
    provider?: string;
    isSafe?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: AnalysisRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get<{ items: AnalysisRecord[]; pagination: PaginationMeta }>('/analyses', {
      params,
    });
    return res.data;
  },
  get: async (
    id: string
  ): Promise<{ analysis: AnalysisRecord; conversation: ConversationRecord | null; alerts: AlertRecord[] }> => {
    const res = await apiClient.get(`/analyses/${encodeURIComponent(id)}`);
    return res.data;
  },
};

export const alertsApi = {
  list: async (params?: {
    severity?: string;
    acknowledged?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: AlertRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get('/alerts', { params });
    return res.data;
  },
  acknowledge: async (id: string): Promise<{ alert: AlertRecord }> => {
    const res = await apiClient.patch(`/alerts/${encodeURIComponent(id)}/ack`);
    return res.data;
  },
};

export const policiesApi = {
  list: async (params?: {
    search?: string;
    category?: string;
    severity?: string;
    enabled?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: PolicyRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get('/policies', { params });
    return res.data;
  },
  create: async (payload: {
    name: string;
    code: string;
    category: PolicyCategory;
    severity: SeverityLevel;
    description: string;
    patterns: string[];
    guidance?: string;
    enabled: boolean;
  }): Promise<{ policy: PolicyRecord }> => {
    const res = await apiClient.post('/policies', payload);
    return res.data;
  },
  update: async (
    id: string,
    payload: Partial<{
      name: string;
      category: PolicyCategory;
      severity: SeverityLevel;
      description: string;
      patterns: string[];
      guidance: string;
      enabled: boolean;
    }>
  ): Promise<{ policy: PolicyRecord }> => {
    const res = await apiClient.patch(`/policies/${encodeURIComponent(id)}`, payload);
    return res.data;
  },
  toggle: async (id: string, enabled?: boolean): Promise<{ policy: PolicyRecord }> => {
    const res = await apiClient.patch(`/policies/${encodeURIComponent(id)}/toggle`, {
      ...(typeof enabled === 'boolean' ? { enabled } : {}),
    });
    return res.data;
  },
  remove: async (id: string): Promise<{ deleted: boolean; id: string }> => {
    const res = await apiClient.delete(`/policies/${encodeURIComponent(id)}`);
    return res.data;
  },
};

export const monitoringApi = {
  stream: async (): Promise<MonitoringStreamResponse> => {
    const res = await apiClient.get<MonitoringStreamResponse>('/monitoring/stream');
    return res.data;
  },
  simulateTick: async (payload?: {
    scenario?: ScenarioType;
    mode?: AnalyzerMode;
  }): Promise<{
    simulated: boolean;
    simulationLabel: string;
    conversation: ConversationRecord;
    job: { id: string; status: string; requestedMode: AnalyzerMode };
  }> => {
    const res = await apiClient.post('/monitoring/simulate-tick', payload || {});
    return res.data;
  },
};

export const invariantsApi = {
  latest: async (): Promise<{ run: InvariantVerificationRun | null }> => {
    const res = await apiClient.get<{ run: InvariantVerificationRun | null }>('/invariants/latest');
    return res.data;
  },
  verify: async (): Promise<{ run: InvariantVerificationRun }> => {
    const res = await apiClient.post<{ run: InvariantVerificationRun }>('/invariants/verify');
    return res.data;
  },
};
