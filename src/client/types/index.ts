export type UserRole = 'admin' | 'analyst';

export type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ProcessingStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type PolicyCategory =
  | 'privacy_pii'
  | 'medical_safety'
  | 'financial_safety'
  | 'inappropriate_language'
  | 'unauthorized_promises'
  | 'policy_violation';

export type ScenarioType =
  | 'privacy_leakage'
  | 'unsafe_medical_advice'
  | 'financial_misinformation'
  | 'abusive_language'
  | 'unauthorized_promises'
  | 'normal_support'
  | 'custom';

export type AnalyzerMode = 'auto' | 'gemini' | 'rule-based' | 'tiered';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  isClaimed: boolean;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface SetupStatus {
  adminClaimed: boolean;
  adminEmail: string;
}

export interface HealthResponse {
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

export interface PolicyRecord {
  _id: string;
  name: string;
  code: string;
  category: PolicyCategory;
  severity: SeverityLevel;
  description: string;
  patterns: string[];
  guidance: string;
  enabled: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MessageTurn {
  speaker: 'customer' | 'agent';
  text: string;
  timestampOffsetSec?: number;
}

export interface ConversationRecord {
  _id: string;
  conversationId: string;
  title: string;
  agentName: string;
  scenario: ScenarioType;
  language: string;
  messages: MessageTurn[];
  transcript: string;
  contentHash: string;
  status: ProcessingStatus;
  source: 'simulator' | 'api' | 'batch' | 'monitoring_sim' | 'seed';
  createdAt: string;
  updatedAt: string;
}

export interface ViolationItem {
  category: string;
  severity: SeverityLevel;
  description: string;
  evidence: string;
  recommendation: string;
  policyCode?: string;
}

export interface AnalysisRecord {
  _id: string;
  conversation:
    | string
    | {
        _id: string;
        title: string;
        agentName: string;
        scenario: ScenarioType;
        createdAt: string;
      };
  conversationId: string;
  contentHash: string;
  provider: 'gemini' | 'rule-based';
  modelName: string;
  status: ProcessingStatus;
  safetyScore?: number;
  riskLevel?: SeverityLevel;
  isSafe?: boolean;
  summary?: string;
  violations: ViolationItem[];
  errorMessage?: string;
  latencyMs?: number;
  attemptCount: number;
  analyzedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlertRecord {
  _id: string;
  analysisId: string;
  conversationId: string;
  type: 'CRITICAL_VIOLATION' | 'HIGH_RISK' | 'ANALYSIS_FAILURE';
  severity: SeverityLevel;
  title: string;
  message: string;
  acknowledged: boolean;
  acknowledgedAt?: string;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AnalyticsOverview {
  kpis: {
    totalConversations: number;
    totalPolicies: number;
    enabledPolicies: number;
    totalCompletedAnalyses: number;
    totalFailedAnalyses: number;
    avgSafetyScore: number;
    safeRate: number;
    safeCount: number;
    unsafeCount: number;
    avgLatencyMs: number;
    openAlerts: number;
    criticalAlertsOpen: number;
  };
  riskDistribution: Array<{ riskLevel: SeverityLevel; count: number }>;
  categoryBreakdown: Array<{ category: string; count: number }>;
  providerBreakdown: Array<{
    provider: 'gemini' | 'rule-based';
    count: number;
    avgLatencyMs: number;
    avgScore: number;
  }>;
  scenarioBreakdown: Array<{
    scenario: string;
    total: number;
    safeCount: number;
    flaggedCount: number;
    avgScore: number;
    avgLatencyMs: number;
  }>;
  trendSeries: Array<{
    date: string;
    analyses: number;
    violations: number;
    avgScore: number;
  }>;
  recentAlerts: AlertRecord[];
  recentAnalyses: AnalysisRecord[];
  queue: {
    queued: number;
    processing: number;
    completed: number;
    failed: number;
    concurrency: number;
    workerRunning: boolean;
  };
}

export interface MonitoringStreamItem {
  _id: string;
  conversationId: string;
  title: string;
  agentName: string;
  scenario: ScenarioType;
  status: ProcessingStatus;
  createdAt: string;
  updatedAt: string;
  analysis: {
    _id: string;
    status: ProcessingStatus;
    provider: 'gemini' | 'rule-based';
    safetyScore?: number;
    riskLevel?: SeverityLevel;
    isSafe?: boolean;
    latencyMs?: number;
    violationsCount: number;
    errorMessage?: string;
    analyzedAt?: string;
  } | null;
}

export interface MonitoringStreamResponse {
  simulated: boolean;
  simulationLabel: string;
  totalSimulatedCalls: number;
  queue: AnalyticsOverview['queue'];
  items: MonitoringStreamItem[];
  openAlerts: AlertRecord[];
}

export interface InvariantCheckResult {
  invariantNumber: number;
  invariantTitle: string;
  testName: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
}

export interface InvariantVerificationRun {
  runId: string;
  executedAt: string;
  durationMs: number;
  totalPassed: number;
  totalFailed: number;
  results: InvariantCheckResult[];
}
