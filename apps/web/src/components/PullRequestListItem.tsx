import { PullRequestOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import { pullRequestDetailsPath } from "../navigation";
import type { GitHubPullRequestSummary, RepositoryParams } from "../types/github";
import { getPullRequestStatus } from "../utils/github";
import { Author, BranchFlow, PullRequestStatusTag, Timestamp } from "./GitHubMeta";
import { NavigateButton } from "./ListControls";

type PullRequestListItemProps = {
  repository: RepositoryParams;
  pullRequest: GitHubPullRequestSummary;
};

export function PullRequestListItem({ repository, pullRequest }: PullRequestListItemProps) {
  const status = getPullRequestStatus(pullRequest);
  const path = pullRequestDetailsPath({ ...repository, pullNumber: pullRequest.number });

  return (
    <li className="list-row">
      <span className={`list-row-icon status-icon-${status}`} aria-hidden="true">
        <PullRequestOutlined />
      </span>
      <div className="list-row-main">
        <div className="list-row-heading">
          <Link to={path} className="list-row-title">
            <strong>{pullRequest.title}</strong>
          </Link>
          <span className="list-row-number">#{pullRequest.number}</span>
          <PullRequestStatusTag status={status} />
        </div>
        <div className="list-row-meta">
          <Author author={pullRequest.author} />
          <BranchFlow source={pullRequest.headRef} target={pullRequest.baseRef} />
          <Timestamp value={pullRequest.updatedAt} prefix="Updated" />
        </div>
      </div>
      <div className="list-row-action">
        <NavigateButton to={path} ariaLabel={`View details for pull request #${pullRequest.number}`}>
          View details
        </NavigateButton>
      </div>
    </li>
  );
}
