import {
  ArrowLeftOutlined,
  BranchesOutlined,
  GithubOutlined,
  GlobalOutlined,
  LockOutlined,
  MergeOutlined,
  PullRequestOutlined,
} from "@ant-design/icons";
import { Avatar, Button, Tag, Typography } from "antd";
import type { GitHubUser, PullRequestStatus } from "../types/github";
import { formatDate, safeExternalUrl } from "../utils/github";

const STATUS_DISPLAY: Record<PullRequestStatus, { label: string; color: string }> = {
  open: { label: "Open", color: "green" },
  draft: { label: "Draft", color: "default" },
  closed: { label: "Closed", color: "red" },
  merged: { label: "Merged", color: "purple" },
};

export function PullRequestStatusTag({ status }: { status: PullRequestStatus }) {
  const { label, color } = STATUS_DISPLAY[status];
  return (
    <Tag
      className="meta-tag"
      color={color}
      icon={status === "merged" ? <MergeOutlined /> : <PullRequestOutlined />}
    >
      {label}
    </Tag>
  );
}

export function VisibilityTag({ isPrivate }: { isPrivate: boolean }) {
  return (
    <Tag
      className="meta-tag"
      color={isPrivate ? "gold" : "default"}
      icon={isPrivate ? <LockOutlined /> : <GlobalOutlined />}
    >
      {isPrivate ? "Private" : "Public"}
    </Tag>
  );
}

export function BranchName({ name, label }: { name: string; label?: string }) {
  return (
    <code className="branch-name" title={label ? `${label}: ${name}` : name}>
      <BranchesOutlined aria-hidden="true" />
      {label ? <span className="visually-hidden">{label}: </span> : null}
      {name}
    </code>
  );
}

export function BranchFlow({ source, target }: { source: string; target: string }) {
  return (
    <span className="branch-flow">
      <BranchName name={target} label="Target branch" />
      <ArrowLeftOutlined className="muted-icon" aria-hidden="true" />
      <BranchName name={source} label="Source branch" />
    </span>
  );
}

export function Author({ author }: { author: GitHubUser | null }) {
  if (!author) {
    return <Typography.Text type="secondary">Unknown author</Typography.Text>;
  }
  return (
    <span className="meta-item">
      <Avatar size={18} src={safeExternalUrl(author.avatarUrl)} alt="">
        {author.login.charAt(0).toUpperCase()}
      </Avatar>
      <span>{author.login}</span>
    </span>
  );
}

type TimestampProps = {
  value: string | null;
  prefix: string;
  withTime?: boolean;
};

export function Timestamp({ value, prefix, withTime = false }: TimestampProps) {
  const formatted = formatDate(value, withTime);
  if (!value || !formatted) {
    return null;
  }
  return (
    <span>
      {prefix}{" "}
      <time dateTime={value} title={formatDate(value, true) ?? undefined}>
        {formatted}
      </time>
    </span>
  );
}

export function GitHubLinkButton({ href }: { href: string }) {
  const url = safeExternalUrl(href);
  if (!url) {
    return null;
  }
  return (
    <Button icon={<GithubOutlined />} href={url} target="_blank" rel="noopener noreferrer">
      View on GitHub
    </Button>
  );
}
