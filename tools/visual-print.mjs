// Check of a printed scroll box for the visual check (DD-114): under print
// media the box of renderScrollable shows the whole diagram, the lane names
// once and not over the drawing, scaled down to the width of the page and
// never up, and its rules reach nothing else on the page.

import { readFileSync } from "node:fs";
import { renderScrollable } from "../dist/index.js";

/** The width of the printed page's content in CSS px (A4 with margins of about 1 cm) */
const PAGE_WIDTH = 720;

const read = (path) => readFileSync(new URL(`../examples/${path}`, import.meta.url), "utf8");

/** The diagrams printed: wide and tall ones of both orientations, with and without a title, and a small one */
function cases() {
  const wide = read("business/order-to-cash.swim");
  const horizontal = read("horizontal/release.swim");
  const untitled = (source) => source.replace(/^title .*\n/m, "");
  // A title line stands after the first line when that names the kind of diagram
  const titled = (source, title) => (/^swimlane\b/.test(source) ? source.replace(/\n/, `\ntitle ${title}\n`) : `title ${title}\n${source}`);
  return [
    { name: "order-to-cash", source: untitled(wide) },
    { name: "order-to-cash with a title", source: titled(untitled(wide), "Order to cash, printed") },
    { name: "release (horizontal)", source: untitled(horizontal) },
    { name: "release (horizontal) with a title", source: titled(untitled(horizontal), "Release, printed") },
    { name: "a small diagram", source: "A = One\nB = Two\nA: Ask --> B: Answer", small: true },
  ];
}

/**
 * Prints scroll boxes in Chromium and checks what the page shows.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function printCheck(browser) {
  const failures = [];
  for (const { name, source, small } of cases()) {
    const expect = (ok, message) => ok || failures.push(`print, ${name}: ${message}`);
    const html = renderScrollable(source, { maxHeight: "300px", interactive: true });
    const page = await browser.newPage();
    try {
      await page.setViewportSize({ width: PAGE_WIDTH, height: 600 });
      // The page's own scroll box, which the diagram's rules must not reach
      await page.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin: 0">
<p>Before</p>${html}<p id="after">After</p><div id="own" class="suiren-scroll-like" style="overflow: auto; max-height: 50px"><svg width="2000" height="20"></svg></div><div style="height: 3000px; width: 3000px"></div></body></html>`);
      await page.evaluate(() => document.fonts.ready);
      await page.emulateMedia({ media: "print" });
      const state = await page.evaluate(() => {
        const rect = (e) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        const box = document.querySelector(".suiren-scroll");
        const header = document.querySelector(".suiren-diagram-header");
        const body = document.querySelector(".suiren-diagram-body");
        const own = document.getElementById("own");
        return {
          overflow: getComputedStyle(box).overflow,
          hidden: [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight],
          box: rect(box),
          header: rect(header),
          body: rect(body),
          natural: [Number(body.getAttribute("width")), Number(body.getAttribute("height"))],
          svgs: [...box.querySelectorAll(":scope svg.suiren-diagram")].map(rect),
          after: rect(document.getElementById("after")),
          own: [getComputedStyle(own).overflow, getComputedStyle(own).maxHeight, getComputedStyle(own.firstElementChild).maxWidth],
          horizontal: body.getAttribute("data-orientation") === "horizontal",
        };
      });
      expect(state.overflow === "visible", `the box should not scroll (overflow ${state.overflow})`);
      expect(state.hidden.every((d) => d <= 1), `nothing should be hidden in the box (${state.hidden.join(", ")} px more than it shows)`);
      for (const svg of state.svgs) expect(svg.left >= -0.5 && svg.right <= PAGE_WIDTH + 0.5, `a part runs off the page (${svg.left.toFixed(1)} to ${svg.right.toFixed(1)} of ${PAGE_WIDTH})`);
      const [w, h] = state.natural;
      expect(Math.abs(state.body.height / state.body.width - h / w) < 0.01, `the drawing should keep its proportions (${state.body.width.toFixed(1)} x ${state.body.height.toFixed(1)} for ${w} x ${h})`);
      if (small) expect(Math.abs(state.body.width - w) < 0.5, `a diagram narrower than the page keeps its size (${state.body.width.toFixed(1)} for ${w})`);
      if (state.horizontal) {
        expect(state.header.right <= state.body.left + 0.5, `the lane names should stand beside the drawing, not over it (${state.header.right.toFixed(1)} > ${state.body.left.toFixed(1)})`);
        expect(Math.abs(state.header.height - state.body.height) < 1 && Math.abs(state.header.top - state.body.top) < 0.5, "the lane names should stay level with their rows");
      } else {
        expect(state.header.bottom <= state.body.top + 0.5, `the lane names should stand above the drawing, not over it (${state.header.bottom.toFixed(1)} > ${state.body.top.toFixed(1)})`);
        expect(Math.abs(state.header.width - state.body.width) < 0.5 && Math.abs(state.header.left - state.body.left) < 0.5, "the lane names should stay above their lanes");
      }
      expect(state.after.top >= state.body.bottom - 0.5 && state.box.bottom >= state.body.bottom - 0.5, "the box should hold the whole drawing, and what follows come after it");
      expect(state.own[0] === "auto" && state.own[1] === "50px" && state.own[2] === "none", `the page's own elements should keep their styles (${state.own.join(", ")})`);
      // Scrolled into the drawing, a sticky header would follow the window and stay over it; in print it stays where it is.
      // Only the window scrolls on a printed page (the box does not): down for names above the drawing, sideways for names beside it.
      await page.evaluate(() => {
        const body = document.querySelector(".suiren-diagram-body");
        const r = body.getBoundingClientRect();
        window.scrollTo(body.getAttribute("data-orientation") === "horizontal" ? r.left + window.scrollX + 60 : 0, body.getAttribute("data-orientation") === "horizontal" ? 0 : r.top + window.scrollY + 60);
      });
      const scrolled = await page.evaluate(() => {
        const header = document.querySelector(".suiren-diagram-header").getBoundingClientRect();
        const body = document.querySelector(".suiren-diagram-body").getBoundingClientRect();
        return { header: { top: header.top, bottom: header.bottom, left: header.left, right: header.right }, body: { top: body.top, left: body.left }, scrolled: window.scrollY > 0 || window.scrollX > 0 };
      });
      expect(scrolled.scrolled, "the check should scroll the page");
      if (state.horizontal) expect(scrolled.header.right <= scrolled.body.left + 0.5 && Math.abs(scrolled.header.top - scrolled.body.top) < 0.5, `the lane names should stay beside the drawing when the page is scrolled sideways, not follow the window over it (${scrolled.header.right.toFixed(1)} > ${scrolled.body.left.toFixed(1)})`);
      else expect(scrolled.header.bottom <= scrolled.body.top + 0.5, `the lane names should stay above the drawing when the page is scrolled, not follow the window over it (${scrolled.header.bottom.toFixed(1)} > ${scrolled.body.top.toFixed(1)})`);
      // And Chromium makes a PDF of it
      const pdf = (await page.pdf({ width: `${PAGE_WIDTH + 2}px`, height: "1000px", margin: { top: "0", bottom: "0", left: "0", right: "0" } })).toString("latin1");
      expect(pdf.startsWith("%PDF-"), "printing should make a PDF");
    } finally {
      await page.close();
    }
  }
  return failures;
}
