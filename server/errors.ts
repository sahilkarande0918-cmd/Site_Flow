/** An error whose message is safe and useful to show to the person using the app. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = "invalid",
  ) {
    super(message);
  }
}
export const notFound = (what = "This item") =>
  new AppError(`${what} was not found, or you do not have access to it.`, 404, "not_found");
export const forbidden = (message = "Your role does not allow this action.") => new AppError(message, 403, "forbidden");
export const conflict = (message: string) => new AppError(message, 409, "conflict");

const CONSTRAINTS: Record<string, string> = {
  work_items_drawing_number: "This drawing number already exists in the project.",
  approval_once: "This revision has already been approved.",
  revision_number: "Someone else just added this revision. Refresh and try again.",
  one_pending_request: "A revision request is already waiting for a decision on this drawing.",
};
/** Turns database guards into readable messages. Returns null for anything unexpected. */
export function fromDatabase(e: unknown): AppError | null {
  let err = e as { code?: string; constraint?: string; message?: string; cause?: unknown } | undefined;
  while (err && !err.code && err.cause) err = err.cause as typeof err;
  if (err?.code === "SF001") return conflict(err.message ?? "This record is locked.");
  if (err?.code === "23505") return conflict(CONSTRAINTS[err.constraint ?? ""] ?? "This record already exists.");
  return null;
}
