export class StalePullRequestError extends Error {
  readonly code: "GITHUB_UNPROCESSABLE";

  constructor() {
    super("Pull request head changed while the review was starting. Retry the review.");
    this.name = "StalePullRequestError";
    this.code = "GITHUB_UNPROCESSABLE";
  }
}
