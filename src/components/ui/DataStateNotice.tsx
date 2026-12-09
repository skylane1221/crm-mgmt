import { AlertTriangle, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from './Button';

export function DataStateNotice({
  loading = false,
  error = null,
  onRetry,
  onDismiss,
  loadingLabel = 'Loading workspace data...',
}: {
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onDismiss?: () => void;
  loadingLabel?: string;
}) {
  if (!loading && !error) return null;

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-[8px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--color-danger)]"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Unable to complete operation</div>
            <div className="mt-0.5 text-[var(--color-text-subtle)]">{error}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="h-7 w-7 rounded-[5px] inline-flex items-center justify-center hover:bg-black/5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 flex items-center gap-2 text-xs text-[var(--color-text-muted)]"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-primary)]" />
      <span>{loadingLabel}</span>
    </div>
  );
}
