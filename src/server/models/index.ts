import { User } from './User.ts';
import { Policy } from './Policy.ts';
import { Conversation } from './Conversation.ts';
import { Analysis } from './Analysis.ts';
import { Alert } from './Alert.ts';
import { AnalysisJob } from './AnalysisJob.ts';
import { AuditLog } from './AuditLog.ts';

export { User, Policy, Conversation, Analysis, Alert, AnalysisJob, AuditLog };

export async function syncAllIndexes(): Promise<void> {
  await Promise.all([
    User.syncIndexes(),
    Policy.syncIndexes(),
    Conversation.syncIndexes(),
    Analysis.syncIndexes(),
    Alert.syncIndexes(),
    AnalysisJob.syncIndexes(),
    AuditLog.syncIndexes(),
  ]);
}
