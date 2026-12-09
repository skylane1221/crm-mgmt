import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { createCorrelationId, logger } from '../../services/observability/logger';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  correlationId: string | null;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      correlationId: null,
      errorMessage: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const correlationId = createCorrelationId('ui');
    return {
      hasError: true,
      correlationId,
      errorMessage: error.message || 'Unexpected workspace rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const correlationId = this.state.correlationId ?? createCorrelationId('ui');
    logger.error('ui_render', 'React render exception captured by ErrorBoundary', error, {
      correlationId,
      metadata: {
        componentStack: info.componentStack?.slice(0, 600),
      },
    });
  }

  private handleReset = () => {
    this.setState({
      hasError: false,
      correlationId: null,
      errorMessage: null,
    });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center p-6">
        <Card className="max-w-lg w-full p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-[8px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-[var(--color-danger)] flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-[var(--color-text)]">
                Workspace Recovery Required
              </h1>
              <p className="text-xs text-[var(--color-text-muted)] mt-1 leading-relaxed">
                FOODOS encountered an unexpected rendering issue. Telemetry has been sanitized
                and logged locally with correlation ID{' '}
                <code className="font-mono text-[11px] bg-[var(--color-surface-subtle)] px-1.5 py-0.5 rounded border border-[var(--color-border)]">
                  {this.state.correlationId}
                </code>
                .
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs font-mono text-[var(--color-text-subtle)] break-words">
              {this.state.errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--color-border)]">
            <Button variant="primary" size="sm" onClick={this.handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Retry Workspace
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                window.location.href = '/';
              }}
            >
              Return to Dashboard
            </Button>
          </div>
        </Card>
      </div>
    );
  }
}
