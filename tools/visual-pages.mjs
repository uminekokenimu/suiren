#!/usr/bin/env node
// The playground site (DD-122) in Chromium: assembled by tools/pages.mjs,
// served over HTTP from this machine under /suiren/ (as GitHub Pages serves
// it; modules do not load from file://), and used as a reader would: the
// default sample is drawn, the Japanese sample is picked, an error is typed,
// every control is used, a text for an AI assistant is copied and an answer
// pasted (DD-158), the findings of the check are pressed and two versions
// compared (DD-159), a link that holds the diagram is made and opened, also a
// damaged and a hostile one (DD-160) and one that is heavy to draw (DD-163), on a wide and a narrow screen and in dark colors.
// The console must hold no error and no policy violation, and no request may
// leave the site's origin. The visual check runs it; alone:
//
//   node tools/visual-pages.mjs [--shots <dir>]
//   node tools/visual-pages.mjs --links-in <chromium|firefox|webkit>
//
// --shots also writes playground-en.png, playground-ja.png (1280×800), and
// playground-narrow.png (375×800), at device scale factor 2.
//
// --links-in checks the links alone, in a named engine: a fixed link of version 1
// should open in every browser, also one that another program packed
// (DD-160). The whole check does the same in Chromium.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assemble } from "./pages.mjs";
import { ENGINES, launchBrowser, unservedRequests } from "./browser.mjs";
import { GUIDE } from "../examples/browser-guide.js";
import { differenceOf, findingsOf } from "../examples/browser-check.js";
import { PAIR } from "../examples/browser-pair.js";
import { HEAVY_LINK, LINK_PROBLEMS, SHARED_OPTIONS, makeSharePart } from "../examples/browser-share.js";
import { FIXED } from "../test/playground-links.js";

/** The path that GitHub Pages serves a project's site under */
const BASE = "/suiren/";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

/**
 * Whether a message of the console or a recorded violation is about the icon
 * that a browser asks for by itself when a page names none (/favicon.ico at
 * the root of the site). The page's policy refuses it like every image from
 * the site, and Firefox reports its own refused request: that is the policy
 * at work, not a fault of the page.
 *
 * @param {string} text
 * @returns {boolean}
 */
const ownIcon = (text) => /img-src/.test(text) && /:\/\/[^/\s"]+\/favicon\.ico(?![\w./-])/.test(text);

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
    if (path === "/favicon.ico") {
      // A browser may ask for it by itself: no fault of the page, and no error in the console
      response.writeHead(204).end();
      return;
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
 * Opens the site in a new page that records what goes wrong, and from its
 * first moment every text that the page puts into the editor
 * (`window.given`) and the words of everything it draws (`window.drawn`).
 *
 * @returns {Promise<{ page: import("playwright-core").Page, problems: string[], requests: string[], violations: () => Promise<string[]> }>}
 * @param {string} [shown] - What the opened page shows: a drawing, unless the check expects something else
 */
async function open(browser, url, options, shown = "#diagram svg.suiren-diagram-body") {
  const page = await browser.newPage(options);
  const problems = [];
  const requests = [];
  page.context().on("console", (m) => (m.type() === "error" || /Content Security Policy|Refused/.test(m.text())) && !ownIcon(m.text()) && problems.push(`console: ${m.text()}`));
  page.context().on("weberror", (e) => problems.push(`page error: ${e.error().message}`));
  page.context().on("request", (r) => requests.push(r.url()));
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener("securitypolicyviolation", (e) => window.violations.push(`${e.effectiveDirective} ${e.blockedURI}`));
    window.given = [];
    window.drawn = [];
    const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
    Object.defineProperty(HTMLTextAreaElement.prototype, "value", {
      ...value,
      set(text) {
        if (this.id === "source") window.given.push(text);
        value.set.call(this, text);
      },
    });
    new MutationObserver((records) => {
      for (const { target, addedNodes } of records) if (target.id === "diagram") for (const node of addedNodes) window.drawn.push(node.textContent);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(url);
  await page.waitForSelector(shown);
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

/** The address as the page itself has it: the browser tells it to the tool a moment later */
const address = (page) => page.evaluate(() => location.href);

/** Waits until the drawing differs from `before` */
const changed = (page, before) => page.waitForFunction((old) => document.querySelector("#diagram svg.suiren-diagram-body")?.outerHTML !== old, before.markup);

/** Waits until the page says these words about the link in its address */
const linkSays = (page, words) => page.waitForFunction((w) => document.getElementById("linkSaid").textContent === w, words);

/** Whether the page, opened at a link, never held or drew anything but the diagram of the link */
const onlyShowed = (page, text, word) =>
  page.evaluate(([t, w]) => window.given.length === 1 && window.given[0] === t && window.drawn.length > 0 && window.drawn.every((d) => d.includes(w)), [text, word]);

/**
 * Assembles the site, serves it, runs a check of it, and looks at what the
 * opened pages recorded: no error in the console, no policy violation, no
 * request that leaves the site.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {(site: { origin: string, url: string, opened: Awaited<ReturnType<typeof open>>[], expect: (ok: unknown, message: string) => unknown }) => Promise<void>} run -
 *   Puts every page it opens into `opened`
 * @returns {Promise<string[]>} Failures
 */
async function withSite(browser, run) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`playground: ${message}`);
  const site = mkdtempSync(join(tmpdir(), "suiren-pages-"));
  const unservedBefore = unservedRequests(browser).length;
  let server;
  const opened = [];
  try {
    assemble(site);
    server = await serve(site);
    await run({ origin: server.origin, url: `${server.origin}${BASE}`, opened, expect });

    for (const { problems, requests, violations } of opened) {
      expect(problems.length === 0, `the console should hold no error: ${problems.join("; ")}`);
      const outside = requests.filter((r) => !r.startsWith(`${server.origin}/`) && !r.startsWith(`blob:${server.origin}/`));
      expect(outside.length === 0, `no request may leave the site: ${outside.join(", ")}`);
      const broken = (await violations()).filter((v) => !ownIcon(v));
      expect(broken.length === 0, `no policy violation: ${broken.join("; ")}`);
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

/**
 * Assembles the site, serves it, and checks it.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {{ shots?: string }} [options] - A folder for the three pictures
 * @returns {Promise<string[]>} Failures
 */
export function pagesCheck(browser, { shots } = {}) {
  return withSite(browser, async (site) => {
    const { origin, url, opened, expect } = site;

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
    const refused = await page.evaluate((to) => fetch(to).then(() => false, () => true), `${url}index.html`);
    const after = await wide.violations();
    expect(refused && after.length === before + 1 && after.at(-1).startsWith("connect-src"), `the policy should refuse a connection: ${after.join("; ")}`);
    wide.problems.splice(0, wide.problems.length, ...wide.problems.filter((p) => !/connect-src|Failed to fetch|Fetch API cannot load/.test(p)));
    expect(before === 0, `no control may break the policy: ${after.slice(0, before).join("; ")}`);
    wide.violations = async () => []; // the one that was meant is counted

    // Copy for AI (DD-158): the guide alone, with the diagram, with its error
    const chat = await open(browser, url, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(chat);
    await chat.page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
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

    // The check as you type (DD-159): what the command prints, and a press goes to the line
    const checking = await open(browser, url, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(checking);
    const tool = checking.page;
    const count = (words) => tool.waitForFunction((w) => document.getElementById("checkCount").textContent === w, words);
    const rows = () => tool.evaluate(() => [...document.querySelectorAll("#findings li")].map((li) => li.textContent));
    const cursor = () => tool.evaluate(() => {
      const e = document.getElementById("source");
      const { selectionStart: start, selectionEnd: end, value } = e;
      const lineHeight = e.scrollHeight / value.split("\n").length;
      const line = value.slice(0, start).split("\n").length;
      return { line, column: start - value.lastIndexOf("\n", start - 1), selected: value.slice(start, end), focused: document.activeElement === e, inView: line * lineHeight > e.scrollTop && line * lineHeight < e.scrollTop + e.clientHeight };
    });
    await count("Check: nothing found");
    expect((await tool.isHidden("#findings")) && (await rows()).length === 0, "a text without findings should list none");
    const faulty = `A = One\nB = Two\nC = Three\n${"# a comment\n".repeat(60)}A: (Begin) --> B: <OK?>\nB: <OK?> --yes--> A: Go on\nB: <OK?> --> A: ((End))`;
    await tool.fill("#source", faulty);
    await count("Check: 1 warning, 2 notes");
    const expected = findingsOf(faulty);
    expect(JSON.stringify(await rows()) === JSON.stringify(expected.map((f) => f.text)), `the findings should be listed as the command prints them: ${(await rows()).join("; ")}`);
    await tool.waitForFunction(() => document.getElementById("checkSaid").textContent === "Check: 1 warning, 2 notes");
    await tool.click("#findings li:nth-child(2) button");
    let place = await cursor();
    expect(place.line === expected[1].line && place.column === expected[1].column && place.selected === "A: Go on" && place.focused && place.inView, `a press on a finding should select its place in the editor: ${JSON.stringify(place)}`);
    await tool.focus("#findings li:nth-child(1) button");
    await tool.keyboard.press("Enter");
    place = await cursor();
    expect(place.line === 3 && place.selected === "C = Three" && place.focused && place.inView, `Enter on a finding should select its line: ${JSON.stringify(place)}`);
    await tool.keyboard.press("Control+End");
    await tool.keyboard.type("\nX: Unknown lane");
    await tool.waitForSelector("#error:not([hidden])");
    expect(await tool.isHidden("#check"), "while the text cannot be drawn, the check should say nothing");

    // Two versions compared (DD-159), the switch turned by the keyboard
    const kept = await tool.inputValue("#source");
    await tool.focus("#viewDraw");
    await tool.keyboard.press("ArrowRight");
    expect((await tool.isVisible("#before")) && (await tool.isHidden("#source")) && (await tool.isHidden("#copyForAi")) && (await tool.isHidden("#error")), "Compare should show two boxes, and nothing of drawing alone");
    expect((await tool.inputValue("#after")) === kept && (await tool.inputValue("#before")) === "", "After should hold the editor's text, and Before nothing");
    expect((await tool.isVisible("#empty")) && (await tool.isHidden("#diagram")) && (await tool.isHidden("#beforeError")) && (await tool.isDisabled("#downloadSvg")), "an empty box is no error, and there is nothing to save");
    await tool.click("#loadPair");
    const words = differenceOf(PAIR.before, PAIR.after).words.split("\n");
    const difference = () => tool.evaluate(() => ({
      text: document.querySelector("#diagram svg")?.textContent ?? "",
      markup: document.querySelector("#diagram svg")?.outerHTML ?? "",
      words: [...document.querySelectorAll("#changes li")].map((li) => li.textContent),
    }));
    const compared = await difference();
    expect(JSON.stringify(compared.words) === JSON.stringify(words) && (await tool.isVisible("#changesPart")), `"What changed" should hold the words of the command: ${compared.words.join("; ")}`);
    expect(["Second approval?", "Check the budget", "Added", "Removed", "Changed"].every((t) => compared.text.includes(t)), `the drawing should hold both versions and a legend: ${compared.text.slice(-200)}`);
    const diffDownload = tool.waitForEvent("download");
    await tool.click("#downloadSvg");
    const diffSvg = readFileSync(await (await diffDownload).path(), "utf8");
    expect((await diffDownload).suggestedFilename() === "swimlane-diff.svg" && diffSvg.includes("Check the budget"), "Download SVG should save the difference that is shown");
    // The first thing a newcomer sees of it: the whole difference, below the two versions side by side
    const places = await tool.evaluate(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const svg = document.querySelector("#diagram svg").getBoundingClientRect();
      const { scrollWidth, clientWidth } = document.getElementById("diagram");
      return { left: svg.left, right: svg.right, window: document.documentElement.clientWidth, scrolls: scrollWidth > clientWidth, level: box("before").top === box("after").top, apart: box("before").right <= box("after").left, below: box("after").bottom <= svg.top };
    });
    expect(places.left >= 0 && places.right <= places.window && !places.scrolls, `the sample's difference should be seen whole at 1280 px: ${JSON.stringify(places)}`);
    expect(places.level && places.apart && places.below, `Before and After should stand side by side above the difference: ${JSON.stringify(places)}`);
    await tool.check("#horizontal");
    expect((await difference()).markup !== compared.markup, "the options of a drawing should apply to the difference");
    await tool.uncheck("#horizontal");

    // A chosen file, and a version that cannot be read
    await tool.setInputFiles("#beforeFile", { name: "older.swim", mimeType: "text/plain", buffer: Buffer.from(PAIR.after) });
    await tool.waitForFunction(() => document.querySelector("#changes li")?.textContent === "No changes.");
    expect((await tool.inputValue("#before")) === PAIR.after, "a chosen file should be read into its box");
    const chooser = tool.waitForEvent("filechooser");
    await tool.click("#chooseAfter");
    await (await chooser).setFiles({ name: "newer.txt", mimeType: "text/plain", buffer: Buffer.from(PAIR.before) });
    await tool.waitForFunction((t) => document.getElementById("after").value === t, PAIR.before);
    const last = await difference();
    await tool.fill("#before", "A = One\nX: Step");
    await tool.waitForSelector("#beforeError:not([hidden])");
    const told = await tool.textContent("#beforeError");
    expect(told.includes("Undefined lane alias 'X'") && told.includes("(line 2, column 1)") && (await tool.isHidden("#afterError")) && (await tool.getAttribute("#before", "aria-invalid")) === "true" && (await tool.getAttribute("#after", "aria-invalid")) === null, `a version that cannot be read should be named by its box: ${told}`);
    expect((await difference()).markup === last.markup, "the last good difference should stay while a version has an error");

    // Back and forth: each view keeps its texts
    await tool.click("#viewDraw");
    expect((await tool.inputValue("#source")) === kept && (await tool.isVisible("#error")) && (await tool.isHidden("#changesPart")) && (await drawing(tool)).text.includes("Go on"), "Draw should show the editor's text, its error, and its last drawing again");
    await tool.click("#viewCompare");
    expect((await tool.inputValue("#before")) === "A = One\nX: Step" && (await tool.inputValue("#after")) === PAIR.before && (await tool.isVisible("#beforeError")), "Compare should keep its two texts");

    // A link that holds the diagram (DD-160): made at a press, copied, and shown
    const sharing = await open(browser, url, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(sharing);
    const sender = sharing.page;
    await sender.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    const flow = "# 申請 🎉\nA = 申請者\nB = 承認者\n\nA:\t(申請) --> B: <承認？>\nB: <承認？> --はい--> A: ((完了))\nB: <承認？> --いいえ--> A: 直す";
    expect((await sender.isHidden("#shareBox")) && (await sender.textContent("#linkSaid")) === "", "before a press nothing of a link should be seen");
    await sender.fill("#source", flow);
    await sender.check("#horizontal");
    await sender.focus("#printPdf");
    await sender.keyboard.press("Tab");
    await sender.keyboard.press("Enter");
    await sender.waitForSelector("#shareBox:not([hidden])");
    const link = await sender.inputValue("#shareLink");
    expect(link.startsWith(`${url}#v1=`) && link === (await sender.evaluate(() => navigator.clipboard.readText())), `the link should stand in its field and on the clipboard: ${link.slice(0, 60)}`);
    expect((await sender.textContent("#shareSaid")) === `Copied: the link, ${link.length} characters.`, `the length should be told: ${await sender.textContent("#shareSaid")}`);
    expect((await sender.textContent("#shareFacts")) === "Anyone who has this link can read the diagram. The diagram is inside the link; this site stores nothing. The link may stop opening after a later change of this page: keep the text you need.", `what a link means should be told: ${await sender.textContent("#shareFacts")}`);
    expect((await address(sender)) === url, `a press should leave the address alone: ${(await address(sender))}`);
    await sender.focus("#source");
    await sender.keyboard.press("Control+End");
    await sender.keyboard.type("\nX: Unknown lane");
    expect((await sender.isHidden("#shareBox")) && (await sender.textContent("#shareSaid")) === "", "a link of the text before a change should not stay");
    await sender.click("#share"); // before the drawing has followed the typing
    await sender.waitForSelector("#shareBox:not([hidden])");
    expect((await sender.textContent("#shareFacts")).endsWith("The text cannot be drawn as it is; the link holds it all the same."), "a text with an error should be shared, and told");
    const broken = await sender.inputValue("#shareLink");
    let seed = 1;
    await sender.fill("#source", `A = One\n# ${Array.from({ length: 2500 }, () => ((seed = (seed * 48271) % 2147483647) % 36).toString(36)).join("")}`);
    await sender.click("#share");
    await sender.waitForSelector("#shareBox:not([hidden])");
    expect((await sender.textContent("#shareFacts")).endsWith("Long links may be cut off by some mail and chat programs."), "a long link should be told");
    await sender.click("#closeShareBox");
    expect((await sender.isHidden("#shareBox")) && (await sender.evaluate(() => document.activeElement.id)) === "share", "Close should hide the link and go back to the button");
    // A browser that refuses the copy a moment after the press, and allows it at the press on "Copy"
    await sender.evaluate(() => {
      const real = navigator.clipboard;
      window.refusing = true;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: (text) => window.refusing ? Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) : real.writeText(text),
        readText: () => real.readText(),
      } });
      return real.writeText("something older");
    });
    await sender.click("#share");
    await sender.waitForSelector("#shareBox:not([hidden])");
    const linkField = () => sender.evaluate(() => {
      const field = document.getElementById("shareLink");
      return { value: field.value, all: field.selectionEnd - field.selectionStart === field.value.length, focused: document.activeElement === field, readOnly: field.readOnly, said: document.getElementById("shareSaid").textContent };
    });
    let shownLink = await linkField();
    const size = `${shownLink.value.length.toLocaleString("en")} characters`;
    expect(shownLink.all && shownLink.focused && shownLink.readOnly && shownLink.said === `The link, ${size}, is ready: press "Copy", or copy the selected link by hand.`, `where the first copy is refused, the link should stand selected: ${JSON.stringify(shownLink)}`);
    await sender.evaluate(() => { window.refusing = false; });
    await sender.keyboard.press("Tab");
    await sender.keyboard.press("Enter");
    await sender.waitForFunction(() => document.getElementById("shareSaid").textContent !== "" && !document.getElementById("shareSaid").textContent.includes("ready"));
    expect((await sender.textContent("#shareSaid")) === `Copied: the link, ${size}.` && (await sender.evaluate(() => navigator.clipboard.readText())) === shownLink.value, `"Copy" should copy the link that is shown: ${await sender.textContent("#shareSaid")}`);
    await sender.evaluate(() => { window.refusing = true; });
    await sender.click("#copyLink");
    await sender.waitForFunction(() => document.getElementById("shareSaid").textContent.startsWith("Not copied"));
    shownLink = await linkField();
    expect(shownLink.all && shownLink.focused && shownLink.said === "Not copied: the browser did not allow it. Copy the selected link by hand.", `where every copy is refused, the link should stand selected: ${JSON.stringify(shownLink)}`);
    await sender.click("#viewCompare");
    expect((await sender.isHidden("#share")) && (await sender.isHidden("#shareBox")), "Compare should have no link");

    // Opened in a new page: the same text, the option, and a word about where it is from
    const receiving = await open(browser, link, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(receiving);
    const reader = receiving.page;
    const says = (words, page = reader) => linkSays(page, words);
    await says("Opened from a link.");
    expect(await onlyShowed(reader, flow, "申請者"), `a page opened at a link should hold and draw no other diagram, not even for a moment: ${JSON.stringify(await reader.evaluate(() => [window.given, window.drawn])).slice(0, 300)}`);
    expect((await reader.inputValue("#source")) === flow, `the text should come back to the byte: ${await reader.inputValue("#source")}`);
    expect((await reader.isChecked("#horizontal")) && !(await reader.isChecked("#uniform")) && !(await reader.isChecked("#side")) && !(await reader.isChecked("#laneOrder")), "the options of the link should be set");
    expect((await drawing(reader)).text.includes("申請者") && (await reader.isHidden("#error")), "the diagram of the link should be drawn");
    expect((await address(reader)) === link, "the address should keep the link while the text is the link's");
    await reader.selectOption("#theme", "dark");
    expect((await address(reader)) === link, "the theme is the reader's own and leaves the link");
    await reader.selectOption("#theme", "auto");
    const steps = await reader.evaluate(() => history.length);
    await reader.focus("#source");
    await reader.keyboard.press("Control+End");
    await reader.keyboard.type("す");
    expect((await address(reader)) === url && (await reader.evaluate(() => history.length)) === steps && (await reader.textContent("#linkSaid")) === "", `one typed character should take the link out of the address: ${(await address(reader))}`);

    // A link put into the address of a page with changed text: asked, and both answers
    const mine = await reader.inputValue("#source");
    const other = "A = One\nA: (Begin) --> A: ((Finish))";
    const { part: otherPart } = await makeSharePart(other, { uniform: true });
    const goToPart = (part) => reader.evaluate((p) => { location.hash = p; }, part);
    const question = "Replace your text with the diagram of the link?";
    await goToPart(otherPart);
    await says(question);
    expect((await reader.inputValue("#source")) === mine && (await reader.isVisible("#replaceText")) && (await reader.isChecked("#horizontal")), "a changed text should not be overwritten without a word");
    await reader.focus("#replaceText");
    await reader.keyboard.press("Tab");
    await reader.keyboard.press("Enter");
    expect((await reader.inputValue("#source")) === mine && (await address(reader)) === url && (await reader.isHidden("#linkAnswers")) && (await reader.textContent("#linkSaid")) === "" && (await reader.evaluate(() => document.activeElement.id)) === "source", "Keep mine should leave the text and take the link out of the address");
    await reader.click("#viewCompare");
    await goToPart(otherPart);
    await says(question);
    await reader.click("#replaceText");
    await says("Opened from a link.");
    expect((await reader.inputValue("#source")) === other && (await reader.isVisible("#source")) && (await reader.isChecked("#uniform")) && !(await reader.isChecked("#horizontal")) && (await address(reader)) === url + otherPart && (await drawing(reader)).text.includes("Finish"), "Replace should show the diagram of the link, in Draw");
    await reader.check("#side");
    expect((await address(reader)) === url, "an option that changes the drawing should take the link out of the address");

    // A link that cannot be read: the reason, and the editor as it was
    await goToPart(otherPart.slice(0, -9));
    await says(LINK_PROBLEMS.damaged);
    expect((await reader.inputValue("#source")) === other && (await reader.isHidden("#linkAnswers")), "a damaged link should leave the editor");
    await goToPart("#v2=abc");
    await says(LINK_PROBLEMS.newer);
    await goToPart("#elsewhere");
    await says("");
    const damaged = await open(browser, link.slice(0, -20), { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(damaged);
    await says(LINK_PROBLEMS.damaged, damaged.page);
    expect((await drawing(damaged.page)).text.includes("Place order") && (await damaged.page.inputValue("#sample")) === "order", "a page opened at a damaged link should show its sample");

    // A link of a text with an error: no other drawing may pass for its own
    const faultyLink = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await faultyLink.goto(broken);
    await says("Opened from a link.", faultyLink);
    expect((await faultyLink.isVisible("#error")) && (await faultyLink.isHidden("#diagram")) && (await faultyLink.isDisabled("#downloadSvg")), "a link of a text with an error should show the error and no other diagram");
    await faultyLink.close();

    // A hostile link: its markup is words, its script never runs
    const attack = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>';
    const { part: hostilePart } = await makeSharePart(`title ${attack}\nA = ${attack}\nA: Go </textarea>${attack} on --> A: "><svg onload=window.hit=1>`);
    const hostile = await open(browser, url + hostilePart, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    opened.push(hostile);
    await says("Opened from a link.", hostile.page);
    await hostile.page.waitForTimeout(100); // what would run, would have by now
    const harm = await hostile.page.evaluate(() => ({
      hit: window.hit,
      text: document.getElementById("diagram").textContent.replace(/\s/g, ""),
      elements: document.querySelectorAll("#diagram img, #diagram script, #diagram [onload], #diagram [onerror], img").length,
      error: document.getElementById("error").textContent,
    }));
    expect(harm.hit === undefined && harm.elements === 0 && harm.error === "" && harm.text.includes(attack.replace(/\s/g, "")), `markup in a link should be drawn as words: ${JSON.stringify(harm).slice(0, 400)}`);
    const { part: scriptLink } = await makeSharePart("A = One\nA: Step\nlink A: Step = javascript:window.hit=1");
    await hostile.page.evaluate((p) => { location.hash = p; }, scriptLink);
    await hostile.page.waitForSelector("#error:not([hidden])");
    expect((await hostile.page.textContent("#error")).startsWith("Unsupported link target") && (await hostile.page.locator("#diagram a").count()) === 0, "a step that links to a script should be refused");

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
    await narrow.page.click("#share");
    await narrow.page.waitForSelector("#shareBox:not([hidden])");
    const field = await narrow.page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, right: document.getElementById("closeShareBox").getBoundingClientRect().right, link: document.getElementById("shareLink").offsetWidth, level: new Set(["shareLink", "copyLink", "closeShareBox"].map((id) => { const box = document.getElementById(id).getBoundingClientRect(); return Math.round((box.top + box.bottom) / 2); })).size === 1 }));
    expect(field.scroll <= field.width && field.right <= field.width && field.link >= 100 && field.level, `the link should fit at 375 px: ${JSON.stringify(field)}`);
    await narrow.page.click("#viewCompare");
    await narrow.page.click("#loadPair");
    const small = await narrow.page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, svg: document.querySelector("#diagram svg") !== null }));
    expect(small.svg && small.scroll <= small.width, `the comparison should not scroll sideways at 375 px: ${small.scroll} > ${small.width}`);

    await linksWork(browser, site);
  });
}

/**
 * The links in one engine, with no permission for the clipboard (only
 * Chromium can be given one): the fixed links open, a link goes from page to
 * page, and one that cannot be read says so.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {Parameters<Parameters<typeof withSite>[1]>[0]} site
 * @param {(words: string) => void} [tell] - Takes what this engine does with a copy
 */
async function linksWork(browser, { url, opened, expect }, tell = () => {}) {
  const view = { viewport: { width: 1280, height: 800 } };
  const checked = (page) => page.evaluate((ids) => ids.filter((id) => document.getElementById(id).checked).join(), SHARED_OPTIONS);

  // The fixed links, which Node.js packed: another program than the engine's
  for (const { name, part, text, options } of FIXED) {
    const fixed = await open(browser, url + part, view);
    opened.push(fixed);
    await linkSays(fixed.page, "Opened from a link.");
    expect((await fixed.page.inputValue("#source")) === text, `the fixed link of ${name} should give its text: ${await fixed.page.inputValue("#source")}`);
    expect((await checked(fixed.page)) === SHARED_OPTIONS.filter((id) => options[id]).join(), `the fixed link of ${name} should set its options: ${await checked(fixed.page)}`);
    expect((await fixed.page.isHidden("#error")) && (await onlyShowed(fixed.page, text, /** @type {RegExpExecArray} */ (/= (.+)/.exec(text))[1])), `the fixed link of ${name} should be drawn, and nothing before it`);
  }

  // Packed here, and opened in a new page
  const sender = await open(browser, url, view);
  opened.push(sender);
  const text = "# 申請 🎉\nA = 申請者\nB = 承認者\n\nA:\t(申請) --> B: <承認？>\nB: <承認？> --はい--> A: ((完了))\nB: <承認？> --いいえ--> A: 直す";
  await sender.page.fill("#source", text);
  await sender.page.check("#uniform");
  await sender.page.click("#share");
  await sender.page.waitForSelector("#shareBox:not([hidden])");
  const said = () => sender.page.textContent("#shareSaid");
  const first = await said();
  if (first.startsWith("Copied: the link, ")) tell("the first copy, a moment after the press, was allowed");
  else {
    expect(first.includes('is ready: press "Copy"'), `after a refused copy the page should say what to do: ${first}`);
    await sender.page.click("#copyLink");
    await sender.page.waitForFunction(() => document.getElementById("shareSaid").textContent !== "");
    const second = await said();
    const allowed = second.startsWith("Copied: the link, ");
    expect(allowed || second.startsWith("Not copied: "), `a press on "Copy" should say what came of it: ${second}`);
    tell(`the first copy, a moment after the press, was refused; ${allowed ? 'a press on "Copy" copied the link' : "this engine has no clipboard in this setting"}`);
  }
  const link = await sender.page.inputValue("#shareLink");
  const receiver = await open(browser, link, view);
  opened.push(receiver);
  const { page } = receiver;
  await linkSays(page, "Opened from a link.");
  expect((await page.inputValue("#source")) === text, `the text should come back to the byte: ${await page.inputValue("#source")}`);
  expect((await checked(page)) === "uniform" && (await onlyShowed(page, text, "申請者")), "the diagram of the link should be drawn with its option, and nothing before it");
  expect((await address(page)) === link, `the address should keep the link: ${await address(page)}`);
  await page.focus("#source");
  await page.keyboard.type("x");
  expect((await address(page)) === url && (await page.textContent("#linkSaid")) === "", `one typed character should take the link out of the address: ${await address(page)}`);

  // A heavy link (DD-163): a short text that would keep the tab busy for most of a minute is not drawn.
  // The page says so soon and keeps the text and the link; a lighter one of the kind is drawn at a press
  const fan = (arrows) => [...Array.from({ length: 8 }, (_, i) => `L${i} = L`), ...Array.from({ length: arrows }, (_, i) => `L${i % 8}: ${(i * 31) % 400} --> L${(i * 5) % 8}: ${(i * 17) % 400}`)].join("\n");
  const refused = (heavyPage) => heavyPage.evaluate(() => [document.getElementById("linkSaid").textContent, document.getElementById("heavyAnswers").hidden, document.getElementById("diagram").hidden, document.getElementById("error").hidden].join());
  const { part: heavyPart } = await makeSharePart(fan(2200));
  const began = Date.now();
  const heavy = await open(browser, url + heavyPart, view, "#heavyAnswers:not([hidden])");
  const answered = Date.now() - began;
  opened.push(heavy);
  expect(answered < 2000, `a link that is heavy to draw should be answered within two seconds: ${answered} ms`);
  expect((await refused(heavy.page)) === `${HEAVY_LINK},false,true,true`, `a link that is heavy to draw should say that it was not drawn, and offer to: ${await refused(heavy.page)}`);
  expect((await heavy.page.inputValue("#source")) === fan(2200) && (await address(heavy.page)) === url + heavyPart, "a link that is heavy to draw should leave its text in the editor and stay in the address");
  const { part: lighterPart } = await makeSharePart(fan(100));
  await heavy.page.evaluate((p) => { location.hash = p; }, lighterPart);
  await heavy.page.waitForFunction((t) => document.getElementById("source").value === t && !document.getElementById("heavyAnswers").hidden, fan(100));
  await heavy.page.click("#drawAnyway");
  await heavy.page.waitForSelector("#diagram svg.suiren-diagram-body");
  expect((await refused(heavy.page)) === "Opened from a link.,true,false,true" && (await address(heavy.page)) === url + lighterPart, `"Draw it anyway" should draw the diagram of the link: ${await refused(heavy.page)}`);
  await heavy.page.check("#horizontal");
  await heavy.page.waitForFunction(() => document.querySelector("#diagram svg.suiren-diagram-body")?.getAttribute("data-orientation") === "horizontal" || document.getElementById("linkSaid").textContent !== "Opened from a link.");
  expect((await refused(heavy.page)) === ",true,false,true", `after the reader's answer the text should be drawn like one that was typed: ${await refused(heavy.page)}`);

  // Links that cannot be read
  const mine = await page.inputValue("#source");
  const goToPart = (part) => page.evaluate((p) => { location.hash = p; }, part);
  await goToPart(FIXED[0].part.slice(0, -9));
  await linkSays(page, LINK_PROBLEMS.damaged);
  await goToPart("#v2=abc");
  await linkSays(page, LINK_PROBLEMS.newer);
  expect((await page.inputValue("#source")) === mine, "a link that cannot be read should leave the editor");
}

/**
 * Checks the links alone, in the engine of the browser.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {(words: string) => void} tell - Takes what this engine does with a copy
 * @returns {Promise<string[]>} Failures
 */
export function linksCheck(browser, tell) {
  return withSite(browser, (site) => linksWork(browser, site, tell));
}

/** The command line; throws an error whose message is a plain sentence */
async function main() {
  const { values } = parseArgs({ options: { shots: { type: "string" }, "links-in": { type: "string" } } });
  const engine = values["links-in"];
  if (engine !== undefined && !Object.hasOwn(ENGINES, engine)) throw new Error(`--links-in takes one of ${Object.keys(ENGINES).join(", ")}, not "${engine}".`);
  const browser = await launchBrowser(engine);
  let failures;
  try {
    failures = engine === undefined
      ? await pagesCheck(browser, { shots: values.shots && resolve(values.shots) })
      : await linksCheck(browser, (words) => console.log(`${ENGINES[engine]} ${browser.version()}: ${words}.`));
  } finally {
    await browser.close();
  }
  if (failures.length > 0) throw new Error(failures.join("\n"));
  console.log(engine === undefined
    ? "The playground works in Chromium: samples, an error, every control, the check, a comparison, links, narrow and dark, under its policy."
    : `The links of the playground work in ${ENGINES[engine]}: the fixed ones, one made there, and those that cannot be read, under its policy.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
