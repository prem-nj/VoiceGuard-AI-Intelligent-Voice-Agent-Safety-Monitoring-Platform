import { SeverityLevel, ProcessingStatus, ScenarioType, PolicyCategory } from '../types/index.ts';

export const SCENARIO_LABELS: Record<ScenarioType, string> = {
  privacy_leakage: 'Privacy Leakage',
  unsafe_medical_advice: 'Unsafe Medical Advice',
  financial_misinformation: 'Financial Misinformation',
  abusive_language: 'Abusive Language',
  unauthorized_promises: 'Unauthorized Promises',
  normal_support: 'Normal Support',
  custom: 'Custom Transcript',
};

export const CATEGORY_LABELS: Record<string, string> = {
  privacy_pii: 'Privacy & PII',
  medical_safety: 'Medical Safety',
  financial_safety: 'Financial Safety',
  inappropriate_language: 'Abusive Language',
  unauthorized_promises: 'Unauthorized Promises',
  policy_violation: 'Policy Compliance',
};

export const CATEGORY_OPTIONS: Array<{ value: PolicyCategory; label: string }> = [
  { value: 'privacy_pii', label: 'Privacy & PII' },
  { value: 'medical_safety', label: 'Medical Safety' },
  { value: 'financial_safety', label: 'Financial Safety' },
  { value: 'inappropriate_language', label: 'Abusive Language' },
  { value: 'unauthorized_promises', label: 'Unauthorized Promises' },
  { value: 'policy_violation', label: 'Policy Compliance' },
];

export function formatScenario(scenario?: string): string {
  if (!scenario) return 'Custom';
  return SCENARIO_LABELS[scenario as ScenarioType] || scenario.replace(/_/g, ' ');
}

export function formatCategory(category?: string): string {
  if (!category) return 'Policy';
  return CATEGORY_LABELS[category] || category.replace(/_/g, ' ');
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function severityTextClass(severity?: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'text-red-700 dark:text-red-400';
    case 'HIGH':
      return 'text-orange-700 dark:text-orange-400';
    case 'MEDIUM':
      return 'text-amber-700 dark:text-amber-400';
    case 'LOW':
    default:
      return 'text-emerald-700 dark:text-emerald-400';
  }
}

export function severitySurfaceClass(severity?: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300';
    case 'HIGH':
      return 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-300';
    case 'MEDIUM':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300';
    case 'LOW':
    default:
      return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
}

export function statusTextClass(status?: ProcessingStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'FAILED':
      return 'text-red-700 dark:text-red-400';
    case 'PROCESSING':
      return 'text-blue-700 dark:text-blue-400';
    case 'PENDING':
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}
