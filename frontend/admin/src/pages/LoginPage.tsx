import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Input, Space, Typography } from 'antd';
import { ConnectionCheck } from '../components/ConnectionCheck';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { navigate } from '../router';
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
  validateAdminCredentials,
} from '../utils/validation';

const { Title, Paragraph, Text } = Typography;

export function LoginPage() {
  const { login, notice, clearNotice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const credentials = validateAdminCredentials(username, password);
    if (!credentials.ok) {
      setError(credentials.message);
      return;
    }
    setSubmitting(true);
    setError('');
    clearNotice();
    try {
      await login(credentials.username, credentials.password);
      setPassword('');
      navigate('/verifications', {}, { replace: true, state: null });
    } catch (caught) {
      setError(formatAdminError(caught, '登录失败，请稍后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-aside">
          <div className="login-aside-top">
            <span className="brand-mark brand-mark-lg">书</span>
            <div className="login-aside-brand">
              <span className="login-aside-name">书巷 · 运营后台</span>
              <span className="login-aside-en">SHUXIANG OPERATIONS</span>
            </div>
          </div>

          <div className="login-aside-copy">
            <span className="login-aside-kicker">CAMPUS SECOND-HAND BOOKS</span>
            <h2 className="login-aside-title">
              用一本书，
              <br />
              连接下一位读者。
            </h2>
            <p className="login-aside-text">校内二手书流转平台 · 内部运营管理后台</p>
          </div>

          <div className="login-aside-foot">
            <span className="login-aside-dot" aria-hidden="true" />
            <span>仅限本校授权运营人员使用</span>
          </div>
        </aside>

        <main className="login-main">
          <Card className="login-card">
            <div className="login-head">
              <span className="login-eyebrow">ADMIN CONSOLE</span>
              <Title level={2} className="login-heading">
                管理员登录
              </Title>
              <Paragraph className="hero-copy">
                通过同源代理登录后，服务端只会下发 HttpOnly 会话 Cookie；后台不会把任何管理员令牌写入浏览器本地存储。
              </Paragraph>
            </div>

            {notice && (
              <Alert
                className="page-alert"
                type={notice.includes('已安全退出') ? 'success' : 'info'}
                showIcon
                message={notice}
              />
            )}
            {error && (
              <Alert
                className="page-alert"
                type="error"
                showIcon
                message={error}
                closable
                onClose={() => setError('')}
              />
            )}

            <form className="login-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
              <label className="form-label" htmlFor="admin-username">
                管理员账号
              </label>
              <Input
                id="admin-username"
                size="large"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="请输入管理员账号"
                autoComplete="username"
                maxLength={ADMIN_USERNAME_MAX_LENGTH}
                disabled={submitting}
              />
              <label className="form-label" htmlFor="admin-password">
                密码
              </label>
              <Input.Password
                id="admin-password"
                size="large"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="请输入密码"
                autoComplete="current-password"
                maxLength={ADMIN_PASSWORD_MAX_LENGTH}
                disabled={submitting}
              />
              <Button
                type="primary"
                htmlType="submit"
                size="large"
                block
                loading={submitting}
                disabled={submitting}
                className="login-submit"
              >
                {submitting ? '正在登录…' : '登录运营后台'}
              </Button>
            </form>

            <div className="login-note">
              <Text type="secondary">
                账号由系统管理员统一分配。连续多次登录失败会触发账号临时锁定；如无法登录，请联系系统管理员。
              </Text>
            </div>

            <Space direction="vertical" size="small" className="login-m1">
              <Text strong>服务连通性检查</Text>
              <ConnectionCheck />
            </Space>
          </Card>
          <div className="login-copyright">书巷 · 校内二手书流转平台</div>
        </main>
      </div>
    </div>
  );
}
