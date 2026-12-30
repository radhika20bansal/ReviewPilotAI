import { BookOutlined, LockOutlined } from "@ant-design/icons";
import { Typography } from "antd";
import { Link } from "react-router-dom";
import { pullRequestsPath } from "../navigation";
import type { GitHubRepository } from "../types/github";
import { BranchName, Timestamp, VisibilityTag } from "./GitHubMeta";
import { NavigateButton } from "./ListControls";

export function RepositoryListItem({ repository }: { repository: GitHubRepository }) {
  const path = pullRequestsPath({ owner: repository.owner, repo: repository.name });

  return (
    <li className="list-row">
      <span className="list-row-icon" aria-hidden="true">
        {repository.isPrivate ? <LockOutlined /> : <BookOutlined />}
      </span>
      <div className="list-row-main">
        <div className="list-row-heading">
          <Link to={path} className="list-row-title" aria-label={repository.fullName}>
            <span className="list-row-owner">{repository.owner}</span>
            <span className="list-row-owner"> / </span>
            <strong>{repository.name}</strong>
          </Link>
          <VisibilityTag isPrivate={repository.isPrivate} />
        </div>
        {repository.description ? (
          <Typography.Paragraph type="secondary" className="list-row-description">
            {repository.description}
          </Typography.Paragraph>
        ) : null}
        <div className="list-row-meta">
          {repository.defaultBranch ? (
            <BranchName name={repository.defaultBranch} label="Default branch" />
          ) : null}
          {repository.language ? <span>{repository.language}</span> : null}
          <Timestamp value={repository.updatedAt} prefix="Updated" />
        </div>
      </div>
      <div className="list-row-action">
        <NavigateButton to={path} ariaLabel={`View pull requests for ${repository.fullName}`}>
          View pull requests
        </NavigateButton>
      </div>
    </li>
  );
}
