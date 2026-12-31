import { FieldTimeOutlined } from "@ant-design/icons";
import { Alert, Card, Progress, Typography } from "antd";
import { useId, type ReactNode } from "react";
import type { StoredAgentExecution, StoredReview } from "../types/review";
import {
  AGENT_INFO,
  agentSlots,
  countExecutions,
  describeReviewStatus,
  elapsedMs,
  formatDuration,
  isReviewActive,
  type AgentSlot,
} from "../utils/review";
import { EmptyState } from "./EmptyState";
import { AgentIcon, ExecutionStatusTag, ExecutionTime } from "./ReviewMeta";

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

type ReviewStatusCardProps = {
  review: StoredReview;
  pollingPaused: boolean;
  action?: ReactNode;
};

export function ReviewStatusCard({ review, pollingPaused, action }: ReviewStatusCardProps) {
  const headingId = useId();
  const { total, finished, failed } = countExecutions(review.executions);
  const active = isReviewActive(review.status);
  const duration = formatDuration(elapsedMs(review.startedAt, review.completedAt));
  const hasFailures = review.status === "FAILED" || failed > 0;

  return (
    <Card
      className={`review-status-card review-status-${review.status.toLowerCase()}`}
      role="region"
      aria-labelledby={headingId}
    >
      <div className="review-status-header">
        <h2 id={headingId} className="review-card-title">
          Overall status
        </h2>
        <ExecutionStatusTag status={review.status} />
        <span className="review-id">Review ID: {review.id}</span>
      </div>

      <p className="review-status-description" role="status">
        {describeReviewStatus(review)}
      </p>

      {total > 0 ? (
        <div className="review-progress">
          <Progress
            percent={Math.round((finished / total) * 100)}
            showInfo={false}
            status={active ? "active" : hasFailures ? "exception" : "success"}
            aria-label="Agents finished"
            aria-valuetext={`${finished} of ${total} agents finished`}
          />
          <Typography.Text type="secondary">
            {finished} of {total} agents finished
          </Typography.Text>
        </div>
      ) : null}

      {review.startedAt || review.completedAt ? (
        <dl className="review-facts review-facts-inline">
          {review.startedAt ? (
            <Fact label="Started">
              <ExecutionTime value={review.startedAt} />
            </Fact>
          ) : null}
          {review.completedAt ? (
            <Fact label="Finished">
              <ExecutionTime value={review.completedAt} />
            </Fact>
          ) : null}
          {duration ? <Fact label="Total duration">{duration}</Fact> : null}
        </dl>
      ) : null}

      {active ? (
        <Typography.Paragraph type="secondary" className="details-hint">
          {pollingPaused
            ? "Automatic updates are paused. Refresh to check again."
            : "This page updates automatically until the review finishes."}
        </Typography.Paragraph>
      ) : null}

      {hasFailures && !active && action ? <div className="review-status-action">{action}</div> : null}
    </Card>
  );
}

function executionFacts(execution: StoredAgentExecution): { label: string; value: ReactNode }[] {
  const facts: { label: string; value: ReactNode }[] = [];
  if (execution.startedAt) {
    facts.push({ label: "Started", value: <ExecutionTime value={execution.startedAt} /> });
  }
  if (execution.completedAt) {
    facts.push({ label: "Finished", value: <ExecutionTime value={execution.completedAt} /> });
  }
  if (execution.model) {
    facts.push({ label: "Model", value: execution.model });
  }
  if (execution.promptTokens !== null) {
    facts.push({ label: "Prompt tokens", value: execution.promptTokens.toLocaleString() });
  }
  if (execution.completionTokens !== null) {
    facts.push({ label: "Completion tokens", value: execution.completionTokens.toLocaleString() });
  }
  return facts;
}

function AgentExecutionItem({ agentName, execution }: AgentSlot) {
  const headingId = useId();
  const { label, description } = AGENT_INFO[agentName];
  const duration = formatDuration(execution?.durationMs);
  const facts = execution ? executionFacts(execution) : [];

  return (
    <li className="agent-execution" aria-labelledby={headingId}>
      <div className="agent-execution-header">
        <AgentIcon agentName={agentName} />
        <div className="agent-execution-name">
          <h3 id={headingId}>{label}</h3>
          <span>{description}</span>
        </div>
        {execution ? (
          <ExecutionStatusTag status={execution.status} />
        ) : (
          <Typography.Text type="secondary">Not recorded</Typography.Text>
        )}
      </div>

      {duration ? (
        <div className="agent-execution-duration">
          <FieldTimeOutlined aria-hidden="true" />
          <span>Duration: {duration}</span>
        </div>
      ) : null}

      {execution?.status === "FAILED" ? (
        <Alert
          className="agent-execution-error"
          type="error"
          showIcon
          title="Agent failed"
          description={execution.errorMessage?.trim() || "No error details were recorded."}
        />
      ) : null}

      {facts.length > 0 ? (
        <dl className="review-facts agent-execution-facts">
          {facts.map((fact) => (
            <Fact key={fact.label} label={fact.label}>
              {fact.value}
            </Fact>
          ))}
        </dl>
      ) : (
        <Typography.Text type="secondary" className="agent-execution-empty">
          {!execution
            ? "No execution was recorded for this agent."
            : execution.status === "PENDING"
              ? "Waiting to start."
              : "No execution details recorded."}
        </Typography.Text>
      )}
    </li>
  );
}

export function AgentExecutionList({ executions }: { executions: StoredAgentExecution[] }) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="review-section-title">
        Agent execution
      </h2>
      {executions.length === 0 ? (
        <EmptyState
          title="No agent executions"
          description="No agent executions were recorded for this review."
        />
      ) : (
        <ul className="list agent-execution-grid">
          {agentSlots(executions).map((slot) => (
            <AgentExecutionItem key={slot.agentName} {...slot} />
          ))}
        </ul>
      )}
    </section>
  );
}
