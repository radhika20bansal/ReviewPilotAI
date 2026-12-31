import { Card, Typography } from "antd";
import type { DashboardFindingStats } from "../types/dashboard";
import { findingSeverityRows } from "../utils/dashboard";
import { SEVERITY_LABELS } from "../utils/findings";

type DashboardSeverityProps = {
  findings: DashboardFindingStats;
  reviewCount: number;
};

export function DashboardSeverity({ findings, reviewCount }: DashboardSeverityProps) {
  if (findings.total === 0) {
    return (
      <Card className="dashboard-section-card" title="Finding Severity Distribution">
        <Typography.Text strong>No findings recorded</Typography.Text>
        <Typography.Paragraph type="secondary" className="dashboard-section-hint">
          {reviewCount === 0
            ? "Finding severity will appear here after the first review stores results."
            : "Stored reviews have not produced any findings yet."}
        </Typography.Paragraph>
      </Card>
    );
  }

  const rows = findingSeverityRows(findings);
  const max = Math.max(...rows.map((row) => row.count), 1);

  return (
    <Card className="dashboard-section-card" title="Finding Severity Distribution">
      <ul className="dashboard-severity-list" aria-label="Finding severity distribution">
        {rows.map(({ severity, count }) => (
          <li key={severity} className="dashboard-severity-row">
            <Typography.Text className="dashboard-severity-label">{SEVERITY_LABELS[severity]}</Typography.Text>
            <div className="dashboard-severity-track" aria-hidden="true">
              <span
                className={`dashboard-severity-fill dashboard-severity-fill-${severity.toLowerCase()}`}
                style={{ width: `${(count / max) * 100}%` }}
              />
            </div>
            <Typography.Text strong className="dashboard-severity-count">
              {count}
            </Typography.Text>
          </li>
        ))}
      </ul>
      <Typography.Paragraph type="secondary" className="dashboard-section-hint">
        {findings.total} finding{findings.total === 1 ? "" : "s"} across stored reviews.
      </Typography.Paragraph>
    </Card>
  );
}
