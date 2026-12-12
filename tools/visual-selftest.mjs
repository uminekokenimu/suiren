// Self-test for the visual check: breaks a known-good diagram in specific
// ways and verifies that the matching check reports each one. Without this,
// a check that silently stopped working would look like a clean result.

import { render } from "../dist/index.js";
import { openSvg, unservedRequests } from "./browser.mjs";
import { measure, xmlError } from "./visual-measure.mjs";

const SOURCE = `swimlane
title A request through two departments
A = Customer
B = Sales Department
group B = Our company
phase Request
A: (Start) --> B: <Approve?>
phase Fulfilment of the order
B: <Approve?> --yes--> B: [[ Fulfil ]] --> A: ((Done))
B: <Approve?> --no--> A: Revise --> A: [(Orders)]
A: Revise --> B: [/Note/] --> A: ((Done))
A: Revise --> B: Prepare the replacement order for the supplier
note B: [[ Fulfil ]] = Within three days
note A: ((Done)) = Archived
mark B: [[ Fulfil ]]
`;

/**
 * Each case changes the drawn diagram in the page and names the problem
 * the check must report. The functions run in the browser.
 */
const CASES = [
  {
    expect: "node-label-overflow",
    mutate: () => {
      const t = [...document.querySelectorAll(".suiren-node-label")].find((e) => e.textContent === "Revise");
      t.textContent = "This label is far too long to fit";
    },
  },
  {
    expect: "node-label-overflow",
    mutate: () => {
      const t = [...document.querySelectorAll(".suiren-node-label")].find((e) => e.textContent === "Approve?");
      t.textContent = "Approve this long request?";
    },
  },
  {
    expect: "node-label-overflow",
    mutate: () => {
      const t = [...document.querySelectorAll(".suiren-node-label")].find((e) => e.textContent === "Start");
      t.textContent = "Started at the very beginning";
    },
  },
  {
    expect: "node-label-overflow",
    mutate: () => {
      // A wrapped label (one tspan per line) whose second line grows too long
      const spans = document.querySelectorAll(".suiren-node-label tspan");
      spans[spans.length - 1].textContent = "for the supplier and everyone else involved";
    },
  },
  {
    // A note (DD-078) whose line grows too long for its step
    expect: "node-note-overflow",
    mutate: () => {
      document.querySelector(".suiren-node-note tspan").textContent = "Within three business days of the request";
    },
  },
  {
    // and one that has slid down out of its step
    expect: "node-note-overflow",
    mutate: () => {
      const line = document.querySelector(".suiren-node-note tspan");
      line.setAttribute("y", Number(line.getAttribute("y")) + 30);
    },
  },
  {
    // The note of an end, against the round ends of its pill
    expect: "node-note-overflow",
    mutate: () => {
      [...document.querySelectorAll(".suiren-node-note tspan")].find((t) => t.textContent === "Archived").textContent = "Archived in the records room";
    },
  },
  {
    // The hairline between name and note, wider than its step
    expect: "node-note-overflow",
    mutate: () => {
      const rule = document.querySelector(".suiren-note-rule");
      rule.setAttribute("x1", Number(rule.getAttribute("x1")) - 60);
    },
  },
  {
    // The bold number of a step (DD-079) makes its first line too long
    expect: "node-label-overflow",
    mutate: () => {
      const t = [...document.querySelectorAll(".suiren-node-label")].find((e) => e.textContent === "Revise");
      t.innerHTML = '<tspan font-weight="bold">12.</tspan> Revise the order';
    },
  },
  {
    expect: "lane-title-overflow",
    mutate: () => {
      document.querySelector(".suiren-lane-title").textContent = "A lane title that is much wider than its lane";
    },
  },
  {
    // A phase title wider than the band of the titles (DD-075)
    expect: "phase-title-overflow",
    mutate: () => {
      document.querySelector(".suiren-phase-title").textContent = "A phase title that is much wider than its place";
    },
  },
  {
    // and one that has slid out of its own phase, into the next one
    expect: "phase-title-overflow",
    mutate: () => {
      const title = document.querySelector(".suiren-phase-title");
      title.setAttribute("y", Number(title.getAttribute("y")) + 400);
    },
  },
  {
    // The name of a group of lanes wider than the group (DD-076)
    expect: "group-title-overflow",
    mutate: () => {
      document.querySelector(".suiren-group-title").textContent = "A name of a group that is much wider than its lanes together";
    },
  },
  {
    // and one that has slid down onto the names of its lanes
    expect: "group-title-overflow",
    mutate: () => {
      const title = document.querySelector(".suiren-group-title");
      title.setAttribute("y", Number(title.getAttribute("y")) + 30);
    },
  },
  {
    // The title (DD-081) wider than the drawing
    expect: "title-overflow",
    mutate: () => {
      document.querySelector(".suiren-title-text").textContent = "A title that is much, much wider than the whole drawing below it, and wider still";
    },
  },
  {
    // and one that has slid down onto the lane names
    expect: "title-overflow",
    mutate: () => {
      const title = document.querySelector(".suiren-title-text");
      title.setAttribute("y", Number(title.getAttribute("y")) + 20);
    },
  },
  {
    expect: "edge-label-overflow",
    mutate: () => {
      document.querySelector(".suiren-edge-label").textContent = "WWWWWWWW";
    },
  },
  {
    expect: "edge-label-on-node",
    mutate: () => {
      const bg = document.querySelector(".suiren-edge-label-bg");
      const node = document.querySelector(".suiren-node:not(.suiren-decision)").getBBox();
      bg.setAttribute("x", node.x + 4);
      bg.setAttribute("y", node.y + 4);
    },
  },
  {
    // On a decision's diamond; a label in a corner of its bounding box is fine (DD-062)
    expect: "edge-label-on-node",
    mutate: () => {
      const bg = document.querySelector(".suiren-edge-label-bg");
      const diamond = document.querySelector(".suiren-decision").getBBox();
      bg.setAttribute("x", diamond.x + diamond.width / 2 - 4);
      bg.setAttribute("y", diamond.y + diamond.height / 2 - 4);
    },
  },
  {
    expect: "edge-label-overlap",
    mutate: () => {
      const [a, b] = document.querySelectorAll(".suiren-edge-label-bg");
      b.setAttribute("x", a.getAttribute("x"));
      b.setAttribute("y", a.getAttribute("y"));
    },
  },
  {
    expect: "line-under-label",
    mutate: () => {
      // Lay a new vertical line through the middle of the first label
      const bg = document.querySelector(".suiren-edge-label-bg").getBBox();
      const x = bg.x + bg.width / 2;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "suiren-edge");
      path.setAttribute("d", `M ${x} ${bg.y - 20} L ${x} ${bg.y + bg.height + 20}`);
      document.querySelector("svg").appendChild(path);
    },
  },
];

/**
 * Runs the self-test.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures (empty when every check works)
 */
export async function selfTest(browser) {
  const svg = render(SOURCE);
  const failures = [];
  const page = await openSvg(browser, svg);
  const clean = await page.evaluate(measure);
  await page.close();
  if (clean.length > 0) {
    failures.push(`the unchanged diagram should pass, got ${clean.map((p) => p.kind).join(", ")}`);
  }
  // The XML check (DD-059): a clean file passes; "--" in a comment and a
  // control character are refused
  const xmlPage = await openSvg(browser, svg);
  const complaints = [];
  for (const text of [svg, svg.replace("<!-- Lane: Customer -->", "<!-- Lane: Cus -- tomer -->"), svg.replace(">Revise<", ">Re\u000Bvise<")]) {
    complaints.push(await xmlPage.evaluate(xmlError, text));
  }
  await xmlPage.close();
  if (complaints[0] !== null) failures.push(`the unchanged file should be XML, got ${complaints[0]}`);
  if (complaints[1] === null) failures.push('"--" in a comment was not reported as invalid XML');
  if (complaints[2] === null) failures.push("a control character was not reported as invalid XML");
  for (const { expect, mutate } of CASES) {
    const page = await openSvg(browser, svg);
    await page.evaluate(mutate);
    const kinds = (await page.evaluate(measure)).map((p) => p.kind);
    await page.close();
    if (!kinds.includes(expect)) {
      failures.push(`${expect} was not reported (${mutate.toString().replace(/\s+/g, " ").slice(0, 90)}…; got ${kinds.join(", ") || "nothing"})`);
    }
  }
  // The guard of the network: a page that asks for something that no check serves is reported, whatever the scheme
  for (const scheme of ["https", "http"]) {
    const before = unservedRequests(browser).length;
    const asking = await browser.newPage();
    await asking.setContent(`<img src="${scheme}://unserved.test/picture.png" alt="">`);
    const reported = () => unservedRequests(browser).slice(before).some((r) => r.startsWith(`${scheme}://unserved.test/picture.png `));
    // The browser tells of the failed request on its own channel; a few round trips let it arrive
    for (let k = 0; k < 20 && !reported(); k++) await asking.evaluate(() => 0);
    await asking.close();
    if (!reported()) failures.push(`a page that asked for a picture over ${scheme} that nobody serves was not reported`);
  }
  return failures;
}
