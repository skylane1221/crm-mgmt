import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { FoodosProvider } from './state/FoodosContext';
import { AppShell } from './layouts/AppShell';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { MenuPage } from './features/menu/MenuPage';
import { StockOverviewPage } from './features/inventory/StockOverviewPage';
import { IngredientsPage } from './features/inventory/IngredientsPage';
import { OrdersPage } from './features/orders/OrdersPage';
import { PosPage } from './features/pos/PosPage';
import { KdsPage } from './features/kds/KdsPage';
import { ComingSoonPage } from './features/coming-soon/ComingSoonPage';
import { COMING_SOON_MODULES } from './features/coming-soon/comingSoonRegistry';
import { Card } from './components/ui/Card';
import { Button } from './components/ui/Button';

function NotFoundPage() {
  return (
    <Card className="p-8 max-w-lg">
      <h1 className="text-base font-semibold text-[var(--color-text)]">
        Page not found
      </h1>
      <p className="text-xs text-[var(--color-text-muted)] mt-1">
        The requested route does not exist in FOODOS Phase 1.
      </p>
      <div className="mt-4">
        <Link to="/">
          <Button variant="primary" size="sm">
            Return to Dashboard
          </Button>
        </Link>
      </div>
    </Card>
  );
}

export function App() {
  return (
    <FoodosProvider>
      <BrowserRouter>
        <Routes>
          {/* Standalone full-viewport operational screens */}
          <Route path="/pos" element={<PosPage />} />
          <Route path="/kds" element={<KdsPage />} />

          {/* Standard Backoffice Shell */}
          <Route
            path="/"
            element={
              <AppShell>
                <DashboardPage />
              </AppShell>
            }
          />
          <Route
            path="/orders"
            element={
              <AppShell>
                <OrdersPage />
              </AppShell>
            }
          />
          <Route
            path="/menu"
            element={
              <AppShell>
                <MenuPage />
              </AppShell>
            }
          />
          <Route
            path="/inventory"
            element={
              <AppShell>
                <StockOverviewPage />
              </AppShell>
            }
          />
          <Route
            path="/ingredients"
            element={
              <AppShell>
                <IngredientsPage />
              </AppShell>
            }
          />

          {/* Planned / Coming Soon Modules */}
          {Object.entries(COMING_SOON_MODULES).map(([slug, config]) => (
            <Route
              key={slug}
              path={`/${slug}`}
              element={
                <AppShell>
                  <ComingSoonPage config={config} />
                </AppShell>
              }
            />
          ))}

          <Route
            path="*"
            element={
              <AppShell>
                <NotFoundPage />
              </AppShell>
            }
          />
        </Routes>
      </BrowserRouter>
    </FoodosProvider>
  );
}

export default App;
