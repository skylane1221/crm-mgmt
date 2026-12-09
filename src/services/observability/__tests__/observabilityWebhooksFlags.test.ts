import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../../repositories/repositoryFactory';
import { buildSystemHealthReport } from '../healthCheckService';
import {
  categorizeError,
  clearRecentLogs,
  getRecentLogs,
  logger,
  redactSensitiveData,
  redactString,
} from '../logger';
import {
  computeWebhookHmacHex,
  constantTimeEqualHex,
  verifyIncomingWebhook,
} from '../../webhooks/webhookProcessor';

describe('Phase 9 observability redaction, signed webhooks, digest jobs, feature flags & health checks', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { pathname: '/integrations' },
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
      },
      configurable: true,
    });
    clearRecentLogs();
    demoRepository.resetSnapshot();
  });

  it('redacts sensitive secrets, tokens, emails, phones, and circular objects in structured logs', () => {
    const circular: Record<string, unknown> = {
      nested: {
        password: 'super-secret-password',
        service_role: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig',
        email: 'owner@cafe.in',
        phone: '+91 98450 11223',
        safeNote: 'Kot ticket printed',
      },
    };
    circular.self = circular;

    const redacted = redactSensitiveData(circular) as {
      nested: Record<string, unknown>;
      self: string;
    };
    expect(redacted.nested.password).toBe('[REDACTED]');
    expect(redacted.nested.service_role).toBe('[REDACTED]');
    expect(redacted.nested.email).toBe('[REDACTED]');
    expect(redacted.nested.phone).toBe('[REDACTED]');
    expect(redacted.nested.safeNote).toBe('Kot ticket printed');
    expect(redacted.self).toBe('[CIRCULAR]');

    expect(
      redactString('Auth Bearer abc.def.ghi failed for aarav@example.in (+91 98450 12345)'),
    ).toBe('Auth Bearer [REDACTED] failed for [REDACTED_EMAIL] ([REDACTED_PHONE])');

    expect(categorizeError(new Error('Permission denied by RLS policy'))).toBe(
      'authorization',
    );
    expect(categorizeError(new Error('Failed to fetch from Supabase'))).toBe(
      'network',
    );

    const entry = logger.error('auth', 'Failed sign-in for staff@cafe.in', {
      code: 'UNAUTHORIZED',
      token: 'Bearer secret-xyz',
    });
    expect(entry.message).not.toContain('staff@cafe.in');
    expect(JSON.stringify(entry.metadata)).not.toContain('secret-xyz');
    expect(getRecentLogs()).toHaveLength(1);
  });

  it('verifies HMAC-SHA256 webhook signatures, prevents replay duplication, and blocks unsigned retries', async () => {
    const repos = getWorkspaceRepositories('demo');
    const secret = 'test-signing-key-phase9';
    const body = JSON.stringify({
      event_id: 'evt_unit_verified_1',
      event: 'payment.captured',
      amount: 420,
      secret: 'raw-key-leak',
    });
    const validSig = await computeWebhookHmacHex(secret, body);
    expect(constantTimeEqualHex(validSig, validSig)).toBe(true);
    expect(constantTimeEqualHex(validSig, `${validSig.slice(0, -1)}0`)).toBe(
      false,
    );

    // Tampered signature rejected
    const badVerify = await verifyIncomingWebhook({
      provider: 'razorpay',
      externalEventId: 'evt_bad_1',
      eventType: 'payment.captured',
      rawBody: body,
      providedSignature: 'tampered',
      signingSecret: secret,
    });
    expect(badVerify.signatureValid).toBe(false);
    expect(badVerify.sanitizedPayload.secret).toBe('[REDACTED]');

    // Deliver signed webhook through repo
    const firstDelivery = await repos.ops.verifyAndRecordWebhook(
      'biz-roast-hearth',
      'System',
      {
        provider: 'razorpay',
        externalEventId: 'evt_unit_verified_1',
        eventType: 'payment.captured',
        rawBody: body,
        providedSignature: validSig,
        signingSecret: secret,
      },
    );
    expect(firstDelivery.error).toBeNull();
    expect(firstDelivery.data?.status).toBe('processed');
    expect(firstDelivery.data?.attempts).toBe(1);

    // Replay same externalEventId -> idempotent return, attempts stays 1
    const replayDelivery = await repos.ops.verifyAndRecordWebhook(
      'biz-roast-hearth',
      'System',
      {
        provider: 'razorpay',
        externalEventId: 'evt_unit_verified_1',
        eventType: 'payment.captured',
        rawBody: body,
        providedSignature: validSig,
        signingSecret: secret,
      },
    );
    expect(replayDelivery.error).toBeNull();
    expect(replayDelivery.data?.id).toBe(firstDelivery.data?.id);
    expect(replayDelivery.data?.attempts).toBe(1);

    // Unsigned seeded event cannot be retried
    const forgedRetry = await repos.ops.retryWebhookEvent(
      'biz-roast-hearth',
      'Owner',
      'wh-zmt-103',
    );
    expect(forgedRetry.error?.code).toBe('FORBIDDEN');

    // Signed failed event can be retried
    const validRetry = await repos.ops.retryWebhookEvent(
      'biz-roast-hearth',
      'Owner',
      'wh-str-104',
    );
    expect(validRetry.error).toBeNull();
    expect(validRetry.data?.status).toBe('processed');
    expect(validRetry.data?.attempts).toBe(2);
  });

  it('runs operational digest jobs, persists notification read state, toggles feature flags & builds health report', async () => {
    const repos = getWorkspaceRepositories('demo');

    const jobRes = await repos.ops.runOperationalDigest(
      'biz-roast-hearth',
      'Aarav Sharma',
      'manual',
    );
    expect(jobRes.error).toBeNull();
    expect(jobRes.data?.status).toBe('completed');

    const notifRes = await repos.ops.listPersistentNotifications(
      'biz-roast-hearth',
      ['br-blr-ind'],
    );
    expect(notifRes.data?.some((n) => n.title.includes('Operational Digest'))).toBe(
      true,
    );

    const markRes = await repos.ops.markPersistentNotificationsRead(
      'biz-roast-hearth',
    );
    expect(markRes.data?.updatedCount).toBeGreaterThan(0);

    const flagRes = await repos.ops.setFeatureFlag(
      'biz-roast-hearth',
      'Aarav Sharma',
      'ai_assistant',
      true,
    );
    expect(flagRes.data?.enabled).toBe(true);

    const listFlags = await repos.ops.listFeatureFlags('biz-roast-hearth');
    expect(
      listFlags.data?.find((f) => f.key === 'ai_assistant')?.enabled,
    ).toBe(true);

    const webhooks = (await repos.ops.listWebhookEvents('biz-roast-hearth')).data ?? [];
    const jobs = (await repos.ops.listJobRuns('biz-roast-hearth')).data ?? [];

    const health = buildSystemHealthReport({
      dataMode: 'supabase',
      kdsConnectionState: 'live',
      lastRealtimeSyncAt: new Date().toISOString(),
      webhookEvents: webhooks,
      jobRuns: jobs,
      unreadNotifications: 0,
      supabaseDbHealthy: true,
      supabaseLatencyMs: 24.5,
    });
    expect(health.checks).toHaveLength(5);
    expect(
      health.checks.find((c) => c.id === 'supabase_backend')?.latencyMs,
    ).toBe(24.5);
  });
});
