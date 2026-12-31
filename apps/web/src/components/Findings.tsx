import {
  CopyOutlined,
  GithubOutlined,
  DownOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { Alert, Button, Card, Select, Tag, Typography } from "antd";
import { useEffect, useId, useRef, useState } from "react";
import { useListParams } from "../hooks/useListParams";
import { useReviewFindings } from "../hooks/useReviews";
import type { StoredFinding, StoredReview } from "../types/review";
import { AGENT_NAMES } from "../types/review";
import {
  AGENT_FILTERS,
  FINDING_SEVERITY_ORDER,
  SEVERITY_FILTERS,
  SEVERITY_LABELS,
  agentLabel,
  categoryLabel,
  countFindingsBySeverity,
  filterFindings,
  findingSourceUrl,
  formatFindingLocation,
  formatLineRange,
  isFindingFilterActive,
  parseAgentFilter,
  parseCategoryFilter,
  parseSeverityFilter,
  uniqueCategories,
  type AgentFilter,
  type FindingFilters,
  type SeverityFilter,
} from "../utils/findings";
import { pluralize } from "../utils/github";
import { AGENT_INFO, isReviewActive } from "../utils/review";
import { describeLoadFindingsError } from "../utils/review-errors";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { SearchInput } from "./ListControls";
import { LoadingState } from "./LoadingState";
import { AgentIcon, FindingSeverityTag } from "./ReviewMeta";

type FindingsSectionProps = {
  review: StoredReview;
  pullRequestHtmlUrl?: string | null;
};

const failedAgentLabels = (review: StoredReview): string[] =>
  review.executions
    .filter((execution) => execution.status === "FAILED")
    .map((execution) => AGENT_INFO[execution.agentName].label);

function FindingsSummary({
  counts,
  partial,
}: {
  counts: ReturnType<typeof countFindingsBySeverity>;
  partial: boolean;
}) {
  const headingId = useId();
  const max = Math.max(1, counts.total);

  return (
    <Card className="findings-summary" role="region" aria-labelledby={headingId}>
      <h3 id={headingId} className="review-card-title">
        Severity summary
      </h3>
      {partial ? (
        <Typography.Paragraph type="secondary" className="details-hint">
          Counts include findings stored so far and may increase as remaining agents finish.
        </Typography.Paragraph>
      ) : null}
      <ul className="findings-count-grid">
        {FINDING_SEVERITY_ORDER.map((severity) => (
          <li key={severity} className={`findings-count findings-count-${severity.toLowerCase()}`}>
            <span className="findings-count-label">{SEVERITY_LABELS[severity]}</span>
            <strong className="findings-count-value">{counts[severity]}</strong>
          </li>
        ))}
        <li className="findings-count findings-count-total">
          <span className="findings-count-label">Total findings</span>
          <strong className="findings-count-value">{counts.total}</strong>
        </li>
      </ul>
      <div className="findings-distribution" role="img" aria-label="Severity distribution">
        {counts.total === 0 ? (
          <div className="findings-distribution-empty" />
        ) : (
          FINDING_SEVERITY_ORDER.map((severity) =>
            counts[severity] > 0 ? (
              <span
                key={severity}
                className={`findings-distribution-segment findings-distribution-${severity.toLowerCase()}`}
                style={{ width: `${(counts[severity] / max) * 100}%` }}
                title={`${SEVERITY_LABELS[severity]}: ${counts[severity]}`}
              />
            ) : null,
          )
        )}
      </div>
      <ul className="findings-distribution-legend">
        {FINDING_SEVERITY_ORDER.map((severity) => (
          <li key={severity}>
            <span
              className={`findings-legend-swatch findings-distribution-${severity.toLowerCase()}`}
              aria-hidden="true"
            />
            {SEVERITY_LABELS[severity]} {counts[severity]}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function FindingsFilters({
  findings,
  filters,
  onChange,
  onClear,
}: {
  findings: StoredFinding[];
  filters: FindingFilters;
  onChange: (updates: Record<string, string | null>) => void;
  onClear: () => void;
}) {
  const categories = uniqueCategories(findings);
  if (filters.category !== "all" && !categories.includes(filters.category)) {
    categories.push(filters.category);
  }
  const agents = AGENT_NAMES.filter(
    (agentName) =>
      findings.some((finding) => finding.agentName === agentName) || filters.agent === agentName,
  );
  const filtered = isFindingFilterActive(filters);

  return (
    <div className="list-toolbar findings-toolbar">
      <SearchInput
        label="Search findings"
        placeholder="Search titles, descriptions or file paths"
        value={filters.search}
        onChange={(value) => onChange({ q: value })}
      />
      <Select<SeverityFilter>
        className="list-select"
        aria-label="Filter by severity"
        value={filters.severity}
        options={SEVERITY_FILTERS.map((value) => ({
          value,
          label: value === "all" ? "All severities" : SEVERITY_LABELS[value],
        }))}
        onChange={(value) => onChange({ severity: value === "all" ? null : value })}
      />
      <Select<string>
        className="list-select"
        aria-label="Filter by category"
        value={filters.category}
        options={[
          { value: "all", label: "All categories" },
          ...categories.map((category) => ({ value: category, label: categoryLabel(category) })),
        ]}
        onChange={(value) => onChange({ category: value === "all" ? null : value })}
      />
      <Select<AgentFilter>
        className="list-select"
        aria-label="Filter by agent"
        value={filters.agent}
        options={AGENT_FILTERS.filter((value) => value === "all" || agents.includes(value)).map(
          (value) => ({
            value,
            label: value === "all" ? "All agents" : AGENT_INFO[value].label,
          }),
        )}
        onChange={(value) => onChange({ agent: value === "all" ? null : value })}
      />
      {filtered ? (
        <Button onClick={onClear}>Clear filters</Button>
      ) : null}
    </div>
  );
}

function FindingLocation({
  finding,
  review,
  pullRequestHtmlUrl,
}: {
  finding: StoredFinding;
  review: StoredReview;
  pullRequestHtmlUrl?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const location = formatFindingLocation(finding);
  const lineRange = formatLineRange(finding);
  const sourceUrl = findingSourceUrl(review, finding, pullRequestHtmlUrl);

  if (!location) {
    return (
      <Typography.Text type="secondary" className="finding-location-missing">
        No file location recorded.
      </Typography.Text>
    );
  }

  const copyLocation = async () => {
    try {
      await navigator.clipboard.writeText(location);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="finding-location">
      <code className="branch-name finding-path" title={location}>
        {finding.filePath}
      </code>
      {lineRange ? <span className="finding-lines">{lineRange}</span> : null}
      <Button
        size="small"
        icon={<CopyOutlined />}
        aria-label={`Copy location ${location}`}
        onClick={() => void copyLocation()}
      >
        {copied ? "Copied" : "Copy location"}
      </Button>
      {sourceUrl ? (
        <Button
          size="small"
          icon={<GithubOutlined />}
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          View on GitHub
        </Button>
      ) : null}
    </div>
  );
}

function FindingCard({
  finding,
  review,
  pullRequestHtmlUrl,
}: {
  finding: StoredFinding;
  review: StoredReview;
  pullRequestHtmlUrl?: string | null;
}) {
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);
  const location = formatFindingLocation(finding);

  return (
    <li
      className={`finding-card finding-card-${finding.severity.toLowerCase()}`}
      aria-labelledby={headingId}
    >
      <div className="finding-card-header">
        <FindingSeverityTag severity={finding.severity} />
        <Tag className="meta-tag">{categoryLabel(finding.category)}</Tag>
        <span className="finding-agent">
          <AgentIcon agentName={finding.agentName} small />
          {agentLabel(finding.agentName)}
        </span>
      </div>
      <h3 id={headingId} className="finding-title">
        {finding.title}
      </h3>
      <p className={`finding-description${expanded ? "" : " finding-description-collapsed"}`}>
        {finding.description}
      </p>
      {location ? (
        <Typography.Text type="secondary" className="finding-location-preview">
          {location}
        </Typography.Text>
      ) : (
        <Typography.Text type="secondary">No file location recorded.</Typography.Text>
      )}
      <Button
        type="link"
        className="finding-expand"
        aria-expanded={expanded}
        aria-label={`${expanded ? "Hide" : "Show"} details for ${finding.title}`}
        icon={expanded ? <UpOutlined /> : <DownOutlined />}
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded ? "Hide details" : "Show details"}
      </Button>
      {expanded ? (
        <div className="finding-details">
          <FindingLocation
            finding={finding}
            review={review}
            pullRequestHtmlUrl={pullRequestHtmlUrl}
          />
          {finding.suggestion ? (
            <div className="finding-suggestion">
              <Typography.Text strong>Suggested remediation</Typography.Text>
              <Typography.Paragraph>{finding.suggestion}</Typography.Paragraph>
            </div>
          ) : (
            <Typography.Text type="secondary">No remediation suggestion was recorded.</Typography.Text>
          )}
        </div>
      ) : null}
    </li>
  );
}

function findingsAvailability(review: StoredReview, findingCount: number) {
  const failed = failedAgentLabels(review);

  if (review.status === "PENDING") {
    return {
      kind: "unavailable" as const,
      title: "Findings not yet available",
      description: "The review is queued and waiting to start. Findings will appear after the agents run.",
    };
  }

  if (review.status === "RUNNING") {
    return {
      kind: findingCount > 0 ? ("partial" as const) : ("unavailable" as const),
      title: findingCount > 0 ? "Findings are still being collected" : "Findings not yet available",
      description:
        findingCount > 0
          ? "Some agents have stored findings. Additional results may appear until the review finishes."
          : "The review is in progress. Findings will appear here after they are stored.",
    };
  }

  if (review.status === "FAILED") {
    return {
      kind: findingCount > 0 ? ("partial" as const) : ("failed" as const),
      title: findingCount > 0 ? "Partial findings from a failed review" : "No findings were collected",
      description:
        findingCount > 0
          ? "This review failed. The findings below are only those that were stored before the failure."
          : "This review failed before findings could be collected. This is not a clean review.",
    };
  }

  if (findingCount === 0 && failed.length > 0) {
    return {
      kind: "incomplete" as const,
      title: "No findings from completed agents",
      description: `${failed.join(" and ")} failed, so this review may be incomplete. The completed agents reported no findings.`,
    };
  }

  if (findingCount === 0) {
    return {
      kind: "clean" as const,
      title: "No findings detected",
      description: "The specialised agents did not report issues in this pull request.",
    };
  }

  return {
    kind: failed.length > 0 ? ("partial" as const) : ("ready" as const),
    title: "Findings",
    description:
      failed.length > 0
        ? `${failed.join(" and ")} failed. Findings from the completed agents are shown below.`
        : null,
  };
}

export function FindingsSection({ review, pullRequestHtmlUrl }: FindingsSectionProps) {
  const headingId = useId();
  const { searchParams, updateParams } = useListParams();
  const query = useReviewFindings(review.id, review.status);
  const previousStatus = useRef(review.status);
  const refetchFindings = query.refetch;

  useEffect(() => {
    if (isReviewActive(previousStatus.current) && !isReviewActive(review.status)) {
      void refetchFindings();
    }
    previousStatus.current = review.status;
  }, [refetchFindings, review.status]);
  const filters: FindingFilters = {
    search: searchParams.get("q") ?? "",
    severity: parseSeverityFilter(searchParams.get("severity")),
    category: parseCategoryFilter(searchParams.get("category")),
    agent: parseAgentFilter(searchParams.get("agent")),
  };

  const findings = query.data;
  const availability = findings ? findingsAvailability(review, findings.length) : null;
  const counts = findings ? countFindingsBySeverity(findings) : null;
  const filtered = findings ? filterFindings(findings, filters) : [];
  const failure = query.error ? describeLoadFindingsError(query.error) : null;
  const showSummary =
    findings !== undefined &&
    counts !== null &&
    (review.status === "COMPLETED" || review.status === "FAILED" || findings.length > 0);

  return (
    <section className="findings-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="review-section-title">
        Findings
      </h2>

      {query.isPending ? <LoadingState label="Loading findings" rows={3} /> : null}

      {failure && !findings ? (
        <ErrorState
          title={failure.title}
          error={failure.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : null}

      {failure && findings ? (
        <ErrorState
          title="Could not refresh findings"
          error={failure.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : null}

      {showSummary && counts ? (
        <FindingsSummary counts={counts} partial={availability?.kind === "partial"} />
      ) : null}

      {availability &&
      (availability.kind === "unavailable" ||
        availability.kind === "failed" ||
        availability.kind === "clean" ||
        availability.kind === "incomplete") &&
      findings?.length === 0 ? (
        <EmptyState title={availability.title} description={availability.description ?? ""} />
      ) : null}

      {availability?.description && findings && findings.length > 0 && availability.kind !== "ready" ? (
        <Alert
          className="findings-notice"
          type={review.status === "FAILED" || failedAgentLabels(review).length > 0 ? "warning" : "info"}
          showIcon
          title={availability.title}
          description={availability.description}
        />
      ) : null}

      {findings && findings.length > 0 ? (
        <>
          <FindingsFilters
            findings={findings}
            filters={filters}
            onChange={(updates) => updateParams(updates)}
            onClear={() => updateParams({ q: null, severity: null, category: null, agent: null })}
          />
          <Typography.Paragraph type="secondary" className="list-summary" aria-live="polite">
            {isFindingFilterActive(filters)
              ? `${filtered.length} of ${pluralize(findings.length, "finding")}`
              : pluralize(findings.length, "finding")}
          </Typography.Paragraph>
          {filtered.length === 0 ? (
            <EmptyState
              title="No matching findings"
              description="Try a different search term or filter."
            >
              <Button
                onClick={() => updateParams({ q: null, severity: null, category: null, agent: null })}
              >
                Clear filters
              </Button>
            </EmptyState>
          ) : (
            <ul className="list findings-list" aria-label="Findings">
              {filtered.map((finding) => (
                <FindingCard
                  key={finding.id}
                  finding={finding}
                  review={review}
                  pullRequestHtmlUrl={pullRequestHtmlUrl}
                />
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}
