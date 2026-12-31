import {
  BugOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DatabaseOutlined,
  FileSearchOutlined,
  PullRequestOutlined,
} from "@ant-design/icons";
import { Card, Col, Row, Skeleton } from "antd";
import { DashboardAgents } from "../components/DashboardAgents";
import { DashboardQuickActions } from "../components/DashboardQuickActions";
import { DashboardRecentReviews } from "../components/DashboardRecentReviews";
import { DashboardSeverity } from "../components/DashboardSeverity";
import { ErrorState } from "../components/ErrorState";
import { HealthStatusCard } from "../components/HealthStatusCard";
import { RefreshButton } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader } from "../components/PageHeader";
import { StatCard } from "../components/StatCard";
import { useDashboardOverview, useDashboardRecentReviews } from "../hooks/useDashboard";
import { APP_ROUTES } from "../navigation";
import { describeLoadDashboardError } from "../utils/dashboard-errors";

function DashboardStatsSkeleton() {
  return (
    <Row gutter={[16, 16]} className="dashboard-stats" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <Col xs={24} sm={12} xl={8} key={index}>
          <StatCard title="Loading statistic" icon={<FileSearchOutlined />} loading />
        </Col>
      ))}
    </Row>
  );
}

function DashboardSectionSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true">
      <Card className="dashboard-section-card">
        <Skeleton active paragraph={{ rows: 4 }} />
      </Card>
    </div>
  );
}

export function DashboardPage() {
  const overviewQuery = useDashboardOverview();
  const recentQuery = useDashboardRecentReviews();
  const overview = overviewQuery.data;
  const recentReviews = recentQuery.data;
  const overviewFailure = overviewQuery.error
    ? describeLoadDashboardError(overviewQuery.error, "dashboard statistics")
    : null;
  const recentFailure = recentQuery.error
    ? describeLoadDashboardError(recentQuery.error, "recent reviews")
    : null;

  const refresh = () => {
    void overviewQuery.refetch();
    void recentQuery.refetch();
  };

  return (
    <section>
      <PageHeader
        title="Dashboard"
        description="Review activity, findings, and agent execution totals from stored ReviewPilot data."
        extra={
          <RefreshButton
            onRefresh={refresh}
            refreshing={
              (overviewQuery.isFetching && !overviewQuery.isPending) ||
              (recentQuery.isFetching && !recentQuery.isPending)
            }
          />
        }
      />

      {overviewFailure ? (
        <ErrorState
          title={overviewFailure.title}
          error={overviewFailure.error}
          onRetry={() => void overviewQuery.refetch()}
          retrying={overviewQuery.isFetching}
        />
      ) : null}

      {overviewQuery.isPending ? (
        <div role="status" aria-label="Loading dashboard statistics" aria-busy="true">
          <DashboardStatsSkeleton />
        </div>
      ) : null}

      {overview ? (
        <Row gutter={[16, 16]} className="dashboard-stats">
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Total Reviews"
              icon={<FileSearchOutlined />}
              value={overview.reviews.total}
              description={`${overview.reviews.pending} pending, ${overview.reviews.running} running`}
              to={APP_ROUTES.reviewHistory}
            />
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Completed Reviews"
              icon={<CheckCircleOutlined />}
              value={overview.reviews.completed}
              description="Reviews that finished with stored results"
              to={APP_ROUTES.reviewHistory}
            />
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Failed Reviews"
              icon={<CloseCircleOutlined />}
              value={overview.reviews.failed}
              description="Reviews that did not complete successfully"
              to={APP_ROUTES.reviewHistory}
            />
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Total Findings"
              icon={<BugOutlined />}
              value={overview.findings.total}
              description={`${overview.findings.critical} critical, ${overview.findings.high} high`}
              to={APP_ROUTES.reviewHistory}
            />
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Repositories"
              icon={<DatabaseOutlined />}
              value={overview.repositories}
              description="Repositories stored locally"
              to={APP_ROUTES.repositories}
            />
          </Col>
          <Col xs={24} sm={12} xl={8}>
            <StatCard
              title="Pull Requests"
              icon={<PullRequestOutlined />}
              value={overview.pullRequests}
              description="Pull requests stored locally"
              to={APP_ROUTES.pullRequests}
            />
          </Col>
        </Row>
      ) : null}

      {recentFailure ? (
        <ErrorState
          title={recentFailure.title}
          error={recentFailure.error}
          onRetry={() => void recentQuery.refetch()}
          retrying={recentQuery.isFetching}
        />
      ) : null}

      {recentQuery.isPending ? (
        <LoadingState label="Loading recent reviews" rows={5} />
      ) : null}

      {recentReviews ? <DashboardRecentReviews reviews={recentReviews} /> : null}

      {overviewQuery.isPending ? (
        <>
          <DashboardSectionSkeleton label="Loading agent execution statistics" />
          <DashboardSectionSkeleton label="Loading finding severity distribution" />
        </>
      ) : null}

      {overview ? (
        <>
          <DashboardAgents agents={overview.agents} />
          <DashboardSeverity findings={overview.findings} reviewCount={overview.reviews.total} />
        </>
      ) : null}

      <DashboardQuickActions />
      {/* <HealthStatusCard /> */}
    </section>
  );
}
