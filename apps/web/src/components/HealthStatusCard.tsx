import { Alert, Card, Spin, Typography } from "antd";
import { useHealth } from "../hooks/useHealth";
import { getApiErrorMessage } from "../services/api-error";

export function HealthStatusCard() {
  const health = useHealth();

  return (
    <Card title="API connection" className="health-status-card">
      {health.isPending ? (
        <div className="health-status-loading">
          <Spin />
          <Typography.Text type="secondary">Checking API status…</Typography.Text>
        </div>
      ) : null}

      {health.isError ? (
        <Alert
          type="error"
          showIcon
          title="API unreachable"
          description={`${getApiErrorMessage(health.error)} Start the API with npm run dev:api. It should listen on http://localhost:4000.`}
        />
      ) : null}

      {health.data ? (
        <Alert
          type="success"
          showIcon
          title={`Server ${health.data.status}`}
          description={`${health.data.service} · ${health.data.timestamp}`}
        />
      ) : null}
    </Card>
  );
}
