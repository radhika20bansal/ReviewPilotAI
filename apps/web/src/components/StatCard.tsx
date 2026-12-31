import { Card, Skeleton, Typography } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

type StatCardProps = {
  title: string;
  icon: ReactNode;
  value?: number | string | null;
  description?: string;
  to?: string;
  loading?: boolean;
  unavailableLabel?: string;
  unavailableHint?: string;
};

export function StatCard({
  title,
  icon,
  value,
  description,
  to,
  loading = false,
  unavailableLabel = "Unavailable",
  unavailableHint = "This metric is not exposed by the API yet.",
}: StatCardProps) {
  const hasValue = value !== null && value !== undefined;

  const card = (
    <Card className={`stat-card${to ? " stat-card-link" : ""}`} variant="outlined">
      <div className="stat-card-header">
        <Typography.Text type="secondary">{title}</Typography.Text>
        <span className="stat-card-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      {loading ? (
        <div className="stat-card-loading" aria-hidden="true">
          <Skeleton active title={{ width: "40%" }} paragraph={{ rows: 1, width: "70%" }} />
        </div>
      ) : hasValue ? (
        <>
          <Typography.Title level={2} className="stat-card-value">
            {value}
          </Typography.Title>
          {description ? (
            <Typography.Paragraph type="secondary" className="stat-card-hint">
              {description}
            </Typography.Paragraph>
          ) : null}
        </>
      ) : (
        <div className="stat-card-unavailable">
          <Typography.Text strong>{unavailableLabel}</Typography.Text>
          <Typography.Paragraph type="secondary" className="stat-card-hint">
            {unavailableHint}
          </Typography.Paragraph>
        </div>
      )}
    </Card>
  );

  if (!to || loading) {
    return card;
  }

  return (
    <Link to={to} className="stat-card-anchor" aria-label={`${title}: ${hasValue ? value : unavailableLabel}`}>
      {card}
    </Link>
  );
}
