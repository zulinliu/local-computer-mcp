export type ErrorCode =
  | "CONFIG_INVALID"
  | "ROOT_NOT_FOUND"
  | "ROOT_READ_ONLY"
  | "PATH_OUTSIDE_ROOT"
  | "PATH_INVALID"
  | "SYMLINK_ESCAPE"
  | "PATH_NOT_FOUND"
  | "PATH_EXISTS"
  | "PATH_NOT_REGULAR_FILE"
  | "FILE_TOO_LARGE"
  | "FILE_NOT_TEXT"
  | "WRITE_TOO_LARGE"
  | "EDIT_AMBIGUOUS_MATCH"
  | "EDIT_NOT_FOUND"
  | "SEARCH_TIMEOUT"
  | "RIPGREP_NOT_FOUND"
  | "SEARCH_SESSION_LIMIT"
  | "SEARCH_SESSION_NOT_FOUND"
  | "SHELL_SESSION_LIMIT"
  | "SHELL_SESSION_NOT_FOUND"
  | "SHELL_TIMEOUT"
  | "SHELL_UNSUPPORTED"
  | "SHELL_NOT_FOUND"
  | "PROCESS_KILL_FAILED"
  | "PROCESS_NOT_FOUND"
  | "EXTERNAL_KILL_DISABLED"
  | "CLOUDFLARED_NOT_FOUND"
  | "REMOTE_INSECURE_NOT_ACCEPTED"
  | "AUTHENTICATION_REQUIRED"
  | "AUTHENTICATION_INVALID"
  | "AUTHORIZATION_DENIED"
  | "TOOL_NOT_ALLOWED"
  | "TOOL_SCOPE_DENIED"
  | "RATE_LIMIT_EXCEEDED"
  | "COMMAND_POLICY_DENIED"
  | "APPROVAL_REQUIRED"
  | "SESSION_OWNER_MISMATCH"
  | "OPERATION_FAILED";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  return String(value);
}
