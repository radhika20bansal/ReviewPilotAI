export class NotFoundError extends Error {
  readonly code: "DATABASE_NOT_FOUND";

  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
    this.code = "DATABASE_NOT_FOUND";
  }
}
