import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Code2,
  LayoutGrid,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type {
  DashboardLayoutAst,
  DashboardLayoutScope,
  DashboardWidgetBlock,
  DashboardWidgetProps,
  DashboardWidgetType,
} from '../../types/dashboard';
import {
  createWidgetBlock,
  DASHBOARD_COMPONENT_REGISTRY,
  DEFAULT_DASHBOARD_LAYOUT_AST,
  validateDashboardLayoutAst,
  WIDGET_TYPES,
} from '../../services/dashboards/dashboardLayoutService';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { DataStateNotice } from '../../components/ui/DataStateNotice';
import { DateRangeFilterBar } from '../../components/ui/DateRangeFilterBar';
import { EntitlementGateBanner } from '../../components/billing/EntitlementGateBanner';
import { useAnalyticsReportData } from '../insights/useAnalyticsReportData';
import { DashboardWidgetRenderer } from './DashboardWidgetRenderer';

export function CustomDashboardPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    dateFilter,
    setDateFilter,
    scopedOrders,
    scopedIngredients,
    businessCustomers,
    isFeatureEnabled,
    setFeatureFlag,
    activeDashboardLayout,
    dashboardLayouts,
    saveDashboardLayout,
    resetDashboardLayout,
  } = useFoodos();

  const { hasPermission } = useAuthorization();
  const branchScope = selectedBranch?.id ?? null;
  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    branchScope,
    'business.manage',
  );

  const customDashEnabled = isFeatureEnabled('custom_dashboards');
  const { loading: analyticsLoading, report, error: analyticsError, refresh: refreshAnalytics } =
    useAnalyticsReportData(customDashEnabled);

  const [editMode, setEditMode] = useState(false);
  const [targetScope, setTargetScope] = useState<DashboardLayoutScope>('user');
  const [draftAst, setDraftAst] = useState<DashboardLayoutAst | null>(null);
  const [draftName, setDraftName] = useState('');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const [enablingFlag, setEnablingFlag] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);

  const currentAst = useMemo(
    () => draftAst ?? activeDashboardLayout.layout,
    [activeDashboardLayout.layout, draftAst],
  );

  const currentTitle = draftAst ? draftName : activeDashboardLayout.name;

  const selectedBlock = useMemo(
    () => currentAst.content.find((b) => b.id === selectedBlockId) ?? null,
    [currentAst.content, selectedBlockId],
  );

  const branchScopeLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : `All ${activeBranchIds.length} outlets`;

  const enterEditMode = () => {
    const scopeLayout =
      dashboardLayouts.find((l) => l.scope === targetScope) ??
      activeDashboardLayout;
    setDraftAst(structuredClone(scopeLayout.layout));
    setDraftName(scopeLayout.name);
    setSelectedBlockId(scopeLayout.layout.content[0]?.id ?? null);
    setSaveError(null);
    setEditMode(true);
  };

  const exitEditMode = () => {
    setDraftAst(null);
    setSaveError(null);
    setEditMode(false);
  };

  const handleScopeSwitch = (nextScope: DashboardLayoutScope) => {
    setTargetScope(nextScope);
    const matched = dashboardLayouts.find((l) => l.scope === nextScope);
    if (matched) {
      setDraftAst(structuredClone(matched.layout));
      setDraftName(matched.name);
      setSelectedBlockId(matched.layout.content[0]?.id ?? null);
    }
  };

  const handleAddWidget = (type: DashboardWidgetType) => {
    const base = draftAst ?? structuredClone(activeDashboardLayout.layout);
    if (base.content.length >= 16) {
      setSaveError('Layouts support up to 16 widget blocks.');
      return;
    }
    const created = createWidgetBlock(type);
    setDraftAst({
      ...base,
      content: [...base.content, created],
    });
    setSelectedBlockId(created.id);
    setSaveError(null);
  };

  const handleMoveBlock = (index: number, delta: -1 | 1) => {
    if (!draftAst) return;
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftAst.content.length) return;
    const next = [...draftAst.content];
    const [moved] = next.splice(index, 1);
    next.splice(nextIdx, 0, moved);
    setDraftAst({ ...draftAst, content: next });
  };

  const handleRemoveBlock = (blockId: string) => {
    if (!draftAst) return;
    if (draftAst.content.length <= 1) {
      setSaveError('Dashboard layout must contain at least one widget.');
      return;
    }
    const remaining = draftAst.content.filter((b) => b.id !== blockId);
    setDraftAst({ ...draftAst, content: remaining });
    if (selectedBlockId === blockId) {
      setSelectedBlockId(remaining[0]?.id ?? null);
    }
  };

  const handleUpdateBlockProp = (
    blockId: string,
    patch: Partial<DashboardWidgetProps>,
  ) => {
    if (!draftAst) return;
    setDraftAst({
      ...draftAst,
      content: draftAst.content.map((b) =>
        b.id === blockId ? { ...b, props: { ...b.props, ...patch } } : b,
      ),
    });
  };

  const handleSaveLayout = async () => {
    if (!draftAst) return;
    setSaveError(null);
    const candidateAst: DashboardLayoutAst = {
      ...draftAst,
      root: {
        props: {
          title: draftName.trim() || 'Executive Dashboard',
          columns: 2,
        },
      },
    };
    const check = validateDashboardLayoutAst(candidateAst);
    if (!check.valid || !check.data) {
      setSaveError(check.error ?? 'Layout failed schema validation.');
      return;
    }

    setSaving(true);
    const res = await saveDashboardLayout({
      scope: targetScope,
      name: draftName.trim() || 'Executive Dashboard',
      layout: check.data,
    });
    setSaving(false);

    if (res.error) {
      setSaveError(res.error.message);
      return;
    }

    setFeedback(
      `Saved ${targetScope === 'business' ? 'organization-wide' : 'personal'} layout "${res.data?.name ?? draftName}".`,
    );
    setDraftAst(null);
    setEditMode(false);
  };

  const handleResetDefault = async () => {
    setSaveError(null);
    setResetting(true);
    const res = await resetDashboardLayout(targetScope);
    setResetting(false);
    if (res.error) {
      setSaveError(res.error.message);
      return;
    }
    if (editMode) {
      setDraftAst(structuredClone(DEFAULT_DASHBOARD_LAYOUT_AST));
      setDraftName('Executive Custom Workspace');
    }
    setFeedback(
      `Reset ${targetScope === 'business' ? 'organization-wide' : 'personal'} layout to FOODOS defaults.`,
    );
  };

  const handleEnableFlag = async () => {
    setEnablingFlag(true);
    await setFeatureFlag('custom_dashboards', true);
    setEnablingFlag(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={currentTitle}
        subtitle={`${selectedBusiness.name} · ${branchScopeLabel} · Schema-validated configurable widget workspace`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Persisted Layout AST'
            : 'Puck-Pattern Schema Engine · Verified Widgets'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/">
              <Button variant="secondary" size="sm">
                Standard Dashboard
              </Button>
            </Link>
            {customDashEnabled && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setJsonModalOpen(true)}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Inspect Config AST
                </Button>
                {!editMode ? (
                  <Button variant="primary" size="sm" onClick={enterEditMode}>
                    <Pencil className="h-3.5 w-3.5" />
                    Customize Layout
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" onClick={exitEditMode}>
                    Exit Editor
                  </Button>
                )}
              </>
            )}
          </div>
        }
      />

      <EntitlementGateBanner featureKey="custom_dashboards" />

      {!customDashEnabled ? (
        <Card className="p-6 max-w-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-[8px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] text-[var(--color-warning-text)] flex items-center justify-center shrink-0">
              <LayoutGrid className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--color-text)]">
                  Custom Dashboards Rollout Disabled
                </h2>
                <Badge tone="warning">Feature Flag: custom_dashboards = off</Badge>
              </div>
              <p className="text-xs text-[var(--color-text-muted)] mt-1 leading-relaxed">
                Your role has <code className="font-mono">analytics.read</code> access, while the
                modular dashboard builder is governed by the{' '}
                <code className="font-mono">custom_dashboards</code> rollout flag for{' '}
                <strong>{selectedBusiness.name}</strong>.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2">
            {canManageBusiness ? (
              <Button
                variant="primary"
                size="sm"
                disabled={enablingFlag}
                onClick={() => void handleEnableFlag()}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                {enablingFlag ? 'Enabling Flag...' : 'Enable Custom Dashboards'}
              </Button>
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">
                Ask an Owner or Admin to enable <code className="font-mono">custom_dashboards</code> in Integrations → Feature Flags.
              </span>
            )}
            <Link to="/integrations">
              <Button variant="secondary" size="sm">
                Open Feature Flags
              </Button>
            </Link>
          </div>
        </Card>
      ) : (
        <>
          <DateRangeFilterBar
            dateFilter={dateFilter}
            onChange={setDateFilter}
            rightNote={
              activeDashboardLayout.id === 'default'
                ? 'Active Scope: Built-in Default Layout'
                : `Active Scope: ${activeDashboardLayout.scope === 'business' ? 'Organization Shared' : 'Personal User'} Layout`
            }
          />

          <DataStateNotice
            loading={analyticsLoading && !report}
            error={analyticsError || saveError}
            onRetry={refreshAnalytics}
            onDismiss={() => setSaveError(null)}
            loadingLabel="Loading real workspace analytics for widgets..."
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

          {/* Optional Modular Editor Workbench */}
          {editMode && (
            <Card className="p-4 space-y-4 border-[var(--color-primary-border)]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--color-border)]">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                      Layout Name
                    </label>
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      maxLength={80}
                      className="h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs w-60"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--color-text-muted)] mb-1">
                      Save Target Scope
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleScopeSwitch('user')}
                        className={`h-8.5 px-2.5 rounded-[5px] text-xs font-medium cursor-pointer ${
                          targetScope === 'user'
                            ? 'bg-[var(--color-primary)] text-white'
                            : 'bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text-subtle)]'
                        }`}
                      >
                        Personal Layout
                      </button>
                      <button
                        type="button"
                        disabled={!canManageBusiness}
                        onClick={() => handleScopeSwitch('business')}
                        className={`h-8.5 px-2.5 rounded-[5px] text-xs font-medium inline-flex items-center gap-1 ${
                          targetScope === 'business'
                            ? 'bg-[var(--color-primary)] text-white'
                            : 'bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text-subtle)]'
                        } disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`}
                      >
                        {!canManageBusiness && <Lock className="h-3 w-3" />}
                        Organization Default
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={resetting}
                    onClick={() => void handleResetDefault()}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {resetting ? 'Resetting...' : 'Reset to Default'}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={saving}
                    onClick={() => void handleSaveLayout()}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Saving...' : 'Save Layout'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Registered Widget Component Palette */}
                <div className="lg:col-span-4 space-y-2">
                  <div className="text-xs font-semibold text-[var(--color-text)]">
                    Registered Widgets (8 Trusted Components)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5 max-h-72 overflow-y-auto pr-1">
                    {WIDGET_TYPES.map((type) => {
                      const def = DASHBOARD_COMPONENT_REGISTRY[type];
                      return (
                        <div
                          key={type}
                          className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[var(--color-text)] truncate">
                              {def.label}
                            </div>
                            <div className="text-[10px] text-[var(--color-text-muted)] truncate">
                              {def.category} · {def.defaultProps.span}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleAddWidget(type)}
                          >
                            <Plus className="h-3 w-3" />
                            Add
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Widget Inspector */}
                <div className="lg:col-span-8 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                      <Sliders className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                      Block Property Inspector
                    </span>
                    <span className="text-[11px] text-[var(--color-text-muted)]">
                      Display props only · Business math locked by backend analytics
                    </span>
                  </div>

                  {!selectedBlock ? (
                    <div className="py-8 text-center text-xs text-[var(--color-text-muted)]">
                      Select any widget block below to configure its title, subtitle, grid span, or row limit.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {DASHBOARD_COMPONENT_REGISTRY[selectedBlock.type].editableFields.map(
                        (field) => {
                          const currentVal = selectedBlock.props[field.name];
                          if (field.fieldType === 'select' && field.options) {
                            return (
                              <div key={field.name}>
                                <label className="block text-[11px] font-medium text-[var(--color-text)] mb-1">
                                  {field.label}
                                </label>
                                <select
                                  value={String(currentVal ?? '')}
                                  onChange={(e) =>
                                    handleUpdateBlockProp(selectedBlock.id, {
                                      [field.name]: e.target.value,
                                    })
                                  }
                                  className="w-full h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                                >
                                  {field.options.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          }
                          if (field.fieldType === 'boolean') {
                            return (
                              <label
                                key={field.name}
                                className="flex items-center gap-2 pt-5 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(currentVal ?? true)}
                                  onChange={(e) =>
                                    handleUpdateBlockProp(selectedBlock.id, {
                                      [field.name]: e.target.checked,
                                    })
                                  }
                                />
                                <span>{field.label}</span>
                              </label>
                            );
                          }
                          if (field.fieldType === 'number') {
                            return (
                              <div key={field.name}>
                                <label className="block text-[11px] font-medium text-[var(--color-text)] mb-1">
                                  {field.label}
                                </label>
                                <input
                                  type="number"
                                  min={field.min ?? 1}
                                  max={field.max ?? 12}
                                  value={Number(currentVal ?? 5)}
                                  onChange={(e) =>
                                    handleUpdateBlockProp(selectedBlock.id, {
                                      [field.name]: Math.max(
                                        field.min ?? 1,
                                        Math.min(field.max ?? 12, Number(e.target.value) || 5),
                                      ),
                                    })
                                  }
                                  className="w-full h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                                />
                              </div>
                            );
                          }
                          return (
                            <div key={field.name}>
                              <label className="block text-[11px] font-medium text-[var(--color-text)] mb-1">
                                {field.label}
                              </label>
                              <input
                                type="text"
                                value={String(currentVal ?? '')}
                                onChange={(e) =>
                                  handleUpdateBlockProp(selectedBlock.id, {
                                    [field.name]: e.target.value,
                                  })
                                }
                                className="w-full h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                              />
                            </div>
                          );
                        },
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Rendered Trusted Widget Canvas */}
          {report && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {currentAst.content.map((block: DashboardWidgetBlock, idx: number) => {
                const isSelected = editMode && selectedBlockId === block.id;
                return (
                  <div
                    key={block.id}
                    className={`${
                      block.props.span === 'full' ? 'xl:col-span-2' : 'xl:col-span-1'
                    } ${
                      isSelected
                        ? 'ring-2 ring-[var(--color-primary)] rounded-[8px]'
                        : ''
                    }`}
                  >
                    {editMode && (
                      <div className="mb-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-between gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSelectedBlockId(block.id)}
                          className="font-medium text-[var(--color-text)] hover:text-[var(--color-primary)] cursor-pointer truncate"
                        >
                          {DASHBOARD_COMPONENT_REGISTRY[block.type].label} ·{' '}
                          <span className="text-[var(--color-text-muted)]">
                            {block.props.span}
                          </span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveBlock(idx, -1)}
                            aria-label={`Move ${block.props.title} up`}
                            className="p-1 rounded hover:bg-[var(--color-surface-subtle)] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === currentAst.content.length - 1}
                            onClick={() => handleMoveBlock(idx, 1)}
                            aria-label={`Move ${block.props.title} down`}
                            className="p-1 rounded hover:bg-[var(--color-surface-subtle)] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveBlock(block.id)}
                            aria-label={`Remove ${block.props.title}`}
                            className="p-1 rounded text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    <DashboardWidgetRenderer
                      block={block}
                      data={{
                        report,
                        orders: scopedOrders,
                        ingredients: scopedIngredients,
                        customers: businessCustomers,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Read-only Config AST Modal */}
      <Modal
        open={jsonModalOpen}
        onClose={() => setJsonModalOpen(false)}
        title="Stored Dashboard Configuration AST"
        subtitle="Zod-validated Puck-compatible layout payload stored per user/business in dashboard_layouts."
        maxWidthClass="max-w-xl"
      >
        <pre className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-[11px] font-mono overflow-x-auto max-h-96">
          {JSON.stringify(currentAst, null, 2)}
        </pre>
      </Modal>
    </div>
  );
}
