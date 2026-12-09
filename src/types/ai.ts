import type { PermissionCode } from './auth';

export type AiToolName =
  | 'get_daily_sales'
  | 'get_branch_performance'
  | 'get_low_stock_items'
  | 'get_top_selling_products'
  | 'get_order_details'
  | 'generate_sales_report'
  | 'detect_order_anomalies';

export interface AiToolKpi {
  label: string;
  value: string;
  note?: string;
}

export interface AiToolInvocation {
  id: string;
  toolName: AiToolName;
  requiredPermission: PermissionCode;
  status: 'succeeded' | 'denied' | 'error';
  summary: string;
  kpis?: AiToolKpi[];
  columns?: string[];
  rows?: Array<Array<string | number>>;
  executedAt: string;
}

export type AiMutatingPayload =
  | {
      type: 'cancel_order';
      orderId: string;
      orderNumber: string;
      reason: string;
    }
  | {
      type: 'refund_order';
      orderId: string;
      orderNumber: string;
      amount: number;
      reason: string;
    }
  | {
      type: 'update_product_price';
      productId: string;
      productName: string;
      oldPrice: number;
      newPrice: number;
    }
  | {
      type: 'adjust_stock';
      ingredientId: string;
      ingredientName: string;
      unit: string;
      adjustmentType: 'add' | 'deduct' | 'set';
      amount: number;
      reason: string;
    };

export interface AiPendingAction {
  id: string;
  title: string;
  description: string;
  requiredPermission: PermissionCode;
  targetLabel: string;
  payload: AiMutatingPayload;
}

export type AiApprovalStatus =
  | 'none'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'executed'
  | 'failed';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolCalls?: AiToolInvocation[];
  pendingAction?: AiPendingAction;
  approvalStatus?: AiApprovalStatus;
  approvalNote?: string;
}

export interface AiConversationThread {
  id: string;
  businessId: string;
  branchScopeLabel: string;
  title: string;
  branchedFromTitle?: string;
  messages: AiChatMessage[];
  createdAt: string;
  updatedAt: string;
}
