import { Card, Result, Space, Tag, Typography } from 'antd';
import type { NavItem } from '../router';

const { Paragraph, Text } = Typography;

export function PlaceholderPage({ item }: { item: NavItem }) {
  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">{item.label}</h1>
            <p className="page-description">M4 运营能力 · 静态占位</p>
          </div>
          <Tag color="orange">后续开放 · {item.milestone}</Tag>
        </div>
      </Card>
      <Card className="page-card placeholder-card">
        <Result
          status="info"
          title={`${item.label} · 后续开放`}
          subTitle={item.description}
          extra={null}
        />
        <div className="placeholder-explain">
          <Paragraph>
            当前页面只用于明确展示后续规划，<strong>不会调用任何不存在的接口</strong>，也不会展示伪造的举报、申诉、处置或审计数据。
          </Paragraph>
          <Paragraph>
            后端已在 M2 记录管理员登录、认证审核、邀请码、地点与预约设置等最小审计日志，但审计查询接口尚未开放，因此此处不提供查询表单。
          </Paragraph>
          <Text type="secondary">
            请通过左侧“M2 已接入真实接口”菜单使用当前可联调的功能。
          </Text>
        </div>
      </Card>
    </Space>
  );
}
