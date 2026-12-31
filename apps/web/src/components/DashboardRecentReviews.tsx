import { HistoryOutlined } from "@ant-design/icons";
import { Card, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { Link } from "react-router-dom";
import { APP_ROUTES, pullRequestDetailsPath, reviewDetailsPath } from "../navigation";
import type { DashboardRecentReview } from "../types/dashboard";
import {
  dashboardActivityTime,
  dashboardRepositoryLabel,
  dashboardReviewPath,
} from "../utils/dashboard";
import { formatDate } from "../utils/github";
import { EmptyState } from "./EmptyState";
import { NavigateButton } from "./ListControls";
import { ExecutionStatusTag } from "./ReviewMeta";

type DashboardRecentReviewsProps = {
  reviews: DashboardRecentReview[];
};

const columns: TableColumnsType<DashboardRecentReview> = [
  {
    title: "Repository",
    key: "repository",
    ellipsis: true,
    render: (_, review) => (
      <span className="dashboard-cell-ellipsis" title={dashboardRepositoryLabel(review)}>
        {dashboardRepositoryLabel(review)}
      </span>
    ),
  },
  {
    title: "Pull Request",
    key: "pullRequest",
    ellipsis: true,
    render: (_, review) => {
      const label = `#${review.pullRequestNumber} ${review.pullRequestTitle}`;
      return (
        <Link
          to={pullRequestDetailsPath(dashboardReviewPath(review))}
          className="dashboard-cell-ellipsis"
          title={label}
        >
          {label}
        </Link>
      );
    },
  },
  {
    title: "Status",
    dataIndex: "status",
    key: "status",
    width: 130,
    render: (status: DashboardRecentReview["status"]) => <ExecutionStatusTag status={status} />,
  },
  {
    title: "Findings",
    dataIndex: "totalFindings",
    key: "findings",
    width: 100,
  },
  {
    title: "Critical Findings",
    dataIndex: "criticalFindings",
    key: "criticalFindings",
    width: 150,
    render: (count: number) =>
      count > 0 ? (
        <Tag color="red" className="dashboard-critical-count">
          {count}
        </Tag>
      ) : (
        <span>{count}</span>
      ),
  },
  {
    title: "Started/Created",
    key: "started",
    width: 180,
    render: (_, review) => {
      const value = dashboardActivityTime(review);
      return <time dateTime={value}>{formatDate(value, true) ?? "Unknown"}</time>;
    },
  },
  {
    title: "Action",
    key: "action",
    width: 120,
    render: (_, review) => (
      <Link to={reviewDetailsPath(review.id)}>View review</Link>
    ),
  },
];

export function DashboardRecentReviews({ reviews }: DashboardRecentReviewsProps) {
  if (reviews.length === 0) {
    return (
      <section aria-labelledby="dashboard-recent-heading">
        <Typography.Title level={4} id="dashboard-recent-heading" className="dashboard-section-title">
          Recent Review Activity
        </Typography.Title>
        <EmptyState
          icon={<HistoryOutlined className="placeholder-icon" />}
          title="No review activity yet"
          description="Start a review from a pull request to populate this activity feed. Browse repositories to pick a pull request and run the first review."
        >
          <NavigateButton to={APP_ROUTES.repositories} primary>
            Browse repositories
          </NavigateButton>
          <NavigateButton to={APP_ROUTES.reviewHistory}>View review history</NavigateButton>
        </EmptyState>
      </section>
    );
  }

  return (
    <Card
      className="dashboard-section-card"
      title="Recent Review Activity"
      extra={<Link to={APP_ROUTES.reviewHistory}>View full review history</Link>}
    >
      <Table
        className="dashboard-recent-table"
        rowKey="id"
        columns={columns}
        dataSource={reviews}
        pagination={false}
        scroll={{ x: 860 }}
        size="middle"
        aria-label="Recent reviews"
      />
      <Typography.Paragraph type="secondary" className="dashboard-section-hint">
        Showing the {reviews.length} most recently created reviews.
      </Typography.Paragraph>
    </Card>
  );
}
