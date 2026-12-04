import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, CheckCircle2, Clock } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';

export interface ComingSoonModuleConfig {
  title: string;
  section: string;
  description: string;
  icon: LucideIcon;
  plannedScope: string[];
  relatedActiveRoute?: {
    label: string;
    to: string;
  };
}

export function ComingSoonPage({ config }: { config: ComingSoonModuleConfig }) {
  const Icon = config.icon;

  return (
    <div className="space-y-5">
      <PageHeader
        title={config.title}
        subtitle={`${config.section} module · Scheduled for upcoming release`}
        demoBadgeLabel="Coming Soon · Phase 2+ Roadmap"
      />

      <Card className="p-6 sm:p-8 max-w-3xl">
        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="h-11 w-11 rounded-[8px] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] text-[var(--color-primary)] flex items-center justify-center shrink-0">
            <Icon className="h-5 w-5" />
          </div>

          <div className="flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--color-text)]">
                {config.title} is coming soon
              </h2>
              <Badge tone="warning">
                <Clock className="h-3 w-3" />
                In Development Roadmap
              </Badge>
            </div>

            <p className="text-[13px] text-[var(--color-text-subtle)] leading-relaxed">
              {config.description}
            </p>

            <div className="pt-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
                Planned Capabilities
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {config.plannedScope.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-xs text-[var(--color-text)] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] rounded-[6px] px-3 py-2"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-primary)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2.5">
              <Link to="/">
                <Button variant="primary" size="sm">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Dashboard
                </Button>
              </Link>
              {config.relatedActiveRoute && (
                <Link to={config.relatedActiveRoute.to}>
                  <Button variant="secondary" size="sm">
                    {config.relatedActiveRoute.label}
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
