/**
 * Unit tests for interactive.ts, with a minimal fake DOM (the real browser
 * behavior is checked by tools/visual-check.mjs).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { attachInteractions } from "../dist/interactive.js";

/** The element focus() was last called on (the fake DOM's activeElement). */
const focused = { element: null };

/** A tiny element tree with just what attachInteractions uses. */
function element(tag, attributes = {}, children = [], text = "") {
  const el = {
    tagName: tag,
    attributes,
    children,
    parent: null,
    textContent: text,
    listeners: {},
    classList: {
      contains: (name) => (attributes.class ?? "").split(" ").includes(name),
    },
    getAttribute: (name) => attributes[name] ?? null,
    hasAttribute: (name) => name in attributes,
    focus() {
      focused.element = el;
    },
    matches(selector) {
      if (selector.startsWith(".")) return el.classList.contains(selector.slice(1));
      const attr = /^\[([a-z-]+)="([^"]*)"\]$/.exec(selector);
      if (attr) return attributes[attr[1]] === attr[2];
      return tag === selector;
    },
    closest(selector) {
      for (let e = el; e; e = e.parent) if (e.matches(selector)) return e;
      return null;
    },
    contains(other) {
      for (let e = other; e; e = e.parent) if (e === el) return true;
      return false;
    },
    querySelectorAll(selector) {
      const found = [];
      for (const child of el.children) {
        if (child.matches(selector)) found.push(child);
        found.push(...child.querySelectorAll(selector));
      }
      return found;
    },
    querySelector(selector) {
      for (const child of el.children) {
        if (child.matches(selector)) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
      return null;
    },
    addEventListener(type, fn) {
      el.listeners[type] = fn;
    },
    removeEventListener(type, fn) {
      if (el.listeners[type] === fn) delete el.listeners[type];
    },
  };
  for (const child of children) child.parent = el;
  return el;
}

function diagram() {
  const label = element("text", { class: "suiren-node-label" }, [], "Check?");
  const plain = element("g", { class: "suiren-node-group", "data-key": "n0", "data-id": "B:Check?" }, [label]);
  const linkLabel = element("text", { class: "suiren-node-label" }, [], "Repair");
  const link = element("a", { class: "suiren-link", href: "repair.svg" }, [linkLabel]);
  const linked = element("g", { class: "suiren-node-group", "data-key": "n1", "data-id": "A:Repair" }, [link]);
  const path = element("path", { class: "suiren-edge" });
  const edgeLabel = element("text", { class: "suiren-edge-label" }, [], "yes");
  const edge = element("g", { class: "suiren-edge-group", "data-from": "n0", "data-to": "n1" }, [path, edgeLabel]);
  const bare = element("g", { class: "suiren-edge-group", "data-from": "n1", "data-to": "n0" }, [
    element("path", { class: "suiren-edge" }),
  ]);
  const background = element("rect", { class: "suiren-lane" });
  const svg = element("svg", {}, [background, edge, bare, plain, linked]);
  const root = element("div", {}, [svg]);
  return { root, label, linkLabel, path, bare, background };
}

function event(target, extra = {}) {
  return { target, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
}

describe("attachInteractions", () => {
  it("reports node clicks with lane, name, and link", () => {
    const { root, label, linkLabel } = diagram();
    const nodes = [];
    attachInteractions(root, { onNodeClick: (node) => nodes.push(node) });
    root.listeners.click(event(label));
    root.listeners.click(event(linkLabel));
    assert.deepStrictEqual(
      nodes.map(({ id, lane, label, link }) => ({ id, lane, label, link })),
      [
        { id: "B:Check?", lane: "B", label: "Check?", link: null },
        { id: "A:Repair", lane: "A", label: "Repair", link: "repair.svg" },
      ]
    );
    assert.strictEqual(nodes[0].element.getAttribute("data-key"), "n0");
  });

  it("reports edge clicks with node IDs and label", () => {
    const { root, path, bare } = diagram();
    const edges = [];
    attachInteractions(root, { onEdgeClick: (edge) => edges.push(edge) });
    root.listeners.click(event(path));
    root.listeners.click(event(bare.children[0]));
    assert.deepStrictEqual(
      edges.map(({ from, to, label }) => ({ from, to, label })),
      [
        { from: "B:Check?", to: "A:Repair", label: "yes" },
        { from: "A:Repair", to: "B:Check?", label: null },
      ]
    );
  });

  it("ignores clicks elsewhere and works without handlers", () => {
    const { root, background } = diagram();
    const calls = [];
    attachInteractions(root, { onNodeClick: () => calls.push("node") });
    root.listeners.click(event(background));
    root.listeners.click(event(null));
    assert.deepStrictEqual(calls, []);
    const quiet = diagram();
    attachInteractions(quiet.root, {});
    quiet.root.listeners.click(event(quiet.label));
    quiet.root.listeners.click(event(quiet.path));
  });

  it("activates focused nodes with Enter and Space only", () => {
    const { root } = diagram();
    const node = root.querySelector(".suiren-node-group");
    const ids = [];
    attachInteractions(root, { onNodeClick: (n) => ids.push(n.id) });
    const enter = event(node, { key: "Enter" });
    root.listeners.keydown(enter);
    root.listeners.keydown(event(node, { key: " " }));
    root.listeners.keydown(event(node, { key: "a" }));
    root.listeners.keydown(event(root.querySelector("text"), { key: "Enter" }));
    root.listeners.keydown(event(null, { key: "Enter" }));
    assert.deepStrictEqual(ids, ["B:Check?", "B:Check?"]);
    assert.ok(enter.prevented);
  });

  it("clears a traced path with Escape by leaving the focused step", () => {
    const { root } = diagram();
    const node = root.querySelector(".suiren-node-group");
    let blurred = 0;
    node.blur = () => blurred++;
    const ids = [];
    attachInteractions(root, { onNodeClick: (n) => ids.push(n.id) });
    root.listeners.keydown(event(node, { key: "Escape" }));
    root.listeners.keydown(event(root.querySelector("text"), { key: "Escape" }));
    root.listeners.keydown(event(null, { key: "Escape" }));
    const other = diagram();
    root.listeners.keydown(event(other.root.querySelector(".suiren-node-group"), { key: "Escape" }));
    assert.strictEqual(blurred, 1);
    assert.deepStrictEqual(ids, []);
  });

  it("ignores nodes outside the root", () => {
    const { root } = diagram();
    const other = diagram();
    const ids = [];
    attachInteractions(root, { onNodeClick: (n) => ids.push(n.id) });
    root.listeners.click(event(other.label));
    root.listeners.click(event(other.path));
    root.listeners.keydown(event(other.root.querySelector(".suiren-node-group"), { key: "Enter" }));
    assert.deepStrictEqual(ids, []);
  });

  it("removes its listeners when detached", () => {
    const { root } = diagram();
    const detach = attachInteractions(root, {});
    assert.deepStrictEqual(Object.keys(root.listeners).sort(), ["click", "keydown"]);
    detach();
    assert.deepStrictEqual(Object.keys(root.listeners), []);
  });
});

describe("keyboard navigation along the flow (DD-045)", () => {
  /**
   * Start (n0) -> Check (n1) -> Ship (n2, linked) -> Done (n3), and
   * Check -> Fix (n4) -> back to Check (a loop: no data-path).
   */
  function flow(orientation) {
    const step = (key, extra = {}, children = []) =>
      element("g", { class: "suiren-node-group", "data-key": key, "data-id": `A:${key}`, tabindex: "0", ...extra }, children);
    const link = element("a", { class: "suiren-link", href: "ship.svg" });
    const nodes = [step("n0"), step("n1"), element("g", { class: "suiren-node-group", "data-key": "n2", "data-id": "A:n2" }, [link]), step("n3"), step("n4")];
    const arrow = (from, to, loop = false) =>
      element("g", { class: "suiren-edge-group", "data-from": from, "data-to": to, ...(loop ? {} : { "data-path": `${from} ${to}` }) });
    // The loop comes first in the document; navigation still prefers the flow
    const edges = [arrow("n4", "n1", true), arrow("n0", "n1"), arrow("n1", "n2"), arrow("n2", "n3"), arrow("n1", "n4")];
    const svg = element("svg", orientation ? { "data-orientation": orientation } : {}, [...edges, ...nodes]);
    const root = element("div", {}, [svg]);
    attachInteractions(root, {});
    return { root, nodes, link };
  }
  const press = (root, target, key) => {
    const e = event(target, { key });
    root.listeners.keydown(e);
    return e;
  };
  const keyOf = (el) => el?.closest(".suiren-node-group")?.getAttribute("data-key") ?? null;

  it("moves forward, back, and sideways to alternatives with vertical lanes", () => {
    const { root, nodes, link } = flow();
    let at = nodes[0];
    const walk = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowUp", "ArrowUp"]) {
      const e = press(root, at, key);
      assert.ok(e.prevented, `${key} should not scroll the page`);
      at = focused.element;
      walk.push(keyOf(at));
    }
    // n0 > n1 > n2 (focused through its link) > alternative n4 > back to n2
    // > n4 again > back up from n4 to n1 > n0
    assert.deepStrictEqual(walk, ["n1", "n2", "n4", "n2", "n4", "n1", "n0"]);
    assert.strictEqual(press(root, link, "ArrowDown").prevented, true);
    assert.strictEqual(keyOf(focused.element), "n3");
  });

  it("uses Right as forward and Down as sideways with horizontal lanes", () => {
    const { root, nodes } = flow("horizontal");
    press(root, nodes[0], "ArrowRight");
    assert.strictEqual(keyOf(focused.element), "n1");
    press(root, nodes[1], "ArrowRight");
    assert.strictEqual(keyOf(focused.element), "n2");
    press(root, focused.element, "ArrowDown");
    assert.strictEqual(keyOf(focused.element), "n4");
    press(root, nodes[4], "ArrowLeft");
    assert.strictEqual(keyOf(focused.element), "n1");
  });

  it("goes on to the next of three answers and back to the previous one", () => {
    const step = (key) => element("g", { class: "suiren-node-group", "data-key": key, tabindex: "0" });
    const nodes = ["n0", "n1", "n2", "n3"].map(step);
    const answers = ["n1", "n2", "n3"].map((to) => element("g", { class: "suiren-edge-group", "data-from": "n0", "data-to": to, "data-path": `n0 ${to}` }));
    const root = element("div", {}, [element("svg", {}, [...answers, ...nodes])]);
    attachInteractions(root, {});
    const walk = ["ArrowDown", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft"];
    let at = nodes[0];
    const seen = walk.map((key) => {
      press(root, at, key);
      at = focused.element;
      return keyOf(at);
    });
    // Back from the first answer is the last one
    assert.deepStrictEqual(seen, ["n1", "n2", "n3", "n2", "n1", "n3"]);
  });

  it("stays put at the ends and leaves other keys and elements alone", () => {
    const { root, nodes } = flow();
    focused.element = null;
    // Nothing before the start, nothing after the end, no alternative to a lone step
    assert.ok(press(root, nodes[0], "ArrowUp").prevented);
    assert.ok(press(root, nodes[3], "ArrowDown").prevented);
    assert.ok(press(root, nodes[0], "ArrowRight").prevented);
    assert.strictEqual(focused.element, null);
    // Arrow keys outside steps scroll as usual
    assert.ok(!press(root, root, "ArrowDown").prevented);
  });
});

describe("connector tags (DD-049)", () => {
  function connected() {
    const start = element("g", { class: "suiren-node-group", "data-key": "n0", tabindex: "0" });
    const linkText = element("text", {}, [], "End");
    const end = element("g", { class: "suiren-node-group", "data-key": "n1" }, [element("a", { href: "#end" }, [linkText])]);
    const tagText = element("text", {}, [], "→ End");
    const toEnd = element("g", { class: "suiren-connector", "data-to": "n1", tabindex: "0" }, [element("rect"), tagText]);
    const toStart = element("g", { class: "suiren-connector", "data-to": "n0", tabindex: "0" }, [element("rect")]);
    const edge = element("g", { class: "suiren-edge-group", "data-from": "n0", "data-to": "n1" }, [toEnd, toStart]);
    const svg = element("svg", {}, [edge, start, end]);
    const root = element("div", {}, [svg]);
    const edges = [];
    attachInteractions(root, { onEdgeClick: (e) => edges.push(e) });
    return { root, start, end, toEnd, toStart, tagText, edges };
  }

  it("moves focus to the other end on a click, instead of reporting an arrow click", () => {
    const { root, end, tagText, edges } = connected();
    focused.element = null;
    root.listeners.click(event(tagText));
    // A linked step takes focus through its link
    assert.strictEqual(focused.element, end.children[0]);
    assert.strictEqual(edges.length, 0);
  });

  it("moves focus with Enter and Space on a focused tag", () => {
    const { root, start, toStart, toEnd, end } = connected();
    const e = event(toStart, { key: "Enter" });
    root.listeners.keydown(e);
    assert.ok(e.prevented);
    assert.strictEqual(focused.element, start);
    root.listeners.keydown(event(toEnd, { key: " " }));
    assert.strictEqual(focused.element, end.children[0]);
  });
});

describe("a step across lanes (DD-124)", () => {
  it("reports its lanes on a click and with Enter, as a step reports its one lane", async () => {
    const label = element("text", { class: "suiren-node-label" }, [], "Review");
    const wide = element("g", { class: "suiren-node-group suiren-span", "data-key": "n0", "data-id": "S:Review", "data-lanes": "S L C", tabindex: "0" }, [label]);
    const plainLabel = element("text", { class: "suiren-node-label" }, [], "Sign");
    const plain = element("g", { class: "suiren-node-group", "data-key": "n1", "data-id": "C:Sign", tabindex: "0" }, [plainLabel]);
    const svg = element("svg", {}, [element("g", { class: "suiren-edge-group", "data-from": "n0", "data-to": "n1", "data-path": "n0 n1" }), wide, plain]);
    const root = element("div", {}, [svg]);
    const nodes = [];
    attachInteractions(root, { onNodeClick: (node) => nodes.push(node) });
    root.listeners.click(event(label));
    root.listeners.keydown(event(wide, { key: "Enter" }));
    root.listeners.click(event(plainLabel));
    assert.deepStrictEqual(nodes.map(({ id, lane, lanes }) => ({ id, lane, lanes })), [
      { id: "S:Review", lane: "S", lanes: ["S", "L", "C"] },
      { id: "S:Review", lane: "S", lanes: ["S", "L", "C"] },
      { id: "C:Sign", lane: "C", lanes: ["C"] },
    ]);
    // The keyboard moves on from it along the flow
    root.listeners.keydown(event(wide, { key: "ArrowDown" }));
    assert.strictEqual(focused.element, plain);
  });

  it("is drawn focusable with the attributes the helper reads", async () => {
    const { render } = await import("../dist/index.js");
    const svg = render("swimlane\nS = Sales\nL = Legal\nS: Draft --> S+L: Review --> L: Sign\n", { interactive: true });
    const group = /<g class="suiren-node-group suiren-span"[^>]*>/.exec(svg)[0];
    for (const attribute of ['data-lanes="S L"', 'data-id="S:Review"', 'data-key="', 'tabindex="0"']) assert.ok(group.includes(attribute), `${attribute} in ${group}`);
  });
});
