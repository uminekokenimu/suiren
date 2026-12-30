#!/usr/bin/env node
// The playground site (DD-122) in Chromium: assembled by tools/pages.mjs,
// served over HTTP from this machine under /suiren/ (as GitHub Pages serves
// it; modules do not load from file://), and used as a reader would: the
// default sample is drawn, the Japanese sample is picked, an error is typed,
// every control is used, a text for an AI assistant is copied and an answer
// pasted (DD-158), on a wide and a narrow screen and in dark colors.
// The console must hold no error and no policy violation, and no request may
// leave the site's origin. The visual check runs it; alone:
//
//   node tools/visual-pages.mjs [--shots <dir>]
//
// --shots also writes playground-en.png, playground-ja.png (1280×800), and
// playground-narrow.png (375×800), at device scale factor 2.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assemble } from "./pages.mjs";
import { launchBrowser, unservedRequests } from "./browser.mjs";
import { GUIDE } from "../examples/browser-guide.js";

/** The path that GitHub Pages serves a project's site under */
const BASE = "/suiren/";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

/**
 * Serves a folder over HTTP on this machine, under BASE.
 *
 * @param {string} dir
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
async function serve(dir) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    const inside = path.startsWith(BASE) ? normalize(path.slice(BASE.length) || "index.html") : null;
    const file = inside === null || inside.startsWith("..") ? null : join(dir, inside.endsWith(sep) ? `${inside}index.html` : inside);
    let body;
    try {
      body = file === null ? null : readFileSync(file);
    } catch {
      body = null;
    }
    if (body === null) {
      response.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  });
  await new Promise((done, fail) => server.once("error", fail).listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

/**
 * Opens the site in a new page that records what goes wrong.
 *
 * @returns {Promise<{ page: import("playwright-core").Page, problems: string[], requests: string[], violations: () => Promise<string[]> }>}
 */
async function open(browser, url, options) {
  const page = await browser.newPage(options);
  const problems = [];
  const requests = [];
  page.context().on("console", (m) => (m.type() === "error" || /Content Security Policy|Refused/.test(m.text())) && problems.push(`console: ${m.text()}`));
  page.context().on("weberror", (e) => problems.push(`page error: ${e.error().message}`));
  page.context().on("request", (r) => requests.push(r.url()));
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (e) => window.violations.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  await page.goto(url);
  await page.waitForSelector("#diagram svg.suiren-diagram-body");
  await page.evaluate(() => document.fonts.ready);
  return { page, problems, requests, violations: () => page.evaluate(() => window.violations) };
}

/** What the drawing shows: its text, its size, and its theme */
const drawing = (page) =>
  page.evaluate(() => {
    const svg = document.querySelector("#diagram svg.suiren-diagram-body");
    return {
      text: svg?.textContent ?? "",
      width: Number(svg?.getAttribute("width")),
      height: Number(svg?.getAttribute("height")),
      markup: svg?.outerHTML ?? "",
    };
  });

/** Waits until the drawing differs from `before` */
const changed = (page, before) => page.waitForFunction((old) => document.querySelector("#diagram svg.suiren-diagram-body")?.outerHTML !== old, before.markup);

/**
 * Assembles the site, serves it, and checks it.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {{ shots?: string }} [options] - A folder for the three pictures
 * @returns {Promise<string[]>} Failures
 */
export async function pagesCheck(browser, { shots } = {}) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`playground: ${message}`);
  const site = mkdtempSync(join(tmpdir(), "suiren-pages-"));
  const unservedBefore = unservedRequests(browser).length;
  let server;
  const opened = [];
  try {
    assemble(site);
    server = await serve(site);
    const url = `${server.origin}${BASE}`;

    // Wide, light: the default sample, then every control
    const wide = await open(browser, url, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: "light" });
    opened.push(wide);
    const { page } = wide;
    let shown = await drawing(page);
    expect(shown.text.includes("Place order") && shown.text.includes("Warehouse"), `the default sample should be drawn: ${shown.text.slice(0, 80)}`);
    const stampText = await page.textContent("#stamp");
    expect(/^suiren \d+\.\d+\.\d+\S*, built from commit [0-9a-f]{7}\b/.test(stampText.trim()), `the footer should carry the stamp: ${stampText}`);
    if (shots) await page.screenshot({ path: join(shots, "playground-en.png") });

    // A click on a step and on an arrow is reported below the drawing
    await page.click('#diagram .suiren-node-group[aria-label="Receive order"]');
    expect(/^Step: Receive order \(lane: Sales\)/.test(await page.textContent("#selection")), `a click on a step should name it: ${await page.textContent("#selection")}`);
    const middle = await page.evaluate(() => {
      const line = document.querySelector("#diagram .suiren-edge-group .suiren-edge");
      const at = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM());
      return { x: at.x, y: at.y };
    });
    await page.mouse.click(middle.x, middle.y);
    expect(/^Arrow: /.test(await page.textContent("#selection")), `a click on an arrow should name it: ${await page.textContent("#selection")}`);

    // An error: its line and column, and the last good drawing stays
    const good = await drawing(page);
    await page.focus("#source");
    await page.keyboard.press("Control+End");
    await page.keyboard.type("\nX: Unknown lane");
    await page.waitForSelector("#error:not([hidden])");
    const lines = (await page.inputValue("#source")).split("\n").length;
    const message = await page.textContent("#error");
    expect(message.includes("Undefined lane alias 'X'") && message.includes(`(line ${lines}, column 1)`), `a typed error should show its message, line, and column: ${message}`);
    expect((await drawing(page)).markup === good.markup, "the last good drawing should stay while the source has an error");
    expect((await page.getAttribute("#source", "aria-invalid")) === "true", "the editor should be marked invalid");
    for (let k = 0; k < "\nX: Unknown lane".length; k++) await page.keyboard.press("Backspace");
    await page.waitForSelector("#error[hidden]", { state: "attached" });
    expect((await page.getAttribute("#source", "aria-invalid")) === null, "the editor should be valid again");

    // Render draws what the editor holds at once
    await page.fill("#source", "A = One\nA: (Begin) --> A: ((End))");
    await page.click("#render");
    expect((await drawing(page)).text.includes("Begin"), "Render should draw the editor's text");

    // The options: each changes the drawing, or draws it without an error
    await page.selectOption("#sample", "order");
    shown = await drawing(page);
    await page.selectOption("#theme", "dark");
    await changed(page, shown);
    const fill = await page.evaluate(() => getComputedStyle(document.querySelector('#diagram svg.suiren-diagram-body [aria-roledescription="step"] .suiren-node')).fill);
    expect(fill === "rgb(21, 27, 35)", `the dark theme should give the steps dark colors: ${fill}`);
    await page.selectOption("#theme", "auto");
    shown = await drawing(page);
    await page.check("#horizontal");
    await changed(page, shown);
    // The lane names stand in a row above vertical lanes, in a column beside horizontal ones
    const names = () => page.evaluate(() => {
      const box = document.querySelector("#diagram svg.suiren-diagram-header").getBoundingClientRect();
      return { width: box.width, height: box.height };
    });
    const column = await names();
    expect(column.height > column.width, `horizontal lanes should have their names in a column: ${column.width}×${column.height}`);
    await page.uncheck("#horizontal");
    for (const id of ["laneOrder", "uniform", "side", "fit"]) {
      await page.check(`#${id}`);
      await page.waitForTimeout(50);
      expect((await page.isHidden("#error")) && (await drawing(page)).text.includes("Place order"), `"${id}" should draw the diagram without an error`);
    }
    for (const id of ["laneOrder", "uniform", "side", "fit"]) await page.uncheck(`#${id}`);

    // The downloads and the window to print
    const svgDownload = page.waitForEvent("download");
    await page.click("#downloadSvg");
    const svgFile = await (await svgDownload).path();
    const svgText = readFileSync(svgFile, "utf8");
    expect((await svgDownload).suggestedFilename() === "swimlane.svg" && svgText.startsWith("<svg") && svgText.includes("Place order"), "Download SVG should save the drawing");
    const pngDownload = page.waitForEvent("download");
    await page.click("#downloadPng");
    const png = readFileSync(await (await pngDownload).path());
    expect((await pngDownload).suggestedFilename() === "swimlane.png" && png.subarray(1, 4).toString() === "PNG" && png.readUInt32BE(16) === 2 * shown.width, `Download PNG should save the drawing at twice its size: ${png.readUInt32BE(16)}`);
    const popup = page.waitForEvent("popup");
    await page.click("#printPdf");
    const printed = await popup;
    await printed.waitForLoadState();
    expect((await printed.evaluate(() => document.querySelector("svg")?.textContent ?? "")).includes("Place order"), "Print should open the drawing alone");
    await printed.close();

    // The Japanese sample
    await page.selectOption("#sample", "expense");
    await page.waitForFunction(() => document.querySelector("#diagram svg.suiren-diagram-body")?.textContent.includes("精算書を作る"));
    expect((await page.getAttribute("#source", "lang")) === "ja", "the editor should take the sample's language");
    await page.evaluate(() => document.fonts.ready);
    if (shots) await page.screenshot({ path: join(shots, "playground-ja.png") });

    // The policy holds: a connection is refused by the browser, and reported
    const before = (await wide.violations()).length;
    const refused = await page.evaluate((to) => fetch(to).then(() => false, () => true), `${server.origin}${BASE}index.html`);
    const after = await wide.violations();
    expect(refused && after.length === before + 1 && after.at(-1).startsWith("connect-src"), `the policy should refuse a connection: ${after.join("; ")}`);
    wide.problems.splice(0, wide.problems.length, ...wide.problems.filter((p) => !/connect-src|Failed to fetch|Fetch API cannot load/.test(p)));
    expect(before === 0, `no control may break the policy: ${after.slice(0, before).join("; ")}`);

    // Copy for AI (DD-158): the guide alone, with the diagram, with its error
    const chat = await open(browser, url, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(chat);
    await chat.page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: server.origin });
    const clipboard = () => chat.page.evaluate(() => navigator.clipboard.readText());
    const status = (start) => chat.page.waitForFunction((s) => document.getElementById("status").textContent.startsWith(s), start);
    const editor = () => chat.page.inputValue("#source");
    const isPrompt = (text) => text.startsWith("You write swimlane diagrams in the suiren language.") && text.endsWith("\n\nWhat I want: ") && text.includes(`\n${GUIDE}\n`);
    const old = await editor();
    await chat.page.focus("#sample");
    await chat.page.keyboard.press("Tab");
    await chat.page.keyboard.press("Enter");
    await status("Copied: the guide.");
    let copied = await clipboard();
    expect(isPrompt(copied) && !copied.includes("My diagram now:"), "Copy for AI should copy the guide between its first and its last words");
    await chat.page.keyboard.press("Tab");
    await chat.page.keyboard.press("Space");
    await chat.page.click("#copyForAi");
    await status("Copied: the guide and your diagram.");
    copied = await clipboard();
    expect(isPrompt(copied) && copied.includes(`My diagram now:\n\`\`\`swimlane\n${old}\n\`\`\`\n`) && !copied.includes("suiren says about it:"), "with the checkbox on, the text should hold the editor's");
    await chat.page.focus("#source");
    await chat.page.keyboard.press("Control+End");
    await chat.page.keyboard.type("X: Unknown lane");
    await chat.page.click("#copyForAi"); // before the drawing has followed the typing
    await status("Copied: the guide, your diagram, and its error.");
    copied = await clipboard();
    expect(isPrompt(copied) && /suiren says about it:\nUndefined lane alias 'X'.* \(line \d+, column 1\)\n\nWhat I want: $/.test(copied), `the error should go with the diagram: ${copied.slice(-120)}`);
    expect(await chat.page.isHidden("#copyBox"), "no box to copy by hand where copying works");

    // An answer pasted into the editor: its diagram takes the place of the text, and undo brings the text back
    const paste = async (text) => {
      await chat.page.evaluate((t) => navigator.clipboard.writeText(t), text);
      await chat.page.focus("#source");
      await chat.page.keyboard.press("Control+V");
    };
    const typed = await editor();
    const diagram = "A = 申請者\nB = 承認者\n\nA: (申請) --> B: ((承認))";
    await chat.page.focus("#source");
    await chat.page.keyboard.press("Control+Home");
    await paste(`Here is the diagram.\n\n\`\`\`swimlane\n${diagram}\n\`\`\`\n\nTell me what to change.`);
    await status("The diagram was taken out of the pasted answer");
    expect((await editor()) === diagram, `a pasted answer should leave its diagram alone in the editor: ${await editor()}`);
    await chat.page.waitForFunction(() => document.querySelector("#diagram svg.suiren-diagram-body")?.textContent.includes("申請"));
    expect(await chat.page.isHidden("#error"), "the pasted diagram should be drawn without an error");
    await chat.page.keyboard.press("Control+Z");
    expect((await editor()) === typed, `undo should bring the old text back: ${await editor()}`);
    expect((await chat.page.textContent("#status")) === "", "after undo the page should not say that the text was replaced");
    await chat.page.keyboard.press("Control+Home");
    await paste("# just a line\n");
    expect((await editor()) === `# just a line\n${typed}`, "any other paste should go in where the cursor stands");

    // A clipboard that refuses: the text in a box, selected
    await chat.page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) } }));
    await chat.page.uncheck("#withDiagram");
    await chat.page.click("#copyForAi");
    await chat.page.waitForSelector("#copyBox:not([hidden])");
    const box = await chat.page.evaluate(() => {
      const text = document.getElementById("copyText");
      return { value: text.value, selected: text.selectionEnd - text.selectionStart, focused: document.activeElement === text, readOnly: text.readOnly };
    });
    expect(isPrompt(box.value) && box.selected === box.value.length && box.focused && box.readOnly, "where copying is refused, the text should stand selected in a read-only box");
    await chat.page.click("#closeCopyBox");
    expect((await chat.page.isHidden("#copyBox")) && (await chat.page.evaluate(() => document.activeElement.id)) === "copyForAi", "Close should hide the box and go back to the button");

    // Narrow and dark: the editor above the drawing, no sideways scroll of the page
    const narrow = await open(browser, url, { viewport: { width: 375, height: 800 }, deviceScaleFactor: 2, colorScheme: "dark" });
    opened.push(narrow);
    const layout = await narrow.page.evaluate(() => ({
      pageWidth: document.documentElement.clientWidth,
      pageScroll: document.documentElement.scrollWidth,
      editorBottom: document.getElementById("source").getBoundingClientRect().bottom,
      drawingTop: document.getElementById("diagram").getBoundingClientRect().top,
      background: getComputedStyle(document.body).backgroundColor,
    }));
    expect(layout.pageScroll <= layout.pageWidth, `the page should not scroll sideways at 375 px: ${layout.pageScroll} > ${layout.pageWidth}`);
    expect(layout.editorBottom <= layout.drawingTop, "on a narrow screen the editor should stand above the drawing");
    expect(layout.background === "rgb(13, 17, 23)", `the page should follow a dark color scheme: ${layout.background}`);
    const wider = await narrow.page.evaluate(() => document.querySelector("#diagram svg.suiren-diagram-body").getBoundingClientRect().width);
    await narrow.page.check("#fit");
    await narrow.page.waitForTimeout(50);
    const fitted = await narrow.page.evaluate(() => {
      const box = document.getElementById("diagram");
      return { svg: box.querySelector("svg.suiren-diagram-body").getBoundingClientRect().width, box: box.clientWidth, error: !document.getElementById("error").hidden };
    });
    // Four lanes cannot be as narrow as a phone; the text wraps narrower and the box scrolls the rest
    expect(!fitted.error && fitted.svg < wider, `"Fit width" should make the drawing narrower: ${wider} → ${fitted.svg} (box ${fitted.box})`);
    await narrow.page.uncheck("#fit");
    if (shots) await narrow.page.screenshot({ path: join(shots, "playground-narrow.png") });

    for (const { problems, requests, violations } of opened) {
      expect(problems.length === 0, `the console should hold no error: ${problems.join("; ")}`);
      const outside = requests.filter((r) => !r.startsWith(`${server.origin}/`) && !r.startsWith(`blob:${server.origin}/`));
      expect(outside.length === 0, `no request may leave the site: ${outside.join(", ")}`);
      if (opened[0].violations !== violations) expect((await violations()).length === 0, `no policy violation: ${(await violations()).join("; ")}`);
    }
    const unserved = unservedRequests(browser).slice(unservedBefore);
    expect(unserved.length === 0, `no request may reach the network: ${unserved.join(", ")}`);
  } catch (e) {
    failures.push(`playground: ${e.message.split("\n")[0]}`);
  } finally {
    for (const { page } of opened) await page.close().catch(() => {});
    await server?.close();
    rmSync(site, { recursive: true, force: true });
  }
  return failures;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { shots: { type: "string" } } });
  const browser = await launchBrowser();
  let failures;
  try {
    failures = await pagesCheck(browser, { shots: values.shots && resolve(values.shots) });
  } finally {
    await browser.close();
  }
  for (const f of failures) console.error(f);
  if (failures.length > 0) process.exit(1);
  console.log("The playground works in Chromium: samples, an error, every control, narrow and dark, under its policy.");
}
