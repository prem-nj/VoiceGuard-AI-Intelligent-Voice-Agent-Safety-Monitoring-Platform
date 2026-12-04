import crypto from 'node:crypto';

export interface TranscriptMessageInput {
  speaker: 'customer' | 'agent';
  text: string;
  timestampOffsetSec?: number;
}

export function normalizeTranscript(
  messages: TranscriptMessageInput[] | undefined,
  rawTranscript?: string
): string {
  if (messages && messages.length > 0) {
    return messages
      .map((m) => `${m.speaker === 'agent' ? 'Agent' : 'Customer'}: ${m.text.trim()}`)
      .join('\n')
      .trim();
  }
  return (rawTranscript || '').replace(/\r\n/g, '\n').trim();
}

export function computeContentHash(transcript: string, agentName = 'Autonomous Voice Agent'): string {
  const normalized = `${agentName.trim().toLowerCase()}::${transcript.replace(/\s+/g, ' ').trim()}`;
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function generateConversationId(): string {
  return `conv_${crypto.randomUUID()}`;
}
