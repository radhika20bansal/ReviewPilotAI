import { ApiOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { Alert, Card, Spin, Typography } from "antd";
import { z } from "zod";
import { api } from "./services/api";

const healthSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("reviewpilot-api"),
  timestamp: z.string(),
});

export default function App() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: async () => {
      const { data } = await api.get("/api/health");
      return healthSchema.parse(data);
    },
    retry: false,
    refetchInterval: 5000,
  });

  return (
    <main style={{ maxWidth: 640, margin: "48px auto", padding: 24 }}>
      <Typography.Title level={2}>
          <ApiOutlined /> ReviewPilot
        </Typography.Title>
      <Typography.Paragraph>
        AI pull request reviewer. This page checks that the API is running.
      </Typography.Paragraph>
      <Card title="API status">
        {health.isPending && <Spin />}
        {health.isError && (
          <Alert
            type="error"
            showIcon
            message="API unreachable"
            description="Start the API with npm run dev:api. It should listen on http://localhost:4000."
          />
        )}
        {health.data && (
          <Alert
            type="success"
            showIcon
            message={`Server ${health.data.status}`}
            description={`${health.data.service} · ${health.data.timestamp}`}
          />
        )}
      </Card>
    </main>
  );
}
