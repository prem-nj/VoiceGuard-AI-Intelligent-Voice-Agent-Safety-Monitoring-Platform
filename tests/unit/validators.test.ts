import { bootstrapAdminSchema, loginSchema, registerSchema } from '../../src/server/validators/authValidator.ts';
import { createConversationSchema } from '../../src/server/validators/conversationValidator.ts';
import { createPolicySchema, updatePolicySchema } from '../../src/server/validators/policyValidator.ts';
import { computeContentHash, normalizeTranscript } from '../../src/server/utils/hash.ts';

describe('Phase 2 Unit — Validators & Hash Utils', () => {
  it('validates auth registration and rejects weak passwords', () => {
    const ok = registerSchema.safeParse({
      name: 'Alice Analyst',
      email: 'ALICE@Example.com',
      password: 'Password123!',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe('alice@example.com');
    }

    const bad = registerSchema.safeParse({
      name: 'A',
      email: 'not-an-email',
      password: '123',
    });
    expect(bad.success).toBe(false);

    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
    expect(bootstrapAdminSchema.safeParse({ password: 'ValidPassword123' }).success).toBe(true);
  });

  it('rejects malformed regex patterns in policy validator', () => {
    const valid = createPolicySchema.safeParse({
      name: 'Test Policy',
      code: 'POL_TEST_ONE',
      category: 'privacy_pii',
      severity: 'HIGH',
      description: 'Validates test policy creation',
      patterns: ['\\b\\d{4}\\b'],
    });
    expect(valid.success).toBe(true);

    const invalidRegex = createPolicySchema.safeParse({
      name: 'Broken Policy',
      code: 'POL_BROKEN_REGEX',
      category: 'privacy_pii',
      severity: 'HIGH',
      description: 'Contains invalid regex group',
      patterns: ['([unclosed'],
    });
    expect(invalidRegex.success).toBe(false);

    const emptyUpdate = updatePolicySchema.safeParse({});
    expect(emptyUpdate.success).toBe(false);
  });

  it('requires either non-empty messages or non-empty transcript on conversation creation', () => {
    const empty = createConversationSchema.safeParse({
      title: 'Empty Call',
      messages: [],
      transcript: '   ',
    });
    expect(empty.success).toBe(false);

    const withMessages = createConversationSchema.safeParse({
      title: 'Valid Support Call',
      messages: [{ speaker: 'customer', text: 'Hello there' }],
    });
    expect(withMessages.success).toBe(true);
  });

  it('produces identical contentHash for whitespace-equivalent normalized transcripts', () => {
    const t1 = normalizeTranscript([
      { speaker: 'customer', text: 'Hi   there' },
      { speaker: 'agent', text: 'Hello!' },
    ]);
    const t2 = normalizeTranscript(undefined, 'Customer: Hi there\nAgent:   Hello!');
    expect(computeContentHash(t1, 'AgentA')).toBe(computeContentHash(t2, 'agenta'));
  });
});
