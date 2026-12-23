import { useState, type ReactNode } from 'react';
import { Alert, Button, Layout, Menu, Space, Tag, Typography } from 'antd';
import { NAV_ITEMS, navigate, type AdminRoute } from '../router';
import { useAuth } from '../state/AuthContext';
import type { AdminRole } from '../services/types';
import { adminRoleLabel } from '../utils/format';
import { formatAdminError } from '../utils/errors';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

function menuLabel(item: (typeof NAV_ITEMS)[number]): string {
  return item.milestone ? `${item.label} · ${item.milestone}` : item.label;
}

function buildMenuItems(role: AdminRole) {
  const visible = NAV_ITEMS.filter((item) => !item.role || item.role === role);
  return [
    {
      type: 'group' as const,
      key: 'm2-group',
      label: 'M2 运营管理',
      children: visible
        .filter((item) => item.group === 'm2')
        .map((item) => ({ key: item.route, label: menuLabel(item) })),
    },
    {
      type: 'group' as const,
      key: 'm4-group',
      label: 'M4B 举报 · 处置 · 审计',
      children: visible
        .filter((item) => item.group === 'm4')
        .map((item) => ({ key: item.route, label: menuLabel(item) })),
    },
  ];
}

export function AdminLayout({
  route,
  children,
}: {
  route: AdminRoute;
  children: ReactNode;
}) {
  const { admin, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  if (!admin) {
    return null;
  }

  const handleLogout = async () => {
    if (loggingOut) {
      return;
    }
    setLoggingOut(true);
    setLogoutError('');
    try {
      await logout();
    } catch (error) {
      setLogoutError(formatAdminError(error, '退出登录失败，请稍后重试'));
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <Layout className="admin-shell">
      <Header className="admin-header">
        <Space size="middle" className="header-brand">
          <span className="brand-mark">书</span>
          <div>
            <div className="header-title">书巷 · 运营后台</div>
            <Text className="header-subtitle">仅限本校授权运营人员使用</Text>
          </div>
        </Space>
        <Space size="middle" wrap className="header-account">
          <Tag color="gold">M4B 本地联调</Tag>
          <Text strong>{admin.username}</Text>
          <Tag color={admin.role === 'SUPER_ADMIN' ? 'green' : 'blue'}>
            {adminRoleLabel(admin.role)}
          </Tag>
          <Button onClick={() => void handleLogout()} loading={loggingOut} disabled={loggingOut}>
            {loggingOut ? '正在退出…' : '退出登录'}
          </Button>
        </Space>
      </Header>

      {logoutError && (
        <Alert
          className="layout-error"
          type="error"
          showIcon
          message={logoutError}
          closable
          onClose={() => setLogoutError('')}
        />
      )}

      <Layout className="admin-body">
        <Sider width={238} breakpoint="lg" collapsedWidth={0} className="admin-sider">
          <div className="sider-caption">运营工作台</div>
          <Menu
            mode="inline"
            selectedKeys={[route]}
            items={buildMenuItems(admin.role)}
            onClick={({ key }) => navigate(key as AdminRoute)}
            className="admin-menu"
          />
        </Sider>
        <Content className="admin-content">
          <div className="admin-container">{children}</div>
        </Content>
      </Layout>
    </Layout>
  );
}
