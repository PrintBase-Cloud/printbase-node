export type PrinterStatus = "online" | "offline" | (string & {});

export type PrintJobStatus =
  | "queued"
  | "dispatched"
  | "printing"
  | "completed"
  | "failed";

export type ContentType = "pdf" | "raw";

/**
 * A printer connected through a PrintBase desktop agent.
 * Field names mirror the wire format. Unknown fields are preserved.
 */
export interface Printer {
  id: string;
  code: number;
  computer_id: string;
  printer_uid: string;
  name: string;
  status: PrinterStatus;
  capabilities: string[];
  created_at: string;
  [key: string]: unknown;
}

/**
 * A print job. Field names mirror the wire format. Unknown fields are preserved.
 */
export interface PrintJob {
  id: string;
  organization_id: string;
  printer_id: string;
  printer_code: number;
  status: PrintJobStatus;
  content_type: ContentType;
  content_url: string;
  copies: number;
  options: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

/**
 * A computer running the PrintBase desktop agent. The API schema is not
 * pinned down, so this is a loosely-typed map with a few common fields.
 */
export interface Computer {
  id?: string;
  name?: string;
  hostname?: string;
  status?: string;
  [key: string]: unknown;
}

/** A print job lifecycle event, passed through from the API as-is. */
export type PrintJobEvent = Record<string, unknown>;

/** Parameters for {@link PrintBase.createPrintJob}. */
export interface CreatePrintJobParams {
  /** Reuse only for retries of the same print request. */
  idempotencyKey?: string;
  /** Printer code (int64). Exactly one of printerCode / printerId is required. Prefer printerCode. */
  printerCode?: number | bigint;
  /** Printer id. Exactly one of printerCode / printerId is required. */
  printerId?: string;
  /** Content type of the job: "pdf" or "raw" (e.g. ZPL). Required. */
  contentType: ContentType;
  /** Raw content bytes. The SDK base64-encodes them. Exactly one content source is required. */
  content?: Uint8Array;
  /** Base64-encoded content, sent unchanged. Exactly one content source is required. */
  contentBase64?: string;
  /** URL the agent downloads the content from. Exactly one content source is required. */
  contentUrl?: string;
  /** Number of copies (min 1). Omitted when unset. */
  copies?: number;
  /** Printer-specific options, passed through as-is. */
  options?: Record<string, unknown>;
}

/** Options for the PrintBase client constructor. */
export interface PrintBaseOptions {
  /** API server base URL. Defaults to SERVER_GLOBAL. Trailing slashes are trimmed. */
  server?: string;
  /** Per-request timeout in milliseconds. Defaults to 30000. */
  timeoutMs?: number;
}

/** Options for {@link PrintBase.waitForPrintJob}. */
export interface WaitForPrintJobOptions {
  /** Overall deadline in milliseconds. Defaults to 120000. */
  timeoutMs?: number;
  /** Polling interval in milliseconds. Defaults to 2000. */
  intervalMs?: number;
}
