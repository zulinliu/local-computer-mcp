import { AppError, errorMessage } from "./errors.js";
import type { ToolResultData } from "../types.js";

export function success(
  data: unknown,
  options: {
    warnings?: string[];
    truncated?: boolean;
    nextCursor?: string | null;
    sessionId?: string | null;
  } = {},
): ToolResultData {
  return {
    ok: true,
    data,
    warnings: options.warnings ?? [],
    truncated: options.truncated ?? false,
    nextCursor: options.nextCursor ?? null,
    sessionId: options.sessionId ?? null,
    error: null
  };
}

export function failure(value: unknown): ToolResultData {
  if (value instanceof AppError) {
    return {
      ok: false,
      data: null,
      warnings: [],
      truncated: false,
      nextCursor: null,
      sessionId: null,
      error: {
        code: value.code,
        message: value.message,
        details: value.details
      }
    };
  }
  return {
    ok: false,
    data: null,
    warnings: [],
    truncated: false,
    nextCursor: null,
    sessionId: null,
    error: {
      code: "OPERATION_FAILED",
      message: errorMessage(value)
    }
  };
}
