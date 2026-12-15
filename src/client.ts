import { Buffer } from "node:buffer";
import { APIError, PrintJobTimeoutError, ValidationError } from "./errors.js";
import type {
  Computer,
  CreatePrintJobParams,
  PrintBaseOptions,
  Printer,
  PrintJob,
  PrintJobEvent,
  WaitForPrintJobOptions,
} from "./types.js";

/** Global API endpoint (default). */
export const SERVER_GLOBAL = "https://api.printbase.cloud";
/** China API endpoint. */
export const SERVER_CN = "https://cn.api.printbase.cloud";

/** SDK version. */
export const VERSION = "0.1.0";

const USER_AGENT = `printbase-node/${VERSION}`;
const DEFAULT_TIMEOUT_MS = 30_000;
const WAIT_DEFAULT_TIMEOUT_MS = 120_000;
const WAIT_DEFAULT_INTERVAL_MS = 2_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** PrintBase API client. */
export class PrintBase {
  private readonly apiKey: string;
  private readonly server: string;
  private readonly timeoutMs: number;

  constructor(apiKey: string, options: PrintBaseOptions = {}) {
    if (typeof apiKey !== "string" || apiKey.length === 0) {
      throw new ValidationError("apiKey is required");
    }
    this.apiKey = apiKey;
    this.server = (options.server ?? SERVER_GLOBAL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** List all printers in the organization. */
  listPrinters(): Promise<Printer[]> {
    return this.request<Printer[]>("GET", "/v1/printers");
  }

  /** List all computers (desktop agents) in the organization. */
  listComputers(): Promise<Computer[]> {
    return this.request<Computer[]>("GET", "/v1/computers");
  }

  /**
   * Delete a computer. The API responds 409 while the computer is online,
   * which surfaces as an APIError with statusCode 409.
   */
  async deleteComputer(id: string): Promise<void> {
    await this.request<unknown>("DELETE", `/v1/computers/${encodeURIComponent(id)}`);
  }

  /**
   * Create a print job. Validates params locally before any HTTP call;
   * validation failures reject with ValidationError.
   */
  async createPrintJob(params: CreatePrintJobParams): Promise<PrintJob> {
    const body = buildCreatePrintJobBody(params);
    return this.request<PrintJob>("POST", "/v1/print-jobs", body, params.idempotencyKey);
  }

  /** List print jobs. */
  listPrintJobs(): Promise<PrintJob[]> {
    return this.request<PrintJob[]>("GET", "/v1/print-jobs");
  }

  /** Get a single print job by id. */
  getPrintJob(id: string): Promise<PrintJob> {
    return this.request<PrintJob>("GET", `/v1/print-jobs/${encodeURIComponent(id)}`);
  }

  /** List lifecycle events for a print job. */
  listPrintJobEvents(id: string): Promise<PrintJobEvent[]> {
    return this.request<PrintJobEvent[]>(
      "GET",
      `/v1/print-jobs/${encodeURIComponent(id)}/events`,
    );
  }

  /**
   * Poll getPrintJob until the job status is "completed" or "failed".
   * Returns the final PrintJob — a failed print is a result, not an exception.
   * Throws PrintJobTimeoutError when the deadline is exceeded.
   */
  async waitForPrintJob(id: string, options: WaitForPrintJobOptions = {}): Promise<PrintJob> {
    const timeoutMs = options.timeoutMs ?? WAIT_DEFAULT_TIMEOUT_MS;
    const intervalMs = options.intervalMs ?? WAIT_DEFAULT_INTERVAL_MS;
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      const job = await this.getPrintJob(id);
      if (job.status === "completed" || job.status === "failed") {
        return job;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new PrintJobTimeoutError(
          `print job ${id} did not reach a terminal status within ${timeoutMs}ms (last status: ${job.status})`,
        );
      }
      await sleep(Math.min(intervalMs, remaining));
    }
  }

  private async request<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.apiKey}`,
      "user-agent": USER_AGENT,
      accept: "application/json",
    };
    if (key !== undefined) {
      if (typeof key !== "string" || !/^[!-~]{1,128}$/.test(key)) {
        throw new ValidationError("Invalid idempotencyKey");
      }
      headers["idempotency-key"] = key;
    }
    let payload: string | undefined;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }

    const response = await fetch(this.server + path, {
      method,
      headers,
      redirect: "error",
      body: payload,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const text = await response.text();

    if (!response.ok) {
      let code = "";
      let message = text.slice(0, 512);
      try {
        const parsed: unknown = JSON.parse(text);
        if (parsed !== null && typeof parsed === "object") {
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.code === "string") code = obj.code;
          if (typeof obj.message === "string") message = obj.message;
        }
      } catch {
        // Not JSON — keep the truncated raw body as the message.
      }
      throw new APIError(response.status, code, message);
    }

    if (text.length === 0) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }
}

function buildCreatePrintJobBody(params: CreatePrintJobParams): Record<string, unknown> {
  const selectors =
    (params.printerCode !== undefined ? 1 : 0) + (params.printerId !== undefined ? 1 : 0);
  if (selectors !== 1) {
    throw new ValidationError("exactly one of printerCode or printerId is required");
  }

  const sources =
    (params.content !== undefined ? 1 : 0) +
    (params.contentBase64 !== undefined ? 1 : 0) +
    (params.contentUrl !== undefined ? 1 : 0);
  if (sources !== 1) {
    throw new ValidationError(
      "exactly one of content, contentBase64 or contentUrl is required",
    );
  }

  if (params.contentType !== "pdf" && params.contentType !== "raw") {
    throw new ValidationError('contentType must be "pdf" or "raw"');
  }

  if (params.copies !== undefined && (!Number.isInteger(params.copies) || params.copies < 1)) {
    throw new ValidationError("copies must be an integer >= 1");
  }

  const body: Record<string, unknown> = {};

  if (params.printerCode !== undefined) {
    let code = params.printerCode;
    if (typeof code === "bigint") {
      if (code > BigInt(Number.MAX_SAFE_INTEGER) || code < BigInt(0)) {
        throw new ValidationError(
          "printerCode is outside the JavaScript safe integer range",
        );
      }
      code = Number(code);
    } else if (!Number.isSafeInteger(code)) {
      throw new ValidationError("printerCode must be a safe integer");
    }
    body.printer_code = code;
  }
  if (params.printerId !== undefined) {
    body.printer_id = params.printerId;
  }

  body.content_type = params.contentType;

  if (params.content !== undefined) {
    body.content = Buffer.from(
      params.content.buffer,
      params.content.byteOffset,
      params.content.byteLength,
    ).toString("base64");
  } else if (params.contentBase64 !== undefined) {
    body.content = params.contentBase64;
  } else if (params.contentUrl !== undefined) {
    body.content_url = params.contentUrl;
  }

  if (params.copies !== undefined) {
    body.copies = params.copies;
  }
  if (params.options !== undefined) {
    body.options = params.options;
  }

  return body;
}
