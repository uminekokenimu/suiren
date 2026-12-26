/**
 * The data structures that make a routing pass cheaper without changing a
 * route (DD-091): the search's queue, the grid's closeness bits and moves,
 * where a port meets the grid (found once per port), and the count of
 * bundles' trunks per point. The drawings themselves are held byte for
 * byte by fingerprints.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { buildGrid, closeLines, nodePorts, anchorPort } from "../dist/routegrid.js";
import { newQueue, queuePush, queuePop } from "../dist/routequeue.js";
import { growTree } from "../dist/routesearch.js";
import { rng } from "./generators.js";

const node = (id, x, y, width, height, type = "normal") => ({ id, x, y, width, height, type, label: id });

/** A small diagram's nodes and tracks: steps, a decision, a bar, tracks closer than 14 px */
function smallInput() {
  const nodes = [
    node("A:One", 100, 60, 120, 40),
    node("A:Two?", 100, 160, 100, 60, "decision"),
    node("B:Bar", 260, 240, 200, 6, "parallel"),
    node("B:Three", 300, 340, 120, 40),
    node("A:Four", 100, 340, 120, 40),
    // Close beside the first step: stubs between them reach no point
    node("A:Tiny", 175, 60, 20, 20),
  ];
  const tracks = (list) => list.map((position, k) => ({ position, preference: k % 3 }));
  return {
    nodes,
    edges: [],
    trackXs: tracks([20, 30, 180, 190, 200, 380, 393, 420]),
    trackYs: tracks([10, 110, 120, 200, 210, 240, 290, 300, 400, 413]),
  };
}

describe("the search's queue (DD-091)", () => {
  it("gives entries back by f, ties by the order they came in, also when it grows", () => {
    const r = rng(91);
    const q = newQueue(4);
    const live = [];
    const popped = [];
    const expected = [];
    let id = 0;
    for (let k = 0; k < 5000; k++) {
      if (live.length === 0 || r() < 0.6) {
        // Few distinct values, so that many entries tie
        const f = Math.floor(r() * 20) / 4;
        queuePush(q, f, f, id, -1, -1);
        live.push({ f, id: id++ });
      } else {
        live.sort((a, b) => a.f - b.f || a.id - b.id);
        expected.push(live.shift().id);
        popped.push(q.state[queuePop(q)]);
      }
    }
    while (live.length > 0) {
      live.sort((a, b) => a.f - b.f || a.id - b.id);
      expected.push(live.shift().id);
      popped.push(q.state[queuePop(q)]);
    }
    assert.deepStrictEqual(popped, expected);
    assert.strictEqual(queuePop(q), -1);
    assert.ok(q.g.length >= 1024 && q.heapF.length === q.g.length, `${q.g.length}`);
  });
});

describe("the grid's precomputed lines and moves (DD-091)", () => {
  it("marks the neighbouring lines closer than 14 px, not those at 14", () => {
    assert.deepStrictEqual([...closeLines([0, 10, 30, 44, 57.99, 90])], [2, 1, 0, 2, 1, 0]);
    assert.deepStrictEqual([...closeLines([5])], [0]);
  });

  it("allows exactly the moves that the points, the blocked segments, and the bars allow", () => {
    const input = smallInput();
    const ports = input.nodes.flatMap((n) => nodePorts(n));
    const grid = buildGrid(input, ports);
    const nx = grid.xs.length;
    const ny = grid.ys.length;
    let open = 0;
    let inBar = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        for (const [dir, di, dj] of [[0, 1, 0], [1, 0, 1], [2, -1, 0], [3, 0, -1]]) {
          const ni = i + di;
          const nj = j + dj;
          let allowed = ni >= 0 && nj >= 0 && ni < nx && nj < ny && grid.validPoint[nj * nx + ni] === 1;
          if (allowed && dj === 0) {
            allowed = !grid.hBlocked[j * nx + Math.min(i, ni)];
            if (grid.barAt[idx] >= 0 || grid.barAt[nj * nx + ni] >= 0) allowed = false;
          } else if (allowed) {
            allowed = !grid.vBlocked[Math.min(j, nj) * nx + i];
            if (allowed && grid.barAt[idx] >= 0) inBar++;
          }
          assert.strictEqual((grid.moves[idx] & (1 << dir)) !== 0, allowed, `point (${i}, ${j}), direction ${dir}`);
          if (allowed) open++;
        }
      }
    }
    assert.ok(open > 100 && inBar > 0, `${open} moves, ${inBar} up or down in a bar`);
    assert.deepStrictEqual([...grid.closeX], [...closeLines(grid.xs)]);
    assert.deepStrictEqual([...grid.closeY], [...closeLines(grid.ys)]);
  });
});

describe("where a port meets the grid, once per port (DD-091)", () => {
  it("gives what it gives without remembering, for every side use, and remembers ports that reach nothing", () => {
    const input = smallInput();
    const ports = input.nodes.flatMap((n) => nodePorts(n));
    const grid = buildGrid(input, ports);
    const reaches = new Map();
    const sideUses = [new Map(), new Map(input.nodes.flatMap((n) => [0, 1, 2, 3].map((side) => [`${n.id}|${side}`, new Set(["in", "out"])])))];
    let none = 0;
    for (const sideUse of sideUses) {
      for (const isSource of [true, false]) {
        for (const loop of [false, true]) {
          for (const port of ports) {
            const fresh = anchorPort(port, grid, input.nodes, isSource, sideUse, loop);
            assert.deepStrictEqual(anchorPort(port, grid, input.nodes, isSource, sideUse, loop, reaches), fresh, port.key);
            if (fresh === null) none++;
          }
        }
      }
    }
    assert.strictEqual(reaches.size, ports.length);
    assert.ok(none > 0 && [...reaches.values()].includes(null), `${none} ports reach no point`);
    // What is remembered is used: a port remembered as reaching nothing reaches nothing
    const port = ports.find((p) => reaches.get(p) !== null);
    assert.notStrictEqual(anchorPort(port, grid, input.nodes, true, new Map(), false, reaches), null);
    assert.strictEqual(anchorPort(port, grid, input.nodes, true, new Map(), false, new Map([[port, null]])), null);
  });
});

describe("the trunks of bundles per point (DD-091)", () => {
  it("counts a point once for a bundle when its second arrow passes it, and not again for a third", () => {
    const grid = { xs: [0, 10, 20, 30], ys: [0, 10, 20] };
    const port = { node: node("A:S", 0, -20, 10, 10), side: 1, point: { x: 0, y: -15 }, key: "A:S|1|0", offCenter: false };
    const anchor = { port, point: 0, stubLength: 15, cost: 0 };
    const route = (points) => ({ source: anchor, target: anchor, points, cost: 0 });
    const tree = { points: new Map(), runs: new Map(), count: new Map() };
    const trunks = new Int32Array(12);
    growTree(tree, route([0, 1, 2, 6]), 0, "source", grid, trunks);
    assert.deepStrictEqual([...trunks], new Array(12).fill(0));
    growTree(tree, route([0, 1, 5, 9]), 1, "source", grid, trunks);
    growTree(tree, route([0, 1, 2, 3]), 2, "source", grid, trunks);
    assert.deepStrictEqual([...trunks], [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    // A second bundle through the same points counts there too; a merge's tree counts nothing
    const other = { points: new Map(), runs: new Map(), count: new Map() };
    growTree(other, route([1, 2, 6]), 3, "source", grid, trunks);
    growTree(other, route([1, 2, 3]), 4, "source", grid, trunks);
    growTree({ points: new Map(), runs: new Map(), count: new Map() }, route([0, 1]), 5, "target", grid);
    growTree({ points: new Map(), runs: new Map(), count: new Map() }, route([0, 1]), 6, "target", grid);
    assert.deepStrictEqual([...trunks], [1, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
