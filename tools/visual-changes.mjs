// The VS Code extension's page of the changes since the last commit (DD-100),
// as the visual check opens it in Chromium: the page runs under its content
// security policy, the drawing has its colors and its marks, and the words
// above it fit the panel.

import { readFileSync } from "node:fs";
import { prepareExtension } from "../vscode/prepare.mjs";

/**
 * Opens the page of the difference of the gallery's pair in a narrow
 * panel and checks it.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} screenshotPath - Where the page's picture goes
 * @returns {Promise<string[]>} Failures
 */
export async function changesPageCheck(browser, screenshotPath) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  prepareExtension();
  const swim = await import("../vscode/swim.mjs");
  const read = (file) => readFileSync(new URL(`../examples/diff/purchase-approval.${file}.swim`, import.meta.url), "utf8");
  const changes = swim.changesOf(read("old"), read("new"), { theme: "dark", locale: "en", title: "purchase-approval", oldName: "HEAD", newName: "purchase-approval.swim" });
  const html = swim.changesPage({ svg: changes.svg, text: changes.text, background: changes.background, lang: "en" });
  const origin = "https://webview.test";
  // Narrower than the drawing, as a panel beside the editor is
  const page = await browser.newPage({ viewport: { width: 420, height: 700 }, colorScheme: "light" });
  const problems = [];
  page.on("console", (m) => /Content Security Policy|Refused/.test(m.text()) && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.route(`${origin}/**`, (route) => route.fulfill({ body: html, contentType: "text/html" }));
  try {
    await page.goto(`${origin}/index.html`);
    expect(problems.length === 0, `blocked or failed in the page of changes: ${problems.join("; ")}`);
    const state = await page.evaluate(() => {
      const words = document.getElementById("changes");
      const box = document.getElementById("diagram");
      const svg = box.querySelector("svg");
      return {
        lines: words.textContent.split("\n").length,
        wordsWidth: words.scrollWidth,
        pageWidth: document.documentElement.clientWidth,
        pageScroll: document.documentElement.scrollWidth,
        svgWidth: svg?.getBoundingClientRect().width ?? 0,
        boxScroll: box.scrollWidth > box.clientWidth,
        behind: getComputedStyle(box).backgroundColor,
        fill: getComputedStyle(svg.querySelector(".suiren-node:not(.suiren-start):not(.suiren-end):not(.suiren-decision):not(.suiren-removed)")).fill,
        removed: svg.querySelectorAll(".suiren-removed, .suiren-edge-removed").length,
        marks: svg.querySelectorAll(".suiren-change").length,
        named: svg.getAttribute("aria-labelledby") !== null || svg.querySelector("title") !== null,
      };
    });
    expect(state.lines === changes.text.split("\n").length, `the words of the changes should all be there: ${state.lines} lines`);
    expect(state.wordsWidth <= state.pageWidth, `the words of the changes should wrap in the panel: ${state.wordsWidth} > ${state.pageWidth}`);
    expect(state.pageScroll <= state.pageWidth, `the page itself should not scroll sideways: ${state.pageScroll} > ${state.pageWidth}`);
    expect(state.svgWidth > state.pageWidth && state.boxScroll, `the drawing should keep its size and scroll in its box: ${state.svgWidth}`);
    expect(state.fill === "rgb(21, 27, 35)", `the dark colors should apply: ${state.fill}`);
    expect(state.behind === "rgb(13, 17, 23)", `the drawing should stand on its own background, so its title and legend show on any page: ${state.behind}`);
    expect(state.removed === 3 && state.marks === 12, `the removed parts and the marks should be drawn: ${state.removed} removed, ${state.marks} marks`);
    expect(state.named, "the drawing should keep its accessible name");
    await page.screenshot({ path: screenshotPath, fullPage: true });
  } finally {
    await page.close();
  }
  return failures;
}
