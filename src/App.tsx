import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './state/AuthContext';
import { AuthorizationProvider } from './state/AuthorizationContext';
import { FoodosProvider } from './state/FoodosContext';
import { AppShell } from './layouts/AppShell';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { RequirePermission } from './components/auth/RequirePermission';
import { SignInPage } from './features/auth/SignInPage';
import { SignUpPage } from './features/auth/SignUpPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { OnboardingPage } from './features/onboarding/OnboardingPage';
import { UsersPermissionsPage } from './features/admin/UsersPermissionsPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { MenuPage } from './features/menu/MenuPage';
import { StockOverviewPage } from './features/inventory/StockOverviewPage';
import { IngredientsPage } from './features/inventory/IngredientsPage';
import { RecipesPage } from './features/inventory/RecipesPage';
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
        The requested route does not exist in FOODOS.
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
    <AuthProvider>
      <AuthorizationProvider>
        <FoodosProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Authentication Routes */}
              <Route path="/auth/sign-in" element={<SignInPage />} />
              <Route path="/auth/sign-up" element={<SignUpPage />} />
              <Route
                path="/auth/forgot-password"
                element={<ForgotPasswordPage />}
              />
              <Route
                path="/auth/reset-password"
                element={<ResetPasswordPage />}
              />

              {/* Organization Onboarding */}
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <OnboardingPage />
                  </ProtectedRoute>
                }
              />

              {/* Protected Operational Standalone Screens */}
              <Route
                path="/pos"
                element={
                  <ProtectedRoute>
                    <RequirePermission permission="pos.operate">
                      <PosPage />
                    </RequirePermission>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/kds"
                element={
                  <ProtectedRoute>
                    <RequirePermission permission="kds.read">
                      <KdsPage />
                    </RequirePermission>
                  </ProtectedRoute>
                }
              />

              {/* Protected Backoffice Shell */}
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <DashboardPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="orders.read">
                        <OrdersPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/menu"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="menu.read">
                        <MenuPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="inventory.read">
                        <StockOverviewPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ingredients"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="inventory.read">
                        <IngredientsPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/recipes"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="inventory.read">
                        <RecipesPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users-permissions"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <RequirePermission permission="members.manage">
                        <UsersPermissionsPage />
                      </RequirePermission>
                    </AppShell>
                  </ProtectedRoute>
                }
              />

              {/* Planned / Coming Soon Modules */}
              {Object.entries(COMING_SOON_MODULES).map(([slug, config]) => (
                <Route
                  key={slug}
                  path={`/${slug}`}
                  element={
                    <ProtectedRoute>
                      <AppShell>
                        <ComingSoonPage config={config} />
                      </AppShell>
                    </ProtectedRoute>
                  }
                />
              ))}

              <Route
                path="*"
                element={
                  <ProtectedRoute>
                    <AppShell>
                      <NotFoundPage />
                    </AppShell>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </BrowserRouter>
        </FoodosProvider>
      </AuthorizationProvider>
    </AuthProvider>
  );
}

export default App;
