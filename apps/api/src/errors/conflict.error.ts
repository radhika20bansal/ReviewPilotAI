export class ConflictError extends Error {
  readonly code: "DATABASE_CONFLICT";
  readonly details?: { path: string; message: string }[];

  constructor(message: string, details?: { path: string; message: string }[]) {
    super(message);
    this.name = "ConflictError";
    this.code = "DATABASE_CONFLICT";
    this.details = details;
  }
}
