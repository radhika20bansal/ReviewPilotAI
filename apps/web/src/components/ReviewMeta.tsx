import {
  BugOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  CodeOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Tag } from "antd";
import type { ReactNode } from "react";
import type { AgentName, ExecutionStatus, FindingSeverity } from "../types/review";
import { SEVERITY_LABELS } from "../utils/findings";
import { STATUS_LABELS, formatExecutionTime } from "../utils/review";

const SEVERITY_COLORS: Record<FindingSeverity, string> = {
  CRITICAL: "red",
  HIGH: "orange",
  MEDIUM: "gold",
  LOW: "blue",
  INFO: "default",
};

const STATUS_DISPLAY: Record<ExecutionStatus, { color: string; icon: ReactNode }> = {
  PENDING: { color: "default", icon: <ClockCircleOutlined aria-hidden="true" /> },
  RUNNING: { color: "blue", icon: <SyncOutlined spin aria-hidden="true" /> },
  COMPLETED: { color: "green", icon: <CheckCircleOutlined aria-hidden="true" /> },
  FAILED: { color: "red", icon: <CloseCircleOutlined aria-hidden="true" /> },
};

const AGENT_ICONS: Record<AgentName, ReactNode> = {
  bug: <BugOutlined />,
  security: <SafetyCertificateOutlined />,
  performance: <ThunderboltOutlined />,
  "code-quality": <CodeOutlined />,
};

export function FindingSeverityTag({ severity }: { severity: FindingSeverity }) {
  return (
    <Tag
      className={`meta-tag severity-tag severity-tag-${severity.toLowerCase()}`}
      color={SEVERITY_COLORS[severity]}
    >
      {SEVERITY_LABELS[severity]}
    </Tag>
  );
}

export function ExecutionStatusTag({ status }: { status: ExecutionStatus }) {
  const { color, icon } = STATUS_DISPLAY[status];
  return (
    <Tag className="meta-tag" color={color} icon={icon} data-status={status}>
      {STATUS_LABELS[status]}
    </Tag>
  );
}

export function AgentIcon({ agentName, small = false }: { agentName: AgentName; small?: boolean }) {
  return (
    <span
      className={`agent-icon agent-icon-${agentName}${small ? " agent-icon-small" : ""}`}
      aria-hidden="true"
    >
      {AGENT_ICONS[agentName]}
    </span>
  );
}

export function CommitSha({ sha }: { sha: string }) {
  return <code className="branch-name commit-sha">{sha}</code>;
}

export function ExecutionTime({ value }: { value: string | null }) {
  const formatted = formatExecutionTime(value);
  return value && formatted ? <time dateTime={value}>{formatted}</time> : null;
}
