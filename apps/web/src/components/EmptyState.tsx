import { Card, Empty, Typography } from "antd";
import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  description: string;
  icon?: ReactNode;
  children?: ReactNode;
};

export function EmptyState({ title, description, icon, children }: EmptyStateProps) {
  return (
    <Card className="placeholder-card empty-state">
      <Empty
        image={icon ?? Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <div className="empty-state-text">
            <Typography.Text strong>{title}</Typography.Text>
            <Typography.Text type="secondary">{description}</Typography.Text>
          </div>
        }
      >
        {children ? <div className="state-actions state-actions-centered">{children}</div> : null}
      </Empty>
    </Card>
  );
}
