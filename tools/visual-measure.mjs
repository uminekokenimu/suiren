// Functions that run inside the browser page for the visual check. They are
// passed to page.evaluate(), so they must not use anything from this module's
// scope.

/**
 * Runs in the browser: measures the diagram and returns problems found.
 * Geometry is in SVG user units (the diagram is drawn at scale 1).
 */
export function measure() {
  const PAD = 2; // Minimum gap between a label and the outline of its shape
  const TOLERANCE = 0.5;
  const problems = [];
  const svg = document.querySelector("svg");
  const fontSize = (el) => Number(el.getAttribute("font-size"));
  const box = (el) => {
    const b = el.getBBox();
    return { x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height };
  };
  const overlap = (a, b, inset = 0) =>
    a.x1 + inset < b.x2 && b.x1 + inset < a.x2 && a.y1 + inset < b.y2 && b.y1 + inset < a.y2;
  const round = (n) => Math.round(n * 10) / 10;
  const add = (severity, kind, label, detail) => problems.push({ severity, kind, label, detail });

  // Text box: the drawn width, and one em tall around the visual center
  const textBox = (text) => {
    const b = text.getBBox();
    // Wrapped text has one tspan per line, each with its own baseline; the
    // number of a step (DD-079) is a tspan inside a line, with none
    const spans = [...text.querySelectorAll("tspan")].filter((t) => t.hasAttribute("y"));
    const baselines = spans.length > 0 ? spans.map((t) => Number(t.getAttribute("y"))) : [Number(text.getAttribute("y"))];
    const top = Math.min(...baselines) - fontSize(text) / 3;
    const bottom = Math.max(...baselines) - fontSize(text) / 3;
    return { x1: b.x, x2: b.x + b.width, y1: top - fontSize(text) / 2, y2: bottom + fontSize(text) / 2 };
  };

  // Node labels against their shapes, and notes (DD-078): their lines and the
  // hairline above them
  for (const text of svg.querySelectorAll(".suiren-node-label, .suiren-node-note, .suiren-note-rule")) {
    let shape = text.previousElementSibling;
    const details = [];
    while (shape && !shape.classList.contains("suiren-node")) {
      if (shape.classList.contains("suiren-node-detail")) details.push(shape);
      shape = shape.previousElementSibling;
    }
    if (!shape) continue;
    const note = !text.classList.contains("suiren-node-label");
    const t = text.tagName === "line" ? box(text) : textBox(text);
    const s = box(shape);
    const name = note ? `${text.tagName === "line" ? "hairline" : "note"} of ${[...shape.parentElement.querySelectorAll(".suiren-node-label")].at(-1)?.textContent}` : text.textContent;
    const corners = [
      [t.x1, t.y1],
      [t.x2, t.y1],
      [t.x1, t.y2],
      [t.x2, t.y2],
    ];
    let excess = 0;
    if (shape.classList.contains("suiren-decision")) {
      const cx = (s.x1 + s.x2) / 2;
      const cy = (s.y1 + s.y2) / 2;
      const hw = (s.x2 - s.x1) / 2 - PAD;
      const hh = (s.y2 - s.y1) / 2 - PAD;
      for (const [x, y] of corners) {
        // Points outside |dx|/hw + |dy|/hh <= 1, expressed in pixels along x
        excess = Math.max(excess, (Math.abs(x - cx) / hw + Math.abs(y - cy) / hh - 1) * hw);
      }
    } else if (shape.classList.contains("suiren-start") || shape.classList.contains("suiren-end")) {
      const r = (s.y2 - s.y1) / 2;
      const cy = (s.y1 + s.y2) / 2;
      const inner = shape.classList.contains("suiren-end") ? 3.5 : 0;
      for (const [x, y] of corners) {
        const cx = Math.min(Math.max(x, s.x1 + r), s.x2 - r);
        excess = Math.max(excess, Math.hypot(x - cx, y - cy) - (r - inner - PAD));
      }
    } else {
      const inner = { ...s };
      for (const d of details) {
        const b = box(d);
        if (d.tagName === "line") {
          // Subprocess side lines
          if (b.x1 < (s.x1 + s.x2) / 2) inner.x1 = Math.max(inner.x1, b.x2);
          else inner.x2 = Math.min(inner.x2, b.x1);
        } else if (d.tagName === "ellipse") {
          // Data store cap
          inner.y1 = Math.max(inner.y1, b.y2);
        }
      }
      excess = Math.max(
        inner.x1 + PAD - t.x1,
        t.x2 - (inner.x2 - PAD),
        inner.y1 + PAD - t.y1,
        t.y2 - (inner.y2 - PAD)
      );
    }
    if (excess > TOLERANCE) {
      add("error", note ? "node-note-overflow" : "node-label-overflow", name, `sticks out of its shape by ${round(excess)} px`);
    }
  }

  // Lane titles against their lanes
  const lanes = [...svg.querySelectorAll(".suiren-lane")];
  svg.querySelectorAll(".suiren-lane-title").forEach((title, i) => {
    const lane = lanes[i] && box(lanes[i]);
    const t = title.getBBox();
    if (lane && t.width > lane.x2 - lane.x1 - 2 * PAD + TOLERANCE) {
      add("error", "lane-title-overflow", title.textContent, `${round(t.width)} px wide in a ${round(lane.x2 - lane.x1)} px lane`);
    }
  });

  // A title at the rule of its part, which is as long as the part: how far it
  // sticks out of the band of such titles, or past the ends of its rule. The
  // rule stands upright beside a title, or lies under it
  const pastRule = (title, band) => {
    const t = textBox(title);
    const rule = box(title.previousElementSibling);
    const upright = rule.y2 - rule.y1 > rule.x2 - rule.x1;
    return upright
      ? Math.max(band.x1 + PAD - t.x1, t.x2 - (rule.x1 - PAD), rule.y1 - t.y1, t.y2 - rule.y2)
      : Math.max(band.y1 + PAD - t.y1, t.y2 - (rule.y1 - PAD), rule.x1 - t.x1, t.x2 - rule.x2);
  };

  // Phase titles (DD-075) within the band of the titles and beside the rule of their own phase:
  // upright beside the titles of vertical lanes, lying under those of horizontal ones
  const phaseBand = svg.querySelector(".suiren-phase-header");
  for (const title of svg.querySelectorAll(".suiren-phase-title")) {
    const excess = pastRule(title, box(phaseBand));
    if (excess > TOLERANCE) add("error", "phase-title-overflow", title.textContent, `sticks out of its place beside its phase by ${round(excess)} px`);
  }

  // Names of the groups of lanes (DD-076) within the header band and at the rule of their own group:
  // lying under the names above vertical lanes, upright beside those of horizontal ones
  const headerBand = svg.querySelector(".suiren-lane-header");
  for (const title of svg.querySelectorAll(".suiren-group-title")) {
    const excess = pastRule(title, box(headerBand));
    if (excess > TOLERANCE) add("error", "group-title-overflow", title.textContent, `sticks out of its place at its group by ${round(excess)} px`);
  }

  // The visible title (DD-081) within its band: from the top of the drawing
  // down to the first thing drawn below it, and inside the drawing's width
  const heading = svg.querySelector(".suiren-title-text");
  if (heading) {
    const view = svg.viewBox.baseVal;
    const t = textBox(heading);
    const below = Math.min(...[...svg.querySelectorAll(".suiren-lane, .suiren-phase-header")].map((el) => box(el).y1));
    const excess = Math.max(view.x + PAD - t.x1, t.x2 - (view.x + view.width - PAD), view.y - t.y1, t.y2 - below);
    if (excess > TOLERANCE) add("error", "title-overflow", heading.textContent, `sticks out of its band above the drawing by ${round(excess)} px`);
  }

  // Edges: each path is followed by its label background and text, if any
  const edges = [];
  for (const el of svg.querySelectorAll(".suiren-edge, .suiren-edge-label-bg, .suiren-edge-label")) {
    if (el.classList.contains("suiren-edge")) {
      edges.push({ path: el, bg: null, text: null });
    } else if (el.classList.contains("suiren-edge-label-bg")) {
      edges[edges.length - 1].bg = el;
    } else {
      edges[edges.length - 1].text = el;
    }
  }
  const segments = (path) => {
    const result = [];
    const tokens = path.getAttribute("d").match(/[MLQ]|-?\d+(?:\.\d+)?/g) ?? [];
    let previous = null;
    for (let i = 0; i < tokens.length; ) {
      const command = tokens[i++];
      const count = command === "Q" ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const point = [Number(tokens[i++]), Number(tokens[i++])];
        if (command !== "M" && previous) result.push([previous, point]);
        previous = point;
      }
    }
    return result;
  };
  const segmentHitsBox = ([[x1, y1], [x2, y2]], b, inset) =>
    Math.max(x1, x2) > b.x1 + inset &&
    Math.min(x1, x2) < b.x2 - inset &&
    Math.max(y1, y2) > b.y1 + inset &&
    Math.min(y1, y2) < b.y2 - inset;

  const labelled = edges.filter((e) => e.bg && e.text);
  // A decision counts as the diamond it is drawn as: the corners of its
  // bounding box are free for labels (DD-062)
  const nodeShapes = [...svg.querySelectorAll(".suiren-node")].map((el) => ({ b: box(el), diamond: el.classList.contains("suiren-decision") }));
  const onNode = (label, { b, diamond }) => {
    if (!overlap(label, b, 1)) return false;
    if (!diamond) return true;
    const cx = (b.x1 + b.x2) / 2;
    const cy = (b.y1 + b.y2) / 2;
    const px = Math.min(Math.max(cx, label.x1), label.x2);
    const py = Math.min(Math.max(cy, label.y1), label.y2);
    return Math.abs(px - cx) / ((b.x2 - b.x1) / 2) + Math.abs(py - cy) / ((b.y2 - b.y1) / 2) < 1;
  };
  for (const edge of labelled) {
    const name = edge.text.textContent;
    const bg = box(edge.bg);
    const t = edge.text.getBBox();
    if (t.width > bg.x2 - bg.x1 + TOLERANCE) {
      add("error", "edge-label-overflow", name, `${round(t.width)} px of text on a ${round(bg.x2 - bg.x1)} px background`);
    }
    for (const node of nodeShapes) {
      if (onNode(bg, node)) {
        add("error", "edge-label-on-node", name, "covers part of a node");
        break;
      }
    }
    for (const other of labelled) {
      if (other !== edge && labelled.indexOf(other) > labelled.indexOf(edge) && overlap(bg, box(other.bg), 1)) {
        add("error", "edge-label-overlap", name, `overlaps the label "${other.text.textContent}"`);
      }
    }
    for (const other of edges) {
      if (other === edge) continue;
      if (segments(other.path).some((s) => segmentHitsBox(s, bg, 1))) {
        add("warning", "line-under-label", name, "another edge's line runs under this label");
      }
    }
  }
  return problems;
}

/**
 * Runs in the browser: parses SVG text as an XML document, as a browser does
 * with an .svg file or an image (DD-059). Inline in HTML, where the other
 * checks measure, a browser forgives what it refuses here.
 *
 * @param {string} text - SVG file content
 * @returns {string | null} The parser's complaint, or null when well-formed
 */
export function xmlError(text) {
  const error = new DOMParser().parseFromString(text, "image/svg+xml").querySelector("parsererror");
  if (!error) return null;
  return (error.querySelector("div")?.textContent ?? error.textContent).trim().split("\n")[0];
}

/**
 * Runs in the browser: compares two PNGs (data URLs) pixel by pixel and
 * returns the number of changed pixels and an image highlighting them.
 */
export async function comparePngs([before, after]) {
  const load = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  const [a, b] = await Promise.all([load(before), load(after)]);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const pixels = (img) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  };
  const pa = pixels(a);
  const pb = pixels(b);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 0.25;
  ctx.drawImage(b, 0, 0);
  ctx.globalAlpha = 1;
  const out = ctx.getImageData(0, 0, width, height);
  let changed = 0;
  for (let i = 0; i < pa.length; i += 4) {
    const delta = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]));
    if (delta > 40) {
      changed++;
      out.data[i] = 220;
      out.data[i + 1] = 30;
      out.data[i + 2] = 50;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return { changed, total: width * height, image: canvas.toDataURL("image/png") };
}
