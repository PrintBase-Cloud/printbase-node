// PrintBase quickstart — mirrors the README.
//
// Run with:
//   PRINTBASE_API_KEY=... PRINTBASE_PRINTER_CODE=12345 node examples/quickstart.mjs
//
// From a checkout of this repo, build first (`npm install && npm run build`).
import { PrintBase, SERVER_GLOBAL, APIError, PrintJobTimeoutError } from "printbase";

const apiKey = process.env.PRINTBASE_API_KEY;
if (!apiKey) {
  console.error("Set PRINTBASE_API_KEY first.");
  process.exit(1);
}

const client = new PrintBase(apiKey, { server: process.env.PRINTBASE_SERVER ?? SERVER_GLOBAL });

try {
  // 1. List printers.
  const printers = await client.listPrinters();
  console.log("Printers:");
  for (const p of printers) {
    console.log(`  #${p.code} ${p.name} (${p.status})`);
  }

  const printerCode = Number(process.env.PRINTBASE_PRINTER_CODE ?? printers[0]?.code);
  if (!Number.isFinite(printerCode)) {
    console.error("No printer available; set PRINTBASE_PRINTER_CODE.");
    process.exit(1);
  }

  // 2. Print a PDF by URL.
  const pdfJob = await client.createPrintJob({
    printerCode,
    contentType: "pdf",
    contentUrl: "https://example.com/shipping-label.pdf",
    copies: 1,
  });
  console.log("Created PDF job:", pdfJob.id, pdfJob.status);

  // 3. Print raw ZPL from bytes (the SDK base64-encodes them).
  const zpl = new TextEncoder().encode("^XA^FO50,50^FDHello, PrintBase^FS^XZ");
  const zplJob = await client.createPrintJob({
    printerCode,
    contentType: "raw",
    content: zpl,
  });
  console.log("Created ZPL job:", zplJob.id, zplJob.status);

  // 4. Wait for completion (a failed print is a result, not an exception).
  const finished = await client.waitForPrintJob(zplJob.id, { timeoutMs: 120_000, intervalMs: 2_000 });
  console.log("Final status:", finished.status);
} catch (err) {
  if (err instanceof PrintJobTimeoutError) {
    console.error("Timed out waiting for the print job.");
  } else if (err instanceof APIError) {
    console.error(`API error ${err.statusCode} [${err.code}]: ${err.message}`);
  } else {
    throw err;
  }
  process.exit(1);
}
