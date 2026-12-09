import type { WebhookProvider } from '../../types/domain';
import { createCorrelationId, logger, redactSensitiveData } from '../observability/logger';

export interface IncomingWebhookVerificationInput {
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  rawBody: string;
  providedSignature: string;
  signingSecret: string;
  correlationId?: string;
}

export interface WebhookVerificationOutcome {
  signatureValid: boolean;
  correlationId: string;
  sanitizedPayload: Record<string, unknown>;
  errorMessage?: string;
}

/**
 * Constant-time hex string equality to prevent timing side-channel leaks during HMAC verification.
 */
export function constantTimeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (cleanA.length === 0 || cleanA.length !== cleanB.length) return false;
  let diff = 0;
  for (let i = 0; i < cleanA.length; i += 1) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Computes an HMAC-SHA256 hex digest using standard Web Crypto APIs (works in browser, Vitest, and Deno Edge).
 */
export async function computeWebhookHmacHex(
  secret: string,
  rawBody: string,
): Promise<string> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto SubtleCrypto unavailable for webhook HMAC verification.');
  }
  const key = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await cryptoApi.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(rawBody),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verifies incoming webhook signature, redacts sensitive keys before retention,
 * and emits correlated telemetry without logging secrets.
 */
export async function verifyIncomingWebhook(
  input: IncomingWebhookVerificationInput,
): Promise<WebhookVerificationOutcome> {
  const correlationId = input.correlationId ?? createCorrelationId('wh');

  let parsedBody: Record<string, unknown> = {};
  try {
    const candidate = JSON.parse(input.rawBody) as unknown;
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      parsedBody = candidate as Record<string, unknown>;
    }
  } catch {
    logger.warn('webhook', 'Rejected malformed JSON webhook body', {
      provider: input.provider,
      correlationId,
    });
    return {
      signatureValid: false,
      correlationId,
      sanitizedPayload: {},
      errorMessage: 'Malformed JSON webhook body',
    };
  }

  const sanitizedPayload = (redactSensitiveData(parsedBody) ??
    {}) as Record<string, unknown>;

  if (!input.signingSecret || !input.providedSignature.trim()) {
    logger.warn('webhook', 'Rejected webhook missing signature or secret', {
      provider: input.provider,
      externalEventId: input.externalEventId,
      correlationId,
    });
    return {
      signatureValid: false,
      correlationId,
      sanitizedPayload,
      errorMessage: 'Missing webhook signature',
    };
  }

  const normalizedProvided = input.providedSignature.replace(/^sha256=/i, '');
  const expected = await computeWebhookHmacHex(input.signingSecret, input.rawBody);
  const signatureValid = constantTimeEqualHex(normalizedProvided, expected);

  if (!signatureValid) {
    logger.error('webhook', 'Webhook HMAC signature mismatch detected', new Error('Invalid HMAC signature'), {
      correlationId,
      metadata: {
        provider: input.provider,
        externalEventId: input.externalEventId,
        eventType: input.eventType,
      },
    });
    return {
      signatureValid: false,
      correlationId,
      sanitizedPayload,
      errorMessage: 'Invalid webhook signature',
    };
  }

  logger.info('webhook', `Verified incoming ${input.provider} webhook`, {
    correlationId,
    externalEventId: input.externalEventId,
    eventType: input.eventType,
  });

  return {
    signatureValid: true,
    correlationId,
    sanitizedPayload,
  };
}
