// Scroll sync checks for the visual check (DD-055): the previews in VS Code
// keep the text and the picture in step.
// - Markdown preview: VS Code's own scroll sync (tools/vendor, its real code)
//   runs on the extension's output; while the editor's top line is in a
//   ```swimlane block, the first step written on it must be in view (before
//   DD-055 the diagram was scrolled out of view); scrolling the preview must
//   give the editor the lines that write what is shown; the cursor's steps
//   are marked; the lane names of a tall diagram stay in view.
// - .swim preview: the page as the extension builds it, with
//   acquireVsCodeApi stubbed, in document and screen mode: it follows the
//   editor's top line and cursor, sends the editor a line when scrolled, and
//   does not echo its own scrolling back; also zoomed to 200% (DD-056).
// - .swim preview zoom (DD-056): Ctrl+wheel keeps the point under the
//   pointer, the buttons fit the whole diagram or its width, the commands
//   step the zoom, the zoom survives a redraw and a reload, and zooming is
//   not sent to the editor.
// - Markdown preview zoom (DD-094): each diagram zooms by itself, its line
//   anchors are placed again so VS Code's sync still lands on the rows; also
//   with horizontal lanes and a title, and its buttons under forced colors.
// - Markdown preview after edits (DD-094): the page is updated by VS Code's own
//   code (tools/vendor), which patches the elements in place; every diagram
//   keeps its buttons, its zoom, its place sideways, and its marks.
// - Horizontal lanes with a title in the .swim preview: it follows the
//   editor and the cursor sideways.

import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import { locate } from "../dist/index.js";
import { prepareExtension } from "../vscode/prepare.mjs";
import { createFakeVscode, loadExtension } from "../test/fake-vscode.js";

// Without its groups of lanes (DD-076): their names make the lane names that stay in view
// higher (168 of the 359 px of the zoomed preview below), which leaves less of the diagram
// in view; the map from lines to places is the same, and these measures are about the map.
// With a title line on top (DD-081): its band above the lane names scrolls away first
const SAMPLE = `title IoT firmware rollout\n${readFileSync(new URL("../examples/technical/iot-firmware-rollout.swim", import.meta.url), "utf8")
  .replace(/^swimlane.*\n/, "")
  .replace(/^group .*\n/gm, "")}`;
/** Lines an editor shows at once */
const EDITOR_LINES = 30;
/**
 * Least share of the .swim preview's anchor lines whose first step is in view
 * when the line is at the top of the editor. Screen mode draws one step per
 * row, so more lines connect steps drawn out of order and are left out of the map.
 */
const TOP_LINE = { document: 0.9, screen: 0.75 };
/** The same when zoomed in, which shows less of the diagram around a line left out of the map (DD-056) */
const TOP_LINE_ZOOMED = 0.8;

/** A file of tools/vendor: VS Code's own code, and what it uses */
const vendored = (file) => readFileSync(new URL(`./vendor/${file}`, import.meta.url), "utf8");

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

/** The extension's Markdown plugin, as VS Code's preview uses it, with light diagrams */
async function markdownExtension() {
  // The code just built, before it is loaded
  prepareExtension();
  const fake = createFakeVscode({ config: { theme: "light" } });
  return loadExtension(fake).activate({ subscriptions: [], extensionUri: fake.vscode.Uri.file("/ext") });
}

/**
 * Opens a Markdown preview page: the rendered body, the extension's preview
 * script, and VS Code's own scroll sync (`window.ss`) and way of updating
 * the page (`window.updateContent`, see updatePreview).
 */
async function openMarkdownPreview(browser, body, viewport = { width: 1000, height: 700 }) {
  const dist = prepareExtension();
  const page = await browser.newPage({ viewport });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 0 26px; font: 14px/22px sans-serif; }
    </style></head><body class="vscode-body vscode-light showEditorSelection"><div class="markdown-body">${body}</div></body></html>`);
  await page.addScriptTag({ content: readFileSync(`${dist}preview.js`, "utf8") });
  await page.addScriptTag({ type: "module", content: `${vendored("vscode-scroll-sync.js")}\nwindow.ss = { scrollToRevealSourceLine, getEditorLineNumberForPageOffset };` });
  await page.addScriptTag({ content: vendored("morphdom.js") });
  await page.addScriptTag({ type: "module", content: `${vendored("vscode-preview-update.js")}\nwindow.updateContent = updateContent;` });
  await page.waitForFunction(() => window.ss && window.updateContent);
  return { page, problems };
}

/**
 * Updates a Markdown preview page as VS Code does after an edit: the
 * elements of the page are patched in place, not replaced.
 *
 * @param {import("playwright-core").Page} page
 * @param {string} body - The new rendered body
 * @param {boolean} [sameDocument] - Whether the preview still shows the same document
 * @returns {Promise<{ widths: string[], off: number | undefined }>} Before the page is painted: the width of each diagram when the update is done, and how far the lane names of the rollout are from their place, the top of the view or, past it, their end of the diagram
 */
const updatePreview = (page, body, sameDocument = true) =>
  page.evaluate(({ body, sameDocument }) => {
    window.updateContent(`<!DOCTYPE html><html><head></head><body><div class="markdown-body">${body}</div></body></html>`, sameDocument);
    const widths = [...document.querySelectorAll(".suiren-scroll-body > svg")].map((svg) => svg.getAttribute("width"));
    const box = document.querySelector('.suiren-diagram-block:has(svg[id*="rollout"]) .suiren-scroll');
    if (!box) return { widths };
    const header = box.querySelector(".suiren-scroll-header").getBoundingClientRect();
    const r = box.getBoundingClientRect();
    const first = r.top + (box.querySelector(".suiren-scroll-title")?.offsetHeight ?? 0);
    // The browser may have moved the page, to keep in view an element that is another diagram's now
    return { widths, off: header.top - Math.max(first, Math.min(0, r.bottom - header.height)) };
  }, { body, sameDocument });

/**
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<{ failures: string[], measures: Record<string, number> }>}
 */
export async function markdownSyncCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const api = await markdownExtension();
  const para = (i) => `Paragraph ${i}: ${"words ".repeat(30)}`;
  const before = ["# Release notes", "", ...Array.from({ length: 12 }, (_, i) => [para(i), ""]).flat(), "## Rollout", ""];
  const fence = before.length;
  const markdown = [...before, "```swimlane rollout", ...SAMPLE.trimEnd().split("\n"), "```", "", ...Array.from({ length: 12 }, (_, i) => [para(100 + i), ""]).flat()].join("\n");
  // The steps of each line, from the source: line k of the block is line fence + k (from 0)
  const mentions = locate(SAMPLE).mentions;
  const lines = {};
  for (const m of mentions) lines[fence + m.line] = [...new Set([...(lines[fence + m.line] ?? []), m.id])];
  const { page, problems } = await openMarkdownPreview(browser, api.extendMarkdownIt(previewEngine()).render(markdown));
  try {
    const measures = await page.evaluate(({ fence, EDITOR_LINES, lines }) => {
      const block = document.querySelector(".suiren-diagram-block");
      // Every step written on every line, and the first step of each line
      const places = Object.entries(lines).flatMap(([line, ids]) => ids.map((id) => ({ line: Number(line), id })));
      const firstPerLine = places.filter((p, i) => places.findIndex((q) => q.line === p.line) === i);
      const group = (id) => [...block.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === id);
      const header = block.querySelector(".suiren-scroll-header");
      const box = block.querySelector(".suiren-scroll");
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        // Below the lane names, inside the scroll box, and on the screen
        const b = box.getBoundingClientRect();
        const top = Math.max(0, header.getBoundingClientRect().bottom, b.top);
        return Math.min(r.bottom, innerHeight, b.bottom) - Math.max(r.top, top) > 4;
      };
      const settings = { settings: { scrollPreviewWithEditor: true } };
      let shown = 0, inWindow = 0, windowSteps = 0, diagram = 0;
      for (const p of firstPerLine) {
        window.ss.scrollToRevealSourceLine(p.line, 1, settings);
        window.dispatchEvent(new Event("scroll"));
        if (visible(group(p.id))) shown++;
        const r = block.getBoundingClientRect();
        if (r.bottom > 0 && r.top < innerHeight) diagram++;
        for (const q of places) if (q.line >= p.line && q.line < p.line + EDITOR_LINES) { windowSteps++; if (visible(group(q.id))) inWindow++; }
      }
      // Preview -> editor
      const svg = block.querySelector("svg.suiren-diagram-body");
      const top = svg.getBoundingClientRect().top + scrollY;
      let seenSteps = 0, written = 0;
      for (let y = top - 50; y < top + svg.getBoundingClientRect().height - 100; y += 40) {
        window.scrollTo(0, y);
        window.dispatchEvent(new Event("scroll"));
        const L = Math.floor(window.ss.getEditorLineNumberForPageOffset(scrollY, 1));
        // A step in view is written (first or again) on one of the editor's lines
        for (const id of new Set(places.map((p) => p.id))) {
          if (!visible(group(id))) continue;
          seenSteps++;
          if (places.some((p) => p.id === id && p.line >= L && p.line < L + EDITOR_LINES)) written++;
        }
      }
      // Lane names stay in view in the middle of the diagram
      window.scrollTo(0, top + 300);
      window.dispatchEvent(new Event("scroll"));
      const headerTop = header.getBoundingClientRect().top;
      // The cursor's steps are marked
      const stepLine = firstPerLine[1].line;
      window.postMessage({ type: "onDidChangeTextEditorSelection", line: stepLine }, "*");
      return {
        steps: firstPerLine.length,
        editorToPreview: shown / firstPerLine.length,
        editorWindow: inWindow / windowSteps,
        diagramInView: diagram / firstPerLine.length,
        previewToEditor: written / Math.max(1, seenSteps),
        headerTop,
        stepLine,
        expectedMarked: lines[String(stepLine)],
        fence,
      };
    }, { fence, EDITOR_LINES, lines });
    await page.waitForTimeout(50);
    const marked = await page.evaluate(() => [...document.querySelectorAll(".suiren-cursor")].map((g) => g.getAttribute("data-id")).sort());
    expect(problems.length === 0, `the Markdown preview script failed: ${problems.join("; ")}`);
    expect(measures.diagramInView === 1, `the diagram should stay in view while the editor is in its block: ${measures.diagramInView}`);
    expect(measures.editorToPreview >= 0.9, `the first step on the editor's top line should be in view: ${measures.editorToPreview.toFixed(2)}`);
    expect(measures.editorWindow >= 0.75, `the steps on the editor's lines should be in view: ${measures.editorWindow.toFixed(2)}`);
    // One map serves both ways: a line that connects steps written earlier is drawn where
    // they are, so some steps in view are written above the editor's lines (DD-055)
    expect(measures.previewToEditor >= 0.6, `steps in view should be written in the editor's lines: ${measures.previewToEditor.toFixed(2)}`);
    expect(Math.abs(measures.headerTop) <= 2, `lane names should stay at the top of the view: ${measures.headerTop}`);
    expect(JSON.stringify(marked) === JSON.stringify([...measures.expectedMarked].sort()), `the cursor's steps should be marked: ${marked}`);
    return { failures, measures };
  } finally {
    await page.close();
  }
}

/**
 * Opens the .swim preview page as the extension builds it, with
 * acquireVsCodeApi stubbed: messages go to `window.posted`, the state to
 * `window.state`, and `state` is what the panel kept. The page comes
 * without a diagram (DD-070): `draw()` sends the drawing as the extension
 * does once the page says "ready", also after a reload.
 */
async function openSwimPreview(browser, source, { state, viewport = { width: 1000, height: 500 } } = {}) {
  const dist = prepareExtension();
  const swim = await import("../vscode/swim.mjs");
  const steps = swim.previewSteps(source);
  const origin = "https://webview.test";
  const rendered = swim.renderDiagram(source, { theme: "light", interactive: true });
  const sync = { fromEditor: true, toEditor: true, mark: true };
  const html = swim.previewPage({ cspSource: origin, nonce: "n", scriptUri: `${origin}/webview.js`, uri: "file:///w/x.swim", sync });
  const page = await browser.newPage({ viewport });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route(`${origin}/**`, (route) =>
    route.fulfill(route.request().url().endsWith("webview.js") ? { body: readFileSync(`${dist}webview.js`, "utf8"), contentType: "text/javascript" } : { body: html, contentType: "text/html" })
  );
  await page.addInitScript((kept) => {
    window.posted = [];
    // Kept across reloads of the page, as a panel keeps its state
    window.state = window.sessionStorage.getItem("state") ? JSON.parse(window.sessionStorage.getItem("state")) : kept;
    window.acquireVsCodeApi = () => ({
      postMessage: (m) => window.posted.push(m),
      setState: (s) => {
        window.state = s;
        window.sessionStorage.setItem("state", JSON.stringify(s));
      },
      getState: () => window.state,
    });
  }, state ?? null);
  let drawings = 0;
  /** @param {number | null} top - The editor's top line, where a first drawing goes */
  const draw = async (top = null) => {
    await page.waitForFunction(() => window.posted.some((m) => m.type === "ready"));
    await page.evaluate((message) => window.postMessage(message, "*"), { type: "update", seq: ++drawings, html: rendered.html, error: null, errorText: "", steps, sync, top, cursor: null, column: 0 });
    await page.waitForSelector("#diagram .suiren-scroll");
  };
  await page.goto(`${origin}/index.html`);
  await draw();
  return { page, problems, steps, rendered, draw };
}

/**
 * @param {import("playwright-core").Browser} browser
 * @param {"document" | "screen"} mode - The diagram's mode
 * @param {number} [zoom] - The zoom the panel kept (DD-056)
 * @returns {Promise<{ failures: string[], measures: Record<string, number> }>}
 */
export async function swimSyncCheck(browser, mode = "document", zoom = 1) {
  const failures = [];
  const label = zoom === 1 ? `${mode} mode` : `${mode} mode at ${Math.round(zoom * 100)}%`;
  const expect = (ok, message) => ok || failures.push(`${label}: ${message}`);
  const { page, problems, steps, draw } = await openSwimPreview(browser, `swimlane ${mode}\n${SAMPLE}`, { state: { uri: "file:///w/x.swim", zoom } });
  try {
    const send = (message) => page.evaluate((m) => window.postMessage(m, "*"), message);
    const inView = (id) => page.evaluate((id) => {
      const box = document.querySelector(".suiren-scroll");
      const header = box.querySelector(".suiren-scroll-header");
      const g = [...document.querySelectorAll(".suiren-node-group")].find((x) => x.getAttribute("data-id") === id);
      const r = g.getBoundingClientRect(), b = box.getBoundingClientRect();
      return Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top + header.offsetHeight) > 4;
    }, id);
    // The editor's top line
    let shown = 0;
    for (const a of steps.anchors) {
      await send({ type: "scrollToLine", line: a.line, cursor: null });
      await page.waitForTimeout(10);
      if (await inView(a.id)) shown++;
    }
    await page.waitForTimeout(120);
    const echoes = await page.evaluate(() => window.posted.filter((m) => m.type === "revealLine").length);
    // The cursor on every step written, from the last line back to the first
    let followed = 0, markedRight = 0, cursorPlaces = 0;
    const lines = Object.keys(steps.lines).map(Number).sort((a, b) => b - a);
    for (const line of lines) {
      const written = steps.lines[String(line)];
      for (const { id, column } of written) {
        await send({ type: "cursor", line, column: column + 1 });
        await page.waitForTimeout(10);
        cursorPlaces++;
        if (await inView(id)) followed++;
        const marked = await page.evaluate(() => [...new Set([...document.querySelectorAll(".suiren-cursor")].map((g) => g.getAttribute("data-id")))].sort());
        if (JSON.stringify(marked) === JSON.stringify([...new Set(written.map((m) => m.id))].sort())) markedRight++;
      }
    }
    await page.waitForTimeout(120);
    const cursorEchoes = await page.evaluate(() => window.posted.filter((m) => m.type === "revealLine").length);
    // Scrolling the preview by hand moves the editor to the lines of what is shown
    const sent = await page.evaluate(async () => {
      window.posted.length = 0;
      const box = document.querySelector(".suiren-scroll");
      box.scrollTop = box.scrollHeight / 2;
      await new Promise((r) => setTimeout(r, 150));
      const reveal = window.posted.find((m) => m.type === "revealLine");
      const header = box.querySelector(".suiren-scroll-header").getBoundingClientRect().bottom;
      const top = [...document.querySelectorAll(".suiren-node-group")].filter((g) => {
        const r = g.getBoundingClientRect();
        return r.top >= header - 4 && r.top < header + 250;
      }).map((g) => g.getAttribute("data-id"));
      return { line: reveal?.line ?? null, top };
    });
    // A step shown at the top is written on one of the editor's lines
    const writtenOn = (id, from) => Object.entries(steps.lines).some(([line, written]) => Number(line) >= from && Number(line) < from + EDITOR_LINES && written.some((m) => m.id === id));
    const near = sent.line !== null && sent.top.some((id) => writtenOn(id, Math.floor(sent.line)));
    const measures = { anchors: steps.anchors.length, topLine: shown / steps.anchors.length, cursor: followed / cursorPlaces, marked: markedRight / cursorPlaces };
    expect(problems.length === 0, `the .swim preview script failed: ${problems.join("; ")}`);
    // The editor's top line follows a map that never runs backwards, so a step drawn out of
    // order is not always in view; the cursor finds every step exactly
    expect(measures.topLine >= (zoom > 1 ? TOP_LINE_ZOOMED : TOP_LINE[mode]), `the first step on the editor's top line should be in view: ${measures.topLine.toFixed(2)}`);
    expect(measures.cursor === 1, `the steps on the cursor's line should be scrolled into view: ${measures.cursor.toFixed(2)}`);
    expect(measures.marked === 1, `the steps on the cursor's line should be marked: ${measures.marked.toFixed(2)}`);
    expect(echoes === 0 && cursorEchoes === 0, `scrolling done for the editor should not be sent back: ${echoes}, ${cursorEchoes}`);
    expect(near, `scrolling the preview should give the editor the lines of what is shown: line ${sent.line}, steps ${sent.top.join(", ")}`);
    // A page that draws for the first time goes to the editor's place (DD-070): where
    // the editor's scrolling to that line would bring it
    const last = steps.anchors.at(-1);
    const scrolled = () => page.evaluate(() => document.querySelector(".suiren-scroll").scrollTop);
    await page.reload();
    await draw();
    const atStart = await scrolled();
    await send({ type: "scrollToLine", line: last.line, cursor: null });
    await page.waitForTimeout(20);
    const byScrolling = await scrolled();
    await page.reload();
    await draw(last.line);
    await page.waitForTimeout(20);
    const placed = await scrolled();
    expect(atStart === 0 && byScrolling > 0 && placed === byScrolling, `the first drawing should go to the editor's top line: ${placed} px, and by scrolling ${byScrolling} px`);
    // and that scroll is not sent back to the editor
    await page.waitForTimeout(120);
    expect((await page.evaluate(() => window.posted.filter((m) => m.type === "revealLine").length)) === 0, "placing the first drawing should not move the editor");
    return { failures, measures };
  } finally {
    await page.close();
  }
}

/** Horizontal lanes (DD-043) with a title line (DD-081): the title's band above, the lane names at the left */
const HORIZONTAL = readFileSync(new URL("../examples/horizontal/release.swim", import.meta.url), "utf8").replace(/^swimlane horizontal\n/, "swimlane horizontal\ntitle Software release\n");

/** Whether a step is in view in a box whose lane names are a column at the left */
function inViewSideways(id) {
  const box = document.querySelector(".suiren-scroll");
  const header = box.querySelector(".suiren-scroll-header");
  const r = [...box.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === id).getBoundingClientRect();
  const b = box.getBoundingClientRect();
  return Math.min(r.right, b.right) - Math.max(r.left, b.left + header.offsetWidth) > 4 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 4;
}

/**
 * The .swim preview of horizontal lanes with a title: the box (a title above
 * a row) scrolls sideways to the editor's line and to the cursor's step.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function swimHorizontalCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`.swim preview, horizontal lanes with a title: ${message}`);
  // Tall enough for every lane: the preview follows the editor along the flow, which runs sideways
  const { page, problems, steps } = await openSwimPreview(browser, HORIZONTAL, { viewport: { width: 900, height: 1100 } });
  try {
    const send = (message) => page.evaluate((m) => window.postMessage(m, "*"), message);
    let shown = 0, followed = 0, places = 0;
    for (const a of steps.anchors) {
      await send({ type: "scrollToLine", line: a.line, cursor: null });
      await page.waitForTimeout(10);
      if (await page.evaluate(inViewSideways, a.id)) shown++;
    }
    for (const [line, written] of Object.entries(steps.lines).reverse()) {
      for (const { id, column } of written) {
        await send({ type: "cursor", line: Number(line), column: column + 1 });
        await page.waitForTimeout(10);
        places++;
        if (await page.evaluate(inViewSideways, id)) followed++;
      }
    }
    const scroll = await page.evaluate(() => ({ left: document.querySelector(".suiren-scroll").scrollLeft, top: document.querySelector(".suiren-scroll").scrollTop }));
    expect(shown / steps.anchors.length >= 0.75, `the editor's top line should bring its step into view sideways: ${shown} of ${steps.anchors.length}, scrolled ${JSON.stringify(scroll)}`);
    expect(followed === places, `the cursor's step should be scrolled into view: ${followed} of ${places}`);
    expect(problems.length === 0, `the .swim preview script failed: ${problems.join("; ")}`);
    return failures;
  } finally {
    await page.close();
  }
}

/**
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function swimZoomCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`zoom: ${message}`);
  const { page, problems, rendered, steps, draw } = await openSwimPreview(browser, `swimlane\n${SAMPLE}`);
  try {
    const state = () =>
      page.evaluate(() => {
        const box = document.querySelector(".suiren-scroll");
        const body = box.querySelector(".suiren-scroll-body > svg");
        const head = box.querySelector(".suiren-scroll-header > svg");
        return {
          scale: Number(body.getAttribute("width")) / body.viewBox.baseVal.width,
          headScale: Number(head.getAttribute("width")) / head.viewBox.baseVal.width,
          label: document.querySelector('[data-zoom="reset"]').textContent,
          fitPressed: document.querySelector('[data-zoom="fit"]').getAttribute("aria-pressed"),
          overflowX: box.scrollWidth - box.clientWidth,
          overflowY: box.scrollHeight - box.clientHeight,
          kept: window.state?.zoom,
          reveals: window.posted.filter((m) => m.type === "revealLine").length,
        };
      });
    /** Where a step is on screen, and how big */
    const at = (id) =>
      page.evaluate((id) => {
        const r = [...document.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === id).getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
      }, id);
    const start = await state();
    expect(start.scale === 1 && start.label === "100%", `a new preview should be at 100%: ${JSON.stringify(start)}`);
    // Ctrl+wheel over a step in the middle of the view: larger, and the step stays under the
    // pointer (zooming in never runs out of room to scroll; zooming out at an edge does)
    const step = "DV:Healthy?";
    const first = await at(step);
    await page.evaluate(({ x, y }) => {
      const box = document.querySelector(".suiren-scroll");
      box.scrollTop += y - 250;
      box.scrollLeft += x - 500;
    }, first);
    await page.waitForTimeout(100);
    const centered = await at(step);
    const pointer = { x: centered.x + centered.width * 0.3, y: centered.y + centered.height * 0.3 };
    // That scroll was by hand, and went to the editor; zooming must not
    await page.evaluate(() => (window.posted.length = 0));
    // Ctrl+wheel as Chromium sends it (also for a touchpad pinch)
    const wheel = (deltaY) =>
      page.evaluate(
        ({ x, y, deltaY }) => {
          const target = document.elementFromPoint(x, y);
          target.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        },
        { ...pointer, deltaY }
      );
    await wheel(-200);
    await page.waitForTimeout(100);
    const wheeled = await state();
    const after = await at(step);
    const drift = Math.hypot(after.x + after.width * 0.3 - pointer.x, after.y + after.height * 0.3 - pointer.y);
    expect(wheeled.scale > 1 && wheeled.headScale === wheeled.scale, `Ctrl+wheel up should zoom in, lane names too: ${JSON.stringify(wheeled)}`);
    expect(drift < 3, `the point under the pointer should stay put: ${drift.toFixed(1)} px`);
    expect(wheeled.kept === wheeled.scale, `the zoom should be kept with the panel: ${wheeled.kept}`);
    await wheel(400);
    await page.waitForTimeout(100);
    expect((await state()).scale < wheeled.scale, "Ctrl+wheel down should zoom out");
    // Buttons: the whole diagram, then its width
    await page.click('[data-zoom="fit"]');
    const fit = await state();
    expect(fit.overflowX <= 1 && fit.overflowY <= 1 && fit.fitPressed === "true" && fit.kept === "fit", `"fit" should show the whole diagram: ${JSON.stringify(fit)}`);
    await page.setViewportSize({ width: 700, height: 400 });
    await page.waitForTimeout(100);
    const refit = await state();
    expect(refit.overflowX <= 1 && refit.overflowY <= 1 && refit.scale < fit.scale, `"fit" should follow the panel's size: ${JSON.stringify(refit)}`);
    await page.click('[data-zoom="width"]');
    const width = await state();
    expect(width.overflowX <= 1 && width.overflowY > 0 && width.kept === "width", `"width" should fit the width and scroll down: ${JSON.stringify(width)}`);
    // Commands from the extension step the zoom; the label shows it
    await page.click('[data-zoom="reset"]');
    const send = (message) => page.evaluate((m) => window.postMessage(m, "*"), message);
    const last = steps.anchors.at(-1);
    await send({ type: "scrollToLine", line: last.line, cursor: null });
    await page.waitForTimeout(50);
    await send({ type: "zoom", action: "in" });
    await page.waitForTimeout(50);
    const zoomedIn = await state();
    expect(Math.abs(zoomedIn.scale - 1.25) < 1e-9 && zoomedIn.label === "125%", `the "in" command should zoom to 125%: ${JSON.stringify(zoomedIn)}`);
    // The editor's place is measured again at the new zoom (the map was made at 100% above)
    await send({ type: "zoom", action: "in" });
    await send({ type: "zoom", action: "in" });
    let shown = 0;
    for (const a of steps.anchors) {
      await send({ type: "scrollToLine", line: a.line, cursor: null });
      await page.waitForTimeout(10);
      if (
        await page.evaluate((id) => {
          const box = document.querySelector(".suiren-scroll");
          const r = [...document.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === id).getBoundingClientRect();
          const b = box.getBoundingClientRect();
          return Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top + box.querySelector(".suiren-scroll-header").offsetHeight) > 4;
        }, a.id)
      )
        shown++;
    }
    expect(shown / steps.anchors.length >= TOP_LINE_ZOOMED, `after zooming, the editor's top line should still bring its step into view: ${shown} of ${steps.anchors.length}`);
    await page.click('[data-zoom="reset"]');
    await send({ type: "zoom", action: "in" });
    await page.waitForTimeout(50);
    // A redraw keeps the zoom
    await page.evaluate((html) => window.postMessage({ type: "update", html, error: null, errorText: "", steps: null, sync: null, cursor: null, column: 0 }, "*"), rendered.html);
    await page.waitForTimeout(50);
    expect((await state()).scale === zoomedIn.scale, "a redraw should keep the zoom");
    await page.waitForTimeout(150);
    expect((await state()).reveals === 0, "zooming should not move the editor");
    // A reload starts at the zoom the panel kept
    await page.reload();
    await draw();
    await page.waitForTimeout(50);
    const reloaded = await state();
    expect(reloaded.scale === zoomedIn.scale, `a reload should keep the zoom: ${JSON.stringify(reloaded)}`);
    expect(problems.length === 0, `the .swim preview script failed: ${problems.join("; ")}`);
    return failures;
  } finally {
    await page.close();
  }
}

/** The scale of each diagram's body and lane names, and its buttons */
const diagramStates = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".suiren-diagram-block")].map((block) => {
      const scale = (selector) => {
        const svg = block.querySelector(`${selector} > svg`);
        return Number(svg.getAttribute("width")) / svg.viewBox.baseVal.width;
      };
      const bars = block.querySelectorAll(".suiren-zoom");
      const box = block.querySelector(".suiren-scroll");
      return {
        body: scale(".suiren-scroll-body"),
        header: scale(".suiren-scroll-header"),
        bars: bars.length,
        first: block.firstElementChild === bars[0],
        role: bars[0]?.getAttribute("role"),
        name: bars[0]?.getAttribute("aria-label"),
        buttons: [...(bars[0]?.querySelectorAll("button") ?? [])].map((b) => `${b.getAttribute("data-zoom")}:${b.type}:${b.getAttribute("aria-label")}`),
        label: bars[0]?.querySelector('[data-zoom="reset"]').textContent,
        pressed: [...(bars[0]?.querySelectorAll("[aria-pressed]") ?? [])].map((b) => `${b.getAttribute("data-zoom")}=${b.getAttribute("aria-pressed")}`).join(" "),
        overflowX: box.scrollWidth - box.clientWidth,
        bottom: box.getBoundingClientRect().height + bars[0]?.offsetHeight,
      };
    })
  );

/**
 * For every line of the diagram "rollout" that has an anchor and writes a
 * step: VS Code's sync reveals the line, and the gap between the lane
 * names and the step's row is measured (markdown.ts leaves 8 px)
 */
const revealRows = (page, lines, version = 1) =>
  page.evaluate(({ lines, version }) => {
    const block = document.querySelector('.suiren-diagram-block:has(svg[id*="rollout"])');
    const header = block.querySelector(".suiren-scroll-header");
    const groups = [...block.querySelectorAll(".suiren-node-group")];
    const scale = Number(block.querySelector(".suiren-scroll-body > svg").getAttribute("width")) / block.querySelector(".suiren-scroll-body > svg").viewBox.baseVal.width;
    const rowTop = (id) => {
      const g = groups.find((x) => x.getAttribute("data-id") === id).getBoundingClientRect();
      const center = (r) => (r.top + r.bottom) / 2;
      return Math.min(...groups.map((x) => x.getBoundingClientRect()).filter((r) => Math.abs(center(r) - center(g)) < scale).map((r) => r.top));
    };
    const anchored = [...block.querySelectorAll(".suiren-line-anchor")].map((a) => Number(a.getAttribute("data-line"))).filter((line) => lines[line]);
    let worst = 0, shown = 0;
    for (const line of anchored) {
      window.ss.scrollToRevealSourceLine(line, version, { settings: { scrollPreviewWithEditor: true } });
      window.dispatchEvent(new Event("scroll"));
      const gap = rowTop(lines[line][0]) - header.getBoundingClientRect().bottom;
      worst = Math.max(worst, Math.abs(gap - 8));
      const r = groups.find((x) => x.getAttribute("data-id") === lines[line][0]).getBoundingClientRect();
      if (r.top >= header.getBoundingClientRect().bottom - 1 && r.top < innerHeight) shown++;
    }
    return { worst, shown: shown / anchored.length, count: anchored.length };
  }, { lines, version });

/**
 * Zoom in the Markdown preview (DD-094), on the page as VS Code builds it
 * with its own scroll sync: two diagrams, each with its zoom buttons (named,
 * in a toolbar, working from the keyboard); a zoom scales the lane names
 * with the rest and leaves the other diagram alone; at every zoom the line
 * anchors are placed again, so the editor's line brings its step's row just
 * below the lane names; Ctrl+wheel keeps the point under the pointer; "fit"
 * and "width" fit and follow the panel; the lane names stay in view and
 * steps still take clicks. Edits have a check of their own (markdownEditCheck).
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<{ failures: string[], measures: Record<string, number> }>}
 */
export async function markdownZoomCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`Markdown preview zoom: ${message}`);
  const md = (await markdownExtension()).extendMarkdownIt(previewEngine());
  const para = (i) => `Paragraph ${i}: ${"words ".repeat(30)}`;
  const before = ["# Release notes", "", ...Array.from({ length: 6 }, (_, i) => [para(i), ""]).flat()];
  const fence = before.length;
  const other = ["```swimlane other", "C = Customer", "S = Shop", "C: Order --> S: Ship", "S: Ship --> C: Get", "```"];
  const markdown = [...before, "```swimlane rollout", ...SAMPLE.trimEnd().split("\n"), "```", "", "Between the diagrams.", "", ...other, "", ...Array.from({ length: 30 }, (_, i) => [para(100 + i), ""]).flat()].join("\n");
  const html = md.render(markdown);
  const lines = {};
  for (const m of locate(SAMPLE).mentions) lines[fence + m.line] = [...new Set([...(lines[fence + m.line] ?? []), m.id])];
  const { page, problems } = await openMarkdownPreview(browser, html);
  try {
    const state = () => diagramStates(page);
    const reveal = () => revealRows(page, lines);
    const start = await state();
    const words = ["out:button:Zoom out", "reset:button:Actual size", "in:button:Zoom in", "fit:button:Show the whole diagram", "width:button:Fit the width"];
    expect(start.length === 2 && start.every((d) => d.bars === 1 && d.first && d.role === "toolbar" && d.name === "Zoom" && JSON.stringify(d.buttons) === JSON.stringify(words) && d.label === "100%" && d.body === 1), `each diagram should start at 100% with named zoom buttons above it: ${JSON.stringify(start)}`);
    const at100 = await reveal();
    expect(at100.count >= 5 && at100.worst <= 2, `at 100% the editor's line should bring its row below the lane names: ${JSON.stringify(at100)}`);
    // The buttons: larger by the step, lane names too, the other diagram unchanged
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('.suiren-diagram-block >> nth=0 >> [data-zoom="in"]');
    const zoomed = await state();
    expect(Math.abs(zoomed[0].body - 1.25) < 1e-9 && zoomed[0].header === zoomed[0].body && zoomed[0].label === "125%" && zoomed[1].body === 1, `"+" should zoom its own diagram to 125%: ${JSON.stringify(zoomed)}`);
    for (let i = 0; i < 3; i++) await page.click('.suiren-diagram-block >> nth=0 >> [data-zoom="in"]');
    const large = await reveal();
    const at244 = (await state())[0];
    expect(at244.body > 2.4 && large.worst <= 2 && large.shown >= 0.9, `at ${at244.label} the anchors should be placed again: ${JSON.stringify(large)}`);
    // Lane names stay at the top of the view in the middle of a zoomed diagram
    const headerTop = await page.evaluate(() => {
      const block = document.querySelector(".suiren-diagram-block");
      window.scrollTo(0, block.getBoundingClientRect().top + scrollY + block.offsetHeight / 2);
      window.dispatchEvent(new Event("scroll"));
      return block.querySelector(".suiren-scroll-header").getBoundingClientRect().top;
    });
    expect(Math.abs(headerTop) <= 2, `lane names should stay at the top of the view when zoomed: ${headerTop}`);
    // Ctrl+wheel keeps the point under the pointer, sideways and down the page
    const step = "DV:Healthy?";
    const point = await page.evaluate((id) => {
      const g = [...document.querySelectorAll(".suiren-node-group")].find((x) => x.getAttribute("data-id") === id);
      g.scrollIntoView({ block: "center", inline: "center" });
      const r = g.getBoundingClientRect();
      return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.3 };
    }, step);
    const wheel = (deltaY) =>
      page.evaluate(({ x, y, deltaY }) => {
        document.elementFromPoint(x, y).dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, { ...point, deltaY });
    const scaleBefore = (await state())[0].body;
    await wheel(200);
    await page.waitForTimeout(50);
    const drift = await page.evaluate(({ id, point }) => {
      const r = [...document.querySelectorAll(".suiren-node-group")].find((x) => x.getAttribute("data-id") === id).getBoundingClientRect();
      return Math.hypot(r.left + r.width * 0.3 - point.x, r.top + r.height * 0.3 - point.y);
    }, { id: step, point });
    const wheeled = (await state())[0].body;
    expect(wheeled < scaleBefore && drift < 3, `Ctrl+wheel should zoom out around the pointer: ${scaleBefore} -> ${wheeled}, ${drift.toFixed(1)} px off`);
    // Fit and width, also after the panel is resized
    await page.evaluate(() => window.scrollTo(0, document.querySelector(".suiren-diagram-block").getBoundingClientRect().top + scrollY - 10));
    await page.click('.suiren-diagram-block >> nth=0 >> [data-zoom="fit"]');
    const fit = (await state())[0];
    expect(fit.body < 1 && fit.overflowX <= 1 && fit.bottom <= 700 && fit.pressed === "fit=true width=false", `"fit" should show the whole diagram: ${JSON.stringify(fit)}`);
    await page.setViewportSize({ width: 800, height: 500 });
    await page.waitForTimeout(100);
    const refit = (await state())[0];
    expect(refit.body < fit.body && refit.overflowX <= 1 && refit.bottom <= 500, `"fit" should follow the panel's size: ${JSON.stringify(refit)}`);
    await page.click('.suiren-diagram-block >> nth=0 >> [data-zoom="width"]');
    const width = (await state())[0];
    expect(width.overflowX <= 1 && width.body >= refit.body && width.pressed === "fit=false width=true", `"width" should fit the width: ${JSON.stringify(width)}`);
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(100);
    // From the keyboard: Enter and Space on the buttons of the second diagram
    await page.focus('.suiren-diagram-block >> nth=1 >> [data-zoom="out"]');
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    const keyed = await state();
    expect(Math.abs(keyed[1].body - 1 / 1.25 / 1.25) < 1e-9 && keyed[1].label === "64%", `the buttons should work from the keyboard: ${JSON.stringify(keyed[1])}`);
    // Steps still take clicks: focus traces the step's path and fades the rest
    await page.click('.suiren-diagram-block >> nth=0 >> .suiren-node-group >> nth=3');
    await page.waitForTimeout(200);
    const faded = await page.evaluate(() => [...document.querySelectorAll(".suiren-diagram-block")[0].querySelectorAll(".suiren-node-group")].filter((g) => getComputedStyle(g).opacity !== "1").length);
    expect(faded > 0, "a click on a zoomed step should trace its path");
    expect(problems.length === 0, `the Markdown preview script failed: ${problems.join("; ")}`);
    return { failures, measures: { at100: at100.worst, zoomedShown: large.shown, zoomedWorst: large.worst, drift } };
  } finally {
    await page.close();
  }
}

/**
 * Diagrams without a name in the Markdown preview after edits (DD-094): the
 * place in the document is in their ids, yet the zoom and the place sideways
 * stay with the diagram they were set on when one is added or removed ahead
 * of it, when it is edited, and when an equal one stands beside it.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function markdownUnnamedCheck(browser) {
  const failures = [];
  const md = (await markdownExtension()).extendMarkdownIt(previewEngine());
  const small = (step) => `C = Customer\nS = Shop\nC: Order --> S: ${step}\nS: ${step} --> C: Get\n`;
  const write = (...sources) => md.render(["# Notes", ...sources.map((s) => `\`\`\`swimlane\n${s.trimEnd()}\n\`\`\``), "The end. ".repeat(400)].join("\n\n"));
  const { page, problems } = await openMarkdownPreview(browser, write(SAMPLE, small("Ship")));
  try {
    const press = (nth, action) => page.click(`.suiren-diagram-block >> nth=${nth} >> [data-zoom="${action}"]`, { timeout: 5000 });
    const shown = async () => {
      const lefts = await page.evaluate(() => [...document.querySelectorAll(".suiren-diagram-block .suiren-scroll")].map((box) => Math.round(box.scrollLeft)));
      return (await diagramStates(page)).map((d, k) => `${d.label}${/(\w+)=true/.test(d.pressed) ? ` ${/(\w+)=true/.exec(d.pressed)[1]}` : ""} at ${lefts[k]}`);
    };
    await press(0, "in");
    await press(0, "in");
    await press(1, "fit");
    await page.evaluate(() => (document.querySelector(".suiren-scroll").scrollLeft = 150));
    await page.waitForTimeout(50);
    const [large, other] = ["156% at 150", "100% fit at 0"];
    const plain = "100% at 0";
    const renamed = SAMPLE.replaceAll("Flash slot B", "Write slot B");
    for (const [what, sources, wanted] of [
      ["the page before the edits", [SAMPLE, small("Ship")], [large, other]],
      ["a diagram added ahead", [small("Pack"), SAMPLE, small("Ship")], [plain, large, other]],
      ["it is edited", [small("Wrap"), SAMPLE, small("Ship")], [plain, large, other]],
      ["the zoomed one is edited", [small("Wrap"), renamed, small("Ship")], [plain, large, other]],
      ["the diagram ahead removed", [renamed, small("Ship")], [large, other]],
      ["the zoomed one is edited again", [SAMPLE, small("Ship")], [large, other]],
      ["one like the second added at the end", [SAMPLE, small("Ship"), small("Ship")], [large, other, plain]],
      ["the first removed", [small("Ship"), small("Ship")], [other, plain]],
    ]) {
      await updatePreview(page, write(...sources));
      const seen = await shown();
      if (JSON.stringify(seen) !== JSON.stringify(wanted)) failures.push(`Markdown preview, diagrams without a name: ${what}: ${JSON.stringify(seen)}, not ${JSON.stringify(wanted)}`);
    }
    // Each diagram has its own title above it, or none: a title once shared an id with the name of
    // the drawing, and the update, which matches elements by id, left or put it elsewhere
    const named = (...titles) =>
      titles.map((title, k) => `\`\`\`swimlane part${k}\n${title && `title ${title}\n`}${small("Ship")}\`\`\``).join("\n\n");
    for (const titles of [["", "Orders"], ["", ""], ["Returns", "Orders"], ["Orders", ""], ["", "Returns"]]) {
      await updatePreview(page, md.render(named(...titles)));
      const seen = await page.evaluate(() =>
        [...document.querySelectorAll(".suiren-diagram-block")].map((b) => [...b.querySelectorAll(".suiren-title-text")].map((t) => t.textContent).join())
      );
      if (JSON.stringify(seen) !== JSON.stringify(titles)) failures.push(`Markdown preview: the titles above the diagrams should be ${JSON.stringify(titles)}: ${JSON.stringify(seen)}`);
    }
    if (problems.length > 0) failures.push(`the Markdown preview script failed: ${problems.join("; ")}`);
  } catch (error) {
    failures.push(`Markdown preview, diagrams without a name: the check stopped: ${error.message.split("\n")[0]}`);
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * The Markdown preview after edits (DD-094), the page updated by VS Code's
 * own code: it patches the elements in place, so a diagram's elements stay
 * and get the HTML of a new diagram, at 100% and without buttons. After each
 * edit every diagram has its buttons, its zoom ("fit" and "width" still
 * pressed), and its place sideways, before the page is painted; the anchors
 * are at the rows of the new drawing; the lane names stay in view; the steps
 * of the cursor's line are marked; and after them all one click or key still
 * acts once.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function markdownEditCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`Markdown preview after an edit: ${message}`);
  const md = (await markdownExtension()).extendMarkdownIt(previewEngine());
  const para = (i) => `Paragraph ${i}: ${"words ".repeat(30)}`;
  const small = (name) => [`\`\`\`swimlane ${name}`, "C = Customer", "S = Shop", "C: Order --> S: Ship", "S: Ship --> C: Get", "```", ""];
  /** The document: its first lines, small diagrams ahead of the rollout, the rollout, others, and text; `broken` breaks the rollout */
  const write = ({ top = [para(0), ""], ahead = [], rollout = SAMPLE, others = ["other"], broken = false } = {}) => {
    const before = ["# Release notes", "", ...top, ...ahead.flatMap(small)];
    const fence = before.length;
    const source = [...rollout.trimEnd().split("\n"), ...(broken ? ["DV: Reboot --> "] : [])];
    const markdown = [...before, "```swimlane rollout", ...source, "```", "", ...others.flatMap(small), ...Array.from({ length: 30 }, (_, i) => [para(100 + i), ""]).flat()].join("\n");
    const lines = {};
    for (const m of locate(rollout).mentions) lines[fence + m.line] = [...new Set([...(lines[fence + m.line] ?? []), m.id])];
    return { html: md.render(markdown), lines };
  };
  const { page, problems } = await openMarkdownPreview(browser, write().html);
  let version = 1;
  try {
    const press = (nth, action) => page.click(`.suiren-diagram-block >> nth=${nth} >> [data-zoom="${action}"]`, { timeout: 5000 });
    /** The rollout in the middle of the view: where it is scrolled sideways, its marks, anchors, and steps */
    const look = () =>
      page.evaluate(() => {
        const block = document.querySelector('.suiren-diagram-block:has(svg[id*="rollout"])');
        window.scrollTo(0, block.getBoundingClientRect().top + scrollY + block.offsetHeight / 2);
        window.dispatchEvent(new Event("scroll"));
        return {
          left: Math.round(block.querySelector(".suiren-scroll").scrollLeft),
          top: block.querySelector(".suiren-scroll-header").getBoundingClientRect().top,
          marked: [...document.querySelectorAll(".suiren-cursor")].map((g) => g.getAttribute("data-id")).sort(),
          anchors: block.querySelectorAll(".suiren-line-anchor").length,
          steps: [...block.querySelectorAll(".suiren-node-group")].map((g) => g.getAttribute("data-id")),
        };
      });
    /** Each diagram in a few words: its bars of buttons, percentage, and pressed mode, and what does not agree with them */
    const shown = async () =>
      (await diagramStates(page)).map((d) => {
        const mode = /(\w+)=true/.exec(d.pressed)?.[1];
        const drawn = d.body === d.header && `${Math.round(d.body * 100)}%` === d.label ? "" : `, drawn at ${d.body} (lane names ${d.header})`;
        return `${d.bars}${d.first ? "" : " not above"}: ${d.label}${mode ? ` ${mode}` : ""}${drawn}`;
      });
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    /** Updates the page and compares its diagrams with `wanted`; `cursor` is the cursor's line, `left` the rollout's place sideways */
    const edit = async (what, doc, wanted, { cursor, left }) => {
      // From the middle of the rollout, if it is there
      await look().catch(() => null);
      const { widths: early, off } = await updatePreview(page, doc.html);
      version++;
      const late = await page.evaluate(() => [...document.querySelectorAll(".suiren-scroll-body > svg")].map((svg) => svg.getAttribute("width")));
      const seen = await shown();
      expect(same(seen, wanted), `${what}: each diagram should have its buttons and its zoom: ${JSON.stringify(seen)}, not ${JSON.stringify(wanted)}`);
      expect(same(early, late), `${what}: the zoom should be there before the page is painted: ${early}, then ${late}`);
      const at = await look();
      expect(Math.abs(off) <= 2, `${what}: the lane names should stay in view: ${off} px off`);
      expect(Math.abs(at.top) <= 2, `${what}: the lane names should follow the page: ${at.top}`);
      expect(Math.abs(at.left - left) <= 1, `${what}: the rollout should stay where it was scrolled sideways: ${at.left}, not ${left}`);
      const marked = [...(doc.lines[cursor] ?? [])].sort();
      expect(same(at.marked, marked), `${what}: the steps of the cursor's line should be marked: ${at.marked}, not ${marked}`);
      const rows = await revealRows(page, doc.lines, version);
      expect(rows.count >= 5 && rows.worst <= 2, `${what}: the editor's line should bring its row below the lane names: ${JSON.stringify(rows)}`);
      return at;
    };
    await press(0, "in");
    await press(0, "in");
    await press(1, "fit");
    const cursor = Number(Object.keys(write().lines)[2]);
    await page.evaluate((line) => window.postMessage({ type: "onDidChangeTextEditorSelection", line }, "*"), cursor);
    await page.waitForTimeout(50);
    const left = await page.evaluate(() => {
      const box = document.querySelector(".suiren-scroll");
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
      return Math.round(box.scrollLeft);
    });
    await page.waitForTimeout(50);
    const start = await look();
    const both = ["1: 156%", "1: 100% fit"];
    expect(left > 100 && start.marked.length > 0 && same(await shown(), both), `the page before the edits: ${left} px, ${start.marked}, ${JSON.stringify(await shown())}`);

    await edit("text outside the diagrams", write({ top: [`More. ${para(0)}`, ""] }), both, { cursor, left });
    const inside = await edit("a step renamed", write({ rollout: SAMPLE.replaceAll("Flash slot B", "Write slot B") }), both, { cursor, left });
    expect(inside.steps.includes("DV:Write slot B") && !inside.steps.includes("DV:Flash slot B"), `a step renamed: the drawing should be the new one: ${inside.steps}`);
    // More rows, before the others and after them
    const longer = `${SAMPLE.replace("OP: (Release v2.1) ==>", "OP: (Plan) --> OP: Approve\nOP: Approve --> OP: Release v2.1\nOP: Release v2.1 ==>").trimEnd()}\nGW: Telemetry --> GW: Log\nGW: Log --> GW: Sleep\n`;
    const more = await edit("steps added", write({ rollout: longer }), both, { cursor, left });
    expect(more.anchors > start.anchors, `steps added: there should be more anchors: ${more.anchors}, before ${start.anchors}`);
    // Lines above the block move the lines of every step
    const fewer = await edit("steps removed, and lines added above the block", write({ top: [para(0), "", para(1), ""] }), both, { cursor, left });
    expect(fewer.anchors === start.anchors, `steps removed: the anchors should be the first ones: ${fewer.anchors}, not ${start.anchors}`);
    // The elements of a diagram go to another one when a diagram comes or goes before it
    await edit("a diagram added ahead", write({ ahead: ["new"] }), ["1: 100%", ...both], { cursor, left });
    await edit("a diagram removed ahead", write(), both, { cursor, left });
    await edit("the other diagram removed", write({ others: [] }), [both[0]], { cursor, left });

    // One click and one key act once after all these edits
    await press(0, "in");
    expect(same(await shown(), ["1: 195%"]), `one click on "+" after the edits should zoom one step: ${JSON.stringify(await shown())}`);
    const arrow = await page.evaluate(() => {
      const step = [...document.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === "OP:Release v2.1");
      step.focus();
      const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
      // Each listener that takes the key says so once
      let taken = 0;
      event.preventDefault = () => taken++;
      step.dispatchEvent(event);
      return { taken, to: document.activeElement.getAttribute("data-id") };
    });
    expect(arrow.taken === 1 && arrow.to === "CL:Create rollout", `one arrow key after the edits should act once: ${JSON.stringify(arrow)}`);
    await page.click(".suiren-node-group >> nth=3");
    await page.waitForTimeout(200);
    const faded = await page.evaluate(() => [...document.querySelectorAll(".suiren-node-group")].filter((g) => getComputedStyle(g).opacity !== "1").length);
    expect(faded > 0, "a click on a step after the edits should trace its path");

    // "fit" and "width" stay, for the size of the new drawing
    for (const mode of ["fit", "width"]) {
      await press(0, mode);
      const before = (await diagramStates(page))[0];
      await updatePreview(page, write({ rollout: longer, others: [] }).html);
      version++;
      const after = (await diagramStates(page))[0];
      expect(after.bars === 1 && after.pressed === `fit=${mode === "fit"} width=${mode === "width"}` && after.overflowX <= 1 && (mode === "width" || (after.body < before.body && after.bottom <= 700)), `"${mode}" should stay and fit the new drawing: ${JSON.stringify(after)}`);
      await updatePreview(page, write({ others: [] }).html);
      version++;
    }
    // A block with an error while a line is typed: its diagram comes back with its zoom
    await press(0, "reset");
    await press(0, "in");
    const kept = (await look()).left;
    await updatePreview(page, write({ others: [], broken: true }).html);
    version++;
    const broken = await page.evaluate(() => document.querySelectorAll(".suiren-scroll, .suiren-zoom").length);
    expect(broken === 0, `a block with an error should have no diagram and no buttons: ${broken}`);
    await edit("an error mended", write({ others: [] }), ["1: 125%"], { cursor, left: kept });
    // Another document in the same preview: the cursor of the last one marks nothing in it
    await updatePreview(page, write().html, false);
    const other = await page.evaluate(() => ({ bars: [...document.querySelectorAll(".suiren-diagram-block")].map((b) => b.querySelectorAll(".suiren-zoom").length), marked: document.querySelectorAll(".suiren-cursor").length }));
    expect(same(other, { bars: [1, 1], marked: 0 }), `another document: each diagram should have buttons, and no step a mark: ${JSON.stringify(other)}`);
    expect(problems.length === 0, `the Markdown preview script failed: ${problems.join("; ")}`);
  } catch (error) {
    // Buttons that are gone cannot be pressed: what was seen before says why
    failures.push(`Markdown preview after an edit: the check stopped: ${error.message.split("\n")[0]}`);
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * Horizontal lanes with a title in the Markdown preview (DD-043, DD-094):
 * zoomed, the anchors still bring each line's row 8 px below the top of the
 * view (no lane names above it), the lane names stick at the left of the
 * box while it scrolls sideways, the cursor's step is scrolled into view
 * sideways, and "fit" shows the whole diagram.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function markdownHorizontalCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`Markdown preview, horizontal lanes: ${message}`);
  const md = (await markdownExtension()).extendMarkdownIt(previewEngine());
  const para = (i) => `Paragraph ${i}: ${"words ".repeat(30)}`;
  const before = ["# Release", "", ...Array.from({ length: 4 }, (_, i) => [para(i), ""]).flat()];
  const fence = before.length;
  const markdown = [...before, "```swimlane release", ...HORIZONTAL.trimEnd().split("\n"), "```", "", ...Array.from({ length: 40 }, (_, i) => [para(100 + i), ""]).flat()].join("\n");
  const lines = {};
  for (const m of locate(HORIZONTAL).mentions) lines[fence + m.line] = [...new Set([...(lines[fence + m.line] ?? []), m.id])];
  const { page, problems } = await openMarkdownPreview(browser, md.render(markdown), { width: 900, height: 700 });
  try {
    const scaleNow = () =>
      page.evaluate(() => {
        const scale = (selector) => {
          const svg = document.querySelector(`.suiren-diagram-block ${selector} > svg`);
          return Number(svg.getAttribute("width")) / svg.viewBox.baseVal.width;
        };
        return { body: scale(".suiren-scroll-body"), header: scale(".suiren-scroll-header"), title: scale(".suiren-scroll-title") };
      });
    /** The gap between the top of the view and the row of each anchored line's step, once VS Code's sync reveals the line */
    const reveal = () =>
      page.evaluate((lines) => {
        const block = document.querySelector(".suiren-diagram-block");
        const groups = [...block.querySelectorAll(".suiren-node-group")];
        const svg = block.querySelector(".suiren-scroll-body > svg");
        const scale = Number(svg.getAttribute("width")) / svg.viewBox.baseVal.width;
        const center = (r) => (r.top + r.bottom) / 2;
        const rowTop = (id) => {
          const g = groups.find((x) => x.getAttribute("data-id") === id).getBoundingClientRect();
          return Math.min(...groups.map((x) => x.getBoundingClientRect()).filter((r) => Math.abs(center(r) - center(g)) < scale).map((r) => r.top));
        };
        const anchored = [...block.querySelectorAll(".suiren-line-anchor")].map((a) => Number(a.getAttribute("data-line"))).filter((line) => lines[line]);
        let worst = 0;
        for (const line of anchored) {
          window.ss.scrollToRevealSourceLine(line, 1, { settings: { scrollPreviewWithEditor: true } });
          window.dispatchEvent(new Event("scroll"));
          worst = Math.max(worst, Math.abs(rowTop(lines[line][0]) - 8));
        }
        return { worst, count: anchored.length };
      }, lines);
    const at100 = await reveal();
    expect(at100.count >= 2 && at100.worst <= 2, `at 100% the editor's line should bring its row to the top of the view: ${JSON.stringify(at100)}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    for (let i = 0; i < 3; i++) await page.click('.suiren-diagram-block >> [data-zoom="in"]');
    const zoomed = await scaleNow();
    expect(zoomed.body > 1.9 && zoomed.header === zoomed.body && zoomed.title === zoomed.body, `"+" should zoom the lane names and the title with the rest: ${JSON.stringify(zoomed)}`);
    const large = await reveal();
    expect(large.worst <= 2, `zoomed, the anchors should be placed again: ${JSON.stringify(large)}`);
    // Lane names stick at the left while the zoomed box scrolls sideways
    const stuck = await page.evaluate(() => {
      const box = document.querySelector(".suiren-diagram-block .suiren-scroll");
      box.scrollLeft = box.scrollWidth / 2;
      return box.querySelector(".suiren-scroll-header").getBoundingClientRect().left - box.getBoundingClientRect().left;
    });
    expect(Math.abs(stuck) <= 1, `the lane names should stay at the left of the box: ${stuck}`);
    // The cursor's step comes into view sideways
    const last = Object.keys(lines).map(Number).sort((a, b) => b - a)[0];
    await page.evaluate(() => (document.querySelector(".suiren-diagram-block .suiren-scroll").scrollLeft = 0));
    await page.evaluate((line) => window.postMessage({ type: "onDidChangeTextEditorSelection", line }, "*"), last);
    await page.waitForTimeout(50);
    const sideways = await page.evaluate((id) => {
      const box = document.querySelector(".suiren-diagram-block .suiren-scroll");
      const r = [...box.querySelectorAll(".suiren-node-group")].find((g) => g.getAttribute("data-id") === id).getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return { left: r.left - b.left, right: b.right - r.right };
    }, lines[last][0]);
    expect(sideways.left >= 0 && sideways.right >= 0, `the cursor's step should be scrolled into view sideways: ${JSON.stringify(sideways)}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('.suiren-diagram-block >> [data-zoom="fit"]');
    const fit = await page.evaluate(() => {
      const block = document.querySelector(".suiren-diagram-block");
      const box = block.querySelector(".suiren-scroll");
      return { overflowX: box.scrollWidth - box.clientWidth, height: box.getBoundingClientRect().height + block.querySelector(".suiren-zoom").offsetHeight };
    });
    expect(fit.overflowX <= 1 && fit.height <= 700, `"fit" should show the whole diagram: ${JSON.stringify(fit)}`);
    expect(problems.length === 0, `the Markdown preview script failed: ${problems.join("; ")}`);
    return failures;
  } finally {
    await page.close();
  }
}

/**
 * The zoom buttons of the Markdown preview under forced colors (DD-094), in
 * a light and a dark system theme: each has text in the color of button
 * text, which is not the color of the canvas, and a border that shows, and
 * the pressed mode keeps its outline.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function markdownZoomForcedColorsCheck(browser) {
  const failures = [];
  const md = (await markdownExtension()).extendMarkdownIt(previewEngine());
  const body = md.render("```swimlane order\nC = Customer\nS = Shop\nC: Order --> S: Ship\n```\n");
  for (const colorScheme of ["light", "dark"]) {
    const expect = (ok, message) => ok || failures.push(`Markdown preview zoom under forced colors (${colorScheme}): ${message}`);
    const { page, problems } = await openMarkdownPreview(browser, body);
    try {
      await page.emulateMedia({ forcedColors: "active", colorScheme });
      await page.click('[data-zoom="fit"]');
      const seen = await page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.cssText = "background: Canvas; color: ButtonText";
        document.body.appendChild(probe);
        const canvas = getComputedStyle(probe).backgroundColor;
        const buttonText = getComputedStyle(probe).color;
        probe.remove();
        return {
          canvas,
          buttonText,
          buttons: [...document.querySelectorAll(".suiren-zoom button")].map((b) => {
            const c = getComputedStyle(b);
            return { text: b.textContent, color: c.color, border: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`, outline: b.getAttribute("aria-pressed") === "true" ? `${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor}` : null };
          }),
        };
      });
      expect(seen.buttons.length === 5 && seen.buttonText !== seen.canvas, `the system colors should differ: ${JSON.stringify(seen)}`);
      for (const b of seen.buttons) {
        // The button under the pointer has its border in another system color
        const borderColor = b.border.replace(/^1px solid /, "");
        expect(b.color === seen.buttonText && /^1px solid /.test(b.border) && borderColor !== seen.canvas && !/^rgba\(.*, 0\)$/.test(borderColor), `"${b.text}" should have text in the color of button text and a border that shows: ${JSON.stringify(b)}`);
        if (b.outline !== null) expect(/^1px solid /.test(b.outline) && !b.outline.endsWith(seen.canvas), `"${b.text}" should keep the outline of a pressed mode: ${b.outline}`);
      }
      expect(seen.buttons.filter((b) => b.outline !== null).length === 1, "Fit should be the pressed mode");
      expect(problems.length === 0, `the Markdown preview script failed: ${problems.join("; ")}`);
    } finally {
      await page.close();
    }
  }
  return failures;
}
