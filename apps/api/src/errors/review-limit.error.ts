export class ReviewLimitError extends Error {
  readonly code: "GITHUB_UNPROCESSABLE";

  constructor(message: string) {
    super(message);
    this.name = "ReviewLimitError";
    this.code = "GITHUB_UNPROCESSABLE";
  }
}
