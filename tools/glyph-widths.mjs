#!/usr/bin/env node
// Reads the advance widths of letters from installed fonts, in thousandths
// of an em, and prints them as the tables of src/glyphwidths.ts (DD-067):
// Liberation Sans (the metrics of Arial and Helvetica) for the default
// metrics, DejaVu Sans regular and bold for the wide ones (DD-046). Beyond
// ASCII the default tables also cover Inter, which stands for the system
// fonts of Apple and Android: Inter is 7% wider than Arial overall, which the
// safety margin of the estimate covers, but its Greek is 12% wider. Each
// letter takes the wider of Arial and Inter less those 7%.
//
//   node tools/glyph-widths.mjs          print the tables
//   node tools/glyph-widths.mjs --check  compare with src/glyphwidths.ts (exit 1 on a difference)
//
// The fonts must be installed (fonts-liberation, fonts-dejavu-core, Inter); a
// font that is missing would be replaced by another without a word, so the
// tool first checks a few widths it knows.

import { readFileSync } from "node:fs";
import { launchBrowser } from "./browser.mjs";

/** Blocks of letters that get per-character widths: [name, first, last] */
const BLOCKS = [
  ["ASCII", 0x20, 0x7e],
  ["LATIN1", 0xa1, 0xff],
  ["GREEK", 0x386, 0x3ce],
  ["CYRILLIC", 0x400, 0x45f],
];
const FONTS = [
  ["", "normal 1000px 'Liberation Sans'"],
  ["WIDE_", "normal 1000px 'DejaVu Sans'"],
  ["WIDE_BOLD_", "bold 1000px 'DejaVu Sans'"],
  ["INTER_", "normal 1000px Inter"],
];
/** Widths that tell the right font is being measured: "W" and "i" */
const KNOWN = { "": [944, 222], WIDE_: [989, 278], WIDE_BOLD_: [1103, 343], INTER_: [985, 242] };

const browser = await launchBrowser();
const page = await browser.newPage();
const tables = await page.evaluate(
  ({ BLOCKS, FONTS }) => {
    const ctx = document.createElement("canvas").getContext("2d");
    const out = {};
    for (const [prefix, font] of FONTS) {
      ctx.font = font;
      out[`${prefix}probe`] = ["W", "i"].map((c) => Math.round(ctx.measureText(c).width));
      for (const [name, first, last] of BLOCKS) {
        const widths = [];
        for (let code = first; code <= last; code++) widths.push(Math.round(ctx.measureText(String.fromCodePoint(code)).width));
        out[`${prefix}${name}_WIDTHS`] = widths;
      }
    }
    return out;
  },
  { BLOCKS, FONTS }
);
await browser.close();

for (const [prefix] of FONTS) {
  const probe = tables[`${prefix}probe`];
  if (JSON.stringify(probe) !== JSON.stringify(KNOWN[prefix])) {
    console.error(`The font for ${prefix || "the default"} tables is not installed: "W" and "i" are ${probe.join(" and ")}, not ${KNOWN[prefix].join(" and ")}`);
    process.exit(2);
  }
  delete tables[`${prefix}probe`];
}

// Beyond ASCII, the default tables take the wider of Liberation Sans and
// Inter, Inter scaled by how much wider its lowercase ASCII is
const sum = (list) => list.reduce((a, b) => a + b, 0);
const lower = (widths) => sum(widths.slice(0x61 - 0x20, 0x7b - 0x20));
const ratio = lower(tables.INTER_ASCII_WIDTHS) / lower(tables.ASCII_WIDTHS);
for (const [name] of BLOCKS.slice(1)) {
  const inter = tables[`INTER_${name}_WIDTHS`];
  tables[`${name}_WIDTHS`] = tables[`${name}_WIDTHS`].map((w, i) => Math.max(w, Math.round(inter[i] / ratio)));
}
for (const name of Object.keys(tables)) if (name.startsWith("INTER_")) delete tables[name];

if (process.argv.includes("--check")) {
  const source = readFileSync(new URL("../src/glyphwidths.ts", import.meta.url), "utf8");
  let different = 0;
  for (const [name, widths] of Object.entries(tables)) {
    const match = new RegExp(`export const ${name} = \\[([^\\]]*)\\]`).exec(source);
    const written = match ? match[1].replace(/\/\/[^\n]*/g, "").split(",").map((s) => s.trim()).filter((s) => s !== "").map(Number) : [];
    // The wide ASCII tables hold the wider of Verdana and DejaVu Sans (DD-046): never narrower than DejaVu
    const same = name.startsWith("WIDE") && name.includes("ASCII") ? written.length === widths.length && written.every((w, i) => w >= widths[i]) : JSON.stringify(written) === JSON.stringify(widths);
    if (!same) {
      different++;
      console.error(`${name} differs from the font`);
    }
  }
  console.log(different === 0 ? "src/glyphwidths.ts matches the fonts" : `${different} tables differ`);
  process.exit(different === 0 ? 0 : 1);
}

for (const [name, widths] of Object.entries(tables)) {
  const rows = [];
  for (let i = 0; i < widths.length; i += 16) rows.push(`  ${widths.slice(i, i + 16).join(", ")},`);
  console.log(`export const ${name} = [\n${rows.join("\n")}\n] as const;\n`);
}
