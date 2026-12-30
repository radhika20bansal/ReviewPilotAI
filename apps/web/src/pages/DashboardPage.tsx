import {
  BugOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  FileSearchOutlined,
} from "@ant-design/icons";
import { Col, Row, Typography } from "antd";
import { HealthStatusCard } from "../components/HealthStatusCard";
import { PageHeader } from "../components/PageHeader";
import { StatCard } from "../components/StatCard";

export function DashboardPage() {
  return (
    <section>
      <PageHeader
        title="Welcome to ReviewPilot"
        description="ReviewPilot analyses GitHub pull requests with specialised checks for bugs, security, performance, and code quality."
      />

      <Typography.Paragraph className="dashboard-intro">
        Use this workspace to inspect repositories, follow pull request reviews, and
        track findings over time. Live review metrics will appear here once summary
        endpoints are available.
      </Typography.Paragraph>

      <Row gutter={[16, 16]} className="dashboard-stats">
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            title="Total reviews"
            icon={<FileSearchOutlined />}
            unavailableHint="A review summary endpoint is not available yet."
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            title="Completed reviews"
            icon={<CheckCircleOutlined />}
            unavailableHint="Completed review counts are not available yet."
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            title="Findings"
            icon={<BugOutlined />}
            unavailableHint="Finding totals are not available yet."
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            title="Repositories"
            icon={<DatabaseOutlined />}
            unavailableHint="Repository totals are not available yet."
          />
        </Col>
      </Row>

      <HealthStatusCard />
    </section>
  );
}
