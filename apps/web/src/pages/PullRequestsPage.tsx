import { PullRequestOutlined } from "@ant-design/icons";
import { Button, Card, Segmented, Typography } from "antd";
import { useParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { NavigateButton, RefreshButton, SearchInput } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader } from "../components/PageHeader";
import { PaginationControls } from "../components/PaginationControls";
import { PullRequestListItem } from "../components/PullRequestListItem";
import { RepositoryPicker } from "../components/RepositoryPicker";
import { useInvalidatePullRequests, usePullRequests } from "../hooks/useGitHub";
import { useListParams } from "../hooks/useListParams";
import { APP_ROUTES } from "../navigation";
import { MAX_PAGE, type DraftFilter, type RepositoryParams } from "../types/github";
import { filterPullRequests, parseOption, parsePage, pluralize } from "../utils/github";
import { describeGitHubLoadError } from "../utils/github-errors";

const PER_PAGE_OPTIONS = [10, 20, 50, 100] as const;
const DEFAULT_PER_PAGE = 20;
const DRAFT_FILTERS: readonly DraftFilter[] = ["all", "ready", "draft"];
const DRAFT_OPTIONS: { value: DraftFilter; label: string }[] = [
  { value: "all", label: "All open" },
  { value: "ready", label: "Ready for review" },
  { value: "draft", label: "Draft" },
];

function RepositoryPullRequests({ repository }: { repository: RepositoryParams }) {
  const { searchParams, updateParams } = useListParams();
  const fullName = `${repository.owner}/${repository.repo}`;
  const search = searchParams.get("q") ?? "";
  const draft = parseOption(searchParams.get("filter"), DRAFT_FILTERS, "all");
  const page = parsePage(searchParams.get("page"));
  const perPage =
    PER_PAGE_OPTIONS.find((size) => String(size) === searchParams.get("perPage")) ??
    DEFAULT_PER_PAGE;

  const query = usePullRequests(repository, { page, perPage });
  const invalidate = useInvalidatePullRequests(repository);
  const refresh = () => void invalidate();
  const goToPage = (next: number) =>
    updateParams({ page: next === 1 ? null : next }, { replace: false });

  const pullRequests = query.data?.data ?? [];
  const hasNextPage = (query.data?.pagination.hasNextPage ?? false) && page < MAX_PAGE;
  const isPaginated = page > 1 || hasNextPage;
  const filtered = filterPullRequests(pullRequests, { search, draft });
  const isFiltered = search.trim() !== "" || draft !== "all";

  const browseButton = (
    <NavigateButton to={APP_ROUTES.repositories}>Choose another repository</NavigateButton>
  );

  let summary = pluralize(pullRequests.length, "open pull request");
  if (isFiltered) {
    summary = `${filtered.length} of ${summary}`;
  }
  if (isPaginated) {
    summary = `${summary} on this page. Search and filters apply to the current page.`;
  }

  return (
    <section>
      <PageHeader
        title="Pull Requests"
        description={`Open pull requests in ${fullName}. Closed and merged pull requests are not listed yet.`}
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Repositories", to: APP_ROUTES.repositories },
          { label: fullName },
        ]}
        extra={<RefreshButton onRefresh={refresh} refreshing={query.isFetching && !query.isPending} />}
      />

      <div className="repository-switcher">
        <Typography.Text type="secondary">Repository</Typography.Text>
        <RepositoryPicker selected={repository} />
      </div>

      {query.isError ? (
        <ErrorState
          title="Could not load pull requests"
          error={describeGitHubLoadError(query.error)}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          extraAction={browseButton}
        />
      ) : null}

      {pullRequests.length > 0 ? (
        <>
          <div className="list-toolbar">
            <SearchInput
              label="Search pull requests"
              placeholder="Search by title, number, author or branch"
              value={search}
              onChange={(value) => updateParams({ q: value })}
            />
            <Segmented<DraftFilter>
              aria-label="Filter pull requests"
              options={DRAFT_OPTIONS}
              value={draft}
              onChange={(value) => updateParams({ filter: value === "all" ? null : value })}
            />
          </div>
          <Typography.Paragraph type="secondary" className="list-summary" aria-live="polite">
            {summary}
          </Typography.Paragraph>

          {filtered.length === 0 ? (
            <EmptyState
              title="No matching pull requests"
              description={
                isPaginated
                  ? "Nothing on this page matches. Clear the filters or check another page."
                  : "Try a different search term or filter."
              }
            >
              <Button onClick={() => updateParams({ q: null, filter: null })}>Clear filters</Button>
            </EmptyState>
          ) : (
            <Card className="list-card">
              <ul className="list" aria-label="Pull requests">
                {filtered.map((pullRequest) => (
                  <PullRequestListItem
                    key={pullRequest.id}
                    repository={repository}
                    pullRequest={pullRequest}
                  />
                ))}
              </ul>
            </Card>
          )}
        </>
      ) : null}

      {query.isPending ? <LoadingState label="Loading pull requests" /> : null}

      {query.data && pullRequests.length === 0 ? (
        page > 1 ? (
          <EmptyState
            title="No pull requests on this page"
            description={`Page ${page} of open pull requests in ${fullName} is empty.`}
          >
            <Button type="primary" onClick={() => goToPage(1)}>
              Go to first page
            </Button>
          </EmptyState>
        ) : (
          <EmptyState
            icon={<PullRequestOutlined className="placeholder-icon" />}
            title="No open pull requests"
            description={`${fullName} has no open pull requests right now. Check again later or pick another repository.`}
          >
            <RefreshButton onRefresh={refresh} refreshing={query.isFetching} />
            {browseButton}
          </EmptyState>
        )
      ) : null}

      {query.data && (isPaginated || pullRequests.length > PER_PAGE_OPTIONS[0]) ? (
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
    </section>
  );
}

export function PullRequestsPage() {
  const { owner, repo } = useParams();

  if (owner && repo) {
    return <RepositoryPullRequests key={`${owner}/${repo}`} repository={{ owner, repo }} />;
  }

  return (
    <section>
      <PageHeader
        title="Pull Requests"
        description="Browse the open pull requests of a GitHub repository."
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Pull Requests" },
        ]}
      />
      <EmptyState
        icon={<PullRequestOutlined className="placeholder-icon" />}
        title="Select a repository"
        description="Pull requests are listed per repository. Choose one to get started."
      >
        <RepositoryPicker />
        <NavigateButton to={APP_ROUTES.repositories} primary>
          Browse repositories
        </NavigateButton>
      </EmptyState>
    </section>
  );
}
