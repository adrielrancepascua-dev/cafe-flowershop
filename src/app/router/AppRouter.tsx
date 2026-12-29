import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import DashboardLayout from '../../modules/dashboard/layouts/DashboardLayout';
const FlowersAdminHome = lazy(() => import('../../modules/flowers/dashboard/pages/FlowersAdminHome'));
const FlowerOrdersPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerOrdersPage'));
const FlowerOnlineOrdersPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerOnlineOrdersPage'));
const FlowerProductsPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerProductsPage'));
const FlowerInventoryPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerInventoryPage'));
const FlowerDailyInventoryPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerDailyInventoryPage'));
const FlowerSuppliesPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerSuppliesPage'));
const FlowerExpensesPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerExpensesPage'));
const FlowerReportsPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerReportsPage'));
const FlowerAttendancePage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerAttendancePage'));
const FlowerTeamPage = lazy(() => import('../../modules/flowers/dashboard/pages/FlowerTeamPage'));
import RequireStaffOnboarding from '../../modules/flowers/dashboard/components/RequireStaffOnboarding';
import FlowerLoginPage from '../../modules/flowers/dashboard/pages/FlowerLoginPage';
import RequireFlowerAuth from '../../modules/flowers/dashboard/components/RequireFlowerAuth';

export default function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<FlowerLoginPage />} />

        <Route
          path="/dashboard"
          element={
            <RequireFlowerAuth>
              <RequireStaffOnboarding>
                <DashboardLayout />
              </RequireStaffOnboarding>
            </RequireFlowerAuth>
          }
        >
          <Route index element={<Navigate to="/dashboard/flowers" replace />} />
          <Route path="flowers" element={<FlowersAdminHome />} />
          <Route path="flowers/orders" element={<FlowerOrdersPage />} />
          <Route path="flowers/online-orders" element={<FlowerOnlineOrdersPage />} />
          <Route path="flowers/products" element={<FlowerProductsPage />} />
          <Route path="flowers/inventory" element={<FlowerInventoryPage />} />
          <Route path="flowers/daily-count" element={<FlowerDailyInventoryPage />} />
          <Route path="flowers/supplies" element={<FlowerSuppliesPage />} />
          <Route path="flowers/expenses" element={<FlowerExpensesPage />} />
          <Route path="flowers/reports" element={<FlowerReportsPage />} />
          <Route path="flowers/attendance" element={<FlowerAttendancePage />} />
          <Route path="flowers/team" element={<FlowerTeamPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard/flowers" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
