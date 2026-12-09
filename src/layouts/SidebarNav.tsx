import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { SIDEBAR_SECTIONS } from './navigationConfig';
import { useFoodos } from '../state/FoodosContext';
import { useAuthorization } from '../state/AuthorizationContext';

interface SidebarNavProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function SidebarNav({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarNavProps) {
  const { selectedBusiness, selectedBranch, scopedOrders, scopedIngredients } =
    useFoodos();
  const { getPermissionsForScope } = useAuthorization();

  const effectivePerms = getPermissionsForScope(
    selectedBusiness.id,
    selectedBranch ? selectedBranch.id : null,
  );

  const visibleSections = SIDEBAR_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) =>
        !item.requiredPermission || effectivePerms.has(item.requiredPermission),
    ),
  })).filter((section) => section.items.length > 0);

  const activeKitchenCount = scopedOrders.filter(
    (o) =>
      o.kitchenStatus === 'New' ||
      o.kitchenStatus === 'Preparing' ||
      o.kitchenStatus === 'Ready',
  ).length;

  const lowOrOosCount = scopedIngredients.filter(
    (i) => i.quantity <= i.reorderThreshold,
  ).length;

  const renderLinks = (isCollapsed: boolean) => (
    <div className="flex flex-col h-full bg-[var(--color-surface)] border-r border-[var(--color-border)] select-none">
      {/* Brand mark */}
      <div
        className={`flex items-center h-14 border-b border-[var(--color-border)] shrink-0 ${
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-[6px] bg-[var(--color-primary)] text-white flex items-center justify-center text-xs font-bold tracking-tight shrink-0">
            FO
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="text-[14px] font-bold tracking-tight text-[var(--color-text)] leading-none">
                FOODOS
              </div>
              <div className="text-[10px] font-medium text-[var(--color-text-muted)] mt-0.5 tracking-wide uppercase">
                Hospitality ERP
              </div>
            </div>
          )}
        </div>

        {/* Desktop collapse toggle */}
        {!isCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="hidden lg:inline-flex items-center justify-center h-7 w-7 rounded-[5px] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}

        {/* Mobile close button */}
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex items-center justify-center h-7 w-7 rounded-[5px] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {isCollapsed && (
        <div className="hidden lg:flex justify-center py-2 border-b border-[var(--color-border)]">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="inline-flex items-center justify-center h-8 w-8 rounded-[5px] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation Sections */}
      <nav
        aria-label="Primary Sidebar Navigation"
        className="flex-1 overflow-y-auto py-3 px-2 space-y-4"
      >
        {visibleSections.map((section) => (
          <div key={section.title}>
            {!isCollapsed ? (
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold tracking-[0.06em] text-[var(--color-text-muted)] uppercase">
                {section.title}
              </div>
            ) : (
              <div
                className="mx-2 my-1.5 border-t border-[var(--color-border)]"
                aria-hidden="true"
              />
            )}

            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                let countBadge: number | null = null;
                if (item.path === '/orders' || item.path === '/kds') {
                  countBadge = activeKitchenCount > 0 ? activeKitchenCount : null;
                } else if (
                  item.path === '/inventory' ||
                  item.path === '/ingredients'
                ) {
                  countBadge = lowOrOosCount > 0 ? lowOrOosCount : null;
                }

                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/'}
                      onClick={onCloseMobile}
                      title={isCollapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `group flex items-center rounded-[6px] text-[13px] transition-colors ${
                          isCollapsed
                            ? 'justify-center px-2 py-2'
                            : 'justify-between px-2.5 py-1.5'
                        } ${
                          isActive
                            ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-semibold'
                            : 'text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] font-medium'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive
                                  ? 'text-[var(--color-primary)]'
                                  : 'text-[var(--color-text-muted)] group-hover:text-[var(--color-text)]'
                              }`}
                              strokeWidth={1.85}
                            />
                            {!isCollapsed && (
                              <span className="truncate">{item.label}</span>
                            )}
                          </span>

                          {!isCollapsed && countBadge !== null && (
                            <span
                              className={`ml-2 inline-flex items-center justify-center rounded-[4px] px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                                item.path === '/inventory' ||
                                item.path === '/ingredients'
                                  ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning-text)] border border-[var(--color-warning-border)]'
                                  : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border border-[var(--color-border)]'
                              }`}
                            >
                              {countBadge}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer Phase Notice */}
      {!isCollapsed && (
        <div className="border-t border-[var(--color-border)] px-3 py-2.5 bg-[var(--color-surface-subtle)]">
          <div className="flex items-center justify-between text-[11px] text-[var(--color-text-muted)]">
            <span className="font-medium text-[var(--color-text-subtle)]">
              Phase 1 Demo
            </span>
            <span>Local State</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Fixed desktop left sidebar */}
      <aside
        className={`hidden lg:block fixed inset-y-0 left-0 z-30 transition-[width] duration-150 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderLinks(collapsed)}
      </aside>

      {/* Mobile & tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#202923]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[85vw] h-full">
            {renderLinks(false)}
          </aside>
        </div>
      )}
    </>
  );
}
