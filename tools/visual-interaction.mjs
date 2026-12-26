// Interaction check for the visual check: hovers, focuses (path tracing),
// presses keys, and clicks a diagram rendered with `interactive: true` in a
// real browser, using the browser module from dist/interactive.js (DD-027,
// DD-031), and checks that lane names stay in view while a scrollable
// diagram scrolls (DD-037).

import { readFileSync } from "node:fs";
import { render, renderScrollable } from "../dist/index.js";
import { openSvg } from "./browser.mjs";

const SOURCE = `A = Customer
B = Sales
A: (Order) --> B: <In stock?> --yes--> B: Ship --> A: ((Received))
B: <In stock?> --no--> A: Backorder notice
link B: Ship = ship.svg`;

/**
 * A diagram with everything that is drawn in a color: every shape, a link,
 * a legend, dots where lines join (three arrows into Meet), a patch on a
 * dashed line (Give and Hand cross), and connector tags (the way back from
 * Last to Start is longer than a screen).
 */
const FULL_SOURCE = `swimlane screen
A = One
B = Two
A: Give ..> B: Keep
B: Hand ..> A: Hold
A: Hold --> B: Meet
A: Wait --> B: Meet
A: Stay --> B: Meet
B: Keep ..> A: Wait
A: (Start) --> A: <Which?> --yes--> A: [[ Detail ]] --> A: [(Store)] --> A: [/Paper/] --> A: [@ Timer @]
A: [@ Timer @] --> A: [> Message >] ==> A: [= Fork =] --> A: Left --> A: [= Join =] --> A: Later --> A: Last --> A: ((End))
A: [= Fork =] --> B: Right --> A: [= Join =]
A: <Which?> --no--> A: Last
A: Last <--> A: (Start)
link A: [[ Detail ]] = detail.svg
legend ..> = Messages`;

/**
 * Runs the interaction check.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures (empty when everything works)
 */
export async function interactionCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const svg = render(SOURCE, { interactive: true, idPrefix: "ix" });
  const page = await openSvg(browser, svg);
  try {
    const module = readFileSync(new URL("../dist/interactive.js", import.meta.url), "utf8");
    await page.addScriptTag({
      type: "module",
      content: `${module.replace(/^export /gm, "")}
        window.events = [];
        attachInteractions(document.body, {
          onNodeClick: (n, e) => { e.preventDefault(); window.events.push("node " + n.id + " " + (n.link ?? "-")); },
          onEdgeClick: (e) => window.events.push("edge " + e.from + " > " + e.to + " " + (e.label ?? "-")),
        });
        window.ready = true;`,
    });
    await page.waitForFunction(() => window.ready === true);

    // Edge groups in order: Order>In stock?, In stock?>Ship, Ship>Received, In stock?>Backorder
    const edgeState = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".suiren-edge-group")].map((g) => ({
          opacity: getComputedStyle(g).opacity,
          width: getComputedStyle(g.querySelector(".suiren-edge")).strokeWidth,
        }))
      );
    const settle = () => page.waitForTimeout(250);

    await page.hover('[data-key="n1"]');
    await settle();
    let edges = await edgeState();
    expect(
      JSON.stringify(edges.map((e) => [e.opacity, e.width])) ===
        JSON.stringify([["1", "3px"], ["1", "3px"], ["0.2", "1.5px"], ["1", "3px"]]),
      `hovering "In stock?" should thicken its three arrows and fade the other: ${JSON.stringify(edges)}`
    );

    await page.mouse.move(1, 1);
    await settle();
    edges = await edgeState();
    expect(edges.every((e) => e.opacity === "1" && e.width === "1.5px"), `moving away should reset all arrows: ${JSON.stringify(edges)}`);

    // Focus traces the whole path of "Backorder notice": Order > In stock? > Backorder notice
    await page.focus('[data-key="n4"]');
    await settle();
    edges = await edgeState();
    const nodeOpacity = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".suiren-node-group")].map((g) => getComputedStyle(g).opacity)
      );
    expect(
      JSON.stringify(edges.map((e) => [e.opacity, e.width])) ===
        JSON.stringify([["1", "3px"], ["0.2", "1.5px"], ["0.2", "1.5px"], ["1", "3px"]]),
      `focusing "Backorder notice" should trace Order > In stock? > Backorder notice: ${JSON.stringify(edges)}`
    );
    const faded = await nodeOpacity();
    expect(
      JSON.stringify(faded) === JSON.stringify(["1", "1", "0.35", "0.35", "1"]),
      `steps off the traced path should fade: ${JSON.stringify(faded)}`
    );
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await settle();
    const cleared = await nodeOpacity();
    expect(cleared.every((o) => o === "1"), `Escape should clear the traced path: ${JSON.stringify(cleared)}`);

    await page.click('[data-key="n2"]');
    // Click 4 px beside the middle of the arrow to "Backorder notice": thin
    // arrows have a wider invisible hit area
    const point = await page.evaluate(() => {
      const path = document.querySelectorAll(".suiren-edge-group .suiren-edge")[3];
      const p = path.getPointAtLength(path.getTotalLength() / 2);
      const q = path.getPointAtLength(path.getTotalLength() / 2 + 1);
      const horizontal = Math.abs(q.x - p.x) > Math.abs(q.y - p.y);
      return { x: p.x + (horizontal ? 0 : 4), y: p.y + (horizontal ? 4 : 0) };
    });
    await page.mouse.click(point.x, point.y);
    const events = await page.evaluate(() => window.events);
    expect(
      JSON.stringify(events) ===
        JSON.stringify(["node A:Backorder notice -", "node B:Ship ship.svg", "edge B:In stock? > A:Backorder notice no"]),
      `clicks and Enter should report node and edge events: ${JSON.stringify(events)}`
    );
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * Scrolls a tall, wide diagram in its scroll box and checks that the lane
 * names stay at the top and move sideways with the lanes (DD-037).
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} [screenshotPath] - Where to save a screenshot of the scrolled box
 * @returns {Promise<string[]>} Failures (empty when everything works)
 */
export async function stickyCheck(browser, screenshotPath) {
  const failures = [];
  // Without a title and with one (DD-081), which stands above the lane names and scrolls away
  for (const titled of [false, true]) failures.push(...(await stickyColumnsCheck(browser, titled, titled ? undefined : screenshotPath)));
  return failures;
}

/** {@link stickyCheck} for a diagram with or without a title line */
async function stickyColumnsCheck(browser, titled, screenshotPath) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`${titled ? "with a title: " : ""}${message}`);
  const lanes = ["Customer", "Sales department", "Warehouse", "Accounting", "Shipping partner"];
  // Every step one row below the last, alternating between lanes
  const steps = Array.from({ length: 30 }, (_, i) => `L${(i * 2) % lanes.length}: Step ${i + 1}`);
  const source = [...(titled ? ["title A long way through five departments"] : []), ...lanes.map((name, i) => `L${i} = ${name}`), steps.join(" --> ")].join("\n");
  const page = await openSvg(browser, renderScrollable(source, { maxHeight: "300px" }));
  try {
    await page.setViewportSize({ width: 400, height: 400 });
    const state = () =>
      page.evaluate(() => {
        const box = document.querySelector(".suiren-scroll").getBoundingClientRect();
        const header = document.querySelector(".suiren-diagram-header").getBoundingClientRect();
        const body = document.querySelector(".suiren-diagram-body").getBoundingClientRect();
        const title = document.querySelector(".suiren-diagram-header .suiren-lane-title").getBoundingClientRect();
        const heading = document.querySelector(".suiren-title-text")?.getBoundingClientRect() ?? null;
        const scrollTop = document.querySelector(".suiren-scroll").scrollTop;
        return { box, header, body, heading, inHeader: document.querySelectorAll(".suiren-scroll-header .suiren-title-text").length, titleTop: title.top, scrollTop, scrollable: [
          document.querySelector(".suiren-scroll").scrollHeight > box.height,
          document.querySelector(".suiren-scroll").scrollWidth > box.width,
        ] };
      });
    const before = await state();
    expect(before.scrollable.every(Boolean), "the test diagram should scroll both ways");
    expect(Math.abs(before.header.width - before.body.width) < 0.5, "header and body should be equally wide");
    expect((before.heading !== null) === titled, `the title should be drawn exactly when the source has one`);
    expect(before.inHeader === 0, "the title should not be in the sticky lane names");
    if (titled && before.heading) expect(before.heading.bottom <= before.header.top && before.heading.top >= before.box.top, `the title should stand above the lane names (${before.heading.bottom} vs ${before.header.top})`);
    await page.evaluate(() => document.querySelector(".suiren-scroll").scrollBy(120, 500));
    const after = await state();
    expect(Math.abs(after.header.top - after.box.top) < 0.5, `lane names should stay at the top (${after.header.top} vs ${after.box.top})`);
    expect(after.scrollTop > 400, `the box should have scrolled down (${after.scrollTop})`);
    expect(Math.abs(after.body.top - (before.body.top - after.scrollTop)) < 0.5, "the body should have scrolled up");
    expect(Math.abs(after.header.left - (before.header.left - 120)) < 0.5, "lane names should move sideways with the lanes");
    expect(Math.abs(after.header.left - after.body.left) < 0.5, "lane names should stay above their lanes");
    if (titled && after.heading) expect(after.heading.bottom < after.box.top && Math.abs(after.heading.top - (before.heading.top - after.scrollTop)) < 0.5, "the title should scroll away with the content");
    if (screenshotPath) await page.locator(".suiren-scroll").screenshot({ path: screenshotPath });
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * The same with horizontal lanes (DD-043): the lane names are a column at
 * the left that stays there while scrolling sideways and moves up and down
 * with the rows.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} [screenshotPath] - Where to save a screenshot of the scrolled box
 * @returns {Promise<string[]>} Failures (empty when everything works)
 */
export async function stickyRowsCheck(browser, screenshotPath) {
  const failures = [];
  for (const titled of [false, true]) failures.push(...(await stickyRowsOnce(browser, titled, titled ? undefined : screenshotPath)));
  return failures;
}

/** {@link stickyRowsCheck} for a diagram with or without a title line (DD-081) */
async function stickyRowsOnce(browser, titled, screenshotPath) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(`${titled ? "with a title: " : ""}${message}`);
  const lanes = ["Customer", "Sales department", "Warehouse", "Accounting", "Shipping partner", "Legal", "Quality"];
  const steps = Array.from({ length: 30 }, (_, i) => `L${(i * 2) % lanes.length}: Step ${i + 1}`);
  const source = ["swimlane horizontal", ...(titled ? ["title 七つの部署をめぐる長い流れ"] : []), ...lanes.map((name, i) => `L${i} = ${name}`), steps.join(" --> ")].join("\n");
  const page = await openSvg(browser, renderScrollable(source, { maxHeight: "300px" }));
  try {
    await page.setViewportSize({ width: 600, height: 400 });
    const state = () =>
      page.evaluate(() => {
        const scroller = document.querySelector(".suiren-scroll");
        return {
          box: scroller.getBoundingClientRect(),
          header: document.querySelector(".suiren-diagram-header").getBoundingClientRect(),
          body: document.querySelector(".suiren-diagram-body").getBoundingClientRect(),
          heading: document.querySelector(".suiren-title-text")?.getBoundingClientRect() ?? null,
          inHeader: document.querySelectorAll(".suiren-scroll-header .suiren-title-text").length,
          scrollLeft: scroller.scrollLeft,
          scrollable: [scroller.scrollHeight > scroller.clientHeight, scroller.scrollWidth > scroller.clientWidth],
        };
      });
    const before = await state();
    expect(before.scrollable.every(Boolean), "the horizontal test diagram should scroll both ways");
    expect(Math.abs(before.header.height - before.body.height) < 0.5, "header and body should be equally tall");
    expect((before.heading !== null) === titled, "the title should be drawn exactly when the source has one");
    expect(before.inHeader === 0, "the title should not be in the sticky lane names");
    if (titled && before.heading) expect(before.heading.bottom <= before.header.top && before.heading.bottom <= before.body.top, `the title should stand above everything (${before.heading.bottom} vs ${before.header.top})`);
    await page.evaluate(() => document.querySelector(".suiren-scroll").scrollBy(500, 80));
    const after = await state();
    expect(after.scrollLeft > 400, `the box should have scrolled right (${after.scrollLeft})`);
    expect(Math.abs(after.header.left - after.box.left) < 0.5, `lane names should stay at the left (${after.header.left} vs ${after.box.left})`);
    expect(Math.abs(after.header.top - (before.header.top - 80)) < 0.5, "lane names should move up and down with the rows");
    expect(Math.abs(after.header.top - after.body.top) < 0.5, "lane names should stay beside their rows");
    if (titled && after.heading) {
      expect(Math.abs(after.heading.left - (before.heading.left - after.scrollLeft)) < 0.5 && Math.abs(after.heading.top - (before.heading.top - 80)) < 0.5, "the title should scroll with the content, both ways");
    }
    if (screenshotPath) await page.locator(".suiren-scroll").screenshot({ path: screenshotPath });
  } finally {
    await page.close();
  }
  return failures;
}

/**
 * Checks what screen readers get from an interactive diagram (DD-045):
 * Chromium's accessibility tree names each step, gives its kind and a
 * description of the steps before and after it, and the arrow keys of
 * suiren/interactive move focus along the flow.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures (empty when everything works)
 */
export async function screenReaderCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const svg = render(SOURCE, { interactive: true, idPrefix: "sr" });
  const page = await openSvg(browser, svg);
  try {
    const module = readFileSync(new URL("../dist/interactive.js", import.meta.url), "utf8");
    await page.addScriptTag({
      type: "module",
      content: `${module.replace(/^export /gm, "")}
        attachInteractions(document.body, {});
        window.ready = true;`,
    });
    await page.waitForFunction(() => window.ready === true);

    // The accessibility tree as Chromium builds it
    const client = await page.context().newCDPSession(page);
    await client.send("Accessibility.enable");
    const { nodes } = await client.send("Accessibility.getFullAXTree");
    const named = (name) => nodes.find((n) => n.name?.value === name && !n.ignored);
    const figure = nodes.find((n) => n.role?.value === "figure" && !n.ignored);
    expect(figure?.name?.value === "Swimlane diagram", `the diagram should be a figure named "Swimlane diagram": ${JSON.stringify(figure?.name)}`);
    const decision = named("In stock?");
    expect(decision, "the decision should be in the accessibility tree by its name");
    const property = (node, name) => node?.properties?.find((p) => p.name === name)?.value?.value;
    expect(property(decision, "roledescription") === "decision", `the decision's kind: ${property(decision, "roledescription")}`);
    const description = decision?.description?.value ?? "";
    expect(
      description.includes("Comes from: Order.") && description.includes("Goes to: Ship if yes; Backorder notice if no.") && description.includes("Its path: 1 step before, 3 after."),
      `the decision's description: ${description}`
    );
    const link = nodes.find((n) => n.role?.value === "link" && !n.ignored);
    expect((link?.description?.value ?? "").includes("Comes from: In stock? answered yes."), `the linked step's description: ${link?.description?.value}`);
    expect(!named("yes") && !named("no"), "arrow labels should be hidden (the steps' descriptions name them)");

    // Arrow keys follow the flow
    const focused = () => page.evaluate(() => document.activeElement?.closest(".suiren-node-group")?.getAttribute("data-key") ?? null);
    await page.focus('[data-key="n0"]');
    const walk = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowUp", "ArrowUp"]) {
      await page.keyboard.press(key);
      walk.push(await focused());
    }
    // Order > In stock? > Ship, its alternative Backorder notice and back to
    // Ship, then back to In stock? and Order
    expect(JSON.stringify(walk) === JSON.stringify(["n1", "n2", "n4", "n2", "n1", "n0"]), `arrow keys should walk the flow: ${JSON.stringify(walk)}`);
  } finally {
    await page.close();
  }
  failures.push(...(await titleReaderCheck(browser)));
  return failures;
}

/**
 * A visible title (DD-081) is heard once: it names the diagram (its
 * `<title>`, also over the option), and its drawn text is not read again,
 * neither in an interactive figure nor in a static image.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
async function titleReaderCheck(browser) {
  const failures = [];
  const text = "Order handling 受注";
  for (const interactive of [true, false]) {
    const expect = (ok, message) => ok || failures.push(`title (${interactive ? "interactive" : "static"}): ${message}`);
    const page = await openSvg(browser, render(`title ${text}\n${SOURCE}`, { interactive, title: "file-name", idPrefix: "srt" }));
    try {
      const client = await page.context().newCDPSession(page);
      await client.send("Accessibility.enable");
      const { nodes } = await client.send("Accessibility.getFullAXTree");
      const root = nodes.find((n) => (n.role?.value === "figure" || n.role?.value === "image" || n.role?.value === "img") && !n.ignored);
      // A static image is named by its title and its description together (aria-labelledby)
      const name = root?.name?.value ?? "";
      expect(interactive ? name === text : name.startsWith(`${text} `) && name.split("Order handling").length === 2, `the diagram should be named by its title line, once: ${JSON.stringify(name)}`);
      const heard = nodes.filter((n) => !n.ignored && n !== root && (n.name?.value ?? "").includes("Order handling"));
      expect(heard.length === 0, `the drawn title should not be read a second time: ${JSON.stringify(heard.map((n) => [n.role?.value, n.name?.value]))}`);
      const drawn = await page.evaluate(() => document.querySelector(".suiren-title-text")?.textContent ?? null);
      expect(drawn === text, `the title should be drawn: ${drawn}`);
    } finally {
      await page.close();
    }
  }
  return failures;
}

/**
 * A diagram that follows its reader (DD-073), as Chromium applies it: with
 * forced colors on, the automatic theme takes the system's colors (a light
 * or dark diagram keeps its own), and with reduced motion asked for, the
 * interactive style fades nothing in or out.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {Promise<string[]>} Failures
 */
export async function readerCheck(browser) {
  const failures = [];
  const expect = (ok, message) => ok || failures.push(message);
  const source = SOURCE;
  /** The colors a page draws the diagram in, and the system's colors on that page */
  const colors = async (svg, emulate) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, ...emulate });
    try {
      await page.setContent(`<body style="margin:0"><i id="canvas" style="color: Canvas"></i><i id="text" style="color: CanvasText"></i><i id="link" style="color: LinkText"></i>${svg}</body>`);
      return await page.evaluate(() => {
        const of = (selector, property) => getComputedStyle(document.querySelector(selector))[property];
        return {
          forced: matchMedia("(forced-colors: active)").matches,
          system: { canvas: of("#canvas", "color"), text: of("#text", "color"), link: of("#link", "color") },
          lane: of(".suiren-lane", "fill"),
          box: of(".suiren-node:not(.suiren-start):not(.suiren-end):not(.suiren-decision)", "fill"),
          outline: of(".suiren-node", "stroke"),
          start: of(".suiren-start", "fill"),
          arrow: of(".suiren-edge", "stroke"),
          label: of(".suiren-node-group:not(.suiren-link) .suiren-node-label:not(.suiren-terminal-label)", "fill"),
          linked: of(".suiren-link .suiren-node-label:not(.suiren-terminal-label)", "fill"),
          fading: of(".suiren-node-group", "transitionDuration"),
          // What is drawn in a color (a fill or a stroke that can be seen), as the page shows it
          drawn: [...document.querySelectorAll("svg *")].flatMap((element) =>
            ["fill", "stroke"]
              .filter((property) => !["none", "transparent", null].includes(element.getAttribute(property)))
              .map((property) => ({ what: `${element.parentElement.classList[0] ?? ""} ${element.tagName}.${element.classList[element.classList.length - 1] ?? ""}`, property, color: getComputedStyle(element)[property] }))
          ),
        };
      });
    } finally {
      await page.close();
    }
  };
  for (const colorScheme of ["light", "dark"]) {
    const auto = await colors(render(source, { theme: "auto" }), { forcedColors: "active", colorScheme });
    const { canvas, text, link } = auto.system;
    expect(auto.forced, "the page should have forced colors on");
    expect(
      auto.lane === canvas && auto.box === canvas && auto.outline === text && auto.arrow === text && auto.label === text && auto.start === text && auto.linked === link,
      `with forced colors (${colorScheme}) the automatic theme should use the system's colors: ${JSON.stringify(auto)}`
    );
    expect(canvas !== text, `the system's two colors differ: ${canvas}`);
    // Nothing keeps a color of its own: a diagram with a legend, dots where
    // lines join, a patch on a dashed line, and connector tags
    const full = await colors(render(FULL_SOURCE, { theme: "auto", interactive: true }), { forcedColors: "active", colorScheme });
    // (the shadows are not drawn at all)
    const own = full.drawn.filter((d) => ![canvas, text, link, "none"].includes(d.color));
    expect(own.length === 0, `with forced colors (${colorScheme}) nothing should keep a color of its own: ${JSON.stringify(own.slice(0, 5))}`);
    const kinds = new Set(full.drawn.map((d) => d.what));
    for (const kind of ["suiren-legend text.suiren-legend-text", "suiren-connector rect.suiren-connector-tag", "suiren-junctions circle.", "suiren-junctions line."]) {
      expect(kinds.has(kind), `the diagram of the check should have ${kind}: ${[...kinds].join(", ")}`);
    }
  }
  // A theme that was chosen stays as chosen, and without forced colors nothing changes
  const light = await colors(render(source, { theme: "light" }), { forcedColors: "active", colorScheme: "dark" });
  expect(light.lane === "rgb(255, 255, 255)" && light.outline === "rgb(31, 35, 40)", `a light diagram should keep its colors: ${JSON.stringify(light)}`);
  const plain = await colors(render(source, { theme: "auto" }), { forcedColors: "none", colorScheme: "light" });
  expect(!plain.forced && plain.lane === "rgb(255, 255, 255)" && plain.linked === "rgb(9, 105, 218)", `without forced colors the automatic theme is the light one: ${JSON.stringify(plain)}`);

  const interactive = render(source, { interactive: true });
  const moving = await colors(interactive, { reducedMotion: "no-preference" });
  const still = await colors(interactive, { reducedMotion: "reduce" });
  expect(moving.fading === "0.15s" && still.fading === "0s", `fading should stop for a reader who asked for less motion: ${moving.fading}, ${still.fading}`);
  return failures;
}
