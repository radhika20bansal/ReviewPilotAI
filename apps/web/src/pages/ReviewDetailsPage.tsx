import { ArrowLeftOutlined, FileSearchOutlined } from "@ant-design/icons";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Card, Skeleton, Typography } from "antd";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { FindingsSection } from "../components/Findings";
import { NavigateButton, RefreshButton } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader, type BreadcrumbItem } from "../components/PageHeader";
import { AgentExecutionList, Fact, ReviewStatusCard } from "../components/ReviewExecution";
import { CommitSha } from "../components/ReviewMeta";
import { usePullRequest } from "../hooks/useGitHub";
import { reviewQueryKeys, useReview } from "../hooks/useReviews";
import { APP_ROUTES, pullRequestDetailsPath, pullRequestsPath, reviewHistoryPath } from "../navigation";
import type { GitHubPullRequestDetails } from "../types/github";
import type { StoredReview } from "../types/review";
import { formatDate } from "../utils/github";
import { parseReviewId, reviewPullRequestParams } from "../utils/review";
import { describeLoadReviewError } from "../utils/review-errors";

const fallbackCrumbs = (label: string): BreadcrumbItem[] => [
  { label: "Dashboard", to: APP_ROUTES.dashboard },
  { label: "Pull Requests", to: APP_ROUTES.pullRequests },
  { label },
];

const browseButton = (
  <NavigateButton to={APP_ROUTES.pullRequests} icon={<ArrowLeftOutlined />}>
    Go to pull requests
  </NavigateButton>
);

function InvalidReview() {
  return (
    <section>
      <PageHeader title="Review" breadcrumbs={fallbackCrumbs("Invalid review")} />
      <EmptyState
        icon={<FileSearchOutlined className="placeholder-icon" />}
        title="Invalid review ID"
        description="The review ID in this address is not valid. Review IDs are positive whole numbers."
      >
        {browseButton}
      </EmptyState>
    </section>
  );
}

type ReviewDetailsProps = {
  review: StoredReview;
  refreshButton: ReactNode;
  refreshError: ReactNode;
};

function ReviewDetails({ review, refreshButton, refreshError }: ReviewDetailsProps) {
  const params = reviewPullRequestParams(review);
  // Stored reviews omit the pull request title and base commit, so both come from the pull request.
  const pullRequestQuery = usePullRequest(params);
  const pullRequest = pullRequestQuery.data;
  const pullRequestPath = pullRequestDetailsPath(params);
  const headMoved = pullRequest !== undefined && pullRequest.headSha !== review.headSha;

  const fromPullRequest = (render: (value: GitHubPullRequestDetails) => ReactNode) => {
    if (pullRequest) {
      return render(pullRequest);
    }
    return pullRequestQuery.isPending ? (
      <span role="status" aria-label="Loading pull request details">
        <Skeleton.Input active size="small" />
      </span>
    ) : (
      <Typography.Text type="secondary">Unavailable</Typography.Text>
    );
  };

  return (
    <section>
      <PageHeader
        title={`Review #${review.id}`}
        description={
          pullRequest
            ? `${pullRequest.title} · ${review.repositoryFullName} #${review.pullRequestNumber}`
            : `${review.repositoryFullName} #${review.pullRequestNumber}`
        }
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Review History", to: APP_ROUTES.reviewHistory },
          { label: review.repositoryFullName, to: pullRequestsPath(params) },
          { label: `#${review.pullRequestNumber}`, to: pullRequestPath },
          { label: `Review #${review.id}` },
        ]}
        extra={
          <div className="state-actions">
            {refreshButton}
            <NavigateButton to={reviewHistoryPath(params)}>Review history</NavigateButton>
            <NavigateButton to={pullRequestPath} icon={<ArrowLeftOutlined />}>
              Back to pull request
            </NavigateButton>
          </div>
        }
      />

      {refreshError}

      <div className="details-layout review-layout">
        <div className="details-column">
          <ReviewStatusCard
            review={review}
            pollingPaused={Boolean(refreshError)}
            action={<NavigateButton to={pullRequestPath}>Start another review</NavigateButton>}
          />
          <AgentExecutionList executions={review.executions} />
        </div>

        <div className="details-column">
          <Card title="Review details">
            <dl className="review-facts review-facts-stacked">
              <Fact label="Repository owner">{params.owner}</Fact>
              <Fact label="Repository name">
                <Link to={pullRequestsPath(params)}>{params.repo}</Link>
              </Fact>
              <Fact label="Pull request">
                <Link to={pullRequestPath}>#{review.pullRequestNumber}</Link>
              </Fact>
              <Fact label="Pull request title">{fromPullRequest((value) => value.title)}</Fact>
              <Fact label="Created">
                <time dateTime={review.createdAt}>{formatDate(review.createdAt, true) ?? "Unknown"}</time>
              </Fact>
              <Fact label="Head SHA">
                <CommitSha sha={review.headSha} />
              </Fact>
              <Fact label="Base SHA">
                <Typography.Text>Not recorded with this review</Typography.Text>
                {fromPullRequest((value) => (
                  <>
                    <CommitSha sha={value.baseSha} />
                    <span className="review-fact-note">
                      {headMoved
                        ? "Current base of the pull request, which has changed since this review."
                        : "Current base of the pull request. The stored review keeps the head commit only."}
                    </span>
                  </>
                ))}
              </Fact>
            </dl>

            {!pullRequest && pullRequestQuery.isError ? (
              <div className="review-details-notice">
                <Typography.Paragraph type="secondary" className="details-hint">
                  The pull request title and base commit could not be loaded from GitHub.
                </Typography.Paragraph>
                <Button
                  size="small"
                  loading={pullRequestQuery.isFetching}
                  onClick={() => void pullRequestQuery.refetch()}
                >
                  Reload pull request
                </Button>
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      <FindingsSection review={review} pullRequestHtmlUrl={pullRequest?.htmlUrl} />
    </section>
  );
}

function ReviewLoader({ reviewId }: { reviewId: number }) {
  const { data, error, isPending, isFetching, refetch } = useReview(reviewId);
  const queryClient = useQueryClient();
  // Only a manual refresh spins the button, so background polling does not make it flicker.
  const [refreshing, setRefreshing] = useState(false);
  const title = `Review #${reviewId}`;

  const refresh = () => {
    setRefreshing(true);
    void Promise.all([
      refetch({ cancelRefetch: false }),
      queryClient.invalidateQueries({ queryKey: reviewQueryKeys.findings(reviewId) }),
    ]).finally(() => setRefreshing(false));
  };

  const refreshButton = <RefreshButton onRefresh={refresh} refreshing={refreshing} />;
  const failure = error ? describeLoadReviewError(error, reviewId) : null;

  if (failure?.kind === "invalid") {
    return <InvalidReview />;
  }

  if (failure?.kind === "not-found") {
    return (
      <section>
        <PageHeader title={title} breadcrumbs={fallbackCrumbs(title)} />
        <EmptyState
          icon={<FileSearchOutlined className="placeholder-icon" />}
          title={failure.title}
          description={failure.error.message}
        >
          {browseButton}
        </EmptyState>
      </section>
    );
  }

  const errorState = failure ? (
    <ErrorState
      title={data ? "Could not refresh review" : failure.title}
      error={failure.error}
      onRetry={refresh}
      retrying={isFetching}
      extraAction={data ? undefined : browseButton}
    />
  ) : null;

  if (data) {
    return <ReviewDetails review={data} refreshButton={refreshButton} refreshError={errorState} />;
  }

  return (
    <section>
      <PageHeader title={title} breadcrumbs={fallbackCrumbs(title)} />
      {isPending ? <LoadingState label="Loading review" rows={4} /> : errorState}
    </section>
  );
}

export function ReviewDetailsPage() {
  const { reviewId } = useParams();
  const parsedId = parseReviewId(reviewId);
  return parsedId === null ? <InvalidReview /> : <ReviewLoader key={parsedId} reviewId={parsedId} />;
}
