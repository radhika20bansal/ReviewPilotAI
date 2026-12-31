import { ArrowLeftOutlined, HistoryOutlined } from "@ant-design/icons";
import { Button, Card, Typography } from "antd";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { NavigateButton, RefreshButton } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader } from "../components/PageHeader";
import { PaginationControls } from "../components/PaginationControls";
import { PullRequestPicker } from "../components/PullRequestPicker";
import { RepositoryPicker } from "../components/RepositoryPicker";
import { ReviewHistoryListItem } from "../components/ReviewHistoryListItem";
import { usePullRequest } from "../hooks/useGitHub";
import { useListParams } from "../hooks/useListParams";
import { useReviewHistory } from "../hooks/useReviews";
import {
  APP_ROUTES,
  pullRequestDetailsPath,
  pullRequestsPath,
  reviewComparePath,
  reviewHistoryPath,
  reviewRepositoryPath,
} from "../navigation";
import { ApiClientError } from "../services/api-error";
import { MAX_PAGE, type PullRequestParams, type RepositoryParams } from "../types/github";
import { parsePage, parsePullNumber, pluralize } from "../utils/github";
import { describeLoadHistoryError } from "../utils/review-errors";

const PER_PAGE_OPTIONS = [10, 20, 50, 100] as const;
const DEFAULT_PER_PAGE = 20;

function HistorySelectors({
  repository,
  pullNumber,
}: {
  repository?: RepositoryParams;
  pullNumber?: number;
}) {
  const navigate = useNavigate();

  return (
    <div className="history-toolbar">
      <div className="repository-switcher">
        <Typography.Text type="secondary">Repository</Typography.Text>
        <RepositoryPicker
          selected={repository}
          onSelect={(next) => {
            void navigate(reviewRepositoryPath(next));
          }}
        />
      </div>
      {repository ? (
        <div className="repository-switcher">
          <Typography.Text type="secondary">Pull request</Typography.Text>
          <PullRequestPicker
            repository={repository}
            selected={pullNumber}
            onSelect={(params) => {
              void navigate(reviewHistoryPath(params));
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function ReviewHistory({ params }: { params: PullRequestParams }) {
  const { searchParams, updateParams } = useListParams();
  const page = parsePage(searchParams.get("page"));
  const perPage =
    PER_PAGE_OPTIONS.find((size) => String(size) === searchParams.get("perPage")) ?? DEFAULT_PER_PAGE;
  const query = useReviewHistory(params, { page, perPage });
  const pullRequestQuery = usePullRequest(params);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const fullName = `${params.owner}/${params.repo}`;
  const reviews = query.data?.data ?? [];
  const hasNextPage = (query.data?.pagination.hasNextPage ?? false) && page < MAX_PAGE;
  const isPaginated = page > 1 || hasNextPage;
  const failure = query.error ? describeLoadHistoryError(query.error) : null;

  const goToPage = (next: number) =>
    updateParams({ page: next === 1 ? null : next }, { replace: false });

  const toggle = (reviewId: number, selected: boolean) => {
    setSelectedIds((current) => {
      if (selected) {
        return current.includes(reviewId) || current.length >= 2 ? current : [...current, reviewId];
      }
      return current.filter((id) => id !== reviewId);
    });
  };

  const comparePath = useMemo(() => {
    if (selectedIds.length !== 2 || selectedIds[0] === undefined || selectedIds[1] === undefined) {
      return null;
    }
    return reviewComparePath(selectedIds[0], selectedIds[1]);
  }, [selectedIds]);

  return (
    <section>
      <PageHeader
        title="Review History"
        description={
          pullRequestQuery.data
            ? `Previous reviews of ${pullRequestQuery.data.title} · ${fullName} #${params.pullNumber}`
            : `Previous reviews of ${fullName} #${params.pullNumber}`
        }
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Review History", to: APP_ROUTES.reviewHistory },
          { label: fullName, to: pullRequestsPath(params) },
          { label: `#${params.pullNumber}` },
        ]}
        extra={
          <div className="state-actions">
            <RefreshButton
              onRefresh={() => void query.refetch()}
              refreshing={query.isFetching && !query.isPending}
            />
            <NavigateButton to={pullRequestDetailsPath(params)} icon={<ArrowLeftOutlined />}>
              Back to pull request
            </NavigateButton>
          </div>
        }
      />

      <HistorySelectors repository={params} pullNumber={params.pullNumber} />

      <div className="state-actions history-nav">
        <NavigateButton to={pullRequestsPath(params)}>Back to repository</NavigateButton>
        {comparePath ? (
          <NavigateButton to={comparePath} primary>
            Compare selected reviews
          </NavigateButton>
        ) : (
          <Button disabled>Compare selected reviews</Button>
        )}
      </div>

      {failure && failure.kind !== "not-found" ? (
        <ErrorState
          title={failure.title}
          error={failure.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          extraAction={
            <NavigateButton to={pullRequestDetailsPath(params)}>Back to pull request</NavigateButton>
          }
        />
      ) : null}

      {query.isPending ? <LoadingState label="Loading review history" /> : null}

      {reviews.length > 0 ? (
        <>
          <Typography.Paragraph type="secondary" className="list-summary" aria-live="polite">
            {pluralize(reviews.length, "review")}
            {isPaginated ? " on this page" : ""}
          </Typography.Paragraph>
          <Typography.Paragraph type="secondary" className="details-hint">
            Select two reviews of this pull request to compare them. Opening a review shows its stored
            results and does not start a new review.
          </Typography.Paragraph>
          <Card className="list-card">
            <ul className="list" aria-label="Review history">
              {reviews.map((review) => (
                <ReviewHistoryListItem
                  key={review.id}
                  review={review}
                  selected={selectedIds.includes(review.id)}
                  selectionDisabled={selectedIds.length >= 2}
                  onToggle={toggle}
                />
              ))}
            </ul>
          </Card>
        </>
      ) : null}

      {(query.data && reviews.length === 0) || failure?.kind === "not-found" ? (
        page > 1 && query.data ? (
          <EmptyState
            title="No reviews on this page"
            description={`Page ${page} of review history for ${fullName} #${params.pullNumber} is empty.`}
          >
            <Button type="primary" onClick={() => goToPage(1)}>
              Go to first page
            </Button>
          </EmptyState>
        ) : (
          <EmptyState
            icon={<HistoryOutlined className="placeholder-icon" />}
            title="No review history"
            description={`No stored reviews were found for ${fullName} #${params.pullNumber}. Start a review from the pull request page to create the first history entry.`}
          >
            <NavigateButton to={pullRequestDetailsPath(params)} primary>
              Open pull request
            </NavigateButton>
          </EmptyState>
        )
      ) : null}

      {query.data && (isPaginated || reviews.length > PER_PAGE_OPTIONS[0]) ? (
        <PaginationControls
          page={page}
          hasNextPage={hasNextPage}
          onPageChange={goToPage}
          perPage={perPage}
          perPageOptions={PER_PAGE_OPTIONS}
          onPerPageChange={(size) =>
            updateParams({ perPage: size === DEFAULT_PER_PAGE ? null : size, page: null })
          }
        />
      ) : null}

      {query.data ? (
        <Typography.Paragraph type="secondary" className="details-hint">
          Base SHA is not stored with a review, so history shows the head commit that was reviewed.{" "}
          {pullRequestQuery.data ? (
            <>
              The pull request currently reports base{" "}
              <code className="branch-name">{pullRequestQuery.data.baseSha}</code>.
            </>
          ) : null}
        </Typography.Paragraph>
      ) : null}
    </section>
  );
}

export function ReviewHistoryPage() {
  const { owner, repo, pullNumber } = useParams();
  const parsedNumber = parsePullNumber(pullNumber);

  if (owner && repo && pullNumber !== undefined) {
    if (parsedNumber === null) {
      return (
        <section>
          <PageHeader
            title="Review History"
            breadcrumbs={[
              { label: "Dashboard", to: APP_ROUTES.dashboard },
              { label: "Review History", to: APP_ROUTES.reviewHistory },
              { label: "Invalid pull request" },
            ]}
          />
          <ErrorState
            title="Invalid pull request number"
            error={
              new ApiClientError("The pull request number in this address is not valid.", {
                status: null,
                code: "VALIDATION_ERROR",
              })
            }
            extraAction={
              <NavigateButton to={APP_ROUTES.reviewHistory} icon={<ArrowLeftOutlined />}>
                Back to review history
              </NavigateButton>
            }
          />
        </section>
      );
    }

    return (
      <ReviewHistory
        key={`${owner}/${repo}/${parsedNumber}`}
        params={{ owner, repo, pullNumber: parsedNumber }}
      />
    );
  }

  const repository = owner && repo ? { owner, repo } : undefined;

  return (
    <section>
      <PageHeader
        title="Review History"
        description="Choose a repository and pull request to browse stored review runs."
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Review History" },
        ]}
      />
      {repository ? <HistorySelectors repository={repository} /> : <HistorySelectors />}
      <EmptyState
        icon={<HistoryOutlined className="placeholder-icon" />}
        title={repository ? "Select a pull request" : "Select a repository"}
        description={
          repository
            ? `Choose a pull request in ${repository.owner}/${repository.repo} to view its review history.`
            : "Review history is listed per pull request. Choose a repository to get started."
        }
      >
        <NavigateButton to={APP_ROUTES.repositories} primary>
          Browse repositories
        </NavigateButton>
      </EmptyState>
    </section>
  );
}
