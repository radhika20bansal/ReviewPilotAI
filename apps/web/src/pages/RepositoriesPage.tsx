import { FolderOpenOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Segmented, Select, Typography } from "antd";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { RefreshButton, SearchInput } from "../components/ListControls";
import { LoadingState } from "../components/LoadingState";
import { PageHeader } from "../components/PageHeader";
import { PaginationControls } from "../components/PaginationControls";
import { RepositoryListItem } from "../components/RepositoryListItem";
import { useInvalidateRepositories, useRepositories } from "../hooks/useGitHub";
import { useListParams } from "../hooks/useListParams";
import { APP_ROUTES } from "../navigation";
import { REPOSITORY_SORTS, type RepositorySort, type VisibilityFilter } from "../types/github";
import { filterRepositories, parseOption, parsePage, pluralize } from "../utils/github";
import { describeGitHubLoadError } from "../utils/github-errors";

const PAGE_SIZE = 20;
const VISIBILITY_FILTERS: readonly VisibilityFilter[] = ["all", "public", "private"];
const VISIBILITY_OPTIONS: { value: VisibilityFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
];
const SORT_LABELS: Record<RepositorySort, string> = {
  updated: "Recently updated",
  pushed: "Recently pushed",
  created: "Recently created",
  full_name: "Name (A–Z)",
};

export function RepositoriesPage() {
  const { searchParams, updateParams } = useListParams();
  const search = searchParams.get("q") ?? "";
  const visibility = parseOption(searchParams.get("visibility"), VISIBILITY_FILTERS, "all");
  const sort = parseOption(searchParams.get("sort"), REPOSITORY_SORTS, "updated");

  const query = useRepositories(sort);
  const invalidate = useInvalidateRepositories();
  const refresh = () => void invalidate();

  const repositories = query.data?.repositories ?? [];
  const filtered = filterRepositories(repositories, { search, visibility });
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(parsePage(searchParams.get("page")), totalPages);
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const isFiltered = search.trim() !== "" || visibility !== "all";

  const count = (value: number) => pluralize(value, "repository", "repositories");

  return (
    <section>
      <PageHeader
        title="Repositories"
        description="Choose a GitHub repository to browse its pull requests."
        breadcrumbs={[
          { label: "Dashboard", to: APP_ROUTES.dashboard },
          { label: "Repositories" },
        ]}
        extra={<RefreshButton onRefresh={refresh} refreshing={query.isFetching && !query.isPending} />}
      />

      {query.isError ? (
        <ErrorState
          title="Could not load repositories"
          error={describeGitHubLoadError(query.error)}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : null}

      {query.data?.truncated ? (
        <Alert
          className="list-notice"
          type="info"
          showIcon
          title={`Showing the first ${count(repositories.length)}. Search and filters apply to these repositories only.`}
        />
      ) : null}

      {query.isPending || repositories.length > 0 ? (
        <div className="list-toolbar">
          <SearchInput
            label="Search repositories"
            placeholder="Search by name, owner, description or language"
            value={search}
            onChange={(value) => updateParams({ q: value, page: null })}
          />
          <Segmented<VisibilityFilter>
            aria-label="Filter by visibility"
            options={VISIBILITY_OPTIONS}
            value={visibility}
            onChange={(value) =>
              updateParams({ visibility: value === "all" ? null : value, page: null })
            }
          />
          <Select<RepositorySort>
            className="list-select"
            aria-label="Sort repositories"
            value={sort}
            options={REPOSITORY_SORTS.map((value) => ({ value, label: SORT_LABELS[value] }))}
            onChange={(value) =>
              updateParams({ sort: value === "updated" ? null : value, page: null })
            }
          />
        </div>
      ) : null}

      {query.isPending ? <LoadingState label="Loading repositories" /> : null}

      {query.data && repositories.length === 0 ? (
        <EmptyState
          icon={<FolderOpenOutlined className="placeholder-icon" />}
          title="No repositories found"
          description="The GitHub token configured on the server has no accessible repositories. Grant it access to at least one repository, then refresh."
        >
          <RefreshButton onRefresh={refresh} refreshing={query.isFetching} />
        </EmptyState>
      ) : null}

      {repositories.length > 0 ? (
        <>
          <Typography.Paragraph type="secondary" className="list-summary" aria-live="polite">
            {isFiltered
              ? `${filtered.length} of ${count(repositories.length)}`
              : count(repositories.length)}
          </Typography.Paragraph>

          {filtered.length === 0 ? (
            <EmptyState
              title="No matching repositories"
              description="Try a different search term or visibility filter."
            >
              <Button onClick={() => updateParams({ q: null, visibility: null, page: null })}>
                Clear filters
              </Button>
            </EmptyState>
          ) : (
            <Card className="list-card">
              <ul className="list" aria-label="Repositories">
                {visible.map((repository) => (
                  <RepositoryListItem key={repository.id} repository={repository} />
                ))}
              </ul>
            </Card>
          )}

          {totalPages > 1 ? (
            <PaginationControls
              page={page}
              totalPages={totalPages}
              hasNextPage={page < totalPages}
              onPageChange={(next) =>
                updateParams({ page: next === 1 ? null : next }, { replace: false })
              }
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
