import { Card, Typography } from "antd";
import type { ReactNode } from "react";

type StatCardProps = {
  title: string;
  icon: ReactNode;
  value?: number | string | null;
  unavailableLabel?: string;
  unavailableHint?: string;
};

export function StatCard({
  title,
  icon,
  value,
  unavailableLabel = "Unavailable",
  unavailableHint = "This metric is not exposed by the API yet.",
}: StatCardProps) {
  const hasValue = value !== null && value !== undefined;

  return (
    <Card className="stat-card" variant="outlined">
      <div className="stat-card-header">
        <Typography.Text type="secondary">{title}</Typography.Text>
        <span className="stat-card-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      {hasValue ? (
        <Typography.Title level={2} className="stat-card-value">
          {value}
        </Typography.Title>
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
}
