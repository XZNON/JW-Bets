/**
 * The shared error shape for every route handler under app/api/. See docs/API.md
 * "Errors" — every non-2xx response is `{ error: { code, message, details? } }`.
 *
 * A route handler throws `ApiError`; `errorResponse` below is the single place that
 * turns it into a `NextResponse`. Handlers don't hand-roll status codes so the wire
 * format can't drift from the contract one route at a time.
 */

import { NextResponse } from "next/server";

/** Mirrors the "Errors" table in docs/API.md. Keep the two in sync. */
export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_CREATOR"
  | "NOT_ADMIN"
  | "NOT_WINNER"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "BET_CLOSED"
  | "INVALID_TRANSITION"
  | "BET_DISPUTED"
  | "IMMUTABLE"
  | "ALREADY_EXISTS";

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_CREATOR: 403,
  NOT_ADMIN: 403,
  NOT_WINNER: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  BET_CLOSED: 409,
  INVALID_TRANSITION: 409,
  BET_DISPUTED: 409,
  IMMUTABLE: 409,
  ALREADY_EXISTS: 409,
};

export class ApiError extends Error {
  code: ApiErrorCode;
  details?: unknown;

  constructor(code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.details = details;
  }
}

/**
 * Route handlers call this from a top-level try/catch (or a wrapper — see
 * `withRoute` below). An `ApiError` becomes its documented status; anything else
 * is a bug, logged and reported as a bare 500 rather than leaking internals.
 */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } },
      { status: STATUS_BY_CODE[err.code] },
    );
  }

  console.error(err);
  return NextResponse.json(
    { error: { code: "INTERNAL", message: "Something went wrong." } },
    { status: 500 },
  );
}

/** Wraps a route handler so every thrown ApiError becomes the right HTTP response. */
export function withRoute<Args extends unknown[]>(
  handler: (...args: Args) => Promise<NextResponse>,
): (...args: Args) => Promise<NextResponse> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
