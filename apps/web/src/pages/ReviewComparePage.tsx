import { ArrowLeftOutlined, SwapOutlined } from "@ant-design/icons";
import { Alert, Card, Typography } from "antd";
import { Link, useParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { NavigateButton, RefreshButton } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader } from "../components/PageHeader";
import { CommitSha, ExecutionStatusTag, FindingSeverityTag } from "../components/ReviewMeta";
import { useReview, useReviewFindings } from "../hooks/useReviews";
import { APP_ROUTES, reviewComparePath, reviewDetailsPath, reviewHistoryPath } from "../navigation";
import type { StoredFinding, StoredReview } from "../types/review";
import { FINDING_SEVERITY_ORDER, SEVERITY_LABELS, formatFindingLocation } from "../utils/findings";
import { formatDate } from "../utils/github";
import { AGENT_INFO, parseReviewId, reviewPullRequestParams } from "../utils/review";
import { compareReviews, formatCountDelta } from "../utils/review-comparison";
import { describeLoadFindingsError, describeLoadReviewError } from "../utils/review-errors";

function InvalidComparison() {
  return (
    <section>
      <PageHeader
        title="Review Comparison"
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Review History", to: APP_ROUTES.reviewHistory },
          { label: "Invalid comparison" },
        ]}
      />
      <EmptyState
        title="Invalid review ID"
        description="Comparison needs two valid review IDs. Review IDs are positive whole numbers."
      >
        <NavigateButton to={APP_ROUTES.reviewHistory} icon={<ArrowLeftOutlined />}>
          Back to review history
        </NavigateButton>
      </EmptyState>
    </section>
  );
}

function FindingLine({ finding, reviewId }: { finding: StoredFinding; reviewId: number }) {
  return (
    <li className="compare-finding">
      <FindingMeta finding={finding} reviewId={reviewId} />
    </li>
  );
}

function FindingMeta({ finding, reviewId }: { finding: StoredFinding; reviewId: number }) {
  return (
    <>
      <FindingSeverityTag severity={finding.severity} />
      <Link to={reviewDetailsPath(reviewId)}>{finding.title}</Link>
      <Typography.Text type="secondary">
        {AGENT_INFO[finding.agentName].label}
        {` · ${finding.category}`}
        {formatFindingLocation(finding) ? ` · ${formatFindingLocation(finding)}` : " · No file location recorded"}
      </Typography.Text>
    </>
  );
}

function ReviewCard({ review }: { review: StoredReview }) {
  return (
    <Card title={`Review #${review.id}`}>
      <dl className="history-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <ExecutionStatusTag status={review.status} />
          </dd>
        </div>
        <div>
          <dt>Review date</dt>
          <dd>
            <time dateTime={review.completedAt ?? review.createdAt}>
              {formatDate(review.completedAt ?? review.createdAt, true) ?? "Unknown"}
            </time>
          </dd>
        </div>
        <div>
          <dt>Head SHA</dt>
          <dd>
            <CommitSha sha={review.headSha} />
          </dd>
        </div>
        <div>
          <dt>Base SHA</dt>
          <dd>Not recorded with this review</dd>
        </div>
        <div>
          <dt>Findings</dt>
          <dd>{review.findingCount}</dd>
        </div>
        <div>
          <dt>Agents</dt>
          <dd>
            {review.completedAgentCount} completed, {review.failedAgentCount} failed
          </dd>
        </div>
      </dl>
      <NavigateButton to={reviewDetailsPath(review.id)}>Open review #{review.id}</NavigateButton>
    </Card>
  );
}

function ComparisonLoader({ leftId, rightId }: { leftId: number; rightId: number }) {
  const left = useReview(leftId);
  const right = useReview(rightId);
  const leftFindings = useReviewFindings(leftId, left.data?.status);
  const rightFindings = useReviewFindings(rightId, right.data?.status);
  const leftFailure = left.error ? describeLoadReviewError(left.error, leftId) : null;
  const rightFailure = right.error ? describeLoadReviewError(right.error, rightId) : null;
  const findingsFailure =
    (leftFindings.error ? describeLoadFindingsError(leftFindings.error) : null) ??
    (rightFindings.error ? describeLoadFindingsError(rightFindings.error) : null);

  const refresh = () => {
    void left.refetch();
    void right.refetch();
    void leftFindings.refetch();
    void rightFindings.refetch();
  };

  if (leftFailure?.kind === "invalid" || rightFailure?.kind === "invalid") {
    return <InvalidComparison />;
  }

  if (leftFailure?.kind === "not-found" || rightFailure?.kind === "not-found") {
    const missingId = leftFailure?.kind === "not-found" ? leftId : rightId;
    return (
      <section>
        <PageHeader
          title="Review Comparison"
          breadcrumbs={[
            { label: "Dashboard", to: APP_ROUTES.dashboard },
            { label: "Review History", to: APP_ROUTES.reviewHistory },
            { label: "Comparison" },
          ]}
        />
        <EmptyState
          title="Review not found"
          description={`Review #${missingId} does not exist or has been removed.`}
        >
          <NavigateButton to={APP_ROUTES.reviewHistory}>Back to review history</NavigateButton>
        </EmptyState>
      </section>
    );
  }

  const loadError = leftFailure ?? rightFailure;
  if (loadError && (!left.data || !right.data)) {
    return (
      <section>
        <PageHeader title="Review Comparison" />
        <ErrorState title={loadError.title} error={loadError.error} onRetry={refresh} retrying={left.isFetching || right.isFetching} />
      </section>
    );
  }

  if (!left.data || !right.data || leftFindings.isPending || rightFindings.isPending) {
    return (
      <section>
        <PageHeader title="Review Comparison" />
        {left.isPending || right.isPending || leftFindings.isPending || rightFindings.isPending ? (
          <LoadingState label="Loading review comparison" rows={4} />
        ) : null}
        {findingsFailure ? (
          <ErrorState
            title={findingsFailure.title}
            error={findingsFailure.error}
            onRetry={refresh}
            retrying={leftFindings.isFetching || rightFindings.isFetching}
          />
        ) : null}
      </section>
    );
  }

  const baseline = left.data;
  const candidate = right.data;
  const historyPath = reviewHistoryPath(reviewPullRequestParams(baseline));
  const comparison = compareReviews(
    baseline,
    candidate,
    leftFindings.data ?? [],
    rightFindings.data ?? [],
  );

  if (findingsFailure && (!leftFindings.data || !rightFindings.data)) {
    return (
      <section>
        <PageHeader title="Review Comparison" />
        <ErrorState
          title={findingsFailure.title}
          error={findingsFailure.error}
          onRetry={refresh}
          retrying={leftFindings.isFetching || rightFindings.isFetching}
        />
      </section>
    );
  }

  return (
    <section className="compare-layout">
      <PageHeader
        title="Review Comparison"
        description={`${baseline.repositoryFullName} #${baseline.pullRequestNumber}`}
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Review History", to: APP_ROUTES.reviewHistory },
          { label: `${baseline.repositoryFullName} #${baseline.pullRequestNumber}`, to: historyPath },
          { label: `Review #${baseline.id} vs #${candidate.id}` },
        ]}
        extra={
          <div className="state-actions">
            <RefreshButton onRefresh={refresh} refreshing={left.isFetching || right.isFetching} />
            <NavigateButton to={reviewComparePath(rightId, leftId)} icon={<SwapOutlined />}>
              Swap reviews
            </NavigateButton>
            <NavigateButton to={historyPath} icon={<ArrowLeftOutlined />}>
              Back to history
            </NavigateButton>
          </div>
        }
      />

      {comparison.kind === "incompatible" ? (
        <EmptyState title="Reviews cannot be compared" description={comparison.message}>
          <NavigateButton to={historyPath}>Back to history</NavigateButton>
        </EmptyState>
      ) : (
        <>
          <div className="compare-reviews">
            <ReviewCard review={baseline} />
            <ReviewCard review={candidate} />
          </div>

          <Card title="Head SHA">
            <Typography.Paragraph>
              {comparison.sameHeadSha
                ? "Both reviews used the same head commit."
                : "The head commit changed between these reviews."}
            </Typography.Paragraph>
            <div className="compare-shas">
              <div>
                <Typography.Text type="secondary">Review #{baseline.id}</Typography.Text>
                <CommitSha sha={baseline.headSha} />
              </div>
              <div>
                <Typography.Text type="secondary">Review #{candidate.id}</Typography.Text>
                <CommitSha sha={candidate.headSha} />
              </div>
            </div>
          </Card>

          <Card title="Finding counts">
            <Typography.Paragraph>
              Review #{baseline.id}: {leftFindings.data?.length ?? 0} findings. Review #{candidate.id}:{" "}
              {rightFindings.data?.length ?? 0} findings. Change: {formatCountDelta(comparison.findingCountDelta)}.
            </Typography.Paragraph>
            <ul className="findings-count-grid">
              {FINDING_SEVERITY_ORDER.map((severity) => (
                <li key={severity} className={`findings-count findings-count-${severity.toLowerCase()}`}>
                  <span className="findings-count-label">{SEVERITY_LABELS[severity]}</span>
                  <strong className="findings-count-value">
                    {formatCountDelta(comparison.severityDeltas[severity])}
                  </strong>
                </li>
              ))}
            </ul>
          </Card>

          {comparison.findingsMessage && comparison.findingsComparable ? (
            <Alert className="list-notice" type="info" showIcon title={comparison.findingsMessage} />
          ) : null}

          {comparison.findingsComparable ? (
            <div className="compare-findings">
              <Card title={`Newly introduced findings (${comparison.introduced.length})`}>
                {comparison.introduced.length === 0 ? (
                  <Typography.Text type="secondary">No newly introduced findings were identified.</Typography.Text>
                ) : (
                  <ul className="compare-finding-list">
                    {comparison.introduced.map((finding) => (
                      <FindingLine key={finding.id} finding={finding} reviewId={candidate.id} />
                    ))}
                  </ul>
                )}
              </Card>
              <Card title={`Findings no longer present (${comparison.removed.length})`}>
                {comparison.removed.length === 0 ? (
                  <Typography.Text type="secondary">No findings disappeared between these reviews.</Typography.Text>
                ) : (
                  <ul className="compare-finding-list">
                    {comparison.removed.map((finding) => (
                      <FindingLine key={finding.id} finding={finding} reviewId={baseline.id} />
                    ))}
                  </ul>
                )}
              </Card>
              <Card title={`Severity changes (${comparison.severityChanged.length})`}>
                {comparison.severityChanged.length === 0 ? (
                  <Typography.Text type="secondary">No matched findings changed severity.</Typography.Text>
                ) : (
                  <ul className="compare-finding-list">
                    {comparison.severityChanged.map(({ baseline: previous, candidate: next }) =>
                      previous && next ? (
                        <li key={`${previous.id}-${next.id}`} className="compare-finding">
                          <FindingSeverityTag severity={previous.severity} />
                          <Typography.Text type="secondary">to</Typography.Text>
                          <FindingMeta finding={next} reviewId={candidate.id} />
                        </li>
                      ) : null,
                    )}
                  </ul>
                )}
              </Card>
              <Card title={`Unchanged findings (${comparison.unchanged.length})`}>
                {comparison.unchanged.length === 0 ? (
                  <Typography.Text type="secondary">No findings were matched as unchanged.</Typography.Text>
                ) : (
                  <ul className="compare-finding-list">
                    {comparison.unchanged.map(({ baseline: finding }) =>
                      finding ? <FindingLine key={finding.id} finding={finding} reviewId={baseline.id} /> : null,
                    )}
                  </ul>
                )}
              </Card>
            </div>
          ) : (
            <EmptyState
              title="Findings cannot be compared"
              description={
                comparison.findingsMessage ??
                "The stored findings do not include enough location data to compare them reliably."
              }
            />
          )}

          {comparison.unmatched.length > 0 ? (
            <Card title={`Findings that could not be matched (${comparison.unmatched.length})`}>
              <ul className="compare-finding-list">
                {comparison.unmatched.map(({ baseline: leftFinding, candidate: rightFinding }) => {
                  const finding = leftFinding ?? rightFinding;
                  if (!finding) {
                    return null;
                  }
                  return (
                    <FindingLine
                      key={`${leftFinding ? "l" : "r"}-${finding.id}`}
                      finding={finding}
                      reviewId={leftFinding ? baseline.id : candidate.id}
                    />
                  );
                })}
              </ul>
            </Card>
          ) : null}
        </>
      )}
    </section>
  );
}

export function ReviewComparePage() {
  const { leftId, rightId } = useParams();
  const left = parseReviewId(leftId);
  const right = parseReviewId(rightId);
  return left === null || right === null ? (
    <InvalidComparison />
  ) : (
    <ComparisonLoader key={`${left}-${right}`} leftId={left} rightId={right} />
  );
}
