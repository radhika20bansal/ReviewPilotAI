import { Button, Input, Select, Typography } from "antd";
import { useState } from "react";
import { usePullRequests } from "../hooks/useGitHub";
import { MAX_PER_PAGE, type PullRequestParams, type RepositoryParams } from "../types/github";
import { parsePullNumber } from "../utils/github";

type PullRequestPickerProps = {
  repository: RepositoryParams;
  selected?: number;
  onSelect: (params: PullRequestParams) => void;
};

export function PullRequestPicker({ repository, selected, onSelect }: PullRequestPickerProps) {
  const query = usePullRequests(repository, { page: 1, perPage: MAX_PER_PAGE });
  const pullRequests = query.data?.data ?? [];
  const [lookup, setLookup] = useState(selected ? String(selected) : "");

  const options = pullRequests.map((pullRequest) => ({
    value: pullRequest.number,
    label: `#${pullRequest.number} ${pullRequest.title}`,
  }));
  if (selected !== undefined && !options.some((option) => option.value === selected)) {
    options.unshift({ value: selected, label: `#${selected}` });
  }

  const openLookup = () => {
    const pullNumber = parsePullNumber(lookup.trim());
    if (pullNumber !== null) {
      onSelect({ ...repository, pullNumber });
    }
  };

  return (
    <div className="history-selectors">
      <Select<number>
        className="repository-picker"
        aria-label="Select pull request"
        placeholder={query.isError ? "Pull requests unavailable" : "Select a pull request"}
        value={selected}
        loading={query.isPending}
        disabled={query.isError && !query.data && selected === undefined}
        showSearch={{ optionFilterProp: "label" }}
        notFoundContent={query.isPending ? "Loading pull requests…" : "No open pull requests found"}
        options={options}
        onChange={(pullNumber) => onSelect({ ...repository, pullNumber })}
      />
      <div className="history-lookup">
        <Input
          aria-label="Look up pull request number"
          placeholder="Or enter a pull request number"
          value={lookup}
          onChange={(event) => setLookup(event.target.value)}
          onPressEnter={openLookup}
        />
        <Button onClick={openLookup} disabled={parsePullNumber(lookup.trim()) === null}>
          Open history
        </Button>
      </div>
      {query.data?.pagination.hasNextPage ? (
        <Typography.Text type="secondary" className="details-hint">
          More open pull requests exist than this list can show. Enter a pull request number to open its history.
        </Typography.Text>
      ) : null}
    </div>
  );
}
