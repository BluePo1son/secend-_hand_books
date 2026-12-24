import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Spin } from 'antd';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { AdminLayout } from './components/AdminLayout';
import {
  canAccessRoute,
  navigate,
  useHashLocation,
  type AdminRoute,
  type RouteQuery,
} from './router';
import { AuthProvider, useAuth } from './state/AuthContext';

const LoginPage = lazy(() => import('./pages/LoginPage').then((module) => ({ default: module.LoginPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage').then((module) => ({ default: module.OverviewPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then((module) => ({ default: module.UsersPage })));
const ListingsPage = lazy(() => import('./pages/ListingsPage').then((module) => ({ default: module.ListingsPage })));
const ReservationsPage = lazy(() => import('./pages/ReservationsPage').then((module) => ({ default: module.ReservationsPage })));
const VerificationsPage = lazy(() => import('./pages/VerificationsPage').then((module) => ({ default: module.VerificationsPage })));
const InviteCodesPage = lazy(() => import('./pages/InviteCodesPage').then((module) => ({ default: module.InviteCodesPage })));
const LocationsPage = lazy(() => import('./pages/LocationsPage').then((module) => ({ default: module.LocationsPage })));
const BookingSettingsPage = lazy(() => import('./pages/BookingSettingsPage').then((module) => ({ default: module.BookingSettingsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((module) => ({ default: module.ReportsPage })));
const AppealsPage = lazy(() => import('./pages/AppealsPage').then((module) => ({ default: module.AppealsPage })));
const EnforcementPage = lazy(() => import('./pages/EnforcementPage').then((module) => ({ default: module.EnforcementPage })));
const AuditPage = lazy(() => import('./pages/AuditPage').then((module) => ({ default: module.AuditPage })));

function BootScreen({ text }: { text: string }) {
  return (
    <div className="boot-screen">
      <span className="brand-mark">书</span>
      <Spin size="large" />
      <p>{text}</p>
    </div>
  );
}

function ForbiddenPage({ title, description }: { title: string; description: string }) {
  return (
    <div className="page-card forbidden-card">
      <div className="forbidden-code">403</div>
      <h1 className="page-heading">{title}</h1>
      <p className="page-description">{description}</p>
    </div>
  );
}

function renderAuthenticatedRoute(
  route: AdminRoute,
  role: 'SUPER_ADMIN' | 'OPERATOR',
  query: RouteQuery,
): ReactNode {
  switch (route) {
    case '/overview':
      return <OverviewPage query={query} />;
    case '/users':
      return <UsersPage query={query} />;
    case '/listings':
      return <ListingsPage query={query} />;
    case '/reservations':
      return <ReservationsPage query={query} />;
    case '/verifications':
      return <VerificationsPage query={query} />;
    case '/invite-codes':
      return canAccessRoute(route, role) ? <InviteCodesPage query={query} /> : <ForbiddenPage title="无权限访问邀请码管理" description="邀请码的创建、列表与启停仅超级管理员可见和操作。当前账号无权访问，本页不会请求邀请码接口。" />;
    case '/locations':
      return <LocationsPage query={query} />;
    case '/booking':
      return <BookingSettingsPage />;
    case '/reports':
      return <ReportsPage query={query} />;
    case '/appeals':
      return <AppealsPage query={query} />;
    case '/enforcement':
      return canAccessRoute(route, role) ? <EnforcementPage query={query} /> : <ForbiddenPage title="无权限访问账号治理" description="封禁/解封仅超级管理员可执行。当前账号无权访问，本页不会请求任何账号治理接口。" />;
    case '/audit':
      return <AuditPage query={query} />;
    default:
      return null;
  }
}

function AppRoutes() {
  const { route, query } = useHashLocation();
  const { status, admin } = useAuth();

  useEffect(() => {
    if (status === 'checking') {
      return;
    }
    if (status === 'anonymous' && route !== '/login') {
      navigate('/login', {}, { replace: true, state: null });
      return;
    }
    if (status === 'authenticated' && route === '/login') {
      navigate('/verifications', {}, { replace: true, state: null });
    }
  }, [status, route]);

  if (status === 'checking') {
    return <BootScreen text="正在恢复管理员会话…" />;
  }
  if (status === 'anonymous' || !admin) {
    return <LoginPage />;
  }
  if (route === '/login') {
    return <BootScreen text="登录成功，正在进入运营后台…" />;
  }

  return (
    <AdminLayout route={route}>
      {renderAuthenticatedRoute(route, admin.role, query)}
    </AdminLayout>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <Suspense fallback={<BootScreen text="正在加载页面…" />}>
          <AppRoutes />
        </Suspense>
      </AuthProvider>
    </AppErrorBoundary>
  );
}
