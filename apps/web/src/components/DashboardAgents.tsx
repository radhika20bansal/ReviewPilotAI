import { Card, Col, Row, Typography } from "antd";
import type { DashboardAgentStats } from "../types/dashboard";
import { AGENT_NAMES } from "../types/review";
import { DASHBOARD_AGENT_LABELS, agentExecutionTotal } from "../utils/dashboard";
import { AgentIcon } from "./ReviewMeta";

type DashboardAgentsProps = {
  agents: DashboardAgentStats[];
};

const STATUS_ROWS: { key: keyof Pick<DashboardAgentStats, "completed" | "failed" | "running" | "pending">; label: string }[] = [
  { key: "completed", label: "Completed" },
  { key: "failed", label: "Failed" },
  { key: "running", label: "Running" },
  { key: "pending", label: "Pending" },
];

export function DashboardAgents({ agents }: DashboardAgentsProps) {
  const ordered = AGENT_NAMES.map(
    (agentName) =>
      agents.find((agent) => agent.agentName === agentName) ?? {
        agentName,
        completed: 0,
        failed: 0,
        running: 0,
        pending: 0,
      },
  );

  return (
    <Card className="dashboard-section-card" title="Agent Execution Overview">
      <Row gutter={[16, 16]}>
        {ordered.map((agent) => {
          const total = agentExecutionTotal(agent);
          return (
            <Col xs={24} sm={12} xl={6} key={agent.agentName}>
              <article className="dashboard-agent-card" aria-label={DASHBOARD_AGENT_LABELS[agent.agentName]}>
                <div className="dashboard-agent-heading">
                  <AgentIcon agentName={agent.agentName} />
                  <Typography.Text strong>{DASHBOARD_AGENT_LABELS[agent.agentName]}</Typography.Text>
                </div>
                <Typography.Paragraph type="secondary" className="dashboard-agent-total">
                  {total === 0 ? "No executions recorded" : `${total} execution${total === 1 ? "" : "s"}`}
                </Typography.Paragraph>
                <dl className="dashboard-agent-stats">
                  {STATUS_ROWS.map(({ key, label }) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>{agent[key]}</dd>
                    </div>
                  ))}
                </dl>
                {total > 0 ? (
                  <div className="dashboard-agent-bar" aria-hidden="true">
                    {STATUS_ROWS.map(({ key }) =>
                      agent[key] > 0 ? (
                        <span
                          key={key}
                          className={`dashboard-agent-bar-segment dashboard-agent-bar-${key}`}
                          style={{ flexGrow: agent[key] }}
                        />
                      ) : null,
                    )}
                  </div>
                ) : null}
              </article>
            </Col>
          );
        })}
      </Row>
    </Card>
  );
}
