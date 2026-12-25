import { useState, type ReactNode } from 'react';
import { Alert, Button, Layout, Menu, Tag } from 'antd';
import { NAV_GROUPS, NAV_ITEMS, navigate, type AdminRoute } from '../router';
import { useAuth } from '../state/AuthContext';
import type { AdminRole } from '../services/types';
import { adminRoleLabel } from '../utils/format';
import { formatAdminError } from '../utils/errors';
import { NavIcon } from './NavIcon';

const { Header, Sider, Content } = Layout;

function buildMenuItems(role: AdminRole) {
  const visible = NAV_ITEMS.filter((item) => !item.role || item.role === role);
  return NAV_GROUPS.map((group) => ({
    type: 'group' as const,
    key: group.key,
    label: group.label,
    children: visible
      .filter((item) => item.group === group.key)
      .map((item) => ({
        key: item.route,
        label: item.label,
        icon: <NavIcon route={item.route} />,
      })),
  })).filter((group) => group.children.length > 0);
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

  const activeItem = NAV_ITEMS.find((item) => item.route === route);
  const activeGroup = NAV_GROUPS.find((group) => group.key === activeItem?.group);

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
      <Sider width={244} breakpoint="lg" collapsedWidth={0} className="admin-sider">
        <div className="sider-brand">
          <span className="brand-mark">书</span>
          <div className="sider-brand-text">
            <span className="header-title">书巷 · 运营后台</span>
            <span className="header-subtitle">SHUXIANG OPERATIONS</span>
          </div>
        </div>
        <div className="sider-nav">
          <div className="sider-caption">运营工作台</div>
          <Menu
            mode="inline"
            selectedKeys={[route]}
            items={buildMenuItems(admin.role)}
            onClick={({ key }) => navigate(key as AdminRoute)}
            className="admin-menu"
          />
        </div>
        <div className="sider-footer">
          <span className="sider-status-dot" aria-hidden="true" />
          <span>内部授权使用 · 操作全程留痕</span>
        </div>
      </Sider>

      <Layout className="admin-main">
        <Header className="admin-header">
          <div className="header-context">
            <div className="header-eyebrow">
              运营工作台{activeGroup ? <span className="header-crumb-sep">/</span> : null}
              {activeGroup ? <span className="header-crumb">{activeGroup.label}</span> : null}
            </div>
            <div className="header-page-title">{activeItem?.label ?? '运营工作台'}</div>
          </div>
          <div className="header-account">
            <div className="header-user">
              <span className="header-avatar" aria-hidden="true">
                {admin.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="header-user-text">
                <span className="header-username">{admin.username}</span>
                <span className="header-role">当前登录账号</span>
              </div>
            </div>
            <Tag
              className="header-role-tag"
              color={admin.role === 'SUPER_ADMIN' ? 'green' : 'blue'}
            >
              {adminRoleLabel(admin.role)}
            </Tag>
            <span className="header-divider" aria-hidden="true" />
            <Button
              className="header-logout"
              onClick={() => void handleLogout()}
              loading={loggingOut}
              disabled={loggingOut}
            >
              {loggingOut ? '正在退出…' : '退出登录'}
            </Button>
          </div>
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

        <Content className="admin-content">
          <div className="admin-container">{children}</div>
        </Content>
      </Layout>
    </Layout>
  );
}
