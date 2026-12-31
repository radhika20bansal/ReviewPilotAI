import { ArrowLeftOutlined } from "@ant-design/icons";
import { Card, Descriptions, Tag, Typography } from "antd";
import { useParams } from "react-router-dom";
import { ErrorState } from "../components/ErrorState";
import {
  Author,
  BranchFlow,
  BranchName,
  GitHubLinkButton,
  PullRequestStatusTag,
  Timestamp,
} from "../components/GitHubMeta";
import { NavigateButton, RefreshButton } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader, type BreadcrumbItem } from "../components/PageHeader";
import { PullRequestDescription } from "../components/PullRequestDescription";
import { StartReview } from "../components/StartReview";
import { useInvalidatePullRequests, usePullRequest } from "../hooks/useGitHub";
import { APP_ROUTES, pullRequestsPath, reviewHistoryPath } from "../navigation";
import { ApiClientError } from "../services/api-error";
import type { GitHubPullRequestDetails, PullRequestParams } from "../types/github";
import {
  formatDate,
  getPullRequestStatus,
  parsePullNumber,
  pluralize,
  safeExternalUrl,
} from "../utils/github";
import { describeGitHubLoadError } from "../utils/github-errors";

const mergeableLabel = (mergeable: boolean | null): string => {
  if (mergeable === null) {
    return "Not determined yet";
  }
  return mergeable ? "No conflicts" : "Conflicts with target branch";
};

const breadcrumbsFor = (owner: string, repo: string, label: string): BreadcrumbItem[] => [
  { label: "Dashboard", to: APP_ROUTES.dashboard },
  { label: "Repositories", to: APP_ROUTES.repositories },
  { label: `${owner}/${repo}`, to: pullRequestsPath({ owner, repo }) },
  { label },
];

type PullRequestOverviewProps = {
  params: PullRequestParams;
  pullRequest: GitHubPullRequestDetails;
  refreshing: boolean;
};

function PullRequestOverview({ params, pullRequest, refreshing }: PullRequestOverviewProps) {
  const status = getPullRequestStatus(pullRequest);
  // Pull request templates often contain only HTML comments, which GitHub hides.
  const body = pullRequest.body?.trim() ?? "";
  const hasBody = body.replace(/<!--[\s\S]*?-->/g, "").trim() !== "";

  return (
    <>
      <div className="list-row-meta details-meta">
        <PullRequestStatusTag status={status} />
        <Author author={pullRequest.author} />
        <BranchFlow source={pullRequest.headRef} target={pullRequest.baseRef} />
        <Timestamp value={pullRequest.updatedAt} prefix="Updated" />
      </div>

      <div className="details-layout">
        <div className="details-column">
          <Card title="Description">
            {hasBody ? (
              <PullRequestDescription
                body={body}
                baseUrl={safeExternalUrl(pullRequest.htmlUrl) ?? "https://github.com/"}
              />
            ) : (
              <Typography.Text type="secondary">No description provided.</Typography.Text>
            )}
          </Card>
          <Card title="Details">
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 2 }}
              items={[
                {
                  key: "source",
                  label: "Source branch",
                  children: <BranchName name={pullRequest.headRef} />,
                },
                {
                  key: "target",
                  label: "Target branch",
                  children: <BranchName name={pullRequest.baseRef} />,
                },
                {
                  key: "created",
                  label: "Created",
                  children: formatDate(pullRequest.createdAt, true) ?? "Unknown",
                },
                {
                  key: "updated",
                  label: "Last updated",
                  children: formatDate(pullRequest.updatedAt, true) ?? "Unknown",
                },
                {
                  key: "sha",
                  label: "Head commit",
                  children: (
                    <code className="branch-name" title={pullRequest.headSha}>
                      {pullRequest.headSha.slice(0, 7)}
                    </code>
                  ),
                },
                ...(pullRequest.state === "open"
                  ? [
                      {
                        key: "mergeable",
                        label: "Merge status",
                        children: mergeableLabel(pullRequest.mergeable),
                      },
                    ]
                  : []),
                ...(pullRequest.labels.length > 0
                  ? [
                      {
                        key: "labels",
                        label: "Labels",
                        children: (
                          <span className="details-labels">
                            {pullRequest.labels.map((label) => (
                              <Tag key={label} className="meta-tag">
                                {label}
                              </Tag>
                            ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </Card>
        </div>

        <div className="details-column">
          <Card title="Review">
            <ul className="details-stats">
              <li>{pluralize(pullRequest.changedFiles, "changed file")}</li>
              <li>{pluralize(pullRequest.commits, "commit")}</li>
              <li>
                <span className="diff-additions">+{pullRequest.additions}</span>{" "}
                <span className="diff-deletions">−{pullRequest.deletions}</span> lines
              </li>
            </ul>
            <StartReview params={params} pullRequest={pullRequest} refreshingPullRequest={refreshing} />
            <div className="review-details-notice">
              <NavigateButton to={reviewHistoryPath(params)}>View review history</NavigateButton>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function PullRequestDetails({ params }: { params: PullRequestParams }) {
  const query = usePullRequest(params);
  const invalidate = useInvalidatePullRequests(params);
  const backButton = (
    <NavigateButton to={pullRequestsPath(params)} icon={<ArrowLeftOutlined />}>
      Back to pull requests
    </NavigateButton>
  );

  return (
    <section>
      <PageHeader
        title={
          query.data
            ? `${query.data.title} #${query.data.number}`
            : `Pull request #${params.pullNumber}`
        }
        description={`${params.owner}/${params.repo}`}
        breadcrumbs={breadcrumbsFor(params.owner, params.repo, `#${params.pullNumber}`)}
        extra={
          <div className="state-actions">
            <RefreshButton
              onRefresh={() => void invalidate()}
              refreshing={query.isFetching && !query.isPending}
            />
            {query.data ? <GitHubLinkButton href={query.data.htmlUrl} /> : null}
          </div>
        }
      />

      {query.isPending ? <LoadingState label="Loading pull request" rows={3} /> : null}

      {query.isError ? (
        <ErrorState
          title="Could not load pull request"
          error={describeGitHubLoadError(query.error)}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          extraAction={backButton}
        />
      ) : null}

      {query.data ? (
        <PullRequestOverview params={params} pullRequest={query.data} refreshing={query.isFetching} />
      ) : null}
    </section>
  );
}

export function PullRequestDetailsPage() {
  const { owner = "", repo = "", pullNumber } = useParams();
  const parsedNumber = parsePullNumber(pullNumber);

  if (parsedNumber === null) {
    return (
      <section>
        <PageHeader
          title="Pull request"
          breadcrumbs={breadcrumbsFor(owner, repo, "Invalid pull request")}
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
            <NavigateButton to={pullRequestsPath({ owner, repo })} icon={<ArrowLeftOutlined />}>
              Back to pull requests
            </NavigateButton>
          }
        />
      </section>
    );
  }

  return (
    <PullRequestDetails
      key={`${owner}/${repo}/${parsedNumber}`}
      params={{ owner, repo, pullNumber: parsedNumber }}
    />
  );
}
