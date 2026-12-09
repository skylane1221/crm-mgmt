import type { FeatureFlagKey, FeatureFlagRecord } from '../../types/domain';

export interface FeatureFlagDefinition {
  key: FeatureFlagKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

/**
 * Product rollout flag definitions per Phase 9 specification.
 * NOTE: Feature flags control product rollouts ONLY and never replace RBAC authorization checks.
 */
export const FEATURE_FLAG_CATALOG: FeatureFlagDefinition[] = [
  {
    key: 'ai_assistant',
    label: 'AI Business Assistant',
    description:
      'Enables the read-only sales/inventory insight assistant (requires analytics & business permissions separately).',
    defaultEnabled: false,
  },
  {
    key: 'advanced_analytics',
    label: 'Advanced Analytics',
    description:
      'Enables unit economics, BOM food cost breakdown, and branch comparison tables.',
    defaultEnabled: true,
  },
  {
    key: 'loyalty_program',
    label: 'Customer Loyalty Wallet',
    description:
      'Exposes points ledger, tier upgrades (Bronze/Silver/Gold), and retention CRM controls.',
    defaultEnabled: true,
  },
  {
    key: 'multi_branch_reporting',
    label: 'Multi-Branch Reporting',
    description:
      'Enables cross-outlet consolidated aggregations and scheduled accounting exports.',
    defaultEnabled: true,
  },
  {
    key: 'custom_dashboards',
    label: 'Custom Dashboards',
    description:
      'Allows authorized owners/admins to prepare saved dashboard layouts.',
    defaultEnabled: false,
  },
];

export function resolveBusinessFeatureFlags(
  businessId: string,
  overrides: Array<Pick<FeatureFlagRecord, 'key' | 'enabled' | 'updatedAt'>>,
): FeatureFlagRecord[] {
  const overrideMap = new Map(overrides.map((o) => [o.key, o]));
  const fallbackTs = new Date().toISOString();

  return FEATURE_FLAG_CATALOG.map((def) => {
    const match = overrideMap.get(def.key);
    return {
      key: def.key,
      label: def.label,
      description: def.description,
      businessId,
      enabled: match ? match.enabled : def.defaultEnabled,
      updatedAt: match?.updatedAt ?? fallbackTs,
    };
  });
}
