import { useEffect, type ReactNode } from 'react';
import { Spin } from 'antd';
import { AdminLayout } from './components/AdminLayout';
import { AppealsPage } from './pages/AppealsPage';
import { AuditPage } from './pages/AuditPage';
import { BookingSettingsPage } from './pages/BookingSettingsPage';
import { EnforcementPage } from './pages/EnforcementPage';
import { InviteCodesPage } from './pages/InviteCodesPage';
import { LocationsPage } from './pages/LocationsPage';
import { LoginPage } from './pages/LoginPage';
import { ReportsPage } from './pages/ReportsPage';
import { VerificationsPage } from './pages/VerificationsPage';
import {
  canAccessRoute,
  navigate,
  useHashRoute,
  type AdminRoute,
} from './router';
import { AuthProvider, useAuth } from './state/AuthContext';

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

function renderAuthenticatedRoute(route: AdminRoute, role: 'SUPER_ADMIN' | 'OPERATOR'): ReactNode {
  switch (route) {
    case '/verifications':
      return <VerificationsPage />;
    case '/invite-codes':
      return canAccessRoute(route, role) ? <InviteCodesPage /> : <ForbiddenPage title="无权限访问邀请码管理" description="邀请码的创建、列表与启停仅超级管理员可见和操作。当前账号无权访问，本页不会请求邀请码接口。" />;
    case '/locations':
      return <LocationsPage />;
    case '/booking':
      return <BookingSettingsPage />;
    case '/reports':
      return <ReportsPage />;
    case '/appeals':
      return <AppealsPage />;
    case '/enforcement':
      return canAccessRoute(route, role) ? <EnforcementPage /> : <ForbiddenPage title="无权限访问账号治理" description="封禁/解封仅超级管理员可执行。当前账号无权访问，本页不会请求任何账号治理接口。" />;
    case '/audit':
      return <AuditPage />;
    default:
      return null;
  }
}

function AppRoutes() {
  const route = useHashRoute();
  const { status, admin } = useAuth();

  useEffect(() => {
    if (status === 'checking') {
      return;
    }
    if (status === 'anonymous' && route !== '/login') {
      navigate('/login');
      return;
    }
    if (status === 'authenticated' && route === '/login') {
      navigate('/verifications');
    }
  }, [status, route]);

  if (status === 'checking') {
    return <BootScreen text="正在通过 /admin/auth/me 恢复管理员会话…" />;
  }
  if (status === 'anonymous' || !admin) {
    return <LoginPage />;
  }
  if (route === '/login') {
    return <BootScreen text="登录成功，正在进入运营后台…" />;
  }

  return (
    <AdminLayout route={route}>{renderAuthenticatedRoute(route, admin.role)}</AdminLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
