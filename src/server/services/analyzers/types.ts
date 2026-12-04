import { IPolicy } from '../../models/Policy.ts';
import { ValidatedAnalysisOutput } from '../../validators/analysisValidator.ts';

export type AnalyzerMode = 'auto' | 'gemini' | 'rule-based' | 'tiered';
export type AnalyzerProviderName = 'gemini' | 'rule-based';

export interface AnalyzerContext {
  conversationId: string;
  transcript: string;
  agentName: string;
  policies: IPolicy[];
}

export interface AnalyzerExecutionResult {
  output: ValidatedAnalysisOutput;
  latencyMs: number;
  attempts: number;
}

export interface AnalyzerProvider {
  readonly name: AnalyzerProviderName;
  readonly modelName: string;
  analyze(ctx: AnalyzerContext): Promise<AnalyzerExecutionResult>;
}
