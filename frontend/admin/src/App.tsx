import { useEffect, type ReactNode } from 'react';
import { Spin } from 'antd';
import { AdminLayout } from './components/AdminLayout';
import { BookingSettingsPage } from './pages/BookingSettingsPage';
import { InviteCodesPage } from './pages/InviteCodesPage';
import { LocationsPage } from './pages/LocationsPage';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { VerificationsPage } from './pages/VerificationsPage';
import {
  canAccessRoute,
  NAV_ITEMS,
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

function ForbiddenPage() {
  return (
    <div className="page-card forbidden-card">
      <div className="forbidden-code">403</div>
      <h1 className="page-heading">无权限访问邀请码管理</h1>
      <p className="page-description">
        邀请码的创建、列表与启停仅超级管理员可见和操作。当前账号无权访问，本页不会请求邀请码接口。
      </p>
    </div>
  );
}

function renderAuthenticatedRoute(route: AdminRoute, role: 'SUPER_ADMIN' | 'OPERATOR'): ReactNode {
  switch (route) {
    case '/verifications':
      return <VerificationsPage />;
    case '/invite-codes':
      return canAccessRoute(route, role) ? <InviteCodesPage /> : <ForbiddenPage />;
    case '/locations':
      return <LocationsPage />;
    case '/booking':
      return <BookingSettingsPage />;
    case '/reports':
    case '/appeals':
    case '/enforcement':
    case '/audit': {
      const item = NAV_ITEMS.find((entry) => entry.route === route);
      return item ? <PlaceholderPage item={item} /> : null;
    }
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
