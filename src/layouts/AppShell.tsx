import { useState, type ReactNode } from 'react';
import { SidebarNav } from './SidebarNav';
import { TopBar } from './TopBar';
import { useFoodos } from '../state/FoodosContext';
import { DataStateNotice } from '../components/ui/DataStateNotice';

export function AppShell({ children }: { children: ReactNode }) {
  const {
    sidebarCollapsed,
    toggleSidebarCollapsed,
    dataStatus,
    dataError,
    mutationError,
    clearMutationError,
    refreshWorkspace,
  } = useFoodos();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-text)]">
      <SidebarNav
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div
        className={`flex flex-col min-h-screen transition-[padding-left] duration-150 ${
          sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-60'
        }`}
      >
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <main className="flex-1 p-4 sm:p-5 lg:p-6 max-w-[1600px] w-full mx-auto space-y-4">
          <DataStateNotice
            loading={dataStatus === 'loading'}
            error={dataError ?? mutationError}
            onRetry={dataError ? () => void refreshWorkspace() : undefined}
            onDismiss={mutationError ? clearMutationError : undefined}
          />
          {children}
        </main>
      </div>
    </div>
  );
}
