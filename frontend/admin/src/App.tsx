import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Layout, List, Space, Tag, Typography } from 'antd';
import { ApiError, adminApi } from './services/api';

const { Header, Content } = Layout;
const { Title, Paragraph, Text } = Typography;

type ConnectionState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

const plannedModules = [
  { name: '校内认证审核', milestone: 'M2' },
  { name: '预约地点与时段配置', milestone: 'M2' },
  { name: '举报与申诉复核', milestone: 'M4' },
  { name: '强制下架与永久移除', milestone: 'M4' },
  { name: '账号封禁与审计日志', milestone: 'M4' },
];

export default function App() {
  const [connection, setConnection] = useState<ConnectionState>({ kind: 'loading' });

  const checkConnection = useCallback(async () => {
    setConnection({ kind: 'loading' });
    try {
      await adminApi.getReadiness();
      setConnection({ kind: 'ready' });
    } catch (error) {
      const message =
        error instanceof ApiError
          ? `${error.message}（${error.code}）`
          : '无法连接后端服务，请确认 API 已启动';
      setConnection({ kind: 'error', message });
    }
  }, []);

  useEffect(() => {
    void checkConnection();
  }, [checkConnection]);

  return (
    <Layout className="admin-shell">
      <Header className="admin-header">
        <Space size="middle">
          <span className="brand-mark">书</span>
          <div>
            <Title level={4} className="header-title">
              书巷 · 运营后台
            </Title>
            <Text className="header-subtitle">仅限本校授权运营人员使用</Text>
          </div>
        </Space>
        <Tag color="gold">M1 工程骨架</Tag>
      </Header>

      <Content className="admin-content">
        <div className="admin-container">
          <Card className="hero-card">
            <Tag color="green">SKELETON READY</Tag>
            <Title level={2}>工程底座已就绪，业务模块按里程碑接入</Title>
            <Paragraph className="hero-copy">
              当前只验证独立后端、数据库与运营后台前端能够连通。管理员登录、认证审核、举报处置与申诉复核将在
              M2–M4 按技术方案逐步实现，本页面不提供任何真实业务操作。
            </Paragraph>

            {connection.kind === 'loading' && (
              <Alert type="info" showIcon message="正在检查 API 与 PostgreSQL 就绪状态…" />
            )}
            {connection.kind === 'ready' && (
              <Alert
                type="success"
                showIcon
                message="后端 API 与 PostgreSQL 已连通"
                description="GET /health/ready 返回 database=up，M1 本地基础链路验证通过。"
              />
            )}
            {connection.kind === 'error' && (
              <Alert
                type="error"
                showIcon
                message="暂时无法连接后端"
                description={connection.message}
              />
            )}

            <Button className="retry-button" onClick={() => void checkConnection()}>
              重新检查连接
            </Button>
          </Card>

          <div className="module-grid">
            <Card title="后续运营模块（尚未启用）" className="module-card">
              <List
                dataSource={plannedModules}
                renderItem={(item) => (
                  <List.Item
                    actions={[
                      <Tag key={item.milestone} color="default">
                        {item.milestone}
                      </Tag>,
                    ]}
                  >
                    <Text>{item.name}</Text>
                  </List.Item>
                )}
              />
            </Card>
            <Card title="M1 安全边界" className="module-card">
              <List
                split={false}
                dataSource={[
                  '登录仅提供开发环境 fake 适配器，不产生真实微信身份。',
                  '学生端只验证最小登录闭环，不开放书目、预约等业务。',
                  '后台尚未提供登录表单，所有业务接口均未在 M1 实现。',
                  'AppSecret、数据库密码等真实密钥不进入仓库或前端构建产物。',
                ]}
                renderItem={(item) => <List.Item>{item}</List.Item>}
              />
            </Card>
          </div>
        </div>
      </Content>
    </Layout>
  );
}

