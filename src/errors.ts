/** Base class for all errors thrown by the PrintBase SDK. */
export class PrintBaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrintBaseError";
  }
}

/** Bad local arguments — thrown before any HTTP request is made. */
export class ValidationError extends PrintBaseError {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** A non-2xx response from the PrintBase API. */
export class APIError extends PrintBaseError {
  /** HTTP status code of the response. */
  readonly statusCode: number;
  /** Machine-readable error code from the API body (empty string if absent). */
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "APIError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** waitForPrintJob deadline exceeded before the job reached a terminal status. */
export class PrintJobTimeoutError extends PrintBaseError {
  constructor(message: string) {
    super(message);
    this.name = "PrintJobTimeoutError";
  }
}
