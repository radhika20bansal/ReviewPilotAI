import {
  DatabaseOutlined,
  EyeOutlined,
  LoadingOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import { Button, Modal, Typography } from "antd";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useConflictingReview, useStartReview } from "../hooks/useReviews";
import { APP_ROUTES, pullRequestsPath, reviewDetailsPath, reviewHistoryPath } from "../navigation";
import type { GitHubPullRequestDetails, PullRequestParams } from "../types/github";
import { AGENT_NAMES } from "../types/review";
import { AGENT_INFO, isReviewActive } from "../utils/review";
import { describeStartReviewError, toDisplayError, type StartReviewError } from "../utils/review-errors";
import { ErrorState } from "./ErrorState";
import { NavigateButton } from "./ListControls";
import { AgentIcon, CommitSha } from "./ReviewMeta";

type ConflictProps = {
  params: PullRequestParams;
  headSha: string;
  described: StartReviewError;
  onRetry: () => void;
};

function ConflictAlert({ params, headSha, described, onRetry }: ConflictProps) {
  const knownId = described.existingReviewId;
  const lookup = useConflictingReview(params, headSha, knownId === undefined);
  const found = lookup.data ?? null;
  const reviewId = knownId ?? found?.id;
  const finished = found !== null && !isReviewActive(found.status);

  let message = described.message;
  if (knownId === undefined) {
    if (lookup.isPending) {
      message += " Looking up the existing review…";
    } else if (lookup.isError) {
      message += " The existing review could not be looked up. Check again in a moment.";
    } else if (finished) {
      message =
        "Another review for this pull request and head commit was already running and has since finished. You can view the latest review for this commit or start a new one.";
    } else if (!found) {
      message += " No running review was found, so it may have finished. You can try again.";
    } else {
      message += " Open it to follow its progress.";
    }
  }

  const canRetry = knownId === undefined && lookup.isSuccess && (finished || !found);

  return (
    <ErrorState
      type="warning"
      title={described.title}
      error={toDisplayError(null, { ...described, message })}
      onRetry={canRetry ? onRetry : undefined}
      retryLabel="Start a new review"
      extraAction={
        <>
          {reviewId !== undefined ? (
            <NavigateButton to={reviewDetailsPath(reviewId)} primary icon={<EyeOutlined aria-hidden="true" />}>
              {finished ? `View latest review #${reviewId}` : `View existing review #${reviewId}`}
            </NavigateButton>
          ) : null}
          {lookup.isError ? (
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={lookup.isFetching}
              onClick={() => void lookup.refetch()}
            >
              Check again
            </Button>
          ) : null}
        </>
      }
    />
  );
}

type StartReviewErrorAlertProps = {
  params: PullRequestParams;
  headSha: string;
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
};

function StartReviewErrorAlert({ params, headSha, error, onRetry, retrying }: StartReviewErrorAlertProps) {
  const described = describeStartReviewError(error);
  const container = useRef<HTMLDivElement>(null);

  // The confirm button disappears on failure, so focus moves to the explanation.
  useEffect(() => {
    container.current?.focus();
  }, []);

  return (
    <div ref={container} tabIndex={-1} className="start-review-error">
      {described.kind === "conflict" ? (
        <ConflictAlert params={params} headSha={headSha} described={described} onRetry={onRetry} />
      ) : (
        <ErrorState
          type={described.kind === "stale" || described.kind === "rate-limited" ? "warning" : "error"}
          title={described.title}
          error={toDisplayError(error, described)}
          onRetry={described.retryLabel ? onRetry : undefined}
          retryLabel={described.retryLabel}
          retrying={retrying}
          extraAction={
            described.kind === "invalid" ? (
              <NavigateButton to={APP_ROUTES.repositories}>Go to repositories</NavigateButton>
            ) : described.kind === "not-found" ? (
              <NavigateButton to={pullRequestsPath(params)}>Back to pull requests</NavigateButton>
            ) : described.kind === "timeout" || described.kind === "network" || described.kind === "server" ? (
              <NavigateButton to={reviewHistoryPath(params)}>Check review history</NavigateButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

type StartReviewProps = {
  params: PullRequestParams;
  pullRequest: GitHubPullRequestDetails;
  refreshingPullRequest?: boolean;
};

export function StartReview({ params, pullRequest, refreshingPullRequest = false }: StartReviewProps) {
  const navigate = useNavigate();
  const mutation = useStartReview(params);
  const [open, setOpen] = useState(false);
  // Blocks a second click that lands before React re-renders with the pending state.
  const locked = useRef(false);
  const agentsId = useId();

  const busy = mutation.isSubmitting || mutation.isSuccess;
  const error = mutation.isError ? mutation.error : null;

  const openDialog = () => {
    if (busy) {
      return;
    }
    mutation.reset();
    setOpen(true);
  };

  const closeDialog = () => {
    if (locked.current || busy) {
      return;
    }
    setOpen(false);
  };

  const submit = () => {
    if (locked.current || mutation.isInFlight()) {
      return;
    }
    locked.current = true;
    mutation.mutate(undefined, {
      // Skipped by TanStack Query when the user has already left this page.
      onSuccess: (review) => void navigate(reviewDetailsPath(review.id)),
      onError: () => {
        locked.current = false;
      },
    });
  };

  return (
    <>
      <Button
        type="primary"
        block
        icon={<PlayCircleOutlined />}
        loading={busy && !open}
        aria-haspopup="dialog"
        onClick={openDialog}
      >
        Start review
      </Button>
      <Typography.Paragraph type="secondary" className="details-hint">
        {busy && !open
          ? "A review for this pull request is still running."
          : "Runs four specialised agents and saves the result in ReviewPilot."}
      </Typography.Paragraph>

      <Modal
        open={open}
        title="Start a review?"
        width={560}
        centered
        destroyOnHidden
        closable={!busy}
        keyboard={!busy}
        mask={{ closable: !busy }}
        onCancel={closeDialog}
        footer={
          <div className="start-review-footer">
            <Button onClick={closeDialog} disabled={busy}>
              {error ? "Close" : "Cancel"}
            </Button>
            {error ? null : (
              <Button type="primary" loading={busy} onClick={submit}>
                {busy ? "Running review…" : "Confirm and start"}
              </Button>
            )}
          </div>
        }
      >
        <p className="start-review-intro">
          ReviewPilot will analyse the changes in this pull request.
        </p>

        {error ? (
          <StartReviewErrorAlert
            params={params}
            headSha={pullRequest.headSha}
            error={error}
            onRetry={submit}
            retrying={refreshingPullRequest && describeStartReviewError(error).kind === "stale"}
          />
        ) : null}

        <dl className="review-facts start-review-facts">
          <div>
            <dt>Repository</dt>
            <dd>{`${params.owner}/${params.repo}`}</dd>
          </div>
          <div>
            <dt>Pull request</dt>
            <dd>#{pullRequest.number}</dd>
          </div>
          <div>
            <dt>Title</dt>
            <dd>{pullRequest.title}</dd>
          </div>
          <div>
            <dt>Head commit</dt>
            <dd>
              <CommitSha sha={pullRequest.headSha} />
            </dd>
          </div>
        </dl>

        <h3 id={agentsId} className="start-review-heading">
          Four specialised agents will run
        </h3>
        <ul className="list start-review-agents" aria-labelledby={agentsId}>
          {AGENT_NAMES.map((agentName) => (
            <li key={agentName}>
              <AgentIcon agentName={agentName} small />
              <div>
                <Typography.Text strong>{AGENT_INFO[agentName].label}</Typography.Text>
                <div className="start-review-agent-description">{AGENT_INFO[agentName].description}</div>
              </div>
            </li>
          ))}
        </ul>

        <div className="start-review-note">
          <DatabaseOutlined aria-hidden="true" />
          <p>
            <strong>Stored locally in ReviewPilot.</strong> This review does not publish comments to
            GitHub or approve the pull request.
          </p>
        </div>

        <div role="status" aria-live="polite">
          {busy ? (
            <p className="start-review-progress">
              <LoadingOutlined aria-hidden="true" />
              Fetching the latest changes and running the agents. The review opens when it is ready.
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
