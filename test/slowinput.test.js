/**
 * Small inputs that would hold the layout for a long time where its work
 * grew faster than the text does. The bounds are far above the time that the
 * layout takes, so that a slow machine passes them.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { layout, parse } from "../dist/index.js";

/** Runs a function and gives what it returns, with the time it took in ms. */
function timed(run) {
  const start = performance.now();
  const result = run();
  return { result, ms: performance.now() - start };
}

test("a name with 20,000 blanks in it is laid out in a time that grows with its length", () => {
  const blanks = " ".repeat(20_000);
  const { result, ms } = timed(() => layout(parse(`A = Sales${blanks}team\nB = Stock\nA: Take${blanks}order --> B: Pack\n`)));
  assert.equal(result.lanes.length, 2);
  assert.ok(ms < 8_000, `took ${Math.round(ms)} ms`);
});

test("120 labelled arrows across twenty lanes are drawn in a few seconds", () => {
  const lanes = Array.from({ length: 20 }, (_, i) => `L${i} = Team ${i}\n`).join("");
  const arrows = Array.from({ length: 120 }, (_, i) => `L0: a${i % 95} --a label of several words ${i}--> L19: b${(i * 37) % 95}\n`).join("");
  const { result, ms } = timed(() => layout(parse(`swimlane horizontal\n${lanes}${arrows}`)));
  assert.equal(result.edges.filter((e) => e.label).length, 120);
  assert.ok(ms < 10_000, `took ${Math.round(ms)} ms`);
});

test("a decision with 120 labelled arrows is drawn in a few seconds", () => {
  const arrows = Array.from({ length: 120 }, (_, i) => `H: <case> --c${i}--> W: s${i}\n`).join("");
  const { result, ms } = timed(() => layout(parse(`H = Hub\nW = Work\n${arrows}`)));
  assert.equal(result.edges.length, 120);
  assert.ok(ms < 4_000, `took ${Math.round(ms)} ms`);
});

test("a text of 130,000 words is laid out wherever it stands", () => {
  const words = "a ".repeat(130_000);
  const sources = {
    "a step": `A = X\nA: ${words}\n`,
    "a decision": `A = X\nA: <${words}>\n`,
    "a note": `A = X\nA: b\nnote A: b = ${words}\n`,
    "a lane": `A = ${words}\nA: b\n`,
    "a horizontal lane": `swimlane horizontal\nA = ${words}\nA: b\n`,
    "a group": `A = X\nB = Y\ngroup A, B = ${words}\nA: b\nB: c\n`,
    "a phase": `A = X\nphase ${words}\nA: b\n`,
    "a horizontal phase": `swimlane horizontal\nA = X\nphase ${words}\nA: b\n`,
    "a title": `title ${words}\nA = X\nA: b\n`,
    "a step of kanji": `A = X\nA: ${"漢".repeat(300_000)}\n`,
  };
  for (const [name, source] of Object.entries(sources)) assert.ok(layout(parse(source)).height > 0, name);
});
