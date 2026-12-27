#!/usr/bin/env node
// Visual check: opens every example diagram in headless Chromium, measures
// the text as the browser really draws it, and writes PNG snapshots and an
// HTML report (DD-025).
//
//   node tools/visual-check.mjs [--diff <git-ref>] [--out <dir>] [--strict]
//
// Errors (exit code 1):
//   - a page asks for something that the check does not serve (the browser
//     gets no network: tools/browser.mjs)
//   - a node label sticks out of its shape
//   - a lane title is wider than its lane
//   - an edge label is wider than its background
//   - an edge label covers a node or another edge label
// Warnings (exit code 1 only with --strict):
//   - another edge's line runs under an edge label
//
// --diff <ref> also compares each committed example SVG with the one at
// <ref> (for example origin/main), pixel by pixel, and shows old, new, and
// the changed pixels side by side in the report. Differences never fail the
// check: layout changes are often intended; the report is for review.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { layout, parse, render, renderDiff, unitedDiagram } from "../dist/index.js";
import { readability } from "./readability.mjs";
import { launchBrowser, openSvg, outputDir, shownPath, svgToPng, unservedRequests } from "./browser.mjs";
import { comparePngs, measure, xmlError } from "./visual-measure.mjs";
import { selfTest } from "./visual-selftest.mjs";
import { interactionCheck, readerCheck, screenReaderCheck, stickyCheck, stickyRowsCheck } from "./visual-interaction.mjs";
import { pdfCheck, swimPreviewCheck, vscodePreviewCheck } from "./visual-media.mjs";
import { markdownEditCheck, markdownHorizontalCheck, markdownSyncCheck, markdownUnnamedCheck, markdownZoomCheck, markdownZoomForcedColorsCheck, swimHorizontalCheck, swimSyncCheck, swimZoomCheck } from "./visual-sync.mjs";
import { changesPageCheck } from "./visual-changes.mjs";
import { printCheck } from "./visual-print.mjs";
import { pagesCheck } from "./visual-pages.mjs";

const { values } = parseArgs({
  options: {
    diff: { type: "string" },
    out: { type: "string", default: "test-output/visual" },
    strict: { type: "boolean", default: false },
  },
});

const root = new URL("..", import.meta.url).pathname;
const outDir = outputDir(root, values.out);

/** Committed example SVGs, relative to the repository root */
function exampleSvgs() {
  const files = [];
  for (const dir of ["examples", "examples/business", "examples/service", "examples/stress", "examples/manufacturing", "examples/horizontal", "examples/screen", "examples/technical", "examples/ai", "examples/diff", "examples/markdown/diagrams"]) {
    for (const f of readdirSync(join(root, dir)).filter((f) => f.endsWith(".svg")).sort()) {
      files.push(`${dir}/${f}`);
    }
  }
  return files;
}

/**
 * Samples also drawn in wide fonts (DD-046), each font when it is installed:
 * DejaVu Sans (CI installs it) and Verdana. The font name chooses the wide
 * text metrics.
 */
const WIDE_FONT_SAMPLES = ["stress/narrow-letters", "stress/text-widths", "stress/scripts", "business/order-to-cash", "business/loan", "horizontal/release", "stress/step-text", "stress/step-text-horizontal"];
const WIDE_FONTS = [
  { name: "DejaVu Sans", slug: "dejavu-sans", family: "'DejaVu Sans', sans-serif" },
  { name: "Verdana", slug: "verdana", family: "Verdana, sans-serif" },
];

/** Whether a font is installed: text in it is not drawn in the monospace fallback */
async function fontInstalled(browser, name) {
  const page = await browser.newPage();
  await page.setContent(`<svg xmlns='http://www.w3.org/2000/svg'><text id='a' font-family="'${name}', monospace" font-size='100'>illicit</text><text id='b' font-family='monospace' font-size='100'>illicit</text></svg>`);
  const [a, b] = await page.evaluate(() => ["a", "b"].map((id) => document.getElementById(id).getComputedTextLength()));
  await page.close();
  return Math.abs(a - b) > 1;
}

/** Reads a file at a git ref, or null when it does not exist there */
function gitShow(ref, path) {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const browser = await launchBrowser();
const results = [];
/** How many requests the self-test left unserved on purpose; the checks may leave none */
let askedBySelfTest = 0;
try {
  // Prove that every check still fires before trusting a clean result
  const failures = await selfTest(browser);
  askedBySelfTest = unservedRequests(browser).length;
  const interaction = [...(await interactionCheck(browser)), ...(await screenReaderCheck(browser)), ...(await readerCheck(browser)), ...(await stickyCheck(browser, join(outDir, "sticky.png"))), ...(await stickyRowsCheck(browser, join(outDir, "sticky-rows.png"))), ...(await pdfCheck(browser)), ...(await vscodePreviewCheck(browser, join(outDir, "vscode-preview.png"))), ...(await swimPreviewCheck(browser, join(outDir, "swim-preview.png")))];
  // Scroll sync of the previews (DD-055)
  const markdownSync = await markdownSyncCheck(browser);
  const swimSync = await swimSyncCheck(browser, "document");
  const swimScreenSync = await swimSyncCheck(browser, "screen");
  // Zoom of the .swim preview (DD-056): its own behavior, and scroll sync when zoomed
  const swimZoomedSync = await swimSyncCheck(browser, "document", 2);
  // Zoom of each diagram in the Markdown preview (DD-094), with its anchors placed again
  const markdownZoom = await markdownZoomCheck(browser);
  interaction.push(...markdownSync.failures, ...swimSync.failures, ...swimScreenSync.failures, ...swimZoomedSync.failures, ...(await swimZoomCheck(browser)), ...markdownZoom.failures);
  // Edits of a Markdown file whose diagrams are zoomed, the page updated by VS Code's own code
  interaction.push(...(await markdownEditCheck(browser)));
  interaction.push(...(await markdownUnnamedCheck(browser)));
  // Horizontal lanes with a title in both previews, and the zoom buttons under forced colors
  interaction.push(...(await swimHorizontalCheck(browser)), ...(await markdownHorizontalCheck(browser)), ...(await markdownZoomForcedColorsCheck(browser)));
  // The VS Code extension's page of the changes since the last commit (DD-100)
  interaction.push(...(await changesPageCheck(browser, join(outDir, "vscode-changes.png"))));
  // A printed scroll box shows the whole diagram, scaled to the page (DD-114)
  interaction.push(...(await printCheck(browser)));
  // The playground site as GitHub Pages serves it, under its policy (DD-122)
  interaction.push(...(await pagesCheck(browser, { shots: outDir })));
  const pct = (v) => `${Math.round(v * 100)}%`;
  console.log(
    `Scroll sync: Markdown preview: first step of the editor's top line in view ${pct(markdownSync.measures.editorToPreview)}, ` +
      `preview to editor ${pct(markdownSync.measures.previewToEditor)}, zoomed ${pct(markdownZoom.measures.zoomedShown)}; .swim preview: top line ${pct(swimSync.measures.topLine)} ` +
      `(screen mode ${pct(swimScreenSync.measures.topLine)}, at 200% ${pct(swimZoomedSync.measures.topLine)}), ` +
      `cursor ${pct(Math.min(swimSync.measures.cursor, swimScreenSync.measures.cursor, swimZoomedSync.measures.cursor))}`
  );
  if (interaction.length > 0) {
    for (const f of interaction) console.error(`interaction: ${f}`);
    throw new Error("The interaction check failed");
  }
  console.log("Self-test, interaction, PDF, VS Code preview, scroll sync, zoom, and playground checks passed.");
  if (failures.length > 0) {
    for (const f of failures) console.error(`self-test: ${f}`);
    throw new Error("The visual check's self-test failed");
  }

  for (const file of exampleSvgs()) {
    const name = file.replace(/^examples\//, "").replace(/\.svg$/, "");
    const slug = name.replace(/\//g, "__");
    const svg = readFileSync(join(root, file), "utf8");
    const result = { file, name, problems: [], images: {} };

    // Measure at scale 1, so geometry is in SVG units
    const page = await openSvg(browser, svg);
    result.problems = await page.evaluate(measure);
    // The file must also be XML that a browser accepts as an image (DD-059)
    const notXml = async (text, what) => {
      const complaint = await page.evaluate(xmlError, text);
      if (complaint) result.problems.push({ severity: "error", kind: "not-xml", label: what, detail: complaint });
    };
    await notXml(svg, "the file");

    const save = (key, png) => {
      const path = join(outDir, `${slug}.${key}.png`);
      writeFileSync(path, png);
      result.images[key] = relative(outDir, path);
      return png;
    };
    const light = save("light", await svgToPng(browser, svg));

    // Dark: the automatic theme with a dark color scheme preference
    const source = join(root, file.replace(/\.svg$/, ".swim"));
    // A difference (DD-090): drawn from its pair of versions
    const pair = [".old.swim", ".new.swim"].map((end) => join(root, file.replace(/\.svg$/, end)));
    if (pair.every((f) => existsSync(f))) {
      const [older, newer] = pair.map((f) => readFileSync(f, "utf8"));
      result.readability = readability(layout(unitedDiagram(older, newer)));
      const auto = renderDiff(older, newer, { theme: "auto", title: name });
      save("dark", await svgToPng(browser, auto, { colorScheme: "dark" }));
      await notXml(auto, "with the automatic theme");
      await notXml(renderDiff(older, newer, { interactive: true, title: name }), "interactive");
    } else if (existsSync(source)) {
      // Readability measures of the layout (DD-048), reported, not failing
      result.readability = readability(layout(parse(readFileSync(source, "utf8"))));
      const auto = render(readFileSync(source, "utf8"), { theme: "auto", title: name });
      save("dark", await svgToPng(browser, auto, { colorScheme: "dark" }));
      await notXml(auto, "with the automatic theme");
      await notXml(render(readFileSync(source, "utf8"), { interactive: true, title: name }), "interactive");
    }
    await page.close();

    if (values.diff) {
      const old = gitShow(values.diff, file);
      if (old === null) {
        result.diff = { status: "new" };
      } else if (old === svg) {
        result.diff = { status: "unchanged" };
      } else {
        const before = save("before", await svgToPng(browser, old));
        const page = await browser.newPage();
        const toUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;
        const { changed, total, image } = await page.evaluate(comparePngs, [toUrl(before), toUrl(light)]);
        await page.close();
        save("diff", Buffer.from(image.split(",")[1], "base64"));
        result.diff = { status: changed === 0 ? "same pixels" : "changed", changed, total };
      }
    }
    results.push(result);
  }

  // Wide fonts (DD-046), each when it is installed
  for (const font of WIDE_FONTS) {
    if (!(await fontInstalled(browser, font.name))) {
      // CI installs DejaVu Sans, so the check never silently stops running there
      if (font.slug === "dejavu-sans" && process.env.CI) throw new Error("DejaVu Sans is not installed: the wide font check cannot run");
      console.log(`${font.name} is not installed: skipping its wide font check.`);
      continue;
    }
    for (const sample of WIDE_FONT_SAMPLES) {
      const source = readFileSync(join(root, `examples/${sample}.swim`), "utf8");
      const name = `${font.slug}/${sample}`;
      const svg = render(source, { fontFamily: font.family, title: name });
      const page = await openSvg(browser, svg);
      const problems = await page.evaluate(measure);
      await page.close();
      const path = join(outDir, `${name.replace(/\//g, "__")}.light.png`);
      writeFileSync(path, await svgToPng(browser, svg));
      results.push({ file: `examples/${sample}.swim (${font.family})`, name, problems, images: { light: relative(outDir, path) } });
    }
    // The check must be able to fail: Helvetica metrics overflow in the wide font. The label is one
    // word, which stays on one line; a label of several words has two lines, and these fit (DD-156)
    const narrow = render("swimlane\nL = filing list\nF = fill-in clerk\nL: fill it in --stillfillingitlittlebylittle--> F: refill\n", { fontFamily: font.family, textMetrics: "proportional" });
    const page = await openSvg(browser, narrow);
    const overflow = (await page.evaluate(measure)).filter((p) => p.severity === "error");
    await page.close();
    if (overflow.length === 0) throw new Error(`The wide font check cannot fail: Helvetica metrics fit ${font.name}`);
  }
} finally {
  await browser.close();
}

// Console summary
let errors = 0;
let warnings = 0;
// The checks need no network: whatever a page asked for and no check served is an error
const unserved = unservedRequests(browser).slice(askedBySelfTest);
for (const request of unserved) console.log(`FAIL  network: a page asked for ${request}, which no check serves`);
errors += unserved.length;
for (const r of results) {
  const e = r.problems.filter((p) => p.severity === "error");
  const w = r.problems.filter((p) => p.severity === "warning");
  errors += e.length;
  warnings += w.length;
  const diff = r.diff ? `  [${r.diff.status}${r.diff.changed ? `: ${(100 * r.diff.changed / r.diff.total).toFixed(2)}% pixels` : ""}]` : "";
  console.log(`${e.length ? "FAIL" : "ok  "}  ${r.name}  (${e.length} errors, ${w.length} warnings)${diff}`);
  for (const p of r.problems) {
    console.log(`        ${p.severity === "error" ? "error  " : "warning"} ${p.kind}: "${p.label}" ${p.detail}`);
  }
}

// Readability (DD-048): totals and the samples that add to them
const measures = {};
for (const r of results) for (const [k, v] of Object.entries(r.readability ?? {})) measures[k] = (measures[k] ?? 0) + v;
console.log(`\nReadability: ${Object.entries(measures).map(([k, v]) => `${k} ${v}`).join(", ")}`);
for (const r of results) {
  const nonzero = Object.entries(r.readability ?? {}).filter(([, v]) => v > 0);
  if (nonzero.length > 0) console.log(`        ${r.name}: ${nonzero.map(([k, v]) => `${k} ${v}`).join(", ")}`);
}

// HTML report
const rows = results
  .map((r) => {
    const e = r.problems.filter((p) => p.severity === "error").length;
    const w = r.problems.length - e;
    return `<tr><td><a href="#${escapeHtml(r.name)}">${escapeHtml(r.name)}</a></td><td class="${e ? "bad" : ""}">${e}</td><td>${w}</td><td>${escapeHtml(r.diff?.status ?? "")}</td><td>${escapeHtml(Object.entries(r.readability ?? {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(", "))}</td></tr>`;
  })
  .join("\n");
const sections = results
  .map((r) => {
    const list = r.problems.length
      ? `<ul>${r.problems.map((p) => `<li class="${p.severity}">${p.severity}: ${escapeHtml(p.kind)} — “${escapeHtml(p.label)}” ${escapeHtml(p.detail)}</li>`).join("")}</ul>`
      : "<p>No problems found.</p>";
    const figure = (key, caption) =>
      r.images[key] ? `<figure><figcaption>${caption}</figcaption><img src="${escapeHtml(r.images[key])}" alt="${escapeHtml(r.name)} ${caption}"></figure>` : "";
    const diff =
      r.diff?.status === "changed" || r.diff?.status === "same pixels"
        ? `<div class="row">${figure("before", `Before (${escapeHtml(values.diff)})`)}${figure("light", "After")}${figure("diff", "Changed pixels")}</div>`
        : "";
    return `<section id="${escapeHtml(r.name)}"><h2>${escapeHtml(r.name)}</h2>${list}${diff}<div class="row">${figure("light", "Light")}${figure("dark", "Dark (auto theme)")}</div></section>`;
  })
  .join("\n");
writeFileSync(
  join(outDir, "index.html"),
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Visual check</title>
<style>
  :root { color-scheme: light dark; font-family: -apple-system, "Segoe UI", "Noto Sans", sans-serif; }
  body { margin: 16px; }
  table { border-collapse: collapse; } td, th { border: 1px solid #8884; padding: 4px 10px; }
  .bad, .error { color: #d1242f; } .warning { color: #9a6700; }
  .row { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
  figure { margin: 0; } img { max-width: 100%; border: 1px solid #8884; }
  section { border-top: 1px solid #8884; margin-top: 24px; }
</style></head><body>
<h1>Visual check</h1>
<p>${errors} errors, ${warnings} warnings${values.diff ? `; compared with ${escapeHtml(values.diff)}` : ""}.</p>
<p>Readability (DD-048, see tools/readability.mjs): ${escapeHtml(Object.entries(measures).map(([k, v]) => `${k} ${v}`).join(", "))}.</p>
<table><tr><th>Diagram</th><th>Errors</th><th>Warnings</th><th>Diff</th><th>Readability</th></tr>
${rows}</table>
${sections}
</body></html>
`
);

console.log(`\n${errors} errors, ${warnings} warnings. Report: ${shownPath(root, join(outDir, "index.html"))}`);
process.exitCode = errors > 0 || (values.strict && warnings > 0) ? 1 : 0;
