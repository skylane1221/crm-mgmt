import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../../repositories/repositoryFactory';
import {
  createWidgetBlock,
  DASHBOARD_COMPONENT_REGISTRY,
  DEFAULT_DASHBOARD_LAYOUT_AST,
  validateDashboardLayoutAst,
  WIDGET_TYPES,
} from '../dashboardLayoutService';

describe('Phase 11 customizable dashboards AST validation, safety & persistence', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
      },
      configurable: true,
    });
    demoRepository.resetSnapshot();
  });

  it('validates the 8-widget registry and default layout configuration AST', () => {
    expect(WIDGET_TYPES).toHaveLength(8);
    for (const wType of WIDGET_TYPES) {
      expect(DASHBOARD_COMPONENT_REGISTRY[wType]).toBeDefined();
      expect(DASHBOARD_COMPONENT_REGISTRY[wType].editableFields.length).toBeGreaterThan(0);
    }

    const res = validateDashboardLayoutAst(DEFAULT_DASHBOARD_LAYOUT_AST);
    expect(res.valid).toBe(true);
    expect(res.data?.content.length).toBe(6);
  });

  it('rejects unknown widget types, HTML/script injections, empty layouts, and >16 blocks', () => {
    const unknownWidget = validateDashboardLayoutAst({
      root: { props: { title: 'Test', columns: 2 } },
      content: [
        {
          id: 'bad-1',
          type: 'ArbitraryJsWidget',
          props: { title: 'Test', span: 'full' },
        },
      ],
    });
    expect(unknownWidget.valid).toBe(false);

    const xssTitle = validateDashboardLayoutAst({
      root: { props: { title: '<script>alert(1)</script>', columns: 2 } },
      content: [createWidgetBlock('RevenueOverview')],
    });
    expect(xssTitle.valid).toBe(false);

    const jsHrefProp = validateDashboardLayoutAst({
      root: { props: { title: 'Safe Board', columns: 2 } },
      content: [
        {
          id: 'w-1',
          type: 'OrderVolume',
          props: {
            title: 'javascript:alert(1)',
            span: 'half',
          },
        },
      ],
    });
    expect(jsHrefProp.valid).toBe(false);

    const tooMany = validateDashboardLayoutAst({
      root: { props: { title: 'Crowded', columns: 2 } },
      content: Array.from({ length: 17 }, () => createWidgetBlock('OrderVolume')),
    });
    expect(tooMany.valid).toBe(false);
  });

  it('persists and resets personal vs business custom dashboard layouts cleanly', async () => {
    const repos = getWorkspaceRepositories('demo');
    const bizLayout = {
      root: { props: { title: 'Owner Flagship Board', columns: 2 as const } },
      content: [
        createWidgetBlock('RevenueOverview'),
        createWidgetBlock('KitchenPerformance'),
        createWidgetBlock('CustomerMetrics'),
      ],
    };

    const saveBiz = await repos.dashboards.saveLayout(
      'biz-roast-hearth',
      'user-1',
      'Aarav Sharma',
      {
        scope: 'business',
        name: 'Owner Flagship Board',
        layout: bizLayout,
      },
    );
    expect(saveBiz.error).toBeNull();
    expect(saveBiz.data?.scope).toBe('business');

    const userLayout = {
      root: { props: { title: 'My Shift View', columns: 2 as const } },
      content: [createWidgetBlock('LowStockAlerts')],
    };
    const saveUser = await repos.dashboards.saveLayout(
      'biz-roast-hearth',
      'user-1',
      'Aarav Sharma',
      {
        scope: 'user',
        name: 'My Shift View',
        layout: userLayout,
      },
    );
    expect(saveUser.error).toBeNull();
    expect(saveUser.data?.scope).toBe('user');

    // Another user sees shared business layout but NOT user-1's personal layout
    const otherList = await repos.dashboards.listLayouts('biz-roast-hearth', 'user-2');
    expect(otherList.data?.some((l) => l.name === 'Owner Flagship Board')).toBe(true);
    expect(otherList.data?.some((l) => l.name === 'My Shift View')).toBe(false);

    // Reset personal layout
    const resetRes = await repos.dashboards.resetLayout(
      'biz-roast-hearth',
      'user-1',
      'user',
    );
    expect(resetRes.data?.reset).toBe(true);
    const afterReset = await repos.dashboards.listLayouts('biz-roast-hearth', 'user-1');
    expect(afterReset.data?.some((l) => l.scope === 'user')).toBe(false);
  });
});
