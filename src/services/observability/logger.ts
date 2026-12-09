import { runtimeEnv, type AppEnvironment } from '../../lib/env';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type ErrorCategory =
  | 'auth'
  | 'authorization'
  | 'validation'
  | 'network'
  | 'database'
  | 'webhook'
  | 'ui_render'
  | 'background_job'
  | 'unknown';

export interface ObservabilityLogEntry {
  id: string;
  timestamp: string;
  environment: AppEnvironment;
  level: LogLevel;
  category: ErrorCategory | 'system' | 'pos' | 'kds' | 'inventory';
  message: string;
  correlationId: string;
  route?: string;
  businessId?: string;
  branchId?: string;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /password|passcode|secret|token|authorization|apikey|api_key|service_role|signature|card|cvv|pin|otp|email|phone|gstin|token_hash|rawtoken|cookie|session/i;

const MAX_RETAINED_LOGS = 100;

let sessionCorrelationId: string | null = null;
const logBuffer: ObservabilityLogEntry[] = [];
const listeners = new Set<() => void>();
let globalCaptureInstalled = false;

export function createCorrelationId(prefix = 'cor'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${randomPart}`;
}

export function getSessionCorrelationId(): string {
  if (!sessionCorrelationId) {
    sessionCorrelationId = createCorrelationId('ses');
  }
  return sessionCorrelationId;
}

export function redactString(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[REDACTED_JWT]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/(?:\+?\d[\d\s-]{8,}\d)/g, '[REDACTED_PHONE]');
}

export function redactSensitiveData(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 6) return '[MAX_DEPTH]';

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveData(item, depth + 1, seen));
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) return '[CIRCULAR]';
    seen.add(obj);

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1, seen);
      }
    }
    return out;
  }

  return String(value);
}

export function categorizeError(err: unknown, hint?: ErrorCategory): ErrorCategory {
  if (hint) return hint;
  const raw =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object' && err !== null && 'code' in err
        ? `${String((err as { code?: unknown }).code ?? '')} ${String((err as { message?: unknown }).message ?? '')}`
        : String(err ?? '');

  const lower = raw.toLowerCase();
  if (lower.includes('unauthorized') || lower.includes('jwt') || lower.includes('session')) {
    return 'auth';
  }
  if (lower.includes('forbidden') || lower.includes('permission') || lower.includes('rls')) {
    return 'authorization';
  }
  if (lower.includes('validation') || lower.includes('invalid') || lower.includes('zod')) {
    return 'validation';
  }
  if (lower.includes('webhook') || lower.includes('signature') || lower.includes('hmac')) {
    return 'webhook';
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('timeout') || lower.includes('offline')) {
    return 'network';
  }
  if (lower.includes('postgres') || lower.includes('constraint') || lower.includes('sql') || lower.includes('rpc')) {
    return 'database';
  }
  return 'unknown';
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function forwardToObservabilityRelay(entry: ObservabilityLogEntry) {
  const endpoint = runtimeEnv.observabilityEndpoint;
  if (!endpoint || (entry.level !== 'error' && entry.level !== 'warn')) {
    return;
  }
  try {
    const body = JSON.stringify(entry);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(
        endpoint,
        new Blob([body], { type: 'application/json' }),
      );
      return;
    }
    if (typeof fetch === 'function') {
      void fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => undefined);
    }
  } catch {
    // Telemetry forwarding must never throw into application flows
  }
}

export function recordStructuredLog(params: {
  level: LogLevel;
  category: ObservabilityLogEntry['category'];
  message: string;
  correlationId?: string;
  businessId?: string;
  branchId?: string;
  metadata?: Record<string, unknown>;
}): ObservabilityLogEntry {
  const entry: ObservabilityLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    environment: runtimeEnv.appEnv,
    level: params.level,
    category: params.category,
    message: redactString(params.message),
    correlationId: params.correlationId ?? getSessionCorrelationId(),
    route:
      typeof window !== 'undefined' ? window.location?.pathname : undefined,
    businessId: params.businessId,
    branchId: params.branchId,
    metadata: params.metadata
      ? (redactSensitiveData(params.metadata) as Record<string, unknown>)
      : undefined,
  };

  logBuffer.unshift(entry);
  if (logBuffer.length > MAX_RETAINED_LOGS) {
    logBuffer.length = MAX_RETAINED_LOGS;
  }
  notifyListeners();

  forwardToObservabilityRelay(entry);
  return entry;
}

export const logger = {
  debug(
    category: ObservabilityLogEntry['category'],
    message: string,
    metadata?: Record<string, unknown>,
  ) {
    return recordStructuredLog({ level: 'debug', category, message, metadata });
  },
  info(
    category: ObservabilityLogEntry['category'],
    message: string,
    metadata?: Record<string, unknown>,
  ) {
    return recordStructuredLog({ level: 'info', category, message, metadata });
  },
  warn(
    category: ObservabilityLogEntry['category'],
    message: string,
    metadata?: Record<string, unknown>,
  ) {
    return recordStructuredLog({ level: 'warn', category, message, metadata });
  },
  error(
    category: ErrorCategory,
    message: string,
    error?: unknown,
    extra?: { businessId?: string; branchId?: string; correlationId?: string; metadata?: Record<string, unknown> },
  ) {
    const resolvedCategory = categorizeError(error, category === 'unknown' ? undefined : category);
    return recordStructuredLog({
      level: 'error',
      category: resolvedCategory,
      message,
      correlationId: extra?.correlationId,
      businessId: extra?.businessId,
      branchId: extra?.branchId,
      metadata: {
        ...extra?.metadata,
        errorDetail: redactSensitiveData(error),
      },
    });
  },
};

export function getRecentLogs(): ObservabilityLogEntry[] {
  return [...logBuffer];
}

export function clearRecentLogs(): void {
  logBuffer.length = 0;
  notifyListeners();
}

export function subscribeObservabilityLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installGlobalErrorHandlers(): void {
  if (globalCaptureInstalled || typeof window === 'undefined') return;
  globalCaptureInstalled = true;

  window.addEventListener('error', (event) => {
    logger.error('ui_render', event.message || 'Unhandled window error', event.error, {
      metadata: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      },
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    logger.error('unknown', 'Unhandled promise rejection', event.reason);
  });
}
