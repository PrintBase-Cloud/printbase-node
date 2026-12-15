# printbase

The official Node.js/TypeScript SDK for [PrintBase](https://printbase.cloud) — send print jobs to any printer connected through the PrintBase desktop agent, straight from your backend.

Zero runtime dependencies. Ships ESM + CJS with full type declarations. Requires Node.js >= 18.17.

## Install

```sh
npm install printbase
```

## Safe retries

Set `idempotencyKey` when creating a job. Assign one key per intended print (1–128 printable ASCII characters without spaces). After a timeout, retry with the same key and payload. A changed payload may return HTTP 409. Use a fresh key for an intentional reprint.

[Run the examples](https://github.com/PrintBase-Cloud/printbase-examples) · [Print job API](https://www.printbase.cloud/docs/api/print-jobs-api)

## Quickstart

### List printers

```ts
import { PrintBase } from "printbase";

const client = new PrintBase("YOUR_API_KEY");

const printers = await client.listPrinters();
for (const p of printers) {
  console.log(p.code, p.name, p.status);
}
```

### Print a PDF by URL

```ts
const job = await client.createPrintJob({
  printerCode: 12345,
  contentType: "pdf",
  contentUrl: "https://example.com/shipping-label.pdf",
  copies: 1,
});
console.log("created job", job.id, job.status);
```

### Print raw ZPL from bytes

```ts
const zpl = new TextEncoder().encode("^XA^FO50,50^FDHello, PrintBase^FS^XZ");

const job = await client.createPrintJob({
  printerCode: 12345,
  contentType: "raw",
  content: zpl, // Uint8Array — the SDK base64-encodes it for you
});
```

You can also pass pre-encoded content with `contentBase64`. Exactly one of `content`, `contentBase64`, or `contentUrl` must be provided, and exactly one of `printerCode` or `printerId`.

### Wait for completion

```ts
const finished = await client.waitForPrintJob(job.id, {
  timeoutMs: 120_000, // default
  intervalMs: 2_000, // default
});
if (finished.status === "completed") {
  console.log("printed!");
} else {
  console.log("print failed", finished.id);
}
```

`waitForPrintJob` resolves with the final job for both `completed` and `failed` — a failed print is a result, not an exception. If the job does not reach a terminal status within `timeoutMs`, it throws `PrintJobTimeoutError`.

### Other methods

```ts
await client.listComputers(); // computers running the desktop agent
await client.deleteComputer("cmp_id"); // 409 APIError while the computer is online
await client.listPrintJobs();
await client.getPrintJob("job_id");
await client.listPrintJobEvents("job_id"); // lifecycle events, passed through as objects
```

## Region servers

The client talks to the global endpoint by default. For mainland China, use the CN endpoint:

```ts
import { PrintBase, SERVER_GLOBAL, SERVER_CN } from "printbase";

const global = new PrintBase("YOUR_API_KEY", { server: SERVER_GLOBAL }); // https://api.printbase.cloud (default)
const china = new PrintBase("YOUR_API_KEY", { server: SERVER_CN }); // https://cn.api.printbase.cloud
```

You can also pass `timeoutMs` (per-request HTTP timeout, default 30000).

## Error handling

All SDK errors extend `PrintBaseError`:

- `ValidationError` — bad local arguments; thrown before any HTTP request is made.
- `APIError` — non-2xx API response; has `statusCode` (number), `code` (string), and `message`. If the response body is not valid JSON, `message` is the raw body truncated to ~512 characters and `code` is empty.
- `PrintJobTimeoutError` — `waitForPrintJob` deadline exceeded.

Network/transport failures (DNS errors, connection resets, per-request timeouts) are not wrapped: they propagate as the platform's native errors from `fetch` (e.g. `TypeError`, or a `TimeoutError` `DOMException` when the `timeoutMs` request timeout fires).

```ts
import { APIError, ValidationError, PrintJobTimeoutError } from "printbase";

try {
  await client.createPrintJob({
    printerCode: 12345,
    contentType: "pdf",
    contentUrl: "https://example.com/label.pdf",
  });
} catch (err) {
  if (err instanceof ValidationError) {
    console.error("bad arguments:", err.message);
  } else if (err instanceof APIError) {
    console.error(`API error ${err.statusCode} [${err.code}]: ${err.message}`);
  } else {
    throw err; // network / unexpected
  }
}
```

## 中文快速开始

安装：

```sh
npm install printbase
```

列出打印机：

```ts
import { PrintBase, SERVER_CN } from "printbase";

// 中国大陆请使用 SERVER_CN 节点
const client = new PrintBase("YOUR_API_KEY", { server: SERVER_CN });

const printers = await client.listPrinters();
for (const p of printers) {
  console.log(p.code, p.name, p.status);
}
```

通过 URL 打印 PDF：

```ts
const job = await client.createPrintJob({
  printerCode: 12345,
  contentType: "pdf",
  contentUrl: "https://example.com/shipping-label.pdf",
  copies: 1,
});
```

打印原始 ZPL 字节（SDK 会自动进行 base64 编码）：

```ts
const zpl = new TextEncoder().encode("^XA^FO50,50^FDHello, PrintBase^FS^XZ");

const job = await client.createPrintJob({
  printerCode: 12345,
  contentType: "raw",
  content: zpl,
});
```

等待打印完成（`completed` 与 `failed` 都会正常返回结果；超时抛出 `PrintJobTimeoutError`）：

```ts
const finished = await client.waitForPrintJob(job.id);
console.log("最终状态：", finished.status);
```
