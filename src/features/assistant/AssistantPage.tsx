import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  GitBranch,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type {
  AiChatMessage,
  AiConversationThread,
} from '../../types/ai';
import {
  processAssistantPrompt,
  recordApprovedActionAudit,
} from '../../services/ai/aiAssistantService';
import { formatDateTimeShort, getIngredientStatus } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EntitlementGateBanner } from '../../components/billing/EntitlementGateBanner';

const THREADS_STORAGE_KEY = 'foodos_ai_threads_v1';

const BASE_QUICK_PROMPTS = [
  {
    label: 'Daily Sales & Revenue',
    prompt: 'Give me a daily sales summary and compare against yesterday',
  },
  {
    label: 'Low-Stock Explanations',
    prompt: 'Explain current low stock items and wastage risks',
  },
  {
    label: 'Top Products & Food Cost',
    prompt: 'Show top-selling products and food cost percentages',
  },
  {
    label: 'Branch Performance',
    prompt: 'Compare branch performance across our outlets',
  },
  {
    label: 'Order Anomalies',
    prompt: 'Detect order anomalies, unpaid tickets, refunds, and kitchen SLA delays',
  },
];

function renderFormattedMessage(text: string) {
  return text.split('\n').map((line, lIdx) => (
    <p key={lIdx} className={lIdx > 0 ? 'mt-2' : undefined}>
      {line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="font-semibold">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={pIdx}
              className="font-mono text-[11px] px-1 py-0.5 rounded bg-black/5"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={pIdx}>{part}</span>;
      })}
    </p>
  ));
}

function createClientRecordId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadSavedThreads(): AiConversationThread[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AiConversationThread[]) : [];
  } catch {
    return [];
  }
}

function saveThreads(threads: AiConversationThread[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      THREADS_STORAGE_KEY,
      JSON.stringify(threads.slice(0, 30)),
    );
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function AssistantPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    businessBranches,
    scopedOrders,
    businessProducts,
    scopedIngredients,
    scopedStockMovements,
    businessRecipes,
    businessCustomers,
    isFeatureEnabled,
    setFeatureFlag,
    cancelOrder,
    refundOrder,
    updateProduct,
    adjustIngredientStock,
  } = useFoodos();

  const { getPermissionsForScope, hasPermission } = useAuthorization();
  const branchScope = selectedBranch ? selectedBranch.id : null;
  const effectivePerms = getPermissionsForScope(selectedBusiness.id, branchScope);
  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    branchScope,
    'business.manage',
  );

  const aiFlagEnabled = isFeatureEnabled('ai_assistant');

  const [threads, setThreads] = useState<AiConversationThread[]>(() =>
    loadSavedThreads(),
  );
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const initial = loadSavedThreads();
    return initial.find((t) => t.businessId === selectedBusiness.id)?.id ?? null;
  });
  const [draftPrompt, setDraftPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [enablingFlag, setEnablingFlag] = useState(false);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const updateAndPersistThreads = (
    updater: (prev: AiConversationThread[]) => AiConversationThread[],
  ) => {
    setThreads((prev) => {
      const next = updater(prev);
      saveThreads(next);
      return next;
    });
  };

  const businessThreads = useMemo(
    () =>
      threads
        .filter((t) => t.businessId === selectedBusiness.id)
        .sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        ),
    [selectedBusiness.id, threads],
  );

  const activeThread = useMemo(
    () =>
      businessThreads.find((t) => t.id === activeThreadId) ??
      businessThreads[0] ??
      null,
    [activeThreadId, businessThreads],
  );

  const branchScopeLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : `All ${activeBranchIds.length} outlets`;

  const quickPrompts = useMemo(() => {
    const restockCandidate =
      scopedIngredients.find((i) => getIngredientStatus(i) !== 'in_stock') ??
      scopedIngredients[0];
    return [
      ...BASE_QUICK_PROMPTS,
      {
        label: 'Propose Restock (Approval)',
        prompt: `Add 5 to ${restockCandidate?.name ?? 'Chikmagalur Espresso Roast Beans'}`,
      },
    ];
  }, [scopedIngredients]);

  const handleCreateNewThread = () => {
    const now = new Date().toISOString();
    const newThread: AiConversationThread = {
      id: createClientRecordId('thr'),
      businessId: selectedBusiness.id,
      branchScopeLabel,
      title: 'New Operations Thread',
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersistThreads((prev) => [newThread, ...prev]);
    setActiveThreadId(newThread.id);
  };

  const handleDeleteThread = (threadId: string) => {
    updateAndPersistThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (activeThreadId === threadId) {
      setActiveThreadId(null);
    }
  };

  const handleBranchConversation = (
    sourceThread: AiConversationThread,
    upToMessageId: string,
  ) => {
    const idx = sourceThread.messages.findIndex((m) => m.id === upToMessageId);
    if (idx < 0) return;
    const now = new Date().toISOString();
    const branched: AiConversationThread = {
      id: createClientRecordId('thr-br'),
      businessId: selectedBusiness.id,
      branchScopeLabel,
      title: `${sourceThread.title} (Branch)`,
      branchedFromTitle: sourceThread.title,
      messages: sourceThread.messages.slice(0, idx + 1),
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersistThreads((prev) => [branched, ...prev]);
    setActiveThreadId(branched.id);
  };

  const handleCopyMessage = async (msg: AiChatMessage) => {
    if (typeof navigator === 'undefined') return;
    await navigator.clipboard?.writeText(msg.content);
    setCopiedMsgId(msg.id);
    window.setTimeout(() => setCopiedMsgId(null), 1800);
  };

  const handleSendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    const now = new Date().toISOString();
    const userMessage: AiChatMessage = {
      id: createClientRecordId('msg-usr'),
      role: 'user',
      content: trimmed,
      timestamp: now,
    };

    let targetThreadId = activeThread?.id ?? '';
    if (!targetThreadId) {
      const created: AiConversationThread = {
        id: createClientRecordId('thr'),
        businessId: selectedBusiness.id,
        branchScopeLabel,
        title: trimmed.slice(0, 46),
        messages: [userMessage],
        createdAt: now,
        updatedAt: now,
      };
      targetThreadId = created.id;
      updateAndPersistThreads((prev) => [created, ...prev]);
      setActiveThreadId(created.id);
    } else {
      updateAndPersistThreads((prev) =>
        prev.map((thr) =>
          thr.id === targetThreadId
            ? {
                ...thr,
                title:
                  thr.messages.length === 0 ? trimmed.slice(0, 46) : thr.title,
                messages: [...thr.messages, userMessage],
                updatedAt: now,
              }
            : thr,
        ),
      );
    }

    setDraftPrompt('');
    setSending(true);

    const assistantMsg = await processAssistantPrompt(trimmed, {
      dataMode,
      business: selectedBusiness,
      branchScopeIds: activeBranchIds,
      branches: businessBranches,
      permissions: effectivePerms,
      orders: scopedOrders,
      products: businessProducts,
      ingredients: scopedIngredients,
      stockMovements: scopedStockMovements,
      recipes: businessRecipes,
      customers: businessCustomers,
    });

    setSending(false);
    const doneNow = new Date().toISOString();

    updateAndPersistThreads((prev) =>
      prev.map((thr) =>
        thr.id === targetThreadId
          ? {
              ...thr,
              messages: [...thr.messages, assistantMsg],
              updatedAt: doneNow,
            }
          : thr,
      ),
    );
  };

  const handleApproveAction = async (
    threadId: string,
    message: AiChatMessage,
  ) => {
    const action = message.pendingAction;
    if (!action) return;

    setExecutingActionId(action.id);
    let outcomeErr: string | null = null;
    let successNote = '';

    if (action.payload.type === 'cancel_order') {
      const res = await cancelOrder(action.payload.orderId, action.payload.reason);
      if (res.error) outcomeErr = res.error.message;
      else successNote = `Cancelled ${action.payload.orderNumber} cleanly.`;
    } else if (action.payload.type === 'refund_order') {
      const res = await refundOrder(
        action.payload.orderId,
        action.payload.amount,
        action.payload.reason,
      );
      if (res.error) outcomeErr = res.error.message;
      else
        successNote = `Processed refund of ₹${action.payload.amount.toFixed(2)} on ${action.payload.orderNumber}.`;
    } else if (action.payload.type === 'update_product_price') {
      const pricePayload = action.payload;
      const targetProd = businessProducts.find(
        (p) => p.id === pricePayload.productId,
      );
      if (!targetProd) {
        outcomeErr = 'Target product no longer available in active catalog.';
      } else {
        const res = await updateProduct(targetProd.id, {
          name: targetProd.name,
          description: targetProd.description,
          category: targetProd.category,
          sku: targetProd.sku,
          price: action.payload.newPrice,
          costPrice: targetProd.costPrice,
          taxCategory: targetProd.taxCategory,
          available: targetProd.available,
          station: targetProd.station,
          imageUrl: targetProd.imageUrl,
          imagePreset: targetProd.imagePreset,
          variants: targetProd.variants,
          addons: targetProd.addons,
        });
        if (res.error) outcomeErr = res.error.message;
        else
          successNote = `Updated ${targetProd.name} catalog price to ₹${action.payload.newPrice}.`;
      }
    } else if (action.payload.type === 'adjust_stock') {
      const res = await adjustIngredientStock({
        ingredientId: action.payload.ingredientId,
        type: action.payload.adjustmentType,
        amount: action.payload.amount,
        reason: action.payload.reason,
      });
      if (res.error) outcomeErr = res.error.message;
      else
        successNote = `Adjusted ${action.payload.ingredientName} stock (${action.payload.adjustmentType} ${action.payload.amount} ${action.payload.unit}) and appended stock ledger movement.`;
    }

    await recordApprovedActionAudit({
      dataMode,
      businessId: selectedBusiness.id,
      branchId: branchScope,
      action,
      status: outcomeErr ? 'failed' : 'succeeded',
      errorMessage: outcomeErr ?? undefined,
    });

    setExecutingActionId(null);

    updateAndPersistThreads((prev) =>
      prev.map((thr) =>
        thr.id === threadId
          ? {
              ...thr,
              messages: thr.messages.map((m) =>
                m.id === message.id
                  ? {
                      ...m,
                      approvalStatus: outcomeErr ? 'failed' : 'executed',
                      approvalNote: outcomeErr ?? successNote,
                    }
                  : m,
              ),
              updatedAt: new Date().toISOString(),
            }
          : thr,
      ),
    );
  };

  const handleRejectAction = (threadId: string, messageId: string) => {
    updateAndPersistThreads((prev) =>
      prev.map((thr) =>
        thr.id === threadId
          ? {
              ...thr,
              messages: thr.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      approvalStatus: 'rejected',
                      approvalNote: 'Rejected by operator prior to execution.',
                    }
                  : m,
              ),
              updatedAt: new Date().toISOString(),
            }
          : thr,
      ),
    );
  };

  const handleEnableAiFlag = async () => {
    setEnablingFlag(true);
    await setFeatureFlag('ai_assistant', true);
    setEnablingFlag(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Operations Assistant"
        subtitle={`${selectedBusiness.name} · ${branchScopeLabel} · RBAC-scoped analytics & human-approved action tools`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Edge + Audit Logged'
            : 'Controlled Tool Engine · Human Approval Gate'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/integrations">
              <Button variant="secondary" size="sm">
                Feature Flags &amp; Audit
              </Button>
            </Link>
            {aiFlagEnabled && (
              <Button variant="primary" size="sm" onClick={handleCreateNewThread}>
                <MessageSquarePlus className="h-3.5 w-3.5" />
                New Conversation
              </Button>
            )}
          </div>
        }
      />

      <EntitlementGateBanner featureKey="ai_assistant" />

      {!aiFlagEnabled ? (
        <Card className="p-6 max-w-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-[8px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] text-[var(--color-warning-text)] flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--color-text)]">
                  AI Assistant Rollout Flag Disabled
                </h2>
                <Badge tone="warning">Feature Flag: ai_assistant = off</Badge>
              </div>
              <p className="text-xs text-[var(--color-text-muted)] mt-1 leading-relaxed">
                Your role has <code className="font-mono">analytics.read</code> authorization,
                but the <code className="font-mono">ai_assistant</code> product rollout flag is
                currently disabled for <strong>{selectedBusiness.name}</strong>.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2">
            {canManageBusiness ? (
              <Button
                variant="primary"
                size="sm"
                disabled={enablingFlag}
                onClick={() => void handleEnableAiFlag()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {enablingFlag ? 'Enabling Flag...' : 'Enable AI Assistant Rollout'}
              </Button>
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">
                Ask a Business Owner or Admin to enable <code className="font-mono">ai_assistant</code> under Integrations → Feature Flags.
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Conversation History Rail */}
          <Card className="lg:col-span-3 overflow-hidden">
            <div className="px-3.5 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--color-text)]">
                Conversations ({businessThreads.length})
              </span>
              <button
                type="button"
                onClick={handleCreateNewThread}
                aria-label="New AI thread"
                className="text-xs font-medium text-[var(--color-primary)] hover:underline cursor-pointer"
              >
                + New
              </button>
            </div>

            <div className="divide-y divide-[var(--color-border)] max-h-[540px] overflow-y-auto">
              {businessThreads.length === 0 ? (
                <div className="p-5 text-center text-[11px] text-[var(--color-text-muted)]">
                  Ask a question below or pick a quick operational prompt to begin.
                </div>
              ) : (
                businessThreads.map((thr) => {
                  const selected = activeThread?.id === thr.id;
                  return (
                    <div
                      key={thr.id}
                      className={`px-3.5 py-2.5 flex items-start justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-[var(--color-primary-soft)]'
                          : 'hover:bg-[var(--color-surface-subtle)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveThreadId(thr.id)}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="text-xs font-medium text-[var(--color-text)] truncate">
                          {thr.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-[var(--color-text-muted)]">
                          <span>{thr.messages.length} msgs</span>
                          <span>·</span>
                          <span>{thr.branchScopeLabel}</span>
                          {thr.branchedFromTitle && (
                            <Badge tone="neutral">Branched</Badge>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteThread(thr.id)}
                        aria-label={`Delete thread ${thr.title}`}
                        className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </Card>

          {/* Main Thread Workspace */}
          <Card className="lg:col-span-9 flex flex-col min-h-[580px] overflow-hidden">
            {/* Security / Scope Bar */}
            <div className="px-4 py-2.5 border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 text-[var(--color-text-subtle)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                <span>
                  Scoped to <strong>{branchScopeLabel}</strong> · Tools require explicit RBAC checks; mutations require human confirmation
                </span>
              </div>
              <Badge tone="primary">{effectivePerms.size} active permissions</Badge>
            </div>

            {/* Quick Operational Prompts */}
            <div className="px-4 py-2.5 border-b border-[var(--color-border)] flex flex-wrap gap-1.5">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSendPrompt(qp.prompt)}
                  className="px-2.5 py-1 rounded-[5px] border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] text-[11px] font-medium text-[var(--color-text-subtle)] cursor-pointer"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            {/* Message Stream */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {!activeThread || activeThread.messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 max-w-md mx-auto space-y-2.5">
                  <div className="h-11 w-11 rounded-[10px] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] text-[var(--color-primary)] flex items-center justify-center">
                    <Bot className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-[var(--color-text)]">
                    FOODOS Operations &amp; Analytics Assistant
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                    Ask for daily sales comparisons, low-stock root causes, product Food Cost %, branch comparisons, order anomalies, or propose an order/inventory action for human review.
                  </p>
                </div>
              ) : (
                activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${
                      msg.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-[8px] px-4 py-3 text-xs space-y-3 ${
                        msg.role === 'user'
                          ? 'bg-[var(--color-primary)] text-white'
                          : 'bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text)] w-full'
                      }`}
                    >
                      <div className="leading-relaxed">
                        {msg.role === 'user'
                          ? msg.content
                          : renderFormattedMessage(msg.content)}
                      </div>

                      {/* Structured Tool Call Outputs */}
                      {msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="space-y-3 pt-1">
                          {msg.toolCalls.map((tc) => (
                            <div
                              key={tc.id}
                              className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                                  <Badge
                                    tone={
                                      tc.status === 'succeeded'
                                        ? 'success'
                                        : 'danger'
                                    }
                                    dot
                                  >
                                    {tc.toolName}
                                  </Badge>
                                  <span className="text-[var(--color-text-muted)]">
                                    ({tc.requiredPermission})
                                  </span>
                                </div>
                                <span className="text-[10px] text-[var(--color-text-muted)]">
                                  {tc.summary}
                                </span>
                              </div>

                              {tc.kpis && tc.kpis.length > 0 && (
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  {tc.kpis.map((kpi) => (
                                    <div
                                      key={kpi.label}
                                      className="rounded-[5px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2"
                                    >
                                      <div className="text-[10px] text-[var(--color-text-muted)]">
                                        {kpi.label}
                                      </div>
                                      <div className="text-sm font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                                        {kpi.value}
                                      </div>
                                      {kpi.note && (
                                        <div className="text-[10px] text-[var(--color-text-muted)] truncate">
                                          {kpi.note}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {tc.columns && tc.rows && tc.rows.length > 0 && (
                                <div className="overflow-x-auto rounded-[5px] border border-[var(--color-border)]">
                                  <table className="w-full text-left border-collapse text-[11px]">
                                    <thead>
                                      <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                                        {tc.columns.map((col) => (
                                          <th key={col} className="py-1.5 px-2.5 font-medium">
                                            {col}
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--color-border)]">
                                      {tc.rows.map((row, idx) => (
                                        <tr key={idx}>
                                          {row.map((cell, cIdx) => (
                                            <td
                                              key={cIdx}
                                              className="py-1.5 px-2.5 tabular-nums text-[var(--color-text)]"
                                            >
                                              {cell}
                                            </td>
                                          ))}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Explicit Human Approval Gate */}
                      {msg.pendingAction && (
                        <div className="rounded-[6px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] p-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--color-warning-text)] flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Human Approval Required · {msg.pendingAction.title}
                            </span>
                            <Badge tone="neutral">
                              Perm: {msg.pendingAction.requiredPermission}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-[var(--color-text-subtle)]">
                            {msg.pendingAction.description}
                          </p>

                          {msg.approvalStatus === 'pending' ? (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={executingActionId === msg.pendingAction.id}
                                onClick={() =>
                                  void handleApproveAction(activeThread.id, msg)
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {executingActionId === msg.pendingAction.id
                                  ? 'Executing...'
                                  : 'Approve & Execute'}
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={executingActionId === msg.pendingAction.id}
                                onClick={() =>
                                  handleRejectAction(activeThread.id, msg.id)
                                }
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                              <Badge
                                tone={
                                  msg.approvalStatus === 'executed'
                                    ? 'success'
                                    : msg.approvalStatus === 'failed'
                                      ? 'danger'
                                      : 'neutral'
                                }
                                dot
                              >
                                {msg.approvalStatus}
                              </Badge>
                              {msg.approvalNote && (
                                <span className="text-[var(--color-text)]">
                                  {msg.approvalNote}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Message Footer Actions */}
                      <div
                        className={`flex items-center justify-between gap-2 pt-1 text-[10px] ${
                          msg.role === 'user'
                            ? 'text-white/80'
                            : 'text-[var(--color-text-muted)]'
                        }`}
                      >
                        <span>{formatDateTimeShort(msg.timestamp)}</span>
                        {msg.role === 'assistant' && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg)}
                              className="inline-flex items-center gap-1 hover:text-[var(--color-text)] cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  Copy
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleBranchConversation(activeThread, msg.id)
                              }
                              className="inline-flex items-center gap-1 hover:text-[var(--color-text)] cursor-pointer"
                            >
                              <GitBranch className="h-3 w-3" />
                              Branch thread
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}

              {sending && (
                <div className="text-xs text-[var(--color-text-muted)] italic">
                  Querying authorized business telemetry...
                </div>
              )}
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendPrompt(draftPrompt);
              }}
              className="p-3 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={draftPrompt}
                onChange={(e) => setDraftPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendPrompt(draftPrompt);
                  }
                }}
                placeholder="Ask about today's sales, low-stock ingredients, branch comparison, order anomalies, or propose an approved action (e.g. 'Add 5 to Arabica Espresso Beans')..."
                aria-label="Ask FOODOS AI Assistant"
                className="flex-1 resize-none rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-2.5 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-primary)]"
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={sending || !draftPrompt.trim()}
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
