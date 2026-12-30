import { Badge, Typography } from "antd";
import { useHealth } from "../hooks/useHealth";

export function ApiStatusTag() {
  const health = useHealth();

  if (health.isPending) {
    return (
      <span className="api-status-tag">
        <Badge status="processing" />
        <Typography.Text type="secondary">Checking API</Typography.Text>
      </span>
    );
  }

  if (health.isError) {
    return (
      <span className="api-status-tag">
        <Badge status="error" />
        <Typography.Text type="secondary">API offline</Typography.Text>
      </span>
    );
  }

  return (
    <span className="api-status-tag">
      <Badge status="success" />
      <Typography.Text type="secondary">API connected</Typography.Text>
    </span>
  );
}
