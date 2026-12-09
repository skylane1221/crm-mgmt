import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Flag,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Webhook,
} from 'lucide-react';
import { runtimeEnv } from '../../lib/env';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type {
  ScheduledJobRun,
  WebhookEventRecord,
  WebhookProvider,
} from '../../types/domain';
import { buildSystemHealthReport } from '../../services/observability/healthCheckService';
import {
  clearRecentLogs,
  getRecentLogs,
  logger,
  subscribeObservabilityLogs,
  type ObservabilityLogEntry,
} from '../../services/observability/logger';
import { computeWebhookHmacHex } from '../../services/webhooks/webhookProcessor';
import { formatDateTimeShort } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { DataStateNotice } from '../../components/ui/DataStateNotice';

type IntegrationsTab = 'health' | 'webhooks' | 'jobs' | 'flags';

const HEALTH_TONE: Record<string, BadgeTone> = {
  healthy: 'success',
  degraded: 'warning',
  offline: 'danger',
  demo_mode: 'info',
};

const WEBHOOK_STATUS_TONE: Record<WebhookEventRecord['status'], BadgeTone> = {
  processed: 'success',
  retrying: 'warning',
  received: 'info',
  failed: 'danger',
};

export function IntegrationsPage() {
  const {
    dataMode,
    kdsConnectionState,
    lastRealtimeSyncAt,
    selectedBusiness,
    selectedBranch,
    unreadNotificationCount,
    businessFeatureFlags,
    listWebhookEvents,
    simulateWebhookDelivery,
    retryWebhookEvent,
    listJobRuns,
    runOperationalDigest,
    setFeatureFlag,
    getBackendHealthSummary,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'business.manage',
  );

  const [activeTab, setActiveTab] = useState<IntegrationsTab>('health');
  const [providerFilter, setProviderFilter] = useState<WebhookProvider | 'all'>('all');
  const [logs, setLogs] = useState<ObservabilityLogEntry[]>(() => getRecentLogs());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Async ops data state keyed by businessId (no synchronous setState inside useEffect)
  const [reloadTick, setReloadTick] = useState(0);
  const [opsState, setOpsState] = useState<{
    key: string | null;
    webhookEvents: WebhookEventRecord[];
    jobRuns: ScheduledJobRun[];
    backendHealthy: boolean;
    latencyMs: number;
    error: string | null;
  }>({
    key: null,
    webhookEvents: [],
    jobRuns: [],
    backendHealthy: false,
    latencyMs: 0,
    error: null,
  });

  // Action busy flags
  const [runningDigest, setRunningDigest] = useState(false);
  const [retryingEventId, setRetryingEventId] = useState<string | null>(null);
  const [togglingFlagKey, setTogglingFlagKey] = useState<string | null>(null);

  // Demo signed webhook simulator modal
  const [simOpen, setSimOpen] = useState(false);
  const [simProvider, setSimProvider] = useState<WebhookProvider>('razorpay');
  const [simEventType, setSimEventType] = useState('payment.captured');
  const [simEventId, setSimEventId] = useState(
    () => `evt_sim_${Date.now().toString().slice(-6)}`,
  );
  const [simSignedValid, setSimSignedValid] = useState(true);
  const [simSubmitting, setSimSubmitting] = useState(false);

  const requestKey = `${dataMode}::${selectedBusiness.id}::${providerFilter}::${reloadTick}`;

  useEffect(() => {
    const unsubscribe = subscribeObservabilityLogs(() => {
      setLogs(getRecentLogs());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listWebhookEvents(providerFilter),
      listJobRuns(),
      getBackendHealthSummary(),
    ]).then(([whRes, jobRes, healthRes]) => {
      if (cancelled) return;
      const err =
        whRes.error?.message ?? jobRes.error?.message ?? healthRes.error?.message ?? null;
      setOpsState({
        key: requestKey,
        webhookEvents: whRes.data ?? [],
        jobRuns: jobRes.data ?? [],
        backendHealthy: healthRes.data?.databaseHealthy ?? false,
        latencyMs: healthRes.data?.latencyMs ?? 0,
        error: err,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    getBackendHealthSummary,
    listJobRuns,
    listWebhookEvents,
    providerFilter,
    requestKey,
  ]);

  const loadingOps = opsState.key !== requestKey;

  const refreshOps = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const healthReport = useMemo(
    () =>
      buildSystemHealthReport({
        dataMode,
        kdsConnectionState,
        lastRealtimeSyncAt,
        webhookEvents: opsState.webhookEvents,
        jobRuns: opsState.jobRuns,
        unreadNotifications: unreadNotificationCount,
        supabaseDbHealthy: opsState.backendHealthy,
        supabaseLatencyMs: opsState.latencyMs,
      }),
    [
      dataMode,
      kdsConnectionState,
      lastRealtimeSyncAt,
      opsState.backendHealthy,
      opsState.jobRuns,
      opsState.latencyMs,
      opsState.webhookEvents,
      unreadNotificationCount,
    ],
  );

  const enabledFlagCount = useMemo(
    () => businessFeatureFlags.filter((f) => f.enabled).length,
    [businessFeatureFlags],
  );

  const errorLogCount = useMemo(
    () => logs.filter((l) => l.level === 'error' || l.level === 'warn').length,
    [logs],
  );

  const handleRunDigest = async () => {
    setErrorMsg(null);
    setRunningDigest(true);
    const res = await runOperationalDigest('manual');
    setRunningDigest(false);
    if (res.error) {
      setErrorMsg(res.error.message);
      return;
    }
    setFeedback(
      'Completed operational digest & reconciliation sweep. Unread alerts synced cleanly.',
    );
    refreshOps();
  };

  const handleRetryWebhook = async (eventId: string) => {
    setErrorMsg(null);
    setRetryingEventId(eventId);
    const res = await retryWebhookEvent(eventId);
    setRetryingEventId(null);
    if (res.error) {
      setErrorMsg(res.error.message);
      return;
    }
    setFeedback(`Webhook event ${res.data?.externalEventId ?? ''} updated (${res.data?.status}).`);
    refreshOps();
  };

  const handleToggleFlag = async (
    key: (typeof businessFeatureFlags)[number]['key'],
    nextVal: boolean,
  ) => {
    setErrorMsg(null);
    setTogglingFlagKey(key);
    const res = await setFeatureFlag(key, nextVal);
    setTogglingFlagKey(null);
    if (res.error) {
      setErrorMsg(res.error.message);
      return;
    }
    setFeedback(
      `Feature flag "${key}" ${nextVal ? 'enabled' : 'disabled'} for ${selectedBusiness.name}.`,
    );
  };

  const handleEmitTestTelemetry = () => {
    logger.warn('network', 'Diagnostic sample warning for owner@roastandhearth.in', {
      token: 'Bearer sk_live_secret_sample_999',
      phone: '+91 98450 11223',
      routeCheck: '/integrations',
    });
    setFeedback('Logged sanitized diagnostic telemetry event (PII & tokens redacted).');
  };

  const handleSimulateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSimSubmitting(true);

    const demoSigningSecret = 'demo-hmac-dev-key-not-production';
    const rawBody = JSON.stringify({
      event_id: simEventId.trim(),
      event: simEventType,
      business_id: selectedBusiness.id,
      amount_inr: 640,
      email: 'guest.test@example.in',
      secret: 'should-be-redacted',
    });

    const validSig = await computeWebhookHmacHex(demoSigningSecret, rawBody);
    const res = await simulateWebhookDelivery({
      provider: simProvider,
      externalEventId: simEventId.trim(),
      eventType: simEventType,
      rawBody,
      providedSignature: simSignedValid ? validSig : 'deadbeef-tampered-signature',
      signingSecret: demoSigningSecret,
    });

    setSimSubmitting(false);
    setSimOpen(false);
    setSimEventId(`evt_sim_${Date.now().toString().slice(-6)}`);

    if (res.error) {
      setFeedback(`Webhook guard blocked delivery: ${res.error.message}`);
    } else {
      setFeedback(
        `Verified & processed ${simProvider} webhook (${res.data?.externalEventId ?? ''}).`,
      );
    }
    refreshOps();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Integrations, Webhooks & System Health"
        subtitle={`${selectedBusiness.name} · Observability telemetry, verified webhook queue, scheduled digest jobs & feature rollouts`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Edge + Observability Live'
            : 'Observability & Webhook Simulator · Demo Mode'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={refreshOps}>
              <RefreshCw className="h-3.5 w-3.5" />
              Run Health Check
            </Button>
            {canManageBusiness && (
              <Button
                variant="primary"
                size="sm"
                disabled={runningDigest}
                onClick={() => void handleRunDigest()}
              >
                <Play className="h-3.5 w-3.5" />
                {runningDigest ? 'Running Sweep...' : 'Run Digest Job'}
              </Button>
            )}
          </div>
        }
      />

      <DataStateNotice
        loading={loadingOps && opsState.key === null}
        error={opsState.error || errorMsg}
        onRetry={refreshOps}
        onDismiss={() => setErrorMsg(null)}
        loadingLabel="Checking backend health, webhooks, and scheduled jobs..."
      />

      {feedback && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--color-primary)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">System Status</div>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone={HEALTH_TONE[healthReport.overallStatus]} dot>
              {healthReport.overallStatus.replace('_', ' ')}
            </Badge>
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1.5 tabular-nums">
            Env: {runtimeEnv.appEnv} · {healthReport.checks.length} probes
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Webhook Pipeline</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {healthReport.processedWebhooks} ok / {healthReport.failedWebhooks} failed
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            HMAC signature + idempotency guarded
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Scheduled Job Runs</div>
          <div className="text-[22px] font-semibold text-[var(--color-primary)] mt-1 tabular-nums">
            {opsState.jobRuns.length}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Digest &amp; reconciliation sweeps
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">
            Rollout Flags &amp; Logs
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {enabledFlagCount}/{businessFeatureFlags.length} flags · {logs.length} logs
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1 tabular-nums">
            {errorLogCount} warn/error telemetry events
          </div>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <Card className="p-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'health', label: 'Health & Observability', icon: Activity },
            { id: 'webhooks', label: 'Webhooks & Verification', icon: Webhook },
            { id: 'jobs', label: 'Background Jobs & Digests', icon: BellRing },
            { id: 'flags', label: 'Feature Flags', icon: Flag },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-subtle)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </Card>

      {/* TAB 1: Health Checks & Structured Observability */}
      {activeTab === 'health' && (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader
              title="Operational Health Probes"
              subtitle="Zero-secret readiness checks across runtime env, backend API, Realtime KDS, webhooks & background jobs"
              action={
                <Badge tone="neutral">
                  Relay:{' '}
                  {runtimeEnv.observabilityEndpoint
                    ? 'External Relay Active'
                    : 'Local Structured Ring Buffer'}
                </Badge>
              }
            />
            <div className="divide-y divide-[var(--color-border)]">
              {healthReport.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[var(--color-text)]">
                      {chk.label}
                    </div>
                    <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                      {chk.detail}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {chk.latencyMs !== undefined && chk.latencyMs > 0 && (
                      <span className="text-[11px] font-mono text-[var(--color-text-muted)] tabular-nums">
                        {chk.latencyMs} ms
                      </span>
                    )}
                    <Badge tone={HEALTH_TONE[chk.status]} dot>
                      {chk.status.replace('_', ' ')}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="Structured Application Telemetry (Redacted)"
              subtitle="Sensitive tokens, signatures, emails, and phone numbers are redacted before retention or relay"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleEmitTestTelemetry}
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    Test Redacted Log
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => clearRecentLogs()}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </Button>
                </div>
              }
            />
            {logs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                No telemetry events logged in this browser session yet. Click &ldquo;Test Redacted Log&rdquo; or perform operations to verify correlation &amp; PII scrubbing.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                      <th className="py-2 px-4 font-medium">Level</th>
                      <th className="py-2 px-3 font-medium">Category</th>
                      <th className="py-2 px-3 font-medium">Correlation ID</th>
                      <th className="py-2 px-3 font-medium">Message &amp; Redacted Metadata</th>
                      <th className="py-2 px-4 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {logs.slice(0, 25).map((entry) => (
                      <tr key={entry.id} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-2.5 px-4">
                          <Badge
                            tone={
                              entry.level === 'error'
                                ? 'danger'
                                : entry.level === 'warn'
                                  ? 'warning'
                                  : 'info'
                            }
                          >
                            {entry.level.toUpperCase()}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--color-text-subtle)]">
                          {entry.category}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--color-text-muted)]">
                          {entry.correlationId}
                        </td>
                        <td className="py-2.5 px-3 max-w-md">
                          <div className="font-medium text-[var(--color-text)]">
                            {entry.message}
                          </div>
                          {entry.metadata && (
                            <div className="text-[10px] font-mono text-[var(--color-text-muted)] mt-0.5 truncate">
                              {JSON.stringify(entry.metadata)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right text-[11px] text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                          {formatDateTimeShort(entry.timestamp)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: Webhooks & Signature Verification */}
      {activeTab === 'webhooks' && (
        <div className="space-y-4">
          <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'razorpay', 'stripe', 'swiggy', 'zomato', 'lago'] as const).map(
                (prov) => (
                  <button
                    key={prov}
                    type="button"
                    onClick={() => setProviderFilter(prov)}
                    className={`px-2.5 py-1 rounded-[5px] text-xs font-medium capitalize cursor-pointer ${
                      providerFilter === prov
                        ? 'bg-[var(--color-primary)] text-white'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)]'
                    }`}
                  >
                    {prov}
                  </button>
                ),
              )}
            </div>

            {dataMode === 'demo' ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => setSimOpen(true)}
              >
                <Send className="h-3.5 w-3.5" />
                Test Webhook Delivery
              </Button>
            ) : (
              <span className="text-[11px] font-mono text-[var(--color-text-muted)]">
                Edge Endpoint: /functions/v1/webhook-ingest?provider=razorpay
              </span>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Provider</th>
                    <th className="py-2.5 px-3 font-medium">Event &amp; External ID</th>
                    <th className="py-2.5 px-3 font-medium">Signature Check</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Attempts</th>
                    <th className="py-2.5 px-3 font-medium">Correlation</th>
                    <th className="py-2.5 px-3 font-medium">Received</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {opsState.webhookEvents.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-8 text-center text-[var(--color-text-muted)]"
                      >
                        No webhook events recorded for this filter.
                      </td>
                    </tr>
                  ) : (
                    opsState.webhookEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-3 px-4 font-medium capitalize text-[var(--color-text)]">
                          {ev.provider}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-[var(--color-text)]">
                            {ev.eventType}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                            {ev.externalEventId}
                          </div>
                          {ev.errorMessage && (
                            <div className="text-[11px] text-[var(--color-danger)] mt-0.5">
                              {ev.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            tone={ev.signatureValid ? 'success' : 'danger'}
                            dot
                          >
                            {ev.signatureValid ? 'HMAC Verified' : 'Invalid Signature'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={WEBHOOK_STATUS_TONE[ev.status]} dot>
                            {ev.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          {ev.attempts}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-muted)]">
                          {ev.correlationId ?? '—'}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                          {formatDateTimeShort(ev.receivedAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {ev.signatureValid &&
                          (ev.status === 'failed' || ev.status === 'retrying') ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={retryingEventId === ev.id}
                              onClick={() => void handleRetryWebhook(ev.id)}
                            >
                              <RefreshCw className="h-3 w-3" />
                              {retryingEventId === ev.id ? 'Retrying...' : 'Retry'}
                            </Button>
                          ) : !ev.signatureValid ? (
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              Blocked
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--color-success)]">
                              Idempotent OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: Background Jobs & Scheduled Digests */}
      {activeTab === 'jobs' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--color-text)]">
                Scheduled Digest &amp; Reconciliation Sweeps
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Runs <code className="font-mono">run_operational_digest_jobs</code> to scan reorder thresholds, reconcile failed webhooks, and persist TopBar notifications.
              </p>
            </div>
            {canManageBusiness && (
              <Button
                size="sm"
                variant="primary"
                disabled={runningDigest}
                onClick={() => void handleRunDigest()}
              >
                <Play className="h-3.5 w-3.5" />
                {runningDigest ? 'Running Sweep...' : 'Trigger Manual Sweep'}
              </Button>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Job Key</th>
                    <th className="py-2.5 px-3 font-medium">Trigger</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Output Summary</th>
                    <th className="py-2.5 px-4 font-medium text-right">Completed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {opsState.jobRuns.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 text-center text-[var(--color-text-muted)]"
                      >
                        No scheduled job executions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    opsState.jobRuns.map((job) => (
                      <tr key={job.id} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-3 px-4 font-mono text-[11px] font-medium text-[var(--color-text)]">
                          {job.jobKey}
                        </td>
                        <td className="py-3 px-3 capitalize text-[var(--color-text-subtle)]">
                          {job.triggerType}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            tone={job.status === 'completed' ? 'success' : 'warning'}
                            dot
                          >
                            {job.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(job.summary).map(([k, v]) => (
                              <Badge key={k} tone="neutral">
                                {k}: {v}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right text-[11px] text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                          {formatDateTimeShort(job.completedAt ?? job.startedAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: Feature Flags */}
      {activeTab === 'flags' && (
        <div className="space-y-4">
          <div className="rounded-[8px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] px-4 py-3 flex items-start gap-2.5 text-xs text-[var(--color-warning-text)]">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                Rollout Controls Only — Not a Security Boundary
              </div>
              <div className="text-[11px] mt-0.5">
                Feature flags govern gradual product feature rollouts for this tenant. All data access remains strictly enforced by PostgreSQL Row Level Security and RBAC permissions.
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {businessFeatureFlags.map((flag) => (
              <Card key={flag.key} className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--color-text)]">
                      {flag.label}
                    </span>
                    <Badge tone={flag.enabled ? 'success' : 'neutral'}>
                      {flag.enabled ? 'Enabled' : 'Disabled'}
                    </Badge>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                    {flag.key}
                  </div>
                  <p className="text-[11px] text-[var(--color-text-subtle)] leading-relaxed pt-1">
                    {flag.description}
                  </p>
                </div>

                <Button
                  size="sm"
                  variant={flag.enabled ? 'secondary' : 'primary'}
                  disabled={!canManageBusiness || togglingFlagKey === flag.key}
                  onClick={() => void handleToggleFlag(flag.key, !flag.enabled)}
                >
                  {togglingFlagKey === flag.key
                    ? 'Saving...'
                    : flag.enabled
                      ? 'Disable'
                      : 'Enable'}
                </Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Demo Signed Webhook Simulator Modal */}
      <Modal
        open={simOpen}
        onClose={() => setSimOpen(false)}
        title="Test Inbound Webhook Verification"
        subtitle="Exercises Web Crypto HMAC-SHA256 verification, replay idempotency, and PII redaction."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSimOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="sim-webhook-form"
              disabled={simSubmitting}
            >
              {simSubmitting ? 'Verifying...' : 'Dispatch Webhook'}
            </Button>
          </>
        }
      >
        <form id="sim-webhook-form" onSubmit={handleSimulateWebhook} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              Provider
            </label>
            <select
              value={simProvider}
              onChange={(e) => setSimProvider(e.target.value as WebhookProvider)}
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            >
              <option value="razorpay">Razorpay</option>
              <option value="stripe">Stripe</option>
              <option value="swiggy">Swiggy</option>
              <option value="zomato">Zomato</option>
              <option value="lago">Lago (SaaS Billing)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              Event Type
            </label>
            <input
              type="text"
              required
              value={simEventType}
              onChange={(e) => setSimEventType(e.target.value)}
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              External Event ID (reuse ID to test idempotency)
            </label>
            <input
              type="text"
              required
              value={simEventId}
              onChange={(e) => setSimEventId(e.target.value)}
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-mono"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="radio"
                name="sig-mode"
                checked={simSignedValid}
                onChange={() => setSimSignedValid(true)}
              />
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-success)]" />
              <span>Attach valid HMAC-SHA256 signature</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="radio"
                name="sig-mode"
                checked={!simSignedValid}
                onChange={() => setSimSignedValid(false)}
              />
              <AlertTriangle className="h-3.5 w-3.5 text-[var(--color-danger)]" />
              <span>Send forged / tampered signature (expect 401 rejection)</span>
            </label>
          </div>
        </form>
      </Modal>
    </div>
  );
}
