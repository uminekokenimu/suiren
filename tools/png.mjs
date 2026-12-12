#!/usr/bin/env node
// Converts swimlane diagrams to PNG or PDF with headless Chromium.
//
//   node tools/png.mjs [options] <file.swim | file.svg>...
//
// Options:
//   --format <name>    png (default) or pdf: one page the size of the drawing,
//                      vectors and searchable text (DD-051)
//   --out <dir>        Write the files to this directory (default: next to each input)
//   --scale <n>        Pixel density of PNGs (default 2)
//   --theme <name>     Theme for .swim input: light (default), dark
//   --mode <name>      Mode for .swim input: document, screen, overview (DD-049)
//   --lane-order auto  Reorder lanes for .swim input
//
// The library has no runtime dependencies and does not draw PNGs or PDFs
// itself; this tool needs the devDependency playwright-core and a Chromium
// (DD-025).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { render } from "../dist/index.js";
import { launchBrowser, svgToPdf, svgToPng } from "./browser.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    format: { type: "string", default: "png" },
    mode: { type: "string" },
    out: { type: "string" },
    scale: { type: "string", default: "2" },
    theme: { type: "string", default: "light" },
    "lane-order": { type: "string", default: "source" },
  },
});

if (positionals.length === 0) {
  console.error("Usage: node tools/png.mjs [--format png|pdf] [--out dir] [--scale 2] [--theme light|dark] [--mode screen] <file.swim|file.svg>...");
  process.exit(2);
}
const scale = Number(values.scale);
if (!(scale > 0 && scale <= 8)) {
  console.error("--scale must be a number between 0 and 8");
  process.exit(2);
}
if (!["png", "pdf"].includes(values.format)) {
  console.error("--format must be png or pdf");
  process.exit(2);
}
if (values.mode !== undefined && !["document", "screen", "overview"].includes(values.mode)) {
  console.error("--mode must be document, screen, or overview");
  process.exit(2);
}
if (!["light", "dark"].includes(values.theme)) {
  console.error("--theme must be light or dark");
  process.exit(2);
}

const browser = await launchBrowser();
let failed = false;
try {
  for (const input of positionals) {
    try {
      const text = readFileSync(input, "utf8");
      const svg = input.endsWith(".svg")
        ? text
        : render(text, {
            theme: values.theme,
            laneOrder: values["lane-order"] === "auto" ? "auto" : "source",
            ...(values.mode ? { mode: values.mode } : {}),
            title: basename(input).replace(/\.[^.]*$/, ""),
          });
      const data =
        values.format === "pdf"
          ? await svgToPdf(browser, svg, { colorScheme: values.theme })
          : await svgToPng(browser, svg, { scale, colorScheme: values.theme });
      const outDir = values.out ?? dirname(input);
      mkdirSync(outDir, { recursive: true });
      const output = join(outDir, `${basename(input).replace(/\.[^.]*$/, "")}.${values.format}`);
      writeFileSync(output, data);
      console.log(`${input} -> ${output}`);
    } catch (e) {
      failed = true;
      console.error(`${input}: ${e.message}${e.line ? ` (line ${e.line})` : ""}`);
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
