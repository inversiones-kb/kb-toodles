// Renders the receipts of a quincena to one HTML file (a sheet per person) and, if Chrome is found, to a PDF. Uses the live computed lines (a preview / rehearsal).
// Usage: npx tsx --env-file=.env.local scripts/payroll-receipts.ts <branch> <year> <month> <half> <outDir> [nameRegex|--morning] [--real]
import { existsSync, writeFileSync } from "fs";
import { execFileSync } from "child_process";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Receipt, ReceiptSheets, RECEIPT_CSS } from "../src/components/payroll/Receipt";
import { computeQuincena } from "../src/lib/payroll-period";
import { roundPay } from "../src/utils/pay-explain";
import { BRANCH_TITLE } from "./_branch-title";

(globalThis as unknown as { React: typeof React }).React = React; // tsx compiles JSX the classic way
(async () => {
  const [branch, y, m, h, out] = [process.argv[2] as "la-fria" | "colon", Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]) as 1 | 2, process.argv[6]];
  const { dates, lines } = await computeQuincena(branch, y, m, h);
  const real = process.argv.includes("--real"); // no "ensayo" banner: receipts to hand out; days not marked yet show as today / pending
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" });
  const morning = process.argv.includes("--morning"); // only people whose own shift is the morning
  const only = process.argv[7] && !process.argv[7].startsWith("--") ? new RegExp(process.argv[7], "i") : null;
  // --total: the receipt shows what the person is paid in full (advances are only our payment control, taken out of the slip).
  const total = process.argv.includes("--total");
  const full = (l: (typeof lines)[number]) => (total && l.advances ? { ...l, net: l.net + l.advances, pay: roundPay(l.net + l.advances), advances: 0, events: l.events.filter((e) => e.type !== "ADVANCE") } : l);
  const slips = lines.filter((l) => !l.left && (!only || only.test(l.name)) && (!morning || l.shift === "MORNING")).map(full).map((l) => createElement(Receipt, { key: l.id, l, dates, store: BRANCH_TITLE[branch], rehearsal: !real, today: real ? today : undefined }));
  const body = renderToStaticMarkup(createElement(ReceiptSheets, { slips }));
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Recibos de la quincena</title><style>body{margin:0;background:#e5e7eb}@media screen{.rc-page{margin:24px auto;box-shadow:0 2px 12px #0003}}${RECEIPT_CSS}</style></head><body class="rc-sheet">${body}</body></html>`;
  writeFileSync(`${out}/recibos.html`, html);
  console.log(slips.length + " recibos →", `${out}/recibos.html`);
  const chrome = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"].find((p) => existsSync(p)) ?? "chrome";
  try {
    execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${out}/recibos.pdf`, `file://${out}/recibos.html`], { stdio: "ignore", timeout: 60000 });
    console.log("PDF →", `${out}/recibos.pdf`);
  } catch (e) {
    console.log("sin PDF:", (e as Error).message);
  }
})();
