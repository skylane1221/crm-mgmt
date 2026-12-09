export type DashboardWidgetType =
  | 'RevenueOverview'
  | 'OrderVolume'
  | 'TopProducts'
  | 'LowStockAlerts'
  | 'BranchComparison'
  | 'ProfitTrends'
  | 'KitchenPerformance'
  | 'CustomerMetrics';

export type DashboardWidgetSpan = 'full' | 'half';

export interface DashboardWidgetProps {
  title: string;
  subtitle?: string;
  span: DashboardWidgetSpan;
  limit?: number;
  showChannelMix?: boolean;
}

export interface DashboardWidgetBlock {
  id: string;
  type: DashboardWidgetType;
  props: DashboardWidgetProps;
}

export interface DashboardLayoutAst {
  root: {
    props: {
      title: string;
      columns: 2;
    };
  };
  content: DashboardWidgetBlock[];
}

export type DashboardLayoutScope = 'user' | 'business';

export interface SavedDashboardLayout {
  id: string;
  businessId: string;
  scope: DashboardLayoutScope;
  userId?: string;
  name: string;
  schemaVersion: number;
  layout: DashboardLayoutAst;
  updatedAt: string;
}
