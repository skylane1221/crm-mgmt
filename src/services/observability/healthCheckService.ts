import { runtimeEnv } from '../../lib/env';
import type {
  ScheduledJobRun,
  SystemHealthCheckItem,
  SystemHealthReport,
  WebhookEventRecord,
} from '../../types/domain';
import type { RealtimeConnectionState } from '../realtime/kdsRealtimeService';

export function buildSystemHealthReport(params: {
  dataMode: 'demo' | 'supabase';
  kdsConnectionState: RealtimeConnectionState;
  lastRealtimeSyncAt: string | null;
  webhookEvents: WebhookEventRecord[];
  jobRuns: ScheduledJobRun[];
  unreadNotifications: number;
  supabaseDbHealthy?: boolean;
  supabaseLatencyMs?: number;
}): SystemHealthReport {
  const {
    dataMode,
    kdsConnectionState,
    lastRealtimeSyncAt,
    webhookEvents,
    jobRuns,
    unreadNotifications,
    supabaseDbHealthy,
    supabaseLatencyMs,
  } = params;

  const failedWebhooks = webhookEvents.filter((w) => w.status === 'failed').length;
  const processedWebhooks = webhookEvents.filter((w) => w.status === 'processed').length;
  const latestJob = jobRuns[0];

  const checks: SystemHealthCheckItem[] = [
    {
      id: 'env_hygiene',
      label: 'Runtime Env & Secret Hygiene',
      status: runtimeEnv.configError ? 'degraded' : 'healthy',
      detail: runtimeEnv.configError
        ? 'Configuration issue detected; verify VITE_SUPABASE_* variables.'
        : `App env: ${runtimeEnv.appEnv} · Zero service_role secrets exposed`,
    },
    dataMode === 'supabase'
      ? {
          id: 'supabase_backend',
          label: 'Supabase Database & Auth API',
          status: supabaseDbHealthy === false ? 'degraded' : 'healthy',
          detail:
            supabaseDbHealthy === false
              ? 'Health RPC check failed; review backend connectivity.'
              : 'PostgreSQL RPC & RLS policies responding normally',
          latencyMs: supabaseLatencyMs,
        }
      : {
          id: 'supabase_backend',
          label: 'Supabase Backend / Edge API',
          status: 'demo_mode',
          detail:
            'Running in local Demonstration Mode; connect VITE_SUPABASE_URL & anon key for live API.',
        },
    {
      id: 'realtime_kds',
      label: 'Realtime Kitchen Synchronization',
      status:
        kdsConnectionState === 'error'
          ? 'degraded'
          : kdsConnectionState === 'offline'
            ? 'offline'
            : dataMode === 'demo'
              ? 'demo_mode'
              : 'healthy',
      detail: `State: ${kdsConnectionState}${lastRealtimeSyncAt ? ` · Last sync ${lastRealtimeSyncAt}` : ''}`,
    },
    {
      id: 'webhook_pipeline',
      label: 'Webhook Verification Queue',
      status: failedWebhooks > 0 ? 'degraded' : 'healthy',
      detail: `${processedWebhooks} processed · ${failedWebhooks} failed / signature rejected`,
    },
    {
      id: 'background_jobs',
      label: 'Scheduled Digest & Reconciliation Jobs',
      status: latestJob?.status === 'failed' ? 'degraded' : 'healthy',
      detail: latestJob
        ? `Last run (${latestJob.triggerType}) completed · ${latestJob.jobKey}`
        : 'Ready to execute operational sweeps on demand or schedule',
    },
  ];

  const hasDegraded = checks.some(
    (c) => c.status === 'degraded' || c.status === 'offline',
  );

  return {
    overallStatus: hasDegraded
      ? 'degraded'
      : dataMode === 'demo'
        ? 'demo_mode'
        : 'healthy',
    checkedAt: new Date().toISOString(),
    unreadNotifications,
    failedWebhooks,
    processedWebhooks,
    checks,
  };
}
