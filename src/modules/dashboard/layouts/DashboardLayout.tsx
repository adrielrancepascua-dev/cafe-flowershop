import { Suspense, useEffect } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useFlowerAuth } from '../../../lib/auth/FlowerAuthContext';
import { formatFlowerRoleLabel } from '../../flowers/shared/types/auth';
import FlowerMobileNav, { FlowerDesktopSidebarHeader } from '../../flowers/shared/components/FlowerMobileNav';
import FlowerBrandLogo from '../../flowers/shared/components/FlowerBrandLogo';
import DemoModeBanner from '../../flowers/shared/components/DemoModeBanner';
import { applyFlowerPrintSettings, readFlowerPrintSettings } from '../../flowers/shared/utils/flower-print-settings';

const FLOWER_LINKS = [
  { label: 'Home', to: '/dashboard/flowers' },
  { label: 'Orders', to: '/dashboard/flowers/orders' },
  { label: 'Online orders', to: '/dashboard/flowers/online-orders' },
  { label: 'Inventory', to: '/dashboard/flowers/inventory' },
  { label: 'Daily count', to: '/dashboard/flowers/daily-count' },
  { label: 'Attendance', to: '/dashboard/flowers/attendance' },
  { label: 'Expenses', to: '/dashboard/flowers/expenses' },
  { label: 'Reports', to: '/dashboard/flowers/reports' },
  { label: 'Supplies', to: '/dashboard/flowers/supplies', adminOnly: true },
  { label: 'Team', to: '/dashboard/flowers/team', adminOnly: true },
  { label: 'Products', to: '/dashboard/flowers/products', adminOnly: true },
];

export default function DashboardLayout() {
  const { user, isAdmin, signOut } = useFlowerAuth();
  const dashboardLinks = FLOWER_LINKS.filter((link) => !link.adminOnly || isAdmin);

  useEffect(() => {
    applyFlowerPrintSettings(readFlowerPrintSettings());
  }, []);

  // Pages load on demand; warm the two busiest ones once the browser is idle so taps feel instant.
  useEffect(() => {
    const warm = () => {
      void import('../../flowers/dashboard/pages/FlowerOrdersPage');
      void import('../../flowers/dashboard/pages/FlowerReportsPage');
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) {
      idle(warm);
      return;
    }
    const timer = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="flower-dashboard min-h-screen bg-gradient-to-b from-brand-cream via-brand-light to-brand-beige/30 font-sans text-brand-dark">
      <header className="sticky top-0 z-40 border-b border-brand-muted/40 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 lg:px-8">
          <FlowerBrandLogo size="sm" subtitle="Back office" className="min-w-0 flex-1" />
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-full bg-brand-beige/80 px-3 py-1 text-xs font-medium text-brand-brown sm:inline">
              {user?.display_name}
              {user?.branch_name ? ` · ${user.branch_name}` : ''} ·{' '}
              {formatFlowerRoleLabel(user?.role ?? 'staff')}
            </span>
            <button type="button" onClick={() => void signOut()} className="flower-btn-secondary px-3 py-1.5 text-xs">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-3 py-4 sm:gap-6 sm:px-6 sm:py-6 lg:grid-cols-[220px_1fr] lg:px-8">
        <aside className="hidden h-fit lg:block">
          <div className="flower-card sticky top-[76px] p-3">
            <FlowerDesktopSidebarHeader />
            <nav className="flex flex-col gap-0.5">
              {dashboardLinks.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end={link.to === '/dashboard/flowers'}
                  className={({ isActive }) =>
                    `rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                      isActive
                        ? 'bg-brand-brown text-white shadow-sm'
                        : 'text-brand-brown hover:bg-brand-beige/80'
                    }`
                  }
                >
                  {link.label}
                </NavLink>
              ))}
            </nav>
          </div>
        </aside>

        <main className="flower-card min-h-[60vh] min-w-0 overflow-x-hidden p-4 pb-24 sm:p-6 lg:mb-0 lg:pb-6">
          <DemoModeBanner />
          <Suspense
            fallback={
              <div className="space-y-3" aria-busy="true" aria-label="Loading">
                <div className="h-6 w-40 animate-pulse rounded-lg bg-brand-beige/70" />
                <div className="h-32 animate-pulse rounded-2xl bg-brand-beige/40" />
                <div className="h-32 animate-pulse rounded-2xl bg-brand-beige/40" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>

      <FlowerMobileNav />
    </div>
  );
}
