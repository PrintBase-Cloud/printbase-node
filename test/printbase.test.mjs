import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import {
  PrintBase,
  SERVER_GLOBAL,
  SERVER_CN,
  VERSION,
  PrintBaseError,
  ValidationError,
  APIError,
  PrintJobTimeoutError,
} from "../dist/esm/index.js";

// ---------------------------------------------------------------------------
// Mock server: a real node:http server on an ephemeral port. Each test
// registers a handler; every request is recorded (method, path, headers, body).
// ---------------------------------------------------------------------------

let server;
let baseUrl;
let handler = null;
const requests = [];

function setHandler(fn) {
  requests.length = 0;
  handler = fn;
}

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const record = {
        method: req.method,
        path: req.url,
        headers: req.headers,
        body: raw.length > 0 ? JSON.parse(raw) : null,
      };
      requests.push(record);
      handler(record, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

// ---------------------------------------------------------------------------
// 1. Bearer auth + User-Agent headers are sent.
// ---------------------------------------------------------------------------

test("sends Bearer auth and User-Agent headers", async () => {
  setHandler((req, res) => json(res, 200, []));
  // Trailing slash on server must be trimmed.
  const client = new PrintBase("pb_test_key", { server: baseUrl + "/" });

  const printers = await client.listPrinters();
  assert.deepEqual(printers, []);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].path, "/v1/printers");
  assert.equal(requests[0].headers.authorization, "Bearer pb_test_key");
  assert.equal(requests[0].headers["user-agent"], `printbase-node/${VERSION}`);
  assert.equal(VERSION, "0.1.0");
});

// ---------------------------------------------------------------------------
// 2. createPrintJob wire body + local validation.
// ---------------------------------------------------------------------------

test("createPrintJob base64-encodes bytes and omits unset fields", async () => {
  setHandler((req, res) => json(res, 201, { id: "job_1", status: "queued" }));
  const client = new PrintBase("k", { server: baseUrl });

  const bytes = new TextEncoder().encode("^XA^FDhello^FS^XZ");
  const job = await client.createPrintJob({
    idempotencyKey: "label-42",
    printerCode: 12345,
    contentType: "raw",
    content: bytes,
  });
  assert.equal(job.id, "job_1");

  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].path, "/v1/print-jobs");
  assert.equal(requests[0].headers["idempotency-key"], "label-42");
  assert.equal(requests[0].headers["content-type"], "application/json");
  assert.deepEqual(requests[0].body, {
    printer_code: 12345,
    content_type: "raw",
    content: Buffer.from(bytes).toString("base64"),
  });
  // Unset fields are omitted entirely (no nulls).
  const keys = Object.keys(requests[0].body).sort();
  assert.deepEqual(keys, ["content", "content_type", "printer_code"]);
});

test("createPrintJob sends contentBase64 unchanged and contentUrl as content_url", async () => {
  setHandler((req, res) => json(res, 201, { id: "job_2", status: "queued" }));
  const client = new PrintBase("k", { server: baseUrl });

  await client.createPrintJob({
    printerId: "prn_1",
    contentType: "pdf",
    contentBase64: "JVBERi0=",
    copies: 2,
    options: { duplex: true },
  });
  assert.deepEqual(requests[0].body, {
    printer_id: "prn_1",
    content_type: "pdf",
    content: "JVBERi0=",
    copies: 2,
    options: { duplex: true },
  });

  await client.createPrintJob({
    printerCode: 7,
    contentType: "pdf",
    contentUrl: "https://example.com/label.pdf",
  });
  assert.deepEqual(requests[1].body, {
    printer_code: 7,
    content_type: "pdf",
    content_url: "https://example.com/label.pdf",
  });
});

test("createPrintJob validates locally before any HTTP call", async () => {
  setHandler(() => {
    throw new Error("server must not be reached");
  });
  const client = new PrintBase("k", { server: baseUrl });

  // Zero printer selectors.
  await assert.rejects(
    client.createPrintJob({ contentType: "pdf", contentUrl: "https://x" }),
    ValidationError,
  );
  // Two printer selectors.
  await assert.rejects(
    client.createPrintJob({
      printerCode: 1,
      printerId: "p",
      contentType: "pdf",
      contentUrl: "https://x",
    }),
    ValidationError,
  );
  // Zero content sources.
  await assert.rejects(
    client.createPrintJob({ printerCode: 1, contentType: "pdf" }),
    ValidationError,
  );
  // Two content sources.
  await assert.rejects(
    client.createPrintJob({
      printerCode: 1,
      contentType: "raw",
      content: new Uint8Array([1]),
      contentBase64: "AQ==",
    }),
    ValidationError,
  );
  // ValidationError is a PrintBaseError.
  await assert.rejects(
    client.createPrintJob({ contentType: "pdf" }),
    PrintBaseError,
  );

  assert.equal(requests.length, 0, "no HTTP request may be performed");
});

// ---------------------------------------------------------------------------
// 3. APIError parsing from a 401 body.
// ---------------------------------------------------------------------------

test("parses APIError from a 401 JSON body", async () => {
  setHandler((req, res) =>
    json(res, 401, { code: "UNAUTHORIZED", message: "bad key" }),
  );
  const client = new PrintBase("bad", { server: baseUrl });

  await assert.rejects(client.listPrinters(), (err) => {
    assert.ok(err instanceof APIError);
    assert.ok(err instanceof PrintBaseError);
    assert.equal(err.statusCode, 401);
    assert.equal(err.code, "UNAUTHORIZED");
    assert.equal(err.message, "bad key");
    return true;
  });
});

test("falls back to truncated raw body when error body is not JSON", async () => {
  setHandler((req, res) => {
    res.writeHead(502, { "content-type": "text/html" });
    res.end("<html>bad gateway" + "x".repeat(1000) + "</html>");
  });
  const client = new PrintBase("k", { server: baseUrl });

  await assert.rejects(client.listPrinters(), (err) => {
    assert.ok(err instanceof APIError);
    assert.equal(err.statusCode, 502);
    assert.equal(err.code, "");
    assert.ok(err.message.startsWith("<html>bad gateway"));
    assert.ok(err.message.length <= 512);
    return true;
  });
});

// ---------------------------------------------------------------------------
// 4. waitForPrintJob polls to completion and honors timeout.
// ---------------------------------------------------------------------------

test("waitForPrintJob polls until completed", async () => {
  let polls = 0;
  setHandler((req, res) => {
    polls += 1;
    const status = polls < 3 ? "queued" : "completed";
    json(res, 200, { id: "job_9", status });
  });
  const client = new PrintBase("k", { server: baseUrl });

  const job = await client.waitForPrintJob("job_9", { intervalMs: 10, timeoutMs: 5000 });
  assert.equal(job.status, "completed");
  assert.equal(polls, 3);
  assert.equal(requests[0].path, "/v1/print-jobs/job_9");
});

test("waitForPrintJob returns a failed job as a result, not an exception", async () => {
  setHandler((req, res) => json(res, 200, { id: "job_f", status: "failed" }));
  const client = new PrintBase("k", { server: baseUrl });

  const job = await client.waitForPrintJob("job_f", { intervalMs: 10 });
  assert.equal(job.status, "failed");
});

test("waitForPrintJob throws PrintJobTimeoutError on deadline", async () => {
  setHandler((req, res) => json(res, 200, { id: "job_s", status: "printing" }));
  const client = new PrintBase("k", { server: baseUrl });

  await assert.rejects(
    client.waitForPrintJob("job_s", { intervalMs: 10, timeoutMs: 60 }),
    PrintJobTimeoutError,
  );
});

// ---------------------------------------------------------------------------
// Extras: path escaping, empty DELETE body, exported constants, CJS build.
// ---------------------------------------------------------------------------

test("URL-escapes path parameters and handles empty DELETE responses", async () => {
  setHandler((req, res) => {
    res.writeHead(204);
    res.end();
  });
  const client = new PrintBase("k", { server: baseUrl });

  await client.deleteComputer("cmp/1 2");
  assert.equal(requests[0].method, "DELETE");
  assert.equal(requests[0].path, "/v1/computers/cmp%2F1%202");
});

test("exports server constants", () => {
  assert.equal(SERVER_GLOBAL, "https://api.printbase.cloud");
  assert.equal(SERVER_CN, "https://cn.api.printbase.cloud");
});

test("CJS build is requireable and exports the same surface", () => {
  const require = createRequire(import.meta.url);
  const cjs = require("../dist/cjs/index.js");
  assert.equal(typeof cjs.PrintBase, "function");
  assert.equal(cjs.SERVER_CN, SERVER_CN);
  assert.equal(typeof cjs.APIError, "function");
  assert.equal(typeof cjs.ValidationError, "function");
  assert.equal(typeof cjs.PrintJobTimeoutError, "function");
});
