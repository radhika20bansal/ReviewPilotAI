import { Checkbox } from "antd";
import { Link } from "react-router-dom";
import { pullRequestDetailsPath, reviewDetailsPath } from "../navigation";
import type { StoredReviewSummary } from "../types/review";
import { formatDate } from "../utils/github";
import { reviewPullRequestParams } from "../utils/review";
import { NavigateButton } from "./ListControls";
import { CommitSha, ExecutionStatusTag } from "./ReviewMeta";

type ReviewHistoryListItemProps = {
  review: StoredReviewSummary;
  selected: boolean;
  selectionDisabled: boolean;
  onToggle: (reviewId: number, selected: boolean) => void;
};

export function ReviewHistoryListItem({
  review,
  selected,
  selectionDisabled,
  onToggle,
}: ReviewHistoryListItemProps) {
  const params = reviewPullRequestParams(review);
  const date = review.completedAt ?? review.createdAt;

  return (
    <li className="list-row history-row">
      <div className="history-select">
        <Checkbox
          checked={selected}
          disabled={!selected && selectionDisabled}
          aria-label={`Select review #${review.id} for comparison`}
          onChange={(event) => onToggle(review.id, event.target.checked)}
        />
      </div>
      <div className="list-row-main">
        <div className="list-row-heading">
          <Link to={reviewDetailsPath(review.id)} className="list-row-title">
            <strong>Review #{review.id}</strong>
          </Link>
          <ExecutionStatusTag status={review.status} />
        </div>
        <dl className="history-facts">
          <div>
            <dt>Repository</dt>
            <dd>{review.repositoryFullName}</dd>
          </div>
          <div>
            <dt>Pull request</dt>
            <dd>
              <Link to={pullRequestDetailsPath(params)}>#{review.pullRequestNumber}</Link>
            </dd>
          </div>
          <div>
            <dt>Review date</dt>
            <dd>
              <time dateTime={date}>{formatDate(date, true) ?? "Unknown"}</time>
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
      </div>
      <div className="list-row-action">
        <NavigateButton to={reviewDetailsPath(review.id)} ariaLabel={`Open review #${review.id}`}>
          Open review
        </NavigateButton>
      </div>
    </li>
  );
}
