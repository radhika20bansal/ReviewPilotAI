export class ConflictError extends Error {
  readonly code: "DATABASE_CONFLICT";

  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
    this.code = "DATABASE_CONFLICT";
  }
}
