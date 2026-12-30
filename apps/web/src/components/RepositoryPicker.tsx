import { Select } from "antd";
import { useNavigate } from "react-router-dom";
import { useRepositories } from "../hooks/useGitHub";
import { pullRequestsPath } from "../navigation";
import type { RepositoryParams } from "../types/github";

type RepositoryPickerProps = {
  selected?: RepositoryParams;
};

export function RepositoryPicker({ selected }: RepositoryPickerProps) {
  const navigate = useNavigate();
  const query = useRepositories();
  const repositories = query.data?.repositories ?? [];

  const selectedName = selected ? `${selected.owner}/${selected.repo}` : undefined;
  const current = selectedName
    ? (repositories.find((repo) => repo.fullName.toLowerCase() === selectedName.toLowerCase())
        ?.fullName ?? selectedName)
    : undefined;

  const options = repositories.map((repo) => ({ value: repo.fullName, label: repo.fullName }));
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: current });
  }

  return (
    <Select<string>
      className="repository-picker"
      aria-label="Select repository"
      placeholder={query.isError ? "Repositories unavailable" : "Select a repository"}
      value={current}
      loading={query.isPending}
      disabled={query.isError && !query.data}
      showSearch={{ optionFilterProp: "label" }}
      notFoundContent={query.isPending ? "Loading repositories…" : "No repositories found"}
      options={options}
      onChange={(fullName) => {
        const repository = repositories.find((repo) => repo.fullName === fullName);
        if (repository) {
          void navigate(pullRequestsPath({ owner: repository.owner, repo: repository.name }));
        }
      }}
    />
  );
}
