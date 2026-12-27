/**
 * Unit tests for renderer.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import {
  render,
  renderLayout,
  parse,
  layout,
  DEFAULT_COLORS,
  DARK_COLORS,
  MONOCHROME_COLORS,
} from "../dist/index.js";
import { readFileSync } from "node:fs";
import { xmlProblems } from "./invariants.js";
import { HEAD_LENGTH } from "../dist/labelsizes.js";
import { noteSpacing } from "../dist/metrics.js";

describe("renderer", () => {
  describe("SVG structure", () => {
    it("generates valid SVG root element", () => {
      const svg = render(`
        A = Customer
        A: Start --> A: End
      `);
      assert.ok(svg.startsWith("<svg"));
      assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
      assert.ok(svg.endsWith("</svg>"));
    });

    it("includes arrowhead marker definition", () => {
      const svg = render(`
        A = Customer
        A: Start --> A: End
      `);
      assert.ok(svg.includes("<defs>"));
      assert.match(svg, /<marker id="[^"]+-arrowhead"/);
      assert.ok(svg.includes("</defs>"));
    });

    it("includes width and height attributes", () => {
      const svg = render(`
        A = Customer
        A: Start --> A: End
      `);
      assert.ok(svg.includes('width="'));
      assert.ok(svg.includes('height="'));
    });
  });

  describe("lane rendering", () => {
    it("renders lane backgrounds", () => {
      const svg = render(`
        A = Customer
        B = Sales
      `);
      // Should have lane comment
      assert.ok(svg.includes("<!-- Lane: Customer -->"));
      assert.ok(svg.includes("<!-- Lane: Sales -->"));
    });

    it("renders lane headers", () => {
      const svg = render(`
        A = Customer
        B = Sales
      `);
      assert.ok(svg.includes(">Customer</text>"));
      assert.ok(svg.includes(">Sales</text>"));
    });
  });

  describe("node rendering", () => {
    it("renders normal nodes as rectangles", () => {
      const svg = render(`
        A = Customer
        A: Order --> A: Ship
      `);
      // Should have rect elements with rx for rounded corners
      assert.ok(svg.includes("<rect"));
      assert.ok(svg.includes('rx="'));
    });

    it("renders decision nodes as diamonds", () => {
      const svg = render(`
        A = Customer
        A: Start --> A: <Check>
        A: <Check> --Yes--> A: End
      `);
      // Should have polygon element for diamond
      assert.ok(svg.includes("<polygon"));
      assert.ok(svg.includes("<!-- Decision: Check -->"));
    });

    it("escapes special characters in node labels", () => {
      const svg = render(`
        A = Customer
        A: A & B --> A: C < D
      `);
      assert.ok(svg.includes("A &amp; B"));
      assert.ok(svg.includes("C &lt; D"));
    });
  });

  describe("edge rendering", () => {
    it("renders edges as paths", () => {
      const svg = render(`
        A = Customer
        A: Start --> A: End
      `);
      assert.ok(svg.includes("<path"));
      const markerId = svg.match(/<marker id="([^"]+)"/)[1];
      assert.ok(svg.includes(`marker-end="url(#${markerId})"`));
    });

    it("renders edge labels", () => {
      const svg = render(`
        A = Customer
        A: <Check> --Yes--> A: Done
      `);
      assert.ok(svg.includes(">Yes</text>"));
    });
  });

  describe("CJK support", () => {
    it("renders Japanese lane names", () => {
      const svg = render(`
        A = お客様
        A: テスト --> A: 完了
      `);
      assert.ok(svg.includes(">お客様</text>"));
    });

    it("renders Japanese node labels", () => {
      const svg = render(`
        A = Customer
        A: 注文送信 --> A: 注文受付
      `);
      assert.ok(svg.includes(">注文送信</text>"));
      assert.ok(svg.includes(">注文受付</text>"));
    });

    it("renders Japanese edge labels", () => {
      const svg = render(`
        A = Customer
        A: <確認> --はい--> A: 完了
      `);
      assert.ok(svg.includes(">はい</text>"));
    });
  });

  describe("integration", () => {
    it("renders complete diagram with multiple lanes", () => {
      const svg = render(`
        swimlane

        A = Customer
        S = Sales
        W = Warehouse

        A: Order --> S: Receive
        S: Receive --> S: <Check>
        S: <Check> --Yes--> W: Ship
        W: Ship --> A: Receive
        S: <Check> --No--> A: Cancel
      `);

      // Verify structure
      assert.ok(svg.includes("Customer"));
      assert.ok(svg.includes("Sales"));
      assert.ok(svg.includes("Warehouse"));
      assert.ok(svg.includes("Order"));
      assert.ok(svg.includes("Ship"));
      assert.ok(svg.includes("Yes"));
      assert.ok(svg.includes("No"));
    });
  });
  describe("accessibility", () => {
    it("adds a title, a description, and ARIA attributes", () => {
      const svg = render(`
        A = Customer
        B = Sales
        A: Order --> B: Receive
      `);
      assert.match(svg, /role="img"/);
      const [, titleId, descId] = svg.match(/aria-labelledby="(\S+) (\S+)"/);
      assert.ok(svg.includes(`<title id="${titleId}">Swimlane diagram</title>`));
      assert.ok(
        svg.includes(
          `<desc id="${descId}">Swimlane diagram with 2 lanes: Customer; Sales. 2 steps and 1 connection.</desc>`
        )
      );
    });

    it("uses the given title and description", () => {
      const svg = render("A = Customer\nA: X --> A: Y", {
        title: "Order <flow>",
        description: "How orders move",
      });
      assert.ok(svg.includes(">Order &lt;flow&gt;</title>"));
      assert.ok(svg.includes(">How orders move</desc>"));
    });
  });

  describe("IDs and classes", () => {
    it("uses different IDs for different diagrams", () => {
      const id = (svg) => svg.match(/<marker id="([^"]+)"/)[1];
      const a = render("A = Customer\nA: X --> A: Y");
      const b = render("A = Customer\nA: X --> A: Z");
      assert.notStrictEqual(id(a), id(b));
    });

    it("uses the given ID prefix", () => {
      const svg = render("A = Customer\nA: X --> A: Y", { idPrefix: "fig1" });
      assert.ok(svg.includes('<marker id="fig1-arrowhead"'));
      assert.ok(svg.includes('aria-labelledby="fig1-title fig1-desc"'));
    });

    it("adds CSS class hooks", () => {
      const svg = render(`
        A = Customer
        A: <Check> --Yes--> A: Done
      `);
      for (const cls of [
        "suiren-diagram",
        "suiren-lane",
        "suiren-lane-title",
        "suiren-node",
        "suiren-decision",
        "suiren-node-label",
        "suiren-edge",
        "suiren-edge-label",
      ]) {
        assert.ok(svg.includes(cls), `missing class ${cls}`);
      }
    });
  });

  describe("options", () => {
    it("applies the font family to all text", () => {
      const svg = render("A = Customer\nA: X --> A: Y", { fontFamily: "Fira Code, monospace" });
      const fonts = [...svg.matchAll(/font-family="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(fonts.length >= 3);
      assert.ok(fonts.every((f) => f === "Fira Code, monospace"));
    });

    it("scales text and shapes with the font size", () => {
      const small = layout(parse("A = Customer\nA: Order --> A: Ship"));
      const large = layout(parse("A = Customer\nA: Order --> A: Ship"), { fontSize: 28 });
      assert.strictEqual(large.fontSize, 28);
      assert.strictEqual(large.labelFontSize, 26);
      assert.strictEqual(large.nodes[0].height, small.nodes[0].height * 2);
      assert.ok(large.nodes[0].width > small.nodes[0].width);
      const svg = render("A = Customer\nA: Order --> A: Ship", { fontSize: 28 });
      assert.ok(svg.includes('font-size="28"'));
    });

    it("applies lane padding and row height", () => {
      const source = "A = Customer\nB = Sales\nA: Order --> A: Check --> B: Receive";
      const base = layout(parse(source));
      const roomy = layout(parse(source), { lanePadding: 90, rowHeight: 140 });
      assert.strictEqual(roomy.lanes[0].width, base.lanes[0].width + 80);
      const dy = (r) => r.nodes[1].y - r.nodes[0].y;
      assert.strictEqual(dy(base), 100);
      assert.strictEqual(dy(roomy), 140);
    });

    it("raises spacing that is too small for routing", () => {
      const result = layout(parse("A = Customer\nA: Order --> A: Ship"), { rowHeight: 1 });
      assert.ok(result.nodes[1].y - result.nodes[0].y > result.nodes[0].height);
    });

    it("rejects invalid option values", () => {
      assert.throws(() => render("A = Customer", { fontSize: 0 }), RangeError);
      assert.throws(() => render("A = Customer", { rowHeight: Number.NaN }), RangeError);
      assert.throws(() => render("A = Customer", { lanePadding: -5 }), RangeError);
    });
  });
  describe("colors", () => {
    /** WCAG 2.1 relative luminance of a #rrggbb color. */
    function luminance(hex) {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function contrast(a, b) {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    }

    const presets = { DEFAULT_COLORS, DARK_COLORS, MONOCHROME_COLORS };
    for (const [name, theme] of Object.entries(presets)) {
      it(`${name}: text contrast is at least 4.5:1`, () => {
        for (const bg of ["nodeFill", "decisionFill", "labelFill"]) {
          const ratio = contrast(theme.text, theme[bg]);
          assert.ok(ratio >= 4.5, `text on ${bg}: ${ratio.toFixed(2)}`);
        }
        const terminal = contrast(theme.terminalText, theme.terminalFill);
        assert.ok(terminal >= 4.5, `terminalText on terminalFill: ${terminal.toFixed(2)}`);
        const header = contrast(theme.headerText, theme.headerFill);
        assert.ok(header >= 4.5, `headerText on headerFill: ${header.toFixed(2)}`);
      });

      it(`${name}: defines every color`, () => {
        assert.deepStrictEqual(Object.keys(theme).sort(), Object.keys(DEFAULT_COLORS).sort());
      });

      it(`${name}: node and edge strokes have at least 3:1 contrast`, () => {
        for (const bg of ["laneFill", "laneAltFill"]) {
          for (const fg of ["nodeStroke", "edgeStroke"]) {
            const ratio = contrast(theme[fg], theme[bg]);
            assert.ok(ratio >= 3, `${fg} on ${bg}: ${ratio.toFixed(2)}`);
          }
        }
      });
    }

    it("uses the default colors", () => {
      const svg = render("A = Customer\nA: <Check> --Yes--> A: Done");
      assert.ok(svg.includes(`fill="${DEFAULT_COLORS.decisionFill}"`));
      assert.ok(svg.includes(`stroke="${DEFAULT_COLORS.edgeStroke}"`));
    });

    it("applies given colors and keeps defaults for the rest", () => {
      const svg = render("A = Customer\nA: <Check> --Yes--> A: Done", {
        colors: { decisionFill: "#cfe2ff", edgeStroke: "rebeccapurple" },
      });
      assert.ok(svg.includes('fill="#cfe2ff"'));
      assert.ok(svg.includes('stroke="rebeccapurple"'));
      assert.ok(svg.includes('fill="rebeccapurple"'), "arrowhead follows the edge color");
      assert.ok(svg.includes(`fill="${DEFAULT_COLORS.nodeFill}"`));
    });

    it("colors lane titles separately from node text", () => {
      const svg = render("A = Customer\nA: X --> A: Y", {
        colors: { headerFill: "#1f4e79", headerText: "#ffffff", text: "#111111" },
      });
      assert.match(svg, /class="suiren-lane-title"[^>]*fill="#ffffff"/);
      assert.match(svg, /class="suiren-node-label"[^>]*fill="#111111"/);
    });

    it("lets lane titles follow a custom text color by default", () => {
      const svg = render("A = Customer\nA: X --> A: Y", { colors: { text: "#333333" } });
      assert.match(svg, /class="suiren-lane-title"[^>]*fill="#333333"/);
    });

    it("escapes color values", () => {
      const svg = render("A = Customer\nA: X --> A: Y", {
        colors: { nodeFill: '"><script>alert(1)</script>' },
      });
      assert.ok(!svg.includes("<script>"));
    });

    it("renders the monochrome preset in black and white only", () => {
      const svg = render("A = Customer\nA: <Check> --Yes--> A: Done", { colors: MONOCHROME_COLORS });
      const colors = new Set([...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]{6})"/g)].map((m) => m[1]));
      assert.deepStrictEqual([...colors].sort(), ["#000000", "#ffffff"]);
    });
  });
  describe("number formatting", () => {
    it("writes coordinates with at most two decimals", () => {
      const svg = render("A = Customer\nB = Sales\nA: <Check Stock> --Yes--> B: Ship --> A: Done", {
        fontSize: 13,
      });
      const numbers = [...svg.matchAll(/\d+\.(\d+)/g)].map((m) => m[1]);
      assert.ok(numbers.every((d) => d.length <= 2), `long decimals: ${numbers.filter((d) => d.length > 2)}`);
    });
  });
  describe("edge styles", () => {
    it("draws loop edges dashed", () => {
      const svg = render("A = Lane\nA: Start --> A: <Check>\nA: <Check> --No--> A: Fix --> A: <Check>");
      const loops = [...svg.matchAll(/<path class="suiren-edge suiren-edge-loop"[^>]*>/g)];
      assert.strictEqual(loops.length, 1);
      assert.match(loops[0][0], /stroke-dasharray="6 4"/);
      const plain = [...svg.matchAll(/<path class="suiren-edge"[^>]*>/g)];
      assert.ok(plain.every((m) => !m[0].includes("stroke-dasharray")));
    });

    it("leaves a gap where a line crosses, across the flow unless a loop-back yields", () => {
      const source = readFileSync(new URL("../examples/business/procure-to-pay.swim", import.meta.url), "utf8");
      const svg = render(source);
      const paths = [...svg.matchAll(/<path class="(suiren-edge[^"]*)" d="([^"]+)"/g)].map((m) => ({ loop: m[1].includes("loop"), d: m[2] }));
      const gapped = paths.filter((p) => (p.d.match(/M /g) || []).length > 1);
      assert.ok(gapped.length > 0, "at least one edge is interrupted at a crossing");
      for (const { loop, d } of gapped) {
        for (const m of d.matchAll(/L (-?[\d.]+) (-?[\d.]+) M (-?[\d.]+) (-?[\d.]+)/g)) {
          const horizontal = m[2] === m[4];
          // In vertical lanes the main flow only yields with horizontal lines
          if (!loop) assert.ok(horizontal, d);
          const length = horizontal ? Math.abs(Number(m[3]) - Number(m[1])) : Math.abs(Number(m[4]) - Number(m[2]));
          assert.ok(length >= 8, d);
        }
      }
    });

    it("rounds bends", () => {
      const svg = render("A = Lane A\nB = Lane B\nA: Start --> A: Next --> B: Far --> B: End\nA: Start --> B: End");
      assert.match(svg, /<path class="suiren-edge[^"]*" d="[^"]* Q /);
    });
  });
  describe("node shapes", () => {
    const svg = render(`
      A = Lane
      A: (Start) --> A: [/Form/] --> A: [(Records)] --> A: [= Fork =] --> A: [[ Review ]]
      A: [[ Review ]] --> A: ((Done))
    `);

    for (const cls of ["suiren-start", "suiren-end", "suiren-parallel", "suiren-subprocess", "suiren-datastore", "suiren-document"]) {
      it(`draws ${cls}`, () => {
        assert.ok(svg.includes(`suiren-node ${cls}`), cls);
      });
    }

    it("shows the bar name as a tooltip, not as text", () => {
      assert.ok(svg.includes("<title>Fork</title>"));
      assert.ok(!svg.includes(">Fork</text>"));
    });

    it("draws the end node with a double outline", () => {
      const end = svg.slice(svg.indexOf("<!-- End: Done -->"));
      assert.strictEqual((end.match(/<rect /g) || []).length >= 2, true);
    });

    it("fills start and end nodes with the terminal color", () => {
      assert.ok(svg.includes(`fill="${DEFAULT_COLORS.terminalFill}"`));
    });
  });
  describe("links (DD-024)", () => {
    const linked = "A = Lane\nA: (Start) --> A: [[ Repair ]] --> A: ((End))\nlink A: [[Repair]] = repair.svg?a=1&b=2";

    it("wraps a linked node in an <a> with an escaped href and a tooltip", () => {
      const svg = render(linked);
      assert.strictEqual((svg.match(/<a /g) ?? []).length, 1);
      assert.match(svg, /<a class="suiren-link" href="repair\.svg\?a=1&amp;b=2">\n  <title>Repair → repair\.svg\?a=1&amp;b=2<\/title>\n  <!-- Subprocess: Repair -->/);
      assert.match(svg, /<circle class="suiren-link-icon"[^>]*\/>\n  <path class="suiren-node-detail"[^>]*\/>\n  <\/a>/);
    });

    it("draws linked labels in the link color, underlined", () => {
      const svg = render(linked);
      const labels = [...svg.matchAll(/<text class="suiren-node-label[^"]*"[^>]*>([^<]*)</g)];
      const repair = labels.find((m) => m[1] === "Repair")[0];
      assert.match(repair, new RegExp(`fill="${DEFAULT_COLORS.link}" text-decoration="underline"`));
      const start = labels.find((m) => m[1] === "Start")[0];
      assert.doesNotMatch(start, /underline/);
      assert.match(render(linked, { theme: "dark" }), new RegExp(`fill="${DARK_COLORS.link}"`));
      assert.match(render(linked, { colors: MONOCHROME_COLORS }), /fill="#000000" text-decoration="underline"/);
    });

    it("switches the link color in the auto theme", () => {
      assert.match(render(linked, { theme: "auto" }), new RegExp(`\\.suiren-link \\.suiren-node-label \\{ fill: ${DARK_COLORS.link}; \\}`));
    });

    it("keeps unlinked diagrams free of <a> elements", () => {
      assert.doesNotMatch(render("A = Lane\nA: X --> A: Y"), /<a /);
    });
  });

  describe("bar crossings (DD-036)", () => {
    const source = `A = Sales
B = Legal
C = Finance
A: (Order) --> A: [= Split =]
B: Review --> B: Sign
A: Order --> B: Review
A: [= Split =] --> A: Ship
A: [= Split =] --> C: Credit
A: Ship --> A: [= Join =]
C: Credit --> A: [= Join =]
B: Review --> A: [= Join =]
A: [= Join =] --> A: ((Done))`;

    it("routes an arrow straight through another step's bar and leaves a gap there", () => {
      const result = layout(parse(source));
      const edge = result.edges.find((e) => e.source === "B:Review" && e.target === "A:Join");
      const split = result.nodes.find((n) => n.id === "A:Split");
      const points = [edge.from, ...edge.waypoints, edge.to];
      const crossing = points.some(
        (p, i) => i > 0 && p.x === points[i - 1].x && Math.min(p.y, points[i - 1].y) < split.y && Math.max(p.y, points[i - 1].y) > split.y
      );
      assert.ok(crossing, "the arrow crosses the fork bar");
      const svg = render(source);
      const bar = svg.slice(svg.indexOf("<!-- Parallel: Split -->"), svg.indexOf("<!--", svg.indexOf("<!-- Parallel: Split -->") + 5));
      assert.strictEqual((bar.match(/class="suiren-node suiren-parallel"/g) ?? []).length, 2);
      assert.strictEqual((bar.match(/<title>Split<\/title>/g) ?? []).length, 1);
    });

    it("keeps bars whole when nothing crosses them", () => {
      const svg = render("A = L\nB = M\nA: [= F =] --> A: X\nA: [= F =] --> B: Y");
      assert.strictEqual((svg.match(/class="suiren-node suiren-parallel"/g) ?? []).length, 1);
    });
  });

  describe("ink style (DD-026)", () => {
    const source = "A = Lane\nB = Lane B\nA: (Start) --> A: Step --> A: <Ok?>\nA: <Ok?> --yes--> B: [(DB)] --> B: ((End))\nA: <Ok?> --no--> B: [/Doc/] --> B: ((End))";

    it("draws a hard shadow below every outlined node by default", () => {
      const svg = render(source);
      const shadows = svg.match(/class="suiren-node-shadow"[^>]*transform="translate\(3 3\)" fill="#d1d9e0"/g) ?? [];
      assert.strictEqual(shadows.length, 6);
    });

    it("draws no shadows when the shadow color is none", () => {
      assert.doesNotMatch(render(source, { colors: { shadow: "none" } }), /suiren-node-shadow/);
    });

    it("draws start and end nodes dark with light text", () => {
      const svg = render(source);
      assert.match(svg, new RegExp(`class="suiren-node suiren-start"[^>]*fill="${DEFAULT_COLORS.terminalFill}"`));
      assert.match(svg, new RegExp(`class="suiren-node-label suiren-terminal-label"[^>]*fill="${DEFAULT_COLORS.terminalText}"[^>]*>Start<`));
      assert.match(svg, new RegExp(`class="suiren-terminal-ring"[^>]*stroke="${DEFAULT_COLORS.terminalText}"`));
    });

    it("tops each lane with a title rule and separates lanes with dashed lines", () => {
      const svg = render(source);
      assert.strictEqual((svg.match(/class="suiren-lane-tab"/g) ?? []).length, 2);
      assert.strictEqual((svg.match(/class="suiren-separator"[^>]*stroke-dasharray/g) ?? []).length, 1);
    });

    it("needs no hue: the default palette is grays plus the link color", () => {
      const hues = Object.entries(DEFAULT_COLORS)
        .filter(([key]) => key !== "link")
        .map(([, hex]) => {
          const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
          return Math.max(r, g, b) - Math.min(r, g, b);
        });
      assert.ok(Math.max(...hues) <= 24, `saturation spread ${Math.max(...hues)}`);
    });

    it("marks linked nodes with a badge, not only with color", () => {
      const svg = render("A = L\nA: <Q> --> A: (S) --> A: X\nlink A: <Q> = q.svg\nlink A: (S) = s.svg\nlink A: X = x.svg");
      assert.strictEqual((svg.match(/class="suiren-link-icon"/g) ?? []).length, 3);
    });
  });

  describe("interaction markup (DD-027)", () => {
    const source = "A = Lane\nB = Other\nA: Start --> B: <Check?> --ok--> A: Done\nB: <Check?> --> B: Fix";

    it("groups every node and edge with its identity", () => {
      const svg = render(source);
      assert.match(svg, /<g class="suiren-node-group" data-key="n0" data-id="A:Start">/);
      assert.match(svg, /<g class="suiren-node-group" data-key="n1" data-id="B:Check\?">/);
      assert.match(svg, /<g class="suiren-edge-group" data-from="n1" data-to="n2">/);
      assert.strictEqual((svg.match(/class="suiren-edge-group"/g) ?? []).length, 3);
    });

    it("escapes node IDs in attributes", () => {
      assert.match(render('A = L\nA: Say "hi" & <go> --> A: X'), /data-id="A:Say &quot;hi&quot; &amp; &lt;go&gt;"/);
    });

    it("adds no style and no focus targets unless asked", () => {
      const svg = render(source);
      assert.doesNotMatch(svg, /tabindex/);
      assert.doesNotMatch(svg, /<style>/);
    });

    it("adds a scoped hover and focus style and focusable nodes when interactive", () => {
      const svg = render(source, { interactive: true, idPrefix: "d" });
      assert.strictEqual((svg.match(/tabindex="0"/g) ?? []).length, 4);
      assert.match(svg, /#d:has\(\[data-key="n1"\]:hover\) :is\(\[data-from="n1"\], \[data-to="n1"\]\) \.suiren-edge \{ stroke-width: 3; \}/);
      assert.match(svg, /#d:has\(\[data-key="n1"\]:focus-within\) \[data-path~="n1"\] \{ opacity: 1; \}/);
      const style = svg.slice(svg.indexOf("<style>"), svg.indexOf("</style>"));
      for (const line of style.split("\n").map((l) => l.trim()).filter((l) => l.includes("{"))) {
        // A rule inside a media query (reduced motion, DD-073) is scoped like any other
        const rule = line.replace(/^@media \([^)]*\) \{\s*/, "");
        // every selector of its list (a comma inside parentheses separates no selectors)
        for (const selector of rule.slice(0, rule.indexOf("{")).split(/,(?![^()]*\))/)) {
          assert.ok(selector.trim().startsWith("#d"), `unscoped rule: ${line}`);
        }
      }
      // Emphasis by weight and fading only, never by color
      assert.doesNotMatch(style, /fill|stroke:|color/);
    });

    it("lists for every step and arrow the steps whose path includes it (DD-031)", () => {
      const svg = render(source, { interactive: true });
      const attr = (re) => svg.match(re)?.[1];
      // Start, Check? lead to everything; Done and Fix are separate branches
      assert.strictEqual(attr(/data-from="n0" data-to="n1" data-path="([^"]*)"/), "n0 n1 n2 n3");
      assert.strictEqual(attr(/data-from="n1" data-to="n2" data-path="([^"]*)"/), "n0 n1 n2");
      assert.strictEqual(attr(/data-from="n1" data-to="n3" data-path="([^"]*)"/), "n0 n1 n3");
      assert.strictEqual(attr(/data-key="n2" data-id="A:Done" data-path="([^"]*)"/), "n0 n1 n2");
      assert.strictEqual(attr(/data-key="n3" data-id="B:Fix" data-path="([^"]*)"/), "n0 n1 n3");
      assert.doesNotMatch(render(source), /data-path/);
    });

    it("leaves loops out of traced paths", () => {
      const svg = render("A = L\nA: X --> A: Y --> A: Z\nA: Z --> A: X", { interactive: true });
      // A loop carries no data-path (and, like every arrow, is left to the steps' descriptions)
      assert.match(svg, /<g class="suiren-edge-group" data-from="n2" data-to="n0" aria-hidden="true">/);
      assert.match(svg, /data-key="n1" data-id="A:Y" data-path="n0 n1 n2"/);
    });

    it("gives arrows a wide invisible hit area only when interactive", () => {
      assert.doesNotMatch(render(source), /suiren-edge-hit/);
      const svg = render(source, { interactive: true });
      const hits = svg.match(/<path class="suiren-edge-hit" d="[^"]+" fill="none" stroke="transparent" stroke-width="12" pointer-events="stroke" \/>/g) ?? [];
      assert.strictEqual(hits.length, 3);
    });

    it("names and describes every step for screen readers when interactive (DD-045)", () => {
      const svg = render(source, { interactive: true, idPrefix: "d" });
      // A figure whose parts can be read one by one
      assert.match(svg, /role="figure" aria-labelledby="d-title" aria-describedby="d-desc">/);
      assert.match(
        svg,
        /data-key="n1" data-id="B:Check\?" data-path="[^"]+" tabindex="0" role="img" aria-roledescription="decision" aria-label="Check\?" aria-describedby="d-step1">\n  <desc id="d-step1">Lane: Other\. Comes from: Start\. Goes to: Done if ok; Fix\. Its path: 1 step before, 2 after\.<\/desc>/
      );
      assert.match(svg, /<desc id="d-step0">Lane: Lane\. First step\. Goes to: Check\? Its path: 3 steps after\.<\/desc>/);
      assert.match(svg, /<desc id="d-step3">Lane: Other\. Comes from: Check\? Last step\./);
      // Arrows are named by the steps, so screen readers skip them
      assert.strictEqual((svg.match(/<g class="suiren-edge-group"[^>]* aria-hidden="true">/g) ?? []).length, 3);
    });

    it("keeps a static diagram one image", () => {
      const svg = render(source, { idPrefix: "d" });
      assert.match(svg, /role="img" aria-labelledby="d-title d-desc">/);
      assert.doesNotMatch(svg, /aria-roledescription|aria-hidden|d-step0|lang=/);
    });

    it("describes a linked step through its link", () => {
      const svg = render("A = L\nA: X --> A: Y\nlink A: Y = y.svg", { interactive: true, idPrefix: "d" });
      assert.match(svg, /<g class="suiren-node-group" data-key="n1" data-id="A:Y" data-path="n0 n1">\n  <desc id="d-step1">/);
      assert.match(svg, /<a class="suiren-link" href="y.svg" aria-describedby="d-step1">/);
    });

    it("tells forks from joins and shortens long lists", () => {
      const parts = Array.from({ length: 15 }, (_, k) => `A: Go --> A: [= Split =]\nA: [= Split =] --> B: Part ${k} --> A: [= Kit =]`).join("\n");
      const svg = render(`A = L\nB = M\n${parts}\nA: [= Kit =] --> A: Done`, { interactive: true, idPrefix: "d" });
      assert.match(svg, /aria-roledescription="fork" aria-label="Split"/);
      assert.match(svg, /aria-roledescription="join" aria-label="Kit"/);
      assert.match(svg, /Comes from: Part 0; Part 1; [^<]*Part 11; and 3 more\./);
    });

    it("writes generated text in Japanese with locale ja", () => {
      const svg = render(source, { interactive: true, idPrefix: "d", locale: "ja" });
      assert.match(svg, / lang="ja">/);
      assert.match(svg, /<title id="d-title">スイムレーン図<\/title>/);
      assert.match(svg, /<desc id="d-desc">スイムレーン図：2 レーン（「Lane」、「Other」）、4 ステップ、矢印 3 本。<\/desc>/);
      assert.match(svg, /aria-roledescription="分岐"/);
      assert.match(svg, /<desc id="d-step1">レーン「Other」。前のステップ：「Start」。次のステップ：「ok」の場合は「Done」、「Fix」。経路：前に 1 ステップ、後に 2 ステップ。<\/desc>/);
      assert.throws(() => render(source, { locale: "fr" }), RangeError);
    });

    it("marks the texts of a diagram with kana as Japanese, and only them (DD-117)", () => {
      const texts = (svg) => svg.match(/<text [^>]*>/g) ?? [];
      // Kana anywhere make the Han text of the whole diagram Japanese, lane names too
      const ja = render("A = 経理部\nB = 倉庫\nA: 請求 --> B: 出荷する", { idPrefix: "d" });
      assert.ok(texts(ja).length >= 4 && texts(ja).every((t) => / lang="ja"/.test(t)), texts(ja).join("\n"));
      // The root keeps no language, so the English summary is read as English
      assert.doesNotMatch(ja.match(/<svg [^>]*>/)[0], /lang=/);
      assert.match(ja, /<desc id="d-desc">Swimlane diagram with 2 lanes/);
      // Without kana nothing is marked: Han alone may be Chinese
      assert.doesNotMatch(render("A = 经理\nA: 请求 --> A: 发货", { idPrefix: "d" }), /lang=/);
      assert.doesNotMatch(render(source, { idPrefix: "d" }), /lang=/);
      // With the Japanese locale the root says it once
      const root = render("A = 経理部\nA: 請求 --> A: 出荷する", { idPrefix: "d", locale: "ja" });
      assert.strictEqual((root.match(/lang="ja"/g) ?? []).length, 1);
      // Android, ChromeOS, and Linux name their Japanese font so
      assert.match(ja, /font-family="[^"]*&#39;Noto Sans JP&#39;, &#39;Noto Sans CJK JP&#39;, &#39;Yu Gothic UI&#39;/);
    });

    it("reads names with commas, parentheses and questions apart in English (DD-045)", () => {
      const src = "A = Sales\nB = Warehouse, main\nA: (Order) --> A: <In stock (now)?>\nA: <In stock (now)?> --yes (reserved)--> B: Pick, pack\nA: <In stock (now)?> --no--> A: Reorder\nA: Reorder --> A: <In stock (now)?>\nB: Pick, pack --> B: ((Shipped))";
      const svg = render(src, { interactive: true, idPrefix: "d" });
      const descs = [...svg.matchAll(/<desc id="[^"]+">([^<]*)<\/desc>/g)].map((m) => m[1]);
      // The lanes in a list apart by semicolons, in a sentence of their own
      assert.strictEqual(descs[0], "Swimlane diagram with 2 lanes: Sales; Warehouse, main. 5 steps and 5 connections.");
      // The way out with its answer after the step, the way in with the answer it came by
      assert.ok(descs.some((d) => d.includes("Goes to: Pick, pack if yes (reserved); Reorder if no.")), descs.join("\n"));
      assert.ok(descs.some((d) => d.includes("Comes from: In stock (now)? answered yes (reserved).")), descs.join("\n"));
      // A loop, and no count of zero
      assert.ok(descs.some((d) => d.includes("Comes from: Order; Reorder, looping back.")), descs.join("\n"));
      assert.ok(descs.some((d) => d.includes("Goes to: back to In stock (now)?")), descs.join("\n"));
      assert.ok(descs.every((d) => !/\b0 steps?\b|\([^)]*\(/.test(d.replace(/\(now\)|\(reserved\)/g, ""))), descs.join("\n"));
      // A group is a sentence of its own, in the summary and in a step
      const grouped = render("A = Sales\nB = Stock, main\nC = Carrier\ngroup A, B = Our company (HQ)\nA: x --> B: y --> C: z", { interactive: true, idPrefix: "g" });
      assert.match(grouped, /<desc id="g-desc">Swimlane diagram with 3 lanes: Sales; Stock, main; Carrier\. Group Our company \(HQ\): Sales; Stock, main\. 3 steps and 2 connections\.<\/desc>/);
      assert.match(grouped, /<desc id="g-step1">Lane: Stock, main\. Group: Our company \(HQ\)\. Comes from: x\./);
    });

    it("adds no full stop after a name that already ends a sentence", () => {
      const src = "A = Lane\nA: Start --> A: <In stock?> --> A: Go!\nA: <In stock?> --> A: Wait.\nA: Start --> A: 在庫は？\nA: 在庫は？ --> A: 完了！";
      const en = render(src, { interactive: true, idPrefix: "d" });
      assert.match(en, /Goes to: In stock\?; 在庫は？ Its path/);
      assert.match(en, /Comes from: Start\. Goes to: Go!; Wait\. Its path/);
      assert.match(en, /Comes from: In stock\? Last step\./);
      assert.doesNotMatch(en, /[?!？！]\./);
      const ja = render(src, { interactive: true, idPrefix: "d", locale: "ja" });
      assert.match(ja, /次のステップ：「In stock\?」、「在庫は？」。経路/);
      assert.match(ja, /前のステップ：「Start」。次のステップ：「Go!」、「Wait\.」。経路/);
      assert.match(ja, /前のステップ：「在庫は？」。最後のステップ。/);
      assert.doesNotMatch(ja, /[?!？！]。/);
    });

    it("marks horizontal diagrams for keyboard navigation", () => {
      assert.match(render(`swimlane horizontal\n${source}`), / data-orientation="horizontal">/);
      assert.doesNotMatch(render(source), /data-orientation/);
    });

    it("leaves linked nodes to their link for focus", () => {
      const svg = render("A = L\nA: X --> A: Y\nlink A: Y = y.svg", { interactive: true });
      assert.strictEqual((svg.match(/tabindex="0"/g) ?? []).length, 1);
    });
  });

  describe("themes (DD-021)", () => {
    const source = "A = Customer\nB = Sales\nA: (Start) --> B: <Check?>\nB: <Check?> --Yes--> B: ((Done))";

    it("uses the light palette by default", () => {
      const svg = render(source);
      assert.match(svg, /class="suiren-diagram suiren-theme-light"/);
      assert.ok(svg.includes(`fill="${DEFAULT_COLORS.decisionFill}"`));
      assert.ok(!svg.includes("<style>"));
    });

    it("uses the dark palette with theme dark", () => {
      const svg = render(source, { theme: "dark" });
      assert.ok(svg.includes(`fill="${DARK_COLORS.laneFill}"`));
      assert.ok(svg.includes(`fill="${DARK_COLORS.decisionFill}"`));
      assert.ok(svg.includes(`stroke="${DARK_COLORS.edgeStroke}"`));
      assert.ok(!svg.includes(`fill="${DEFAULT_COLORS.decisionFill}"`));
    });

    it("applies darkColors overrides in dark mode", () => {
      const svg = render(source, { theme: "dark", darkColors: { decisionFill: "#334455" } });
      assert.ok(svg.includes('fill="#334455"'));
    });

    it("embeds a scoped dark-mode style with theme auto", () => {
      const svg = render(source, { theme: "auto", idPrefix: "fig 1" });
      assert.match(svg, /<svg [^>]*id="fig-1"/, "prefix is sanitized");
      const style = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
      assert.match(style, /@media \(prefers-color-scheme: dark\)/);
      // Every selector is scoped to this diagram
      const selectors = style
        .split("\n")
        .filter((line) => line.includes("{") && !line.includes("@media"))
        .flatMap((line) => line.split("{")[0].split(","))
        .map((sel) => sel.trim());
      assert.ok(selectors.length >= 10);
      assert.ok(selectors.every((sel) => sel.startsWith("#fig-1 ")), selectors.join(" | "));
      assert.ok(style.includes(DARK_COLORS.laneFill));
      // Light colors stay in the attributes
      assert.ok(svg.includes(`fill="${DEFAULT_COLORS.laneFill}"`));
    });

    it("gives every colored element a class the dark style can target", () => {
      const svg = render(
        "A = Lane\nB = Lane B\nA: (S) --> A: [/Doc/] --> A: [(DB)] --> A: [= Fork =]\nA: [= Fork =] --> A: [[ Sub ]]\nA: [= Fork =] --> B: X\nA: [[ Sub ]] --> A: ((E))\nB: X --> A: ((E))",
        { theme: "auto" }
      );
      const body = svg.slice(svg.indexOf("</style>"));
      for (const m of body.matchAll(/<(rect|line|path|polygon|ellipse|text)\b([^>]*)>/g)) {
        const attrs = m[2];
        if (/(fill|stroke)="#/.test(attrs)) {
          assert.match(attrs, /class="suiren-/, `unclassed <${m[1]}${attrs}>`);
        }
      }
    });

    it("uses a Markdown-like sans-serif font stack by default", () => {
      const svg = render(source);
      assert.match(svg, /font-family="-apple-system, [^"]*sans-serif"/);
    });
  });
});

describe("horizontal lanes (DD-043)", () => {
  const source = "swimlane horizontal\nA = Customer\nB = Sales department\nA: Order --> B: [= Check =]\nB: [= Check =] --> B: Stock\nB: [= Check =] --> A: Credit\nB: Stock --> B: [= Done =]\nA: Credit --> B: [= Done =]\nB: [= Done =] --> A: ((Shipped))";

  it("draws lanes as rows with their names in a column at the left", () => {
    const result = layout(parse(source));
    const svg = render(source);
    const header = result.headerHeight;
    assert.match(svg, new RegExp(`<rect class="suiren-lane-header" x="0" y="${result.lanes[1].y}" width="${header}" height="${result.lanes[1].height}"`));
    // The rule beside the title is vertical, the line between rows horizontal
    assert.match(svg, new RegExp(`<rect class="suiren-lane-tab" x="${header - 4}" y="[\\d.]+" width="4"`));
    assert.match(svg, new RegExp(`<line class="suiren-separator" x1="${header}" y1="${result.lanes[1].y}" x2="[\\d.]+" y2="${result.lanes[1].y}"`));
    // Bars stand upright
    const bar = result.nodes.find((n) => n.type === "parallel");
    assert.ok(bar.height > bar.width);
  });

  it("splits a header column and a body for the scroll box", () => {
    const result = layout(parse(source));
    const header = renderLayout(result, { part: "header", idPrefix: "h" });
    const body = renderLayout(result, { part: "body", idPrefix: "b" });
    assert.match(header, new RegExp(`width="${result.headerHeight}" height="${result.height}" viewBox="0 0 ${result.headerHeight} ${result.height}"`));
    assert.match(body, new RegExp(`viewBox="${result.headerHeight} 0 ${result.width - result.headerHeight} ${result.height}"`));
  });
});

describe("line kinds and legend (DD-048)", () => {
  const source = "A = L\nB = M\nA: (Go) ==> B: Build ..> A: Notify --- B: [(Log)]\nB: Build <--> A: Sync\nA: Notify --> A: ((End))";
  const svg = render(source, { idPrefix: "k" });
  const pathOf = (cls) => [...svg.matchAll(/<path class="(suiren-edge[^"]*)" d="([^"]+)"[^>]*\/>/g)].filter((m) => m[1].split(" ").includes(cls));

  it("draws thick, dotted, headless, and two-way arrows with their own classes and heads", () => {
    const thick = pathOf("suiren-edge-thick")[0][0];
    assert.match(thick, /stroke-width="3"/);
    assert.match(thick, /marker-end="url\(#k-arrowhead-thick\)"/);
    const dotted = pathOf("suiren-edge-dotted")[0][0];
    assert.match(dotted, /stroke-dasharray="1 3.5" stroke-linecap="round"/);
    const headless = pathOf("suiren-edge-headless")[0][0];
    assert.doesNotMatch(headless, /marker/);
    const both = pathOf("suiren-edge-both")[0][0];
    assert.match(both, /marker-end="url\(#k-arrowhead\)" marker-start="url\(#k-arrowhead-start\)"/);
    for (const id of ["k-arrowhead", "k-arrowhead-start", "k-arrowhead-thick"]) assert.match(svg, new RegExp(`<marker id="${id}"`));
    assert.doesNotMatch(svg, /k-arrowhead-thick-start/);
  });

  it("ends a thick line under its head, so the tip is not blunt", () => {
    const result = layout(parse(source));
    const e = result.edges.find((x) => x.line === "thick");
    const d = pathOf("suiren-edge-thick")[0][2];
    const [, x, y] = /L (-?[\d.]+) (-?[\d.]+)$/.exec(d);
    assert.strictEqual(Math.abs(Number(x) - e.to.x) + Math.abs(Number(y) - e.to.y), 4);
  });

  it("defines only the plain arrowhead when no other kind is used", () => {
    const plain = render("A = L\nA: a --> A: b", { idPrefix: "p" });
    assert.strictEqual((plain.match(/<marker /g) || []).length, 1);
  });

  it("draws a legend under the diagram and makes room for it", () => {
    const base = "A = L\nA: a ..> A: b ==> A: c";
    const without = render(base);
    const withLegend = render(`${base}\nlegend ..> = Messages\nlegend ==> = Material\nlegend <--> = Exchange`);
    const height = (s) => Number(/<svg[^>]* height="([\d.]+)"/.exec(s)[1]);
    assert.ok(height(withLegend) > height(without));
    assert.match(withLegend, /<g class="suiren-legend">/);
    assert.match(withLegend, /<text class="suiren-legend-text"[^>]*>Messages<\/text>/);
    assert.match(withLegend, /marker-start=/); // the legend's two-way sample
    assert.doesNotMatch(without, /suiren-legend/);
  });

  it("wraps a long legend into rows", () => {
    const entries = Array.from({ length: 8 }, (_, i) => `legend --> = Meaning number ${i} with words`).join("\n");
    const svg2 = render(`A = L\nA: a --> A: b\n${entries}`);
    const ys = new Set([...svg2.matchAll(/<text class="suiren-legend-text" x="[\d.]+" y="([\d.]+)"/g)].map((m) => m[1]));
    assert.ok(ys.size > 1);
  });
});

describe("loops keep their kind (DD-048)", () => {
  it("dashes only plain arrows that loop back", () => {
    const svg = render("A = L\nA: a --> A: b --> A: c\nA: c --> A: a\nA: c ..> A: b\nA: c --- A: a\nA: c ==> A: b");
    const classes = [...svg.matchAll(/<path class="(suiren-edge[^"]*)"/g)].map((m) => m[1]);
    assert.strictEqual(classes.filter((c) => c.includes("suiren-edge-loop")).length, 1);
    assert.ok(classes.some((c) => c.includes("suiren-edge-dotted")));
    assert.ok(classes.some((c) => c.includes("suiren-edge-thick")));
    assert.ok(classes.some((c) => c === "suiren-edge suiren-edge-headless"));
  });
});

describe("timers and messages (DD-048)", () => {
  it("parses [@ @] and [> >] and draws a clock and an envelope", () => {
    const parsed = parse("A = L\nA: [@ Wait 4 h @] --> A: [> Order received >]");
    assert.deepStrictEqual(parsed.nodes.map((n) => [n.label, n.type]), [["Wait 4 h", "timer"], ["Order received", "message"]]);
    const svg = render("A = L\nA: [@ Wait 4 h @] --> A: [> Order received >]");
    assert.match(svg, /<rect class="suiren-node suiren-timer"/);
    assert.match(svg, /<rect class="suiren-node suiren-message"/);
    assert.match(svg, /<circle class="suiren-node-detail"/);
    // The box makes room for the icon
    const plain = layout(parse("A = L\nA: Wait 4 h")).nodes[0];
    const timer = layout(parsed).nodes[0];
    assert.ok(timer.width > plain.width);
  });

  it("announces them as timers and messages", () => {
    const svg = render("A = L\nA: [@ Wait @] --> A: [> Sent >]", { interactive: true, locale: "ja" });
    assert.match(svg, /aria-roledescription="タイマー"/);
    assert.match(svg, /aria-roledescription="メッセージ"/);
  });
});

describe("well-formed XML whatever the names are (DD-059)", () => {
  const SHAPES = ["a--b", "<a--b>", "(a--b)", "((a--b))", "[= a--b =]", "[[ a--b ]]", "[(a--b)]", "[/a--b/]", "[@ a--b @]", "[> a--b >]"];

  it("keeps a double hyphen in a lane name out of the comments, in both orientations", () => {
    for (const options of [{}, { orientation: "horizontal" }, { interactive: true, theme: "auto" }]) {
      const svg = render("A = Sales -- East\nB = --\nA: x --> B: y", options);
      assert.deepStrictEqual(xmlProblems(svg), [], JSON.stringify(options));
      // The name itself is drawn as written
      assert.ok(svg.includes(">Sales -- East<"), "lane title is drawn");
    }
  });

  it("keeps a double hyphen in a step name out of the comments, for every shape", () => {
    for (const shape of SHAPES) {
      const svg = render(`A = Lane\nA: ${shape}\nA: tail--\nA: x --> A: y-`);
      assert.deepStrictEqual(xmlProblems(svg), [], shape);
      assert.ok(svg.includes("a--b"), `${shape}: the name is drawn`);
    }
  });

  it("leaves characters XML does not allow out of names, labels, and options", () => {
    const bad = ["\u0000", "\u0001", "\u0008", "\u000B", "\u000C", "\u001F", "\uFFFE", "\uFFFF", "\uD83D"];
    for (const c of bad) {
      const svg = render(`A = La${c}ne\nA: st${c}ep --la${c}bel--> A: (e${c}nd)\nlegend --> = Me${c}aning`, {
        title: `ti${c}tle`,
        description: `de${c}sc`,
        interactive: true,
      });
      assert.deepStrictEqual(xmlProblems(svg), [], `U+${c.codePointAt(0).toString(16)}`);
    }
  });
});

describe("phases (DD-075)", () => {
  const source = "A = Sales\nB = Stock\nA: (Start) --> A: Ask\nphase Plan\nA: Ask --> A: Check --> B: Reserve\nphase Do & <deliver>\nB: Reserve --> B: Pick --> A: Bill";
  const result = layout(parse(source));
  const svg = renderLayout(result, { idPrefix: "p" });
  const phases = /<g class="suiren-phases">([\s\S]*?)\n  <\/g>/.exec(svg)?.[1] ?? "";

  it("draws a band for the titles, a line where a phase begins, and each title beside a rule", () => {
    const [plan, deliver] = result.phases;
    const band = result.phaseHeaderSize;
    assert.strictEqual(result.offsetX, -band);
    // The band at the left, from the top of the drawing to its bottom
    assert.ok(phases.includes(`<rect class="suiren-phase-header" x="${-band}" y="0" width="${band}" height="${result.height}" fill="#ffffff" />`), phases);
    // A line across everything where each phase begins: both begin below other steps
    assert.deepStrictEqual(
      [...phases.matchAll(/<line class="suiren-phase-line" x1="(-?[\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="#d1d9e0" stroke-width="1" \/>/g)].map((m) => m.slice(1).map(Number)),
      [plan, deliver].map((p) => [-band, p.start, result.width, p.start])
    );
    // A thick rule as long as the band, on the side of the lanes
    assert.deepStrictEqual(
      [...phases.matchAll(/<rect class="suiren-phase-rule" x="(-?[\d.]+)" y="([\d.]+)" width="4" height="([\d.]+)" fill="#1f2328" \/>/g)].map((m) => m.slice(1).map(Number)),
      [plan, deliver].map((p) => [-4, p.start + 8, p.size - 16])
    );
    // The title in the middle of the column, at the beginning of the band
    assert.ok(phases.includes(`<text class="suiren-phase-title" x="${-band + (band - 4) / 2}" y="${plan.start + 12 + 9 + 4.9}" font-family=`), phases);
    assert.match(phases, /font-size="14" font-weight="bold" fill="#1f2328" text-anchor="middle">Plan<\/text>/);
    // Before the arrows and the steps, which lie over the lines
    assert.ok(svg.indexOf('class="suiren-phases"') > svg.lastIndexOf('class="suiren-lane-title"') && svg.indexOf('class="suiren-phases"') < svg.indexOf('class="suiren-edge-group"'));
  });

  it("writes names that are hard on XML, and wraps long ones", () => {
    assert.ok(phases.includes("<!-- Phase: Do &amp; &lt;deliver&gt; -->"), phases);
    assert.match(phases, /<text class="suiren-phase-title" [^>]*><title>Do &amp; &lt;deliver&gt;<\/title><tspan x="-?[\d.]+" y="[\d.]+">Do &amp;<\/tspan><tspan x="-?[\d.]+" y="[\d.]+">&lt;deliver&gt;<\/tspan><\/text>/);
    const hard = render("A = a\nphase a -- b --> c\nA: x\nphase <!-- c -->\nA: x --> A: y");
    assert.deepStrictEqual(xmlProblems(hard), []);
    assert.match(hard, /-&gt; c<\/t(span|ext)>/);
  });

  it("draws no line where the first phase begins right below the lane names", () => {
    const first = render("A = a\nphase One\nA: x\nphase Two\nA: x --> A: y");
    assert.strictEqual(first.match(/class="suiren-phase-line"/g).length, 1);
    assert.strictEqual(first.match(/class="suiren-phase-title"/g).length, 2);
    assert.strictEqual(first.match(/class="suiren-phase-header"/g).length, 1);
  });

  it("draws nothing for a diagram without phases, or with phases that have no steps", () => {
    for (const text of ["A = a\nA: x --> A: y", "A = a\nA: x --> A: y\nphase Late"]) {
      const plain = render(text, { theme: "auto" });
      assert.doesNotMatch(plain, /suiren-phase/);
    }
  });

  it("puts the titles above their bands when lanes are rows", () => {
    const rows = layout(parse(source), { orientation: "horizontal" });
    const drawn = renderLayout(rows, { idPrefix: "p" });
    const band = rows.phaseHeaderSize;
    const [plan] = rows.phases;
    assert.strictEqual(rows.offsetY, -band);
    assert.match(drawn, new RegExp(`viewBox="0 ${-band} ${rows.width} ${rows.height + band}"`));
    assert.ok(drawn.includes(`<rect class="suiren-phase-header" x="0" y="${-band}" width="${rows.width}" height="${band}" fill="#ffffff" />`), drawn.slice(0, 3000));
    assert.ok(drawn.includes(`<line class="suiren-phase-line" x1="${plan.start}" y1="${-band}" x2="${plan.start}" y2="${rows.height}" stroke=`));
    assert.ok(drawn.includes(`<rect class="suiren-phase-rule" x="${plan.start + 8}" y="-4" width="${plan.size - 16}" height="4" fill=`));
    // From the beginning of the band, the last line on the rule
    const lines = rows.phases.map((p) => (p.titleLines ?? [p.name]).length);
    assert.ok(drawn.includes(`<text class="suiren-phase-title" x="${plan.start + 12}" y="${-4 - 12 - lines[0] * 18 + 9 + 4.9}" font-family=`), drawn.slice(0, 3000));
    assert.match(drawn, /text-anchor="start">Plan<\/text>/);
    // A name of one line beside one of three: on the rule too, not at the top of the strip
    const tall = layout(parse("A = a\nphase One\nA: x\nphase A phase with a very long title that does not fit above one step\nA: x --> A: y"), { orientation: "horizontal" });
    assert.strictEqual(tall.phases[1].titleLines.length, 3);
    assert.strictEqual(tall.phaseHeaderSize, 3 * 18 + 2 * 12 + 4);
    const strip = renderLayout(tall, { idPrefix: "p" });
    assert.ok(strip.includes(`<text class="suiren-phase-title" x="${tall.phases[0].start + 12}" y="${-4 - 12 - 18 + 9 + 4.9}" font-family=`), strip.slice(0, 3000));
    assert.ok(strip.includes(`<tspan x="${tall.phases[1].start + 12}" y="${-4 - 12 - 3 * 18 + 9 + 4.9}">A phase with a very</tspan>`), strip.slice(0, 3000));
  });

  it("follows the reader's colors with the automatic theme", () => {
    const auto = render(source, { theme: "auto" });
    for (const block of ["prefers-color-scheme: dark", "forced-colors: active"]) {
      const rules = new RegExp(`@media \\(${block}\\) \\{([\\s\\S]*?)\\n    \\}`).exec(auto)[1];
      for (const cls of ["suiren-phase-header { fill:", "suiren-phase-title { fill:", "suiren-phase-rule { fill:", "suiren-phase-line { stroke:"]) assert.ok(rules.includes(cls), `${block}: ${cls}`);
    }
    assert.match(auto, /forced-colors: active[\s\S]*\.suiren-phase-title \{ fill: CanvasText; \}/);
    const dark = render(source, { theme: "dark" });
    assert.match(dark, /<rect class="suiren-phase-header" [^>]*fill="#0d1117"/);
    assert.match(dark, /<text class="suiren-phase-title" [^>]*fill="#f0f6fc"/);
  });

  it("shows the band's corner in the header part and the titles in the body", () => {
    const header = renderLayout(result, { part: "header", idPrefix: "h" });
    const body = renderLayout(result, { part: "body", idPrefix: "b" });
    const band = result.phaseHeaderSize;
    assert.match(header, new RegExp(`viewBox="${-band} 0 ${result.width + band} ${result.headerHeight}"`));
    assert.strictEqual(header.match(/suiren-phase-header/g).length, 1);
    assert.doesNotMatch(header, /suiren-phase-(title|line|rule)/);
    assert.strictEqual(body.match(/suiren-phase-title/g).length, 2);
  });

  it("names the phases in the description, and each step's phase for screen readers", () => {
    assert.match(svg, /<desc id="p-desc">Swimlane diagram with 2 lanes: Sales; Stock\. 2 phases: Plan; Do &amp; &lt;deliver&gt;\. 6 steps and 5 connections\.<\/desc>/);
    const interactive = render(source, { interactive: true, idPrefix: "p" });
    assert.match(interactive, /<desc id="p-step2">Lane: Sales\. Phase: Plan\. Comes from: Ask\. Goes to: Reserve\./);
    // A step above the first phase has none
    assert.match(interactive, /<desc id="p-step1">Lane: Sales\. Comes from: Start\. Goes to: Check\./);
    const ja = render(source, { interactive: true, idPrefix: "p", locale: "ja" });
    assert.match(ja, /<desc id="p-desc">スイムレーン図：2 レーン（「Sales」、「Stock」）、2 フェーズ（「Plan」、「Do &amp; &lt;deliver&gt;」）、6 ステップ、矢印 5 本。<\/desc>/);
    assert.match(ja, /<desc id="p-step2">レーン「Sales」。フェーズ「Plan」。前のステップ：「Ask」。/);
    assert.match(render("A = a\nphase Only\nA: x", { idPrefix: "p" }), /1 lane: a\. 1 phase: Only\. 1 step and 0 connections\./);
  });

  it("keeps connector tags out of the band of the titles", () => {
    // A way back longer than a screen is drawn as two tags (DD-049). It leaves
    // its steps on the side of the band, where the tags would lie on the names
    const steps = Array.from({ length: 14 }, (_, i) => `A: s${i}`).join(" --> ");
    const text = `swimlane screen\nA = a\nB = b\nphase One\n${steps}\nA: s0 --> B: x\nphase Two\nA: s13 --> A: t --> A: s0\nA: t --> B: y`;
    const tagsOf = (laid, axis) => {
      const back = laid.edges.find((e) => e.connector);
      const t = laid.nodes.find((n) => n.id === "A:t");
      // The stubs leave on the side of the band
      assert.ok(back && back.from[axis] < t[axis], JSON.stringify(back));
      return [...renderLayout(laid).matchAll(/<rect class="suiren-connector-tag" x="(-?[\d.]+)" y="(-?[\d.]+)"/g)].map((m) => Number(m[axis === "x" ? 1 : 2]));
    };
    const laid = layout(parse(text));
    const left = laid.offsetX + laid.phaseHeaderSize;
    const xs = tagsOf(laid, "x");
    // At the edge of the band, where they would otherwise reach into it
    assert.deepStrictEqual(xs, [left, left]);
    // With horizontal lanes the band is at the top
    const rows = layout(parse(text), { orientation: "horizontal", lanePadding: 1 });
    const top = rows.offsetY + rows.phaseHeaderSize;
    assert.deepStrictEqual(tagsOf(rows, "y"), [top, top]);
    // A title has its band above that one (DD-081): the tags stay below both
    const titled = layout(parse(`${text}\ntitle Above the bands`), { orientation: "horizontal", lanePadding: 1 });
    assert.ok(titled.title.size > 0 && titled.offsetY === rows.offsetY - titled.title.size, JSON.stringify(titled.title));
    assert.deepStrictEqual(tagsOf(titled, "y"), [top, top]);
  });

  it("counts only arrows that are drawn as lines among those that join", () => {
    // Two ways back join; drawn as a connector, one of them leaves the other alone on its line
    const source = "E = e\nM = m\nF = f\nphase One\nE: (go) --> E: File\nphase Two\nE: File --> M: <A?>\nM: <A?> --no--> E: File\nM: <A?> --yes--> F: <B?>\nF: <B?> --no--> E: File\nF: <B?> --yes--> F: ((Done))";
    const result = layout(parse(source));
    const loops = result.edges.filter((e) => e.loop);
    const far = { ...result, edges: result.edges.map((e) => (e === loops[1] ? { ...e, connector: true } : e)) };
    const svg = renderLayout(far, { idPrefix: "x" });
    const [alone] = [...svg.matchAll(/<path class="suiren-edge suiren-edge-loop" d="M (-?[\d.]+) (-?[\d.]+)[^"]*"[^>]*>/g)];
    assert.deepStrictEqual([`${alone[1]} ${alone[2]}`, / marker-end=/.test(alone[0]), / marker-start=/.test(alone[0])], [`${loops[0].from.x} ${loops[0].from.y}`, true, false]);
  });
});

describe("dashed and dotted arrows that join (DD-075)", () => {
  /** The paths of the arrows of a class ("" for plain ones): where each begins, its commands, and its markers */
  const paths = (svg, cls) =>
    [...svg.matchAll(/<path class="suiren-edge([^"]*)" d="M (-?[\d.]+) (-?[\d.]+)([^"]*)"[^>]*?((?: marker-(?:end|start)="[^"]+")*) \/>/g)]
      .filter((m) => m[1].split(" ").includes(cls))
      .map((m) => ({ start: `${m[2]} ${m[3]}`, d: `M ${m[2]} ${m[3]}${m[4]}`, markers: [...m[5].matchAll(/marker-(end|start)="url\(#x-arrowhead(-start)?\)"/g)].map((k) => `${k[1]}${k[2] ?? ""}`) }));

  it("draws returns that join from their head, so that their dashes fall on the same places", () => {
    // Two ways back into one step of an earlier phase, which share the last stretch
    const source = "E = e\nM = m\nF = f\nphase One\nE: (go) --> E: File\nphase Two\nE: File --> M: <A?>\nM: <A?> --no--> E: File\nM: <A?> --yes--> F: <B?>\nF: <B?> --no--> E: File\nF: <B?> --yes--> F: ((Done))";
    const result = layout(parse(source));
    const loops = result.edges.filter((e) => e.loop);
    assert.strictEqual(loops.length, 2);
    assert.deepStrictEqual(loops[0].to, loops[1].to);
    const drawn = paths(renderLayout(result, { idPrefix: "x" }), "suiren-edge-loop");
    const head = `${loops[0].to.x} ${loops[0].to.y}`;
    assert.deepStrictEqual(drawn.map((p) => [p.start, p.markers]), [[head, ["start-start"]], [head, ["start-start"]]]);
    // The marker that points back along the path is defined
    assert.match(renderLayout(result, { idPrefix: "x" }), /<marker id="x-arrowhead-start"/);
    // What the two share is written the same way in both, from the head on
    const shared = (a, b) => {
      let k = 0;
      while (k < a.length && a[k] === b[k]) k++;
      return a.slice(0, k);
    };
    assert.ok(shared(drawn[0].d, drawn[1].d).length > `M ${head} L 0 0`.length, `${drawn[0].d} | ${drawn[1].d}`);
  });

  it("draws a return on its own from its start, as before", () => {
    const source = "A = a\nB = b\nA: Draft --> B: <One?> --yes--> B: ((Done))\nB: <One?> --no--> A: Draft";
    const result = layout(parse(source));
    const [loop] = result.edges.filter((e) => e.loop);
    const svg = renderLayout(result, { idPrefix: "x" });
    assert.deepStrictEqual(paths(svg, "suiren-edge-loop").map((p) => [p.start, p.markers]), [[`${loop.from.x} ${loop.from.y}`, ["end"]]]);
    assert.doesNotMatch(svg, /arrowhead-start/);
  });

  it("does the same for dotted arrows, and leaves solid ones that join alone", () => {
    // Three arrows into one step: the first two come in on one line, the third by another side
    const three = (arrow) => layout(parse(`A = a\nB = b\nC = c\nD = d\nA: x ${arrow} D: z\nB: y ${arrow} D: z\nC: w ${arrow} D: z`));
    const at = (p) => `${p.x} ${p.y}`;
    const dotted = three("..>");
    assert.deepStrictEqual(dotted.edges[0].to, dotted.edges[1].to);
    assert.notDeepStrictEqual(dotted.edges[2].to, dotted.edges[0].to);
    const head = at(dotted.edges[0].to);
    assert.deepStrictEqual(paths(renderLayout(dotted, { idPrefix: "x" }), "suiren-edge-dotted").map((p) => [p.start, p.markers]), [[head, ["start-start"]], [head, ["start-start"]], [at(dotted.edges[2].from), ["end"]]]);
    const solid = three("-->");
    assert.deepStrictEqual(solid.edges[0].to, solid.edges[1].to);
    const svg = renderLayout(solid, { idPrefix: "x" });
    assert.deepStrictEqual(paths(svg, "").map((p) => [p.start, p.markers]), solid.edges.map((e) => [at(e.from), ["end"]]));
    // Two-way dotted arrows keep a head at both ends
    const both = three("<..>");
    assert.deepStrictEqual(paths(renderLayout(both, { idPrefix: "x" }), "suiren-edge-dotted").map((p) => [p.start, p.markers]), [[head, ["end", "start-start"]], [head, ["end", "start-start"]], [at(both.edges[2].from), ["end", "start-start"]]]);
  });

  it("keeps the gaps of crossings at their places on a line drawn from its head", () => {
    // The incident sample: two ways back join, and other arrows cross them on their way up
    const result = layout(parse(readFileSync(new URL("../examples/business/incident.swim", import.meta.url), "utf8")));
    const svg = renderLayout(result, { idPrefix: "x" });
    const gapped = paths(svg, "suiren-edge-loop").filter((p) => p.markers.includes("start-start") && / M /.test(p.d));
    assert.ok(gapped.length >= 1, "a line drawn from its head with a gap");
    // Whatever is interrupted is interrupted where another line crosses it
    for (const p of gapped) {
      const [, x1, y1, x2, y2] = / L (-?[\d.]+) (-?[\d.]+) M (-?[\d.]+) (-?[\d.]+)/.exec(p.d).map(Number);
      const middle = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
      const crossed = result.edges.some((e) => {
        const points = [e.from, ...e.waypoints, e.to];
        return points.slice(1).some((q, i) => {
          const a = points[i];
          return (a.x === q.x && Math.abs(a.x - middle.x) < 0.01 && middle.y > Math.min(a.y, q.y) && middle.y < Math.max(a.y, q.y) && y1 === y2) || (a.y === q.y && Math.abs(a.y - middle.y) < 0.01 && middle.x > Math.min(a.x, q.x) && middle.x < Math.max(a.x, q.x) && x1 === x2);
        });
      });
      assert.ok(crossed, `a gap at ${middle.x},${middle.y} where nothing crosses: ${p.d}`);
    }
    assert.deepStrictEqual(xmlProblems(svg), []);
  });
});

describe("groups of lanes (DD-076)", () => {
  const LANES = "C = Customer\nS = Sales\nW = Warehouse\nT = Carrier\n";
  const FLOW = "C: x --> S: y --> W: z --> T: w";
  const source = `${LANES}group S, W = Our <company> & co\ngroup T = A carrier with a long name that wraps\n${FLOW}`;
  const groupsOf = (svg) => /<g class="suiren-groups">([\s\S]*?)\n  <\/g>/.exec(svg)?.[1] ?? "";
  const numbers = (text, pattern) => [...text.matchAll(pattern)].map((m) => m.slice(1).map(Number));

  it("writes each name above its lanes, on a rule as long as the group", () => {
    const result = layout(parse(source));
    const svg = renderLayout(result, { idPrefix: "g" });
    const groups = groupsOf(svg);
    const band = result.laneGroupHeaderSize;
    assert.deepStrictEqual([band, result.headerHeight], [36 + 18, 50 + 36 + 18]);
    // The rule at the bottom of the groups' part of the header, 8 px shorter at both ends like a lane's
    assert.deepStrictEqual(
      numbers(groups, /<rect class="suiren-group-rule" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="4" fill="#1f2328" \/>/g),
      result.laneGroups.map((g) => [g.start + 8, band - 4, g.size - 16])
    );
    // A name in one line stands on the rule, in the middle of its lanes
    assert.ok(groups.includes(`<text class="suiren-group-title" x="400" y="${band - 4 - 9.8}" font-family=`), groups);
    assert.match(groups, /font-size="14" font-weight="bold" fill="#1f2328" text-anchor="middle">Our &lt;company&gt; &amp; co<\/text>/);
    assert.ok(groups.includes("<!-- Group: Our &lt;company&gt; &amp; co -->"), groups);
    // A name in lines: the last one on the rule, the whole name as a title
    assert.ok(groups.includes(`><title>A carrier with a long name that wraps</title><tspan x="715" y="22.2">A carrier with a long</tspan><tspan x="715" y="40.2">name that wraps</tspan></text>`), groups);
    // The lanes' own headers reach over the whole band, and their names stay at its bottom
    assert.strictEqual(svg.match(new RegExp(`<rect class="suiren-lane-header" x="[\\d.]+" y="0" width="[\\d.]+" height="${result.headerHeight}"`, "g")).length, 4);
    assert.strictEqual(svg.match(new RegExp(`<text class="suiren-lane-title" x="[\\d.]+" y="${result.headerHeight - 4 - 9.8}"`, "g")).length, 4);
    // After the lanes, before the arrows and the steps
    assert.ok(svg.indexOf('class="suiren-groups"') > svg.lastIndexOf('class="suiren-lane-title"') && svg.indexOf('class="suiren-groups"') < svg.indexOf('class="suiren-edge-group"'));
    assert.deepStrictEqual(xmlProblems(svg), []);
  });

  it("draws the line between lanes solid where a group begins or ends", () => {
    const svg = render(source);
    const lines = [...svg.matchAll(/<line class="suiren-separator" x1="([\d.]+)" [^>]*?stroke-width="1"( stroke-dasharray="2 4")? \/>/g)].map((m) => [Number(m[1]), m[2] === undefined]);
    // Customer | Sales : Warehouse | Carrier
    assert.deepStrictEqual(lines, [[200, true], [400, false], [600, true]]);
    // Where a group ends and no other begins as well
    const alone = render(`${LANES}group S, W = Our company\n${FLOW}`);
    assert.deepStrictEqual([...alone.matchAll(/<line class="suiren-separator" x1="([\d.]+)" [^>]*?stroke-width="1"( stroke-dasharray="2 4")? \/>/g)].map((m) => [Number(m[1]), m[2] === undefined]), [[200, true], [400, false], [600, true]]);
    // Without groups every line is dashed
    assert.strictEqual(render(LANES + FLOW).match(/class="suiren-separator"[^>]*stroke-dasharray="2 4"/g).length, 3);
    // Lanes as rows: the same for the lines between rows
    const rows = render(source, { orientation: "horizontal" });
    const across = [...rows.matchAll(/<line class="suiren-separator" x1="[\d.]+" y1="([\d.]+)" [^>]*?stroke-width="1"( stroke-dasharray="2 4")? \/>/g)].map((m) => [Number(m[1]), m[2] === undefined]);
    assert.deepStrictEqual(across, [[140, true], [280, false], [420, true]]);
  });

  it("writes the names at the left of the lanes' names when lanes are rows", () => {
    const result = layout(parse(source), { orientation: "horizontal" });
    const svg = renderLayout(result, { idPrefix: "g" });
    const groups = groupsOf(svg);
    const band = result.laneGroupHeaderSize;
    assert.strictEqual(result.headerHeight - band, layout(parse(LANES + FLOW), { orientation: "horizontal" }).headerHeight);
    // The rule at the right of the groups' column, beside the rows of the group
    assert.deepStrictEqual(
      numbers(groups, /<rect class="suiren-group-rule" x="([\d.]+)" y="([\d.]+)" width="4" height="([\d.]+)" fill="#1f2328" \/>/g),
      result.laneGroups.map((g) => [band - 4, g.start + 8, g.size - 16])
    );
    // The names in the middle of the column and of their rows
    const [ours, carrier] = result.laneGroups;
    const middle = (band - 4) / 2;
    assert.ok(groups.includes(`<text class="suiren-group-title" x="${middle}" y="${ours.start + ours.size / 2 + 4.9}" font-family=`), groups);
    const center = carrier.start + carrier.size / 2;
    assert.ok(groups.includes(`<tspan x="${middle}" y="${center - 9 + 4.9}">A carrier with a long</tspan><tspan x="${middle}" y="${center + 9 + 4.9}">name that wraps</tspan>`), groups);
    // The lanes' names in the middle of what is left of the header column
    const laneX = band + (result.headerHeight - band - 4) / 2;
    assert.strictEqual(svg.match(new RegExp(`<text class="suiren-lane-title" x="${laneX}" y="[\\d.]+"`, "g")).length, 4);
    assert.deepStrictEqual(xmlProblems(svg), []);
  });

  it("draws nothing for a diagram without groups", () => {
    const plain = render(LANES + FLOW, { theme: "auto" });
    assert.doesNotMatch(plain, /suiren-group/);
    // The lanes' names where they have always been
    assert.strictEqual(plain.match(/<text class="suiren-lane-title" x="[\d.]+" y="36.2"/g).length, 4);
    const rows = renderLayout(layout(parse(LANES + FLOW), { orientation: "horizontal" }));
    const header = layout(parse(LANES + FLOW), { orientation: "horizontal" }).headerHeight;
    assert.strictEqual(rows.match(new RegExp(`<text class="suiren-lane-title" x="${(header - 4) / 2}" `, "g")).length, 4);
  });

  it("follows the reader's colors with the automatic theme", () => {
    const auto = render(source, { theme: "auto", idPrefix: "g" });
    for (const block of ["prefers-color-scheme: dark", "forced-colors: active"]) {
      const rules = new RegExp(`@media \\(${block}\\) \\{([\\s\\S]*?)\\n    \\}`).exec(auto)[1];
      for (const cls of ["#g .suiren-group-title { fill:", "#g .suiren-group-rule { fill:"]) assert.ok(rules.includes(cls), `${block}: ${cls}`);
    }
    assert.match(auto, /prefers-color-scheme: dark[\s\S]*?\.suiren-group-title \{ fill: #f0f6fc; \}\n\s+#g \.suiren-group-rule \{ fill: #d1d9e0; \}/);
    assert.match(auto, /forced-colors: active[\s\S]*\.suiren-group-title \{ fill: CanvasText; \}/);
    const dark = render(source, { theme: "dark" });
    assert.match(dark, /<text class="suiren-group-title" [^>]*fill="#f0f6fc"/);
    assert.match(dark, /<rect class="suiren-group-rule" [^>]*fill="#d1d9e0"/);
  });

  it("shows the names in the header part, and not in the body", () => {
    const result = layout(parse(source));
    const header = renderLayout(result, { part: "header", idPrefix: "h" });
    const body = renderLayout(result, { part: "body", idPrefix: "b" });
    assert.match(header, new RegExp(`viewBox="0 0 ${result.width} ${result.headerHeight}"`));
    assert.strictEqual(header.match(/class="suiren-group-title"/g).length, 2);
    assert.strictEqual(header.match(/class="suiren-group-rule"/g).length, 2);
    // The body begins below the header band, so the names scroll out with it
    assert.match(body, new RegExp(`viewBox="0 ${result.headerHeight} ${result.width} ${result.height - result.headerHeight}"`));
    // Lanes as rows: the column of the groups is a part of the header column
    const rows = layout(parse(source), { orientation: "horizontal" });
    const column = renderLayout(rows, { part: "header", idPrefix: "h" });
    assert.match(column, new RegExp(`viewBox="0 0 ${rows.headerHeight} ${rows.height}"`));
    assert.ok(rows.laneGroupHeaderSize < rows.headerHeight && column.includes(`<rect class="suiren-group-rule" x="${rows.laneGroupHeaderSize - 4}" `));
    assert.match(renderLayout(rows, { part: "body", idPrefix: "b" }), new RegExp(`viewBox="${rows.headerHeight} 0 ${rows.width - rows.headerHeight} ${rows.height}"`));
  });

  it("lists the lanes of a group under its name for screen readers", () => {
    const svg = render(source, { interactive: true, idPrefix: "g" });
    assert.match(svg, /<desc id="g-desc">Swimlane diagram with 4 lanes: Customer; Sales; Warehouse; Carrier\. Group Our &lt;company&gt; &amp; co: Sales; Warehouse\. Group A carrier with a long name that wraps: Carrier\. 4 steps and 3 connections\.<\/desc>/);
    assert.match(svg, /<desc id="g-step1">Lane: Sales\. Group: Our &lt;company&gt; &amp; co\. Comes from: x\./);
    assert.match(svg, /<desc id="g-step0">Lane: Customer\. First step\./);
    const ja = render(source, { interactive: true, idPrefix: "g", locale: "ja" });
    assert.match(ja, /<desc id="g-desc">スイムレーン図：4 レーン（「Customer」、グループ「Our &lt;company&gt; &amp; co」の「Sales」と「Warehouse」、グループ「A carrier with a long name that wraps」の「Carrier」）、4 ステップ、矢印 3 本。<\/desc>/);
    assert.match(ja, /<desc id="g-step2">レーン「Warehouse」（グループ「Our &lt;company&gt; &amp; co」）。前のステップ：「y」。/);
    // Without groups the lanes are a plain list, as before
    assert.match(render(LANES + FLOW), /4 lanes: Customer; Sales; Warehouse; Carrier\. 4 steps/);
    // With phases too
    assert.match(render(`${LANES}group C, S = Front\nphase One\n${FLOW}`), /4 lanes: Customer; Sales; Warehouse; Carrier\. Group Front: Customer; Sales\. 1 phase: One\. 4 steps and 3 connections\./);
  });
});

describe("notes, numbers, and emphasis on steps (DD-078 to DD-080)", () => {
  const LANES = "S = Sales\nW = Warehouse\n";
  const SHAPES = ["A", "<A>", "(A)", "((A))", "[[A]]", "[(A)]", "[/A/]", "[@A@]", "[>A>]"];
  const textOf = (svg, cls) => [...svg.matchAll(new RegExp(`<text class="${cls}[^"]*"[^>]*>(.*?)</text>`, "g"))].map((m) => m[1]);

  it("draws a note under the name, smaller, below a hairline as wide as the text, in every shape", () => {
    for (const shape of SHAPES) {
      for (const options of [{}, { orientation: "horizontal" }]) {
        const result = layout(parse(`${LANES}S: ${shape}\nnote S: ${shape} = First line\nnote S: ${shape} = 二つ目`), options);
        const node = result.nodes[0];
        const svg = renderLayout(result);
        const name = `${shape} ${JSON.stringify(options)}`;
        const [note] = [...svg.matchAll(/<text class="suiren-node-note[^"]*" [^>]*font-size="(\d+)"[^>]*>(.*?)<\/text>/g)];
        assert.ok(note, name);
        assert.strictEqual(Number(note[1]), result.labelFontSize, name);
        const spans = [...note[2].matchAll(/<tspan x="([\d.]+)" y="([\d.]+)">([^<]*)<\/tspan>/g)];
        assert.deepStrictEqual(spans.map((m) => m[3]), ["First line", "二つ目"], name);
        // Name, hairline, and the note's lines from top to bottom, all inside the step
        const nameY = Number(/<text class="suiren-node-label[^"]*" x="[\d.]+" y="([\d.]+)"/.exec(svg)[1]);
        const rule = /<line class="suiren-note-rule[^"]*" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*stroke-width="0.75"/.exec(svg);
        assert.ok(rule, name);
        const [x1, ruleY, x2] = [Number(rule[1]), Number(rule[2]), Number(rule[3])];
        assert.ok(nameY < ruleY && ruleY < Number(spans[0][2]) - result.labelFontSize * 0.6 && Number(spans[0][2]) < Number(spans[1][2]), name);
        assert.ok(Math.abs(x2 - x1 - node.textWidth) < 0.02, `${name}: the hairline is as wide as the text`);
        const textX = Number(spans[0][1]);
        assert.ok(Math.abs((x1 + x2) / 2 - textX) < 0.02, `${name}: centered on the text`);
        assert.ok(ruleY > node.y - node.height / 2 && Number(spans[1][2]) < node.y + node.height / 2, `${name}: inside`);
        // The note is centered with the name as one block: as far from the top as from the bottom, within the shape's own shift
        const top = nameY - result.fontSize / 3 - (result.lineHeight ?? 18) / 2;
        const bottom = Number(spans[1][2]) - result.labelFontSize / 3 + 8;
        const shift = shape.startsWith("[(") || shape.startsWith("[/") ? 6 : 0.6;
        assert.ok(Math.abs(top - (node.y - node.height / 2) - (node.y + node.height / 2 - bottom)) <= 2 * shift + 1, `${name}: centered ${top} ${bottom} ${node.y} ${node.height}`);
      }
    }
  });

  it("leaves a gap between two paragraphs, and none inside one", () => {
    const long = "A long note that says what to bring to the counter and when the counter closes";
    const svg = render(`${LANES}S: A\nnote S: A = ${long}\nnote S: A = Second`);
    const ys = [...textOf(svg, "suiren-node-note")[0].matchAll(/y="([\d.]+)"/g)].map((m) => Number(m[1]));
    const steps = ys.slice(1).map((y, k) => Math.round((y - ys[k]) * 100) / 100);
    assert.deepStrictEqual(steps.slice(0, -1), Array(steps.length - 1).fill(16));
    assert.strictEqual(steps.at(-1), 21);
  });

  it("colors a note like a name, light on the dark fill of a start or end, not like a link", () => {
    const svg = render(`${LANES}S: (Go) --> S: Do\nlink S: Do = other.svg\nnote S: Do = n1\nnote S: (Go) = n2`, { theme: "auto" });
    assert.match(svg, new RegExp(`<text class="suiren-node-note" [^>]*fill="${DEFAULT_COLORS.text}"[^>]*><tspan[^>]*>n1<`));
    assert.match(svg, new RegExp(`<line class="suiren-note-rule" [^>]*stroke="${DEFAULT_COLORS.text}"`));
    assert.match(svg, new RegExp(`<text class="suiren-node-note suiren-terminal-note" [^>]*fill="${DEFAULT_COLORS.terminalText}"[^>]*><tspan[^>]*>n2<`));
    assert.match(svg, new RegExp(`<line class="suiren-note-rule suiren-terminal-note" [^>]*stroke="${DEFAULT_COLORS.terminalText}"`));
    assert.doesNotMatch(svg, /suiren-node-note[^>]*text-decoration/);
    // The automatic theme has the rules, also for the end's light text
    assert.match(svg, new RegExp(`\\.suiren-node-note\\.suiren-terminal-note \\{ fill: ${DARK_COLORS.terminalText}; \\}`));
    assert.match(svg, new RegExp(`\\.suiren-note-rule \\{ stroke: ${DARK_COLORS.text}; \\}`));
    assert.doesNotMatch(render(`${LANES}S: Do`, { theme: "auto" }), /suiren-node-note/);
  });

  it("escapes a note like a name (DD-059)", () => {
    for (const text of ["<b>x</b> & y", "a -- b <!-- c -->", "\u0001 \u000B ctrl", "]]> ￾", '"q" \'s\''])
      for (const options of [{}, { interactive: true, theme: "auto" }]) {
        const svg = render(`${LANES}S: A\nnote S: A = ${text}`, options);
        assert.deepStrictEqual(xmlProblems(svg), [], JSON.stringify(text));
      }
    assert.ok(render(`${LANES}S: A\nnote S: A = <b>x</b> & y`).includes("&lt;b&gt;x&lt;/b&gt; &amp; y"));
  });

  it("draws the number in bold before the first line of the name, also of a wrapped one", () => {
    const svg = render(`swimlane numbered\n${LANES}S: (Go) --> S: Check the customer number again and again --> W: <OK?> --> W: [(Store)]`);
    const labels = textOf(svg, "suiren-node-label");
    assert.strictEqual(labels[0], "Go");
    assert.match(labels[1], /^<title>Check the customer number again and again<\/title><tspan x="[\d.]+" y="[\d.]+"><tspan font-weight="bold">1\.<\/tspan> Check[^<]*<\/tspan><tspan x="[\d.]+" y="[\d.]+">[^<]+<\/tspan>/);
    assert.strictEqual(labels[2], '<tspan font-weight="bold">2.</tspan> OK?');
    assert.strictEqual(labels[3], "Store");
    assert.doesNotMatch(render(`${LANES}S: A`), /font-weight="bold">1\./);
  });

  it("names a numbered step with its number in the tags of connectors (DD-049)", () => {
    const steps = Array.from({ length: 14 }, (_, k) => `S: Step ${k}`).join(" --> ");
    const svg = render(`swimlane screen numbered\n${LANES}S: Start here --> W: Far away\nS: Start here --> ${steps} --> W: Far away`);
    assert.match(svg, /<text class="suiren-connector-text"[^>]*>→ 2\. Far away<\/text>/);
    assert.match(svg, /<text class="suiren-connector-text"[^>]*>1\. Start here →<\/text>/);
  });

  it("draws a marked step with a thick outline and a bold name, and the inner lines as they were", () => {
    for (const shape of SHAPES) {
      const plain = render(`${LANES}S: ${shape}\nnote S: ${shape} = n`);
      const svg = render(`${LANES}S: ${shape}\nmark S: ${shape}\nnote S: ${shape} = n`);
      assert.match(svg, /class="suiren-node[^"]* suiren-marked"[^>]*stroke-width="3\.75"/, shape);
      assert.match(svg, /<text class="suiren-node-label[^"]*" [^>]*font-weight="bold"/, shape);
      assert.doesNotMatch(svg, /<text class="suiren-node-note[^"]*" [^>]*font-weight/, shape);
      // Nothing else is drawn thicker: the details, the ring of the end, the cap of the cylinder, the icons
      const widths = (text) => [...text.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => m[1]).filter((w) => w !== "3.75");
      const before = widths(plain);
      before.splice(before.indexOf("1.5"), 1);
      assert.deepStrictEqual(widths(svg), before, shape);
      assert.strictEqual((svg.match(/stroke-width="3\.75"/g) ?? []).length, 1, shape);
      assert.doesNotMatch(plain, /suiren-marked|3\.75/, shape);
    }
  });

  it("keeps a marked step thicker than the others while it is pointed at or focused", () => {
    const svg = render(`${LANES}S: A --> S: B\nmark S: B`, { interactive: true });
    assert.match(svg, /\.suiren-node-group:is\(:hover, :focus-within\) \.suiren-node\.suiren-marked \{ stroke-width: 4\.5; \}/);
    assert.ok(svg.indexOf("suiren-node.suiren-marked { stroke-width") > svg.indexOf(".suiren-node { stroke-width: 3; }"));
    assert.doesNotMatch(render(`${LANES}S: A --> S: B`, { interactive: true }), /suiren-marked/);
  });

  it("tells a screen reader the number, the emphasis, and the note of a step, in English and Japanese", () => {
    const source = `swimlane numbered\n${LANES}S: (Go) --> S: Check --> W: Ship\nnote S: Check = Within 3 days\nnote S: Check = Use form A.\nmark W: Ship`;
    const en = render(source, { interactive: true, idPrefix: "d" });
    assert.match(en, /<desc id="d-step1">Step 1\. Lane: Sales\. Comes from: Go\. Goes to: 2\. Ship\. Note: Within 3 days\. Use form A\. Its path:/);
    assert.match(en, /<desc id="d-step2">Step 2\. Emphasized\. Lane: Warehouse\. Comes from: 1\. Check\. Last step\./);
    assert.match(en, /aria-label="Check"/);
    const ja = render(source, { interactive: true, idPrefix: "d", locale: "ja" });
    assert.match(ja, /<desc id="d-step1">手順 1。レーン「Sales」。前のステップ：「Go」。次のステップ：手順 2「Ship」。注記：Within 3 days。Use form A\.経路：/);
    assert.match(ja, /<desc id="d-step2">手順 2。強調表示。レーン「Warehouse」。前のステップ：手順 1「Check」。最後のステップ。経路：前に 2 ステップ。<\/desc>/);
    const noted = render(`${LANES}S: A\nnote S: A = 書類を持参する。`, { interactive: true, idPrefix: "d", locale: "ja" });
    assert.match(noted, /注記：書類を持参する。<\/desc>/);
  });
});

describe("a visible title (DD-081)", () => {
  const SOURCE = "A = Customer\nB = Sales\nA: (Order) --> B: Ship --> A: ((Done))";
  const titled = (title) => `title ${title}\n${SOURCE}`;

  it("puts the title band and the legend strip on the diagram's own fill, so a page of the other colour does not show through", () => {
    const source = `${titled("Order handling")}\nA: Ship ==> B: Ship\nlegend ==> = Goods`;
    for (const [theme, fill] of [["dark", DARK_COLORS.laneFill], ["light", DEFAULT_COLORS.laneFill]]) {
      for (const orientation of ["vertical", "horizontal"]) {
        const svg = render(source, { theme, orientation });
        const [, vx, vy, vw, vh] = svg.match(/viewBox="(\S+) (\S+) (\S+) (\S+)"/).map(Number);
        const title = svg.match(/<rect class="suiren-title-band" x="(\S+)" y="(\S+)" width="(\S+)" height="(\S+)" fill="([^"]+)"/);
        const legend = svg.match(/<rect class="suiren-legend-band" x="(\S+)" y="(\S+)" width="(\S+)" height="(\S+)" fill="([^"]+)"/);
        assert.ok(title && legend, `${theme} ${orientation}`);
        assert.deepStrictEqual([+title[1], +title[2], +title[3], title[5]], [vx, vy, vw, fill]);
        assert.deepStrictEqual([+legend[1], +legend[2] + +legend[4], +legend[3], legend[5]], [vx, vy + vh, vw, fill]);
        // Both reach 2 units under the lanes, drawn before them, so no edge is shared (a scaled picture shows none)
        const lanes = [...svg.matchAll(/<rect class="suiren-lane[ "][^>]* y="(\S+)" width="\S+" height="(\S+)"/g)];
        const [top, bottom] = [Math.min(...lanes.map((m) => +m[1])), Math.max(...lanes.map((m) => +m[1] + +m[2]))];
        assert.deepStrictEqual([+title[2] + +title[4] - top, bottom - +legend[2]], [2, 2], `${theme} ${orientation}`);
        assert.ok(svg.indexOf("suiren-legend-band") < svg.indexOf('class="suiren-lane'));
      }
    }
    const auto = render(source, { theme: "auto" });
    assert.match(auto, new RegExp(`\\.suiren-title-band, [^{]*\\.suiren-legend-band \\{ fill: ${DARK_COLORS.laneFill}; \\}`));
    assert.doesNotMatch(render(SOURCE), /-band"/);
  });

  it("draws the title in bold at the top left of the drawing, in the color of text, hidden from assistive technology", () => {
    const result = layout(parse(titled("Order handling")));
    const svg = renderLayout(result, { idPrefix: "t" });
    const text = /<g class="suiren-title" aria-hidden="true">\n    <rect class="suiren-title-band" [^>]*\/>\n    <text class="suiren-title-text" ([^>]*)>([^<]*)<\/text>\n  <\/g>/.exec(svg);
    assert.ok(text, svg.slice(0, 600));
    assert.strictEqual(text[2], "Order handling");
    // The baseline in the middle of its line: padding, half a line, a third of the size
    assert.match(text[1], /^x="12" y="-17\.85" font-family="[^"]+" font-size="19" font-weight="bold" fill="#1f2328"$/);
    assert.match(svg, /viewBox="0 -49 /);
    // Left-aligned: no anchor in the middle
    assert.doesNotMatch(text[1], /text-anchor/);
    // In the dark theme in the dark text color
    assert.match(renderLayout(result, { theme: "dark" }), new RegExp(`class="suiren-title-text"[^>]*fill="${DARK_COLORS.text}"`));
  });

  it("starts at the left edge of the drawing, left of the lanes where a band of phases is", () => {
    const result = layout(parse(`phase One\n${titled("Order handling")}`));
    assert.ok(result.offsetX < 0);
    assert.match(renderLayout(result), new RegExp(`class="suiren-title-text" x="${result.offsetX + 12}" `));
    // With horizontal lanes the band of the phases stands below the title's
    const h = layout(parse(`swimlane horizontal\nphase One\n${titled("Order handling")}`));
    const band = /<rect class="suiren-phase-header" x="0" y="([-\d.]+)"/.exec(renderLayout(h));
    assert.strictEqual(Number(band[1]), h.offsetY + h.title.size);
  });

  it("draws every line of a wrapped title", () => {
    const long = "A title long enough to wrap over the width of this small drawing, with many words in it and more";
    const result = layout(parse(titled(long)));
    const svg = renderLayout(result);
    const spans = [...svg.matchAll(/<tspan x="12" y="([-\d.]+)">([^<]*)<\/tspan>/g)];
    assert.deepStrictEqual(spans.map((m) => m[2]), result.title.lines);
    assert.deepStrictEqual(spans.map((m) => Math.round(Number(m[1]) - Number(spans[0][1]))), result.title.lines.map((_, k) => k * 25));
  });

  it("names the diagram by the title line, over the option, and the option names a diagram without one", () => {
    const svg = render(titled("Order handling"), { title: "file-name", idPrefix: "n" });
    assert.match(svg, /<title id="n-title">Order handling<\/title>/);
    assert.doesNotMatch(svg, /file-name/);
    assert.match(render(SOURCE, { title: "file-name", idPrefix: "n" }), /<title id="n-title">file-name<\/title>/);
    assert.match(render(titled("受注から出荷まで"), { locale: "ja", idPrefix: "n" }), /<title id="n-title">受注から出荷まで<\/title>/);
    // An interactive figure is named by it too
    assert.match(render(titled("Order handling"), { interactive: true, idPrefix: "n" }), /role="figure" aria-labelledby="n-title"[\s\S]*<title id="n-title">Order handling<\/title>/);
  });

  it("escapes the title as names are escaped (DD-059)", () => {
    const svg = render(titled('<b>x</b> & "q" -- <!-- c --> \u0001 ￾'));
    assert.deepStrictEqual(xmlProblems(svg), []);
    assert.match(svg, /<text class="suiren-title-text"[^>]*>&lt;b&gt;x&lt;\/b&gt; &amp; &quot;q&quot; -- &lt;!-- c --&gt;/);
  });

  it("has a color rule in the dark and under forced colors, only where the title is drawn", () => {
    const svg = render(titled("Order handling"), { theme: "auto", idPrefix: "c" });
    assert.match(svg, /prefers-color-scheme: dark[\s\S]*#c \.suiren-title-text \{ fill: #[0-9a-f]{6}; \}[\s\S]*forced-colors[\s\S]*#c \.suiren-title-text \{ fill: CanvasText; \}/);
    assert.doesNotMatch(render(SOURCE, { theme: "auto" }), /suiren-title/);
  });

  it("draws a diagram without a title line byte for byte as before: no band, no top edge", () => {
    const svg = render(SOURCE, { idPrefix: "p" });
    assert.doesNotMatch(svg, /suiren-title/);
    assert.match(svg, /viewBox="0 0 /);
  });
});

describe("numbers that the layout and the drawing share (DD-151)", () => {
  const SOURCE = "A = Customer\nA: Order --> A: Ship\nnote A: Order = A note long enough that it wraps onto a second line of its own";

  for (const fontSize of [14, 28]) {
    it(`draws the arrowhead and the lines of a note by the sizes at font size ${fontSize}`, () => {
      const placed = layout(parse(SOURCE), { fontSize });
      const svg = renderLayout(placed);

      const [, width, refX, tip] = svg.match(/-arrowhead" [^>]*markerWidth="(\d+)"[^>]*refX="(\d+)"[^>]*>\s*<path [^>]*d="M 0 0 L (\d+) /);
      assert.deepStrictEqual([width, refX, tip].map(Number), [HEAD_LENGTH, HEAD_LENGTH, HEAD_LENGTH]);

      const [, note] = svg.match(/<text class="suiren-node-note"[^>]*>(.*?)<\/text>/);
      const ys = [...note.matchAll(/ y="([\d.]+)"/g)].map((match) => Number(match[1]));
      assert.ok(ys.length > 1, "the note has two lines or more");
      const { lineHeight } = noteSpacing(placed.fontSize, placed.labelFontSize);
      for (let i = 1; i < ys.length; i++) assert.ok(Math.abs(ys[i] - ys[i - 1] - lineHeight) < 0.02);
    });
  }
});
