// Checks of other media for the visual check: the PDF export (DD-051), VS
// Code's Markdown preview (DD-052), and the preview of .swim files (DD-053),
// reproduced in Chromium with their content security policies, VS Code's
// markdown-it settings and body classes, and the extension's scripts. VS
// Code itself cannot run in CI, so this is as close as the checks get to
// the real previews.

import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import { render } from "../dist/index.js";
import { svgToPdf } from "./browser.mjs";
import { prepareExtension } from "../vscode/prepare.mjs";
import { createFakeVscode, loadExtension } from "../test/fake-vscode.js";

const IOT = readFileSync(new URL("../examples/technical/iot-firmware-rollout.swim", import.meta.url), "utf8");

/**
 * Exports a diagram to PDF and checks the file: one page, the size of the
 * drawing, and the step names as text (not pixels).
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function pdfCheck(browser) {
  const failures = [];
  const source = "title 経費精算\nE = 申請者\nM = 上長\nE: (申請) --> M: <承認?> --はい--> E: ((入金))\n";
  const svg = render(source, { title: "pdf" });
  const [, width, height] = /width="([\d.]+)" height="([\d.]+)"/.exec(svg).map(Number);
  for (const colorScheme of ["light", "dark"]) {
    const pdf = (await svgToPdf(browser, svg, { colorScheme })).toString("latin1");
    if (!pdf.startsWith("%PDF-")) failures.push(`${colorScheme}: not a PDF`);
    const pages = pdf.match(/\/Type\s*\/Page[^s]/g) ?? [];
    if (pages.length !== 1) failures.push(`${colorScheme}: ${pages.length} pages instead of 1`);
    // CSS pixels are 0.75 PDF points
    const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf);
    const [w, h] = box ? [Number(box[1]) / 0.75, Number(box[2]) / 0.75] : [0, 0];
    if (Math.abs(w - Math.ceil(width)) > 1 || Math.abs(h - Math.ceil(height)) > 1) {
      failures.push(`${colorScheme}: page ${w.toFixed(1)} x ${h.toFixed(1)} px, drawing ${width} x ${height} px`);
    }
    // Text stays text: Chromium embeds the font and draws glyphs with Tj/TJ. A TrueType font is embedded as a
    // file (IPAGothic, DejaVu Sans); a font with CFF outlines (Noto Sans CJK, which the default font stack names,
    // DD-117) as a Type 3 font, its glyphs as drawings. Either way the font carries the map back to the
    // characters, so the text can be searched and copied; pixels would be an image and no font at all.
    const fonts = (pdf.match(/\/Type\s*\/Font(?![A-Za-z])/g) ?? []).length;
    const embedded = /\/FontFile2|\/FontFile3/.test(pdf) || (/\/Subtype\s*\/Type3/.test(pdf) && /\/CharProcs/.test(pdf));
    if (fonts === 0 || !embedded) failures.push(`${colorScheme}: no embedded font, so the text became pixels`);
    else if (!/\/ToUnicode/.test(pdf)) failures.push(`${colorScheme}: the fonts have no map to the characters, so the text cannot be searched or copied`);
    if (/\/Subtype\s*\/Image/.test(pdf)) failures.push(`${colorScheme}: an image in the PDF, so a part of the drawing became pixels`);
  }
  return failures;
}

/** markdown-it as VS Code's Markdown preview makes it (markdownEngine.ts) */
function previewEngine() {
  const md = new MarkdownIt({ html: true });
  md.core.ruler.push("source_map_data_attribute", (state) => {
    for (const token of state.tokens) {
      if (token.map && token.type !== "inline") {
        token.attrSet("data-line", String(token.map[0]));
        token.attrJoin("class", "code-line");
        token.attrJoin("dir", "auto");
      }
    }
  });
  return md;
}

/**
 * Renders a Markdown file through the extension and opens it as VS Code's
 * preview would: strict content security policy (documentRenderer.ts), the
 * dark theme's body classes, and the preview script with its nonce. VS Code
 * is dark while the operating system is light, which is where `auto` once
 * went wrong (DD-053). Checks that the diagram is drawn in dark colors, that
 * nothing is blocked by the policy, and that the preview script works (a
 * connector tag moves focus to the other end; a step traces its path).
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} screenshotPath - Where to save a picture of the preview
 * @returns {Promise<string[]>} Failures
 */
export async function vscodePreviewCheck(browser, screenshotPath) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const dist = prepareExtension();
  const fake = createFakeVscode({ config: { mode: "screen", theme: "auto", interactive: true }, themeKind: 2 });
  const api = await loadExtension(fake).activate({ subscriptions: [], extensionUri: fake.vscode.Uri.file("/ext") });
  const markdown = `# Firmware rollout\n\nThe rollout as the team reviews it.\n\n\`\`\`swimlane rollout\n${IOT}\`\`\`\n\nAfter the diagram.\n`;
  const body = api.extendMarkdownIt(previewEngine()).render(markdown);
  const script = readFileSync(`${dist}preview.js`, "utf8");
  const nonce = "suiren-check";
  const csp = `default-src 'none'; img-src 'self' https: data:; media-src 'self' https: data:; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline' https: data:; font-src 'self' https: data:;`;
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, colorScheme: "light" });
  const violations = [];
  page.on("console", (m) => /Content Security Policy|Refused/.test(m.text()) && violations.push(m.text()));
  page.on("pageerror", (e) => violations.push(e.message));
  try {
    await page.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="${csp}">
      <style>body { background: #1f1f1f; color: #ccc; font-family: sans-serif; padding: 0 26px; }</style>
      </head><body class="vscode-body vscode-dark"><div class="markdown-body">${body}</div>
      <script nonce="${nonce}">${script}</script></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    expect(violations.length === 0, `blocked or failed in the preview: ${violations.join("; ")}`);
    const state = await page.evaluate(() => {
      const block = document.querySelector(".suiren-diagram-block");
      const svg = document.querySelector("svg.suiren-diagram-body");
      // A plain step (start and end pills are dark in both themes)
      const node = document.querySelector(".suiren-node:not(.suiren-start):not(.suiren-end):not(.suiren-decision)");
      const rect = svg?.getBoundingClientRect();
      return {
        line: block?.getAttribute("data-line"),
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
        fill: node ? getComputedStyle(node).fill : null,
        tags: document.querySelectorAll(".suiren-connector[tabindex]").length,
        tagFill: document.querySelector(".suiren-connector-tag") ? getComputedStyle(document.querySelector(".suiren-connector-tag")).fill : null,
      };
    });
    expect(state.line === "4", `the diagram should keep data-line 4 for scroll sync: ${state.line}`);
    expect(state.width > 500 && state.height > 500, `the diagram should be drawn: ${state.width} x ${state.height}`);
    // The dark node fill (#151b23) under the dark color scheme
    expect(state.fill === "rgb(21, 27, 35)", `the dark colors should apply: ${state.fill}`);
    expect(state.tags > 0, "the screen mode should draw connector tags that take focus");
    expect(state.tags === 0 || state.tagFill !== "rgb(255, 255, 255)", `connector tags should take the dark colors: ${state.tagFill}`);
    await page.screenshot({ path: screenshotPath });
    if (state.tags === 0) return failures;

    // A connector tag moves focus to the other end, which traces its path
    const target = await page.evaluate(() => document.querySelector(".suiren-connector").getAttribute("data-to"));
    await page.click(".suiren-connector");
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => {
      const active = document.activeElement;
      const step = active?.closest(".suiren-node-group");
      return { key: step?.getAttribute("data-key") ?? null, top: step?.getBoundingClientRect().top ?? -1 };
    });
    expect(after.key === target, `clicking a connector tag should focus ${target}, focused ${after.key}`);
    expect(after.top >= 0 && after.top < 700, `the focused step should be scrolled into view: top ${after.top}`);
    const faded = await page.evaluate(() => [...document.querySelectorAll(".suiren-node-group")].filter((g) => getComputedStyle(g).opacity !== "1").length);
    expect(faded > 0, "focusing a step should trace its path and fade the rest");
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * Opens the preview of a .swim file as the extension builds it (its page
 * from swim.mjs and dist/webview.js), served from a fake webview origin
 * under the page's own content security policy, with acquireVsCodeApi
 * stubbed. Checks that the page starts without a diagram, says "ready",
 * and shows a bar until its drawing arrives (DD-070); the colors, the
 * messages a click sends (show the step's text, open a link, go to an
 * error, save the diagram), and updates in place: a new diagram keeps the
 * scroll position, the same drawing sent twice changes nothing, and an
 * error keeps the last diagram, faded. Then has the page draw PNGs from
 * SVGs, as the extension asks when a diagram is saved, and reads them back.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} screenshotPath - Where to save a picture of the preview
 * @returns {Promise<string[]>} Failures
 */
export async function swimPreviewCheck(browser, screenshotPath) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const dist = prepareExtension();
  const swim = await import("../vscode/swim.mjs");
  const options = { theme: "dark", interactive: true };
  const source = `${IOT}\nlink OP: Dashboard = dashboard.svg\n`;
  const origin = "https://webview.test";
  const html = swim.previewPage({ cspSource: origin, nonce: "suiren-check", scriptUri: `${origin}/dist/webview.js`, uri: "file:///w/rollout.swim" });
  const send = (message) => page.evaluate((m) => window.postMessage(m, "*"), message);
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, colorScheme: "light" });
  const problems = [];
  page.on("console", (m) => /Content Security Policy|Refused/.test(m.text()) && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route(`${origin}/**`, (route) =>
    route.fulfill(route.request().url().endsWith("webview.js") ? { body: readFileSync(`${dist}webview.js`, "utf8"), contentType: "text/javascript" } : { body: html, contentType: "text/html" })
  );
  await page.addInitScript(() => {
    window.posted = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m) => window.posted.push(m), setState: (s) => (window.state = s), getState: () => window.state });
  });
  try {
    // The page's script runs before the load event that goto waits for
    await page.goto(`${origin}/index.html`);
    expect(problems.length === 0, `blocked or failed in the .swim preview: ${problems.join("; ")}`);
    // No diagram yet: the page asks for it, and shows that it waits once that takes long
    const empty = await page.evaluate(() => ({ ready: window.posted.filter((m) => m.type === "ready").length, drawn: document.querySelectorAll("#diagram svg").length }));
    expect(empty.ready === 1 && empty.drawn === 0, `the page should start empty and say it is ready: ${JSON.stringify(empty)}`);
    const waiting = await page
      .waitForFunction(() => getComputedStyle(document.getElementById("busy")).visibility === "visible", null, { timeout: 5000 })
      .then(() => true, () => false);
    expect(waiting, "a bar should show while the drawing takes long");
    const first = swim.renderDiagram(source, options);
    await send({ type: "update", seq: 1, html: first.html, error: null, errorText: "", steps: swim.previewSteps(source), sync: null, top: null, cursor: null, column: 0 });
    await page.waitForSelector("#diagram .suiren-scroll");
    expect((await page.evaluate(() => getComputedStyle(document.getElementById("busy")).visibility)) === "hidden", "the bar should go when the drawing is there");
    await page.evaluate(() => window.posted.splice(0));
    const state = await page.evaluate(() => ({
      uri: window.state?.uri,
      fill: getComputedStyle(document.querySelector(".suiren-node:not(.suiren-start):not(.suiren-end):not(.suiren-decision)")).fill,
      box: document.querySelector("#diagram .suiren-scroll").getBoundingClientRect().height,
    }));
    expect(state.uri === "file:///w/rollout.swim", `the page should keep its document for a restore: ${state.uri}`);
    expect(state.fill === "rgb(21, 27, 35)", `the dark colors should apply: ${state.fill}`);
    expect(state.box > 500, `the scroll box should fill the panel: ${state.box}`);
    await page.screenshot({ path: screenshotPath });

    // Scrolling by hand also sends the editor a line (DD-055, checked in visual-sync.mjs)
    const posted = () => page.evaluate(() => window.posted.splice(0).filter((m) => m.type !== "revealLine"));
    await page.click('.suiren-node-group[data-id="CL:Create rollout"]');
    expect(JSON.stringify(await posted()) === JSON.stringify([{ type: "reveal", id: "CL:Create rollout" }]), "clicking a step should ask to show its text");
    await page.click('.suiren-node-group[data-id="OP:Dashboard"]');
    expect(JSON.stringify(await posted()) === JSON.stringify([{ type: "open", href: "dashboard.svg" }]), "clicking a linked step should ask to open its link");
    await page.click('[data-save="svg"]');
    await page.click('[data-save="png"]');
    expect(JSON.stringify(await posted()) === JSON.stringify([{ type: "save", format: "svg" }, { type: "save", format: "png" }]), "the buttons at the left should ask to save the diagram");

    // The drawing the page has, sent again (as when the panel is shown), is not drawn again
    await page.evaluate(() => document.querySelector("#diagram svg").setAttribute("data-kept", "yes"));
    await send({ type: "update", seq: 1, html: first.html, error: null, errorText: "" });
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => document.querySelector("#diagram svg").getAttribute("data-kept") === "yes"), "the same drawing sent twice should change nothing");

    // A new diagram replaces the old one where the reader was
    await page.evaluate(() => (document.querySelector("#diagram .suiren-scroll").scrollTop = 300));
    const next = swim.renderDiagram(source.replace("Sign image", "Sign image twice"), options);
    await send({ type: "drawing" });
    await send({ type: "update", seq: 2, html: next.html, error: null, errorText: "" });
    await page.waitForFunction(() => document.body.textContent.includes("Sign image twice"));
    const kept = await page.evaluate(() => document.querySelector("#diagram .suiren-scroll").scrollTop);
    expect(kept === 300, `an update should keep the scroll position: ${kept}`);

    // An error keeps the last diagram, faded, under the message
    const broken = swim.renderDiagram("A = One\nA: x --> Q: y", options);
    await send({ type: "update", seq: 3, html: null, error: broken.error, errorText: swim.errorText(broken.error) });
    await page.waitForFunction(() => !document.getElementById("error").hidden);
    const shown = await page.evaluate(() => ({
      text: document.getElementById("error").textContent,
      stale: document.getElementById("diagram").classList.contains("stale"),
      kept: document.body.textContent.includes("Sign image twice"),
    }));
    expect(shown.text === "Line 2, column 10: Undefined lane alias 'Q' in node 'Q: y'", `the error should show: ${shown.text}`);
    expect(shown.stale && shown.kept, "the last diagram should stay, faded");
    await page.click("#error");
    expect(JSON.stringify(await posted()) === JSON.stringify([{ type: "revealPosition", line: 2, column: 10 }]), "clicking the error should ask to go to it");
    await send({ type: "update", seq: 4, html: next.html, error: null, errorText: "" });
    await page.waitForFunction(() => document.getElementById("error").hidden);
    expect(problems.length === 0, `failed during updates: ${problems.join("; ")}`);

    // Saving as PNG (DD-070): the page draws the SVG it is sent on a canvas, under its own policy
    for (const theme of ["light", "dark"]) {
      // With a title (DD-081), whose band the file and the PNG include
      const file = swim.exportFile(source.replace(/\n/, "\ntitle Firmware rollout\n"), "png", { theme, title: "rollout", pngScale: 2 });
      await page.evaluate(() => window.posted.splice(0));
      await send({ type: "png", id: `png-${theme}`, svg: file.svg, width: file.width, height: file.height, scale: file.scale, background: file.background });
      await page.waitForFunction(() => window.posted.some((m) => m.type === "png"));
      const [answer] = await page.evaluate(() => window.posted.filter((m) => m.type === "png"));
      const bytes = swim.pngBytes(answer.data);
      expect(answer.id === `png-${theme}` && bytes !== null, `the page should answer with a PNG (${theme}): ${answer.error ?? String(answer.data).slice(0, 40)}`);
      if (!bytes) continue;
      // The size is in the header: width and height after the signature and the chunk's name
      const view = new DataView(bytes.buffer);
      const size = [view.getUint32(16), view.getUint32(20)];
      expect(size[0] === Math.round(file.width * 2) && size[1] === Math.round(file.height * 2), `the PNG should be twice the drawing's size (${theme}): ${size} for ${file.width} x ${file.height}`);
      // Read back: the theme's paper at a corner, and ink in its colors
      const read = await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const colors = new Set();
        for (let i = 0; i < data.length; i += 4 * 97) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`);
        const corner = [...context.getImageData(canvas.width - 2, canvas.height - 2, 1, 1).data].join(",");
        return { colors: colors.size, corner };
      }, answer.data);
      const paper = theme === "dark" ? "13,17,23,255" : "255,255,255,255";
      expect(read.corner === paper && read.colors > 20, `the PNG should show the drawing on the ${theme} theme's paper: ${JSON.stringify(read)}`);
    }
    // What is no image gives an error to report, not silence
    await page.evaluate(() => window.posted.splice(0));
    await send({ type: "png", id: "png-broken", svg: "<svg", width: 10, height: 10, scale: 1, background: "#ffffff" });
    await page.waitForFunction(() => window.posted.some((m) => m.type === "png"));
    const [failed] = await page.evaluate(() => window.posted.filter((m) => m.type === "png"));
    expect(failed.id === "png-broken" && typeof failed.error === "string" && failed.data === undefined, `a drawing that cannot be read should be reported: ${JSON.stringify(failed)}`);
    expect(problems.length === 0, `blocked or failed while drawing a PNG: ${problems.join("; ")}`);
  } finally {
    await page.close();
  }
  return failures;
}
