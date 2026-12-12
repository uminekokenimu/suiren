// The preview of a .swim file (DD-053, DD-055), appended by prepare.mjs to the
// code of suiren/interactive, suiren's anchors, and zoom.js inside one
// function: attachInteractions, rowStarts, increasingAnchors, lineMap,
// positionOfLine, lineOfPosition, and the zoom's limits and helpers are in
// scope.
// - Clicking a step shows where it is written; clicking a linked step opens
//   its target; later edits replace the diagram in place, keeping the scroll
//   position, and an error keeps the last diagram, faded, under the message.
// - The preview stays in step with the editor: the editor's top line maps to
//   a scroll position through anchors at the steps (the longest run of them
//   in order, as the scroll sync of an earlier prototype maps two panes), and back; the steps on the
//   cursor's line are marked and scrolled into view while typing. Scrolling
//   done here is remembered, so its echo is not sent back to the editor.
// - The diagram zooms (DD-056) with Ctrl+wheel (a pinch on a touchpad), the
//   buttons above it, and the extension's commands: the point under the
//   pointer stays put, "fit" and "width" follow the panel's size, and the
//   zoom is kept with the panel. Scroll sync measures the drawing again.
// - The page starts without a diagram (DD-070): it says "ready", and the
//   drawing arrives when the extension's worker has made it; a bar shows
//   while a drawing takes long. The buttons at the left ask the extension to
//   save the diagram; for a PNG the extension sends the SVG back here, where
//   a canvas can draw it.
const vscode = acquireVsCodeApi();
const diagram = document.getElementById("diagram");
const banner = document.getElementById("error");
const zoomBar = document.getElementById("zoom");
const saveBar = document.getElementById("save");

/** Space between the lane names and a step scrolled to the top */
const MARGIN = 12;
/** A scroll event this close to the position set here is its echo (as in that prototype) */
const ECHO_PX = 3;

const readJson = (text, fallback) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};
let steps = { lines: {}, anchors: [], lineCount: 0 };
let sync = readJson(document.body.dataset.sync, { fromEditor: true, toEditor: true, mark: true });
/** The number of the drawing shown: the same one sent again changes nothing */
let shown = null;
/** Whether a diagram has been drawn on this page: the first one goes to the editor's place */
let placed = false;
/** A drawing that takes longer than this shows the bar at the top */
const BUSY_MS = 400;
let busyTimer = null;
function busy(on) {
  clearTimeout(busyTimer);
  busyTimer = on ? setTimeout(() => document.body.classList.add("busy"), BUSY_MS) : null;
  if (!on) document.body.classList.remove("busy");
}
let errorAt = null;
let map = null;
let expected = null;
let cursorLine = null;
let cursorColumn = 0;
let marked = [];

// ZOOM_MIN, ZOOM_MAX, and ZOOM_STEP come from zoom.js
const validZoom = (z) => z === "fit" || z === "width" || (typeof z === "number" && z >= ZOOM_MIN && z <= ZOOM_MAX);
/** A scale, or "fit" (the whole diagram) or "width" (its width), never above 100% */
let zoom = validZoom(vscode.getState()?.zoom) ? vscode.getState().zoom : 1;
/** The scale the SVGs are drawn at */
let scale = 1;
const saveState = () => vscode.setState({ uri: document.body.dataset.uri, zoom });
saveState();

const box = () => diagram.querySelector(".suiren-scroll");
// Horizontal lanes (DD-043), with or without a title above them: the box is a flex row only without one
const horizontal = () => isHorizontal(box());
const header = () => box()?.querySelector(".suiren-scroll-header");
const headerSize = () => (header() ? (horizontal() ? header().offsetWidth : header().offsetHeight) : 0);
const groupsOf = (ids) => [...diagram.querySelectorAll(".suiren-node-group")].filter((g) => ids.includes(g.getAttribute("data-id")));
const scrollPosition = () => (horizontal() ? box().scrollLeft : box().scrollTop);
const scrollMax = () => (horizontal() ? box().scrollWidth - box().clientWidth : box().scrollHeight - box().clientHeight);

/** Where a step starts and ends along the scroll axis, in the box's content */
function extent(group) {
  const b = box().getBoundingClientRect();
  const g = group.getBoundingClientRect();
  return horizontal()
    ? { start: g.left - b.left + box().scrollLeft, end: g.right - b.left + box().scrollLeft }
    : { start: g.top - b.top + box().scrollTop, end: g.bottom - b.top + box().scrollTop };
}

/** Draws the SVGs at a scale, without moving the scroll position */
function drawAt(next) {
  scale = next;
  drawBoxAt(box(), scale);
  map = null;
  if (zoomBar) {
    zoomBar.querySelector('[data-zoom="reset"]').textContent = `${Math.round(scale * 100)}%`;
    for (const mode of ["fit", "width"]) zoomBar.querySelector(`[data-zoom="${mode}"]`).setAttribute("aria-pressed", String(zoom === mode));
  }
}

/** The scale of a zoom: a number, or what fits the box */
function scaleOf(z) {
  if (typeof z === "number") return z;
  const b = box();
  const size = naturalSize(b);
  if (!b || !size) return 1;
  const r = b.getBoundingClientRect();
  if (z === "fit") return Math.max(ZOOM_MIN, Math.min(1, r.width / size.width, r.height / size.height));
  // Width: leave room for the vertical scroll bar the height will need
  let s = Math.min(1, r.width / size.width);
  if (size.height * s > r.height) s = Math.min(1, (r.width - (b.offsetWidth - b.clientWidth || 16)) / size.width);
  return Math.max(ZOOM_MIN, s);
}

/**
 * Zooms, keeping the point under the pointer (or the middle of the box) in
 * place; the scroll this causes is not sent to the editor.
 */
function setZoom(z, at = null) {
  const b = box();
  zoom = z;
  saveState();
  if (!b) return;
  const next = clampZoom(scaleOf(z));
  const r = b.getBoundingClientRect();
  const fx = at ? at.x - r.left : b.clientWidth / 2;
  const fy = at ? at.y - r.top : b.clientHeight / 2;
  const k = next / scale;
  const x = (b.scrollLeft + fx) * k - fx;
  const y = (b.scrollTop + fy) * k - fy;
  drawAt(next);
  b.scrollLeft = Math.max(0, x);
  b.scrollTop = Math.max(0, y);
  expected = scrollPosition();
}

/** Zoom buttons and commands: "in", "out", "reset", "fit", "width" */
function zoomAction(action) {
  if (action === "in") setZoom(Math.min(ZOOM_MAX, scale * ZOOM_STEP));
  else if (action === "out") setZoom(Math.max(ZOOM_MIN, scale / ZOOM_STEP));
  else if (action === "reset") setZoom(1);
  else if (action === "fit" || action === "width") setZoom(action);
}

/** The map from editor lines to scroll positions, measured from the drawing */
function currentMap() {
  if (map || !box()) return map;
  const align = headerSize() + MARGIN;
  // Each step is placed at the start of its row (rowStarts)
  const groups = [...diagram.querySelectorAll(".suiren-node-group")];
  const starts = rowStarts(groups.map(extent));
  const rowOf = new Map(groups.map((g, i) => [g.getAttribute("data-id"), starts[i]]));
  const measured = [];
  for (const anchor of steps.anchors) {
    if (rowOf.has(anchor.id)) measured.push({ line: anchor.line, position: rowOf.get(anchor.id) - align });
  }
  map = lineMap(increasingAnchors(measured, (a) => a.position), { line: Math.max(0, steps.lineCount - 1), position: scrollMax() });
  return map;
}

function scrollToPosition(position) {
  const b = box();
  if (!b) return;
  const target = Math.max(0, Math.min(scrollMax(), Math.round(position)));
  if (Math.abs(scrollPosition() - target) < 1) return;
  if (horizontal()) b.scrollLeft = target;
  else b.scrollTop = target;
  expected = scrollPosition();
}

/** Scrolls as little as needed to show the steps below the lane names */
function reveal(groups) {
  const b = box();
  if (!b || groups.length === 0) return;
  const r = b.getBoundingClientRect();
  const g = groups[0].getBoundingClientRect();
  const size = headerSize();
  if (horizontal()) {
    const left = r.left + size, right = r.right;
    if (g.left < left + MARGIN) scrollToPosition(b.scrollLeft - (left + MARGIN - g.left));
    else if (g.right > right - MARGIN) scrollToPosition(b.scrollLeft + Math.min(g.right - right + MARGIN, g.left - left - MARGIN));
  } else {
    const top = r.top + size, bottom = r.bottom;
    if (g.top < top + MARGIN) scrollToPosition(b.scrollTop - (top + MARGIN - g.top));
    else if (g.bottom > bottom - MARGIN) scrollToPosition(b.scrollTop + Math.min(g.bottom - bottom + MARGIN, g.top - top - MARGIN));
  }
}

/** Marks the steps written on the cursor's line and shows the one under the cursor */
function markCursor(line, column, follow) {
  cursorLine = line;
  cursorColumn = column ?? 0;
  const written = line === null ? [] : steps.lines[String(line)] ?? [];
  for (const group of marked) group.classList.remove("suiren-cursor");
  marked = sync.mark ? groupsOf(written.map((m) => m.id)) : [];
  for (const group of marked) group.classList.add("suiren-cursor");
  // The step written last at or before the cursor's column
  const under = written.filter((m) => m.column <= cursorColumn).at(-1) ?? written[0];
  if (follow && sync.fromEditor && under) reveal(groupsOf([under.id]));
}

/**
 * Draws an SVG on a canvas and sends the PNG back (DD-070): the extension
 * host has no canvas. The page's policy allows images from data: URLs.
 */
function toPng({ id, svg, width, height, scale, background }) {
  const fail = (error) => vscode.postMessage({ type: "png", id, error });
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext("2d");
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      vscode.postMessage({ type: "png", id, data: canvas.toDataURL("image/png") });
    } catch (e) {
      fail(String(e));
    }
  };
  image.onerror = () => fail("The drawing could not be read as an image");
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

attachInteractions(document.body, {
  onNodeClick: (node, event) => {
    event.preventDefault();
    vscode.postMessage(node.link ? { type: "open", href: node.link } : { type: "reveal", id: node.id });
  },
});

banner.addEventListener("click", () => {
  if (errorAt) vscode.postMessage({ type: "revealPosition", line: errorAt.line, column: errorAt.column });
});

// Scrolling here moves the editor, unless it is the echo of a scroll set here
let pendingReveal = null;
diagram.addEventListener(
  "scroll",
  () => {
    if (!box()) return;
    if (expected !== null) {
      const echo = Math.abs(scrollPosition() - expected) < ECHO_PX;
      expected = null;
      if (echo) return;
    }
    if (!sync.toEditor || pendingReveal !== null) return;
    pendingReveal = setTimeout(() => {
      pendingReveal = null;
      const m = currentMap();
      if (m) vscode.postMessage({ type: "revealLine", line: lineOfPosition(m, scrollPosition()) });
    }, 50);
  },
  true
);
window.addEventListener("resize", () => {
  map = null;
  if (typeof zoom !== "number") setZoom(zoom);
});
zoomBar?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-zoom]");
  if (button) zoomAction(button.getAttribute("data-zoom"));
});
saveBar?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-save]");
  if (button) vscode.postMessage({ type: "save", format: button.getAttribute("data-save") });
});
diagram.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * 0.0015)));
    setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, scale * factor)), { x: event.clientX, y: event.clientY });
  },
  { passive: false }
);

window.addEventListener("message", (event) => {
  const message = event.data;
  if (!message) return;
  if (message.type === "update") {
    // Sent again when the panel is shown, in case this page missed it
    if (message.seq !== undefined && message.seq === shown) return;
    shown = message.seq ?? null;
    busy(false);
    if (message.steps) steps = message.steps;
    if (message.sync) sync = message.sync;
    if (message.html !== null) {
      const b = box();
      const scroll = b ? { top: b.scrollTop, left: b.scrollLeft } : null;
      diagram.innerHTML = message.html;
      // The new drawing comes at 100%: draw it at the zoom
      scale = 1;
      drawAt(scaleOf(zoom));
      const next = box();
      if (next && scroll) {
        next.scrollTop = scroll.top;
        next.scrollLeft = scroll.left;
        expected = scrollPosition();
      }
    }
    errorAt = message.error;
    diagram.classList.toggle("stale", message.error !== null);
    banner.hidden = message.error === null;
    banner.textContent = message.error ? message.errorText : "";
    if (message.html !== null && !placed) {
      // The first drawing of this page goes to the editor's place
      placed = true;
      if (typeof message.top === "number" && sync.fromEditor && currentMap()) scrollToPosition(positionOfLine(currentMap(), message.top));
    }
    // The step being typed stays in view as the drawing changes
    markCursor(message.cursor ?? cursorLine, message.column ?? cursorColumn, message.html !== null);
  } else if (message.type === "drawing") {
    busy(true);
  } else if (message.type === "png") {
    toPng(message);
  } else if (message.type === "scrollToLine") {
    if (!sync.fromEditor) return;
    const m = currentMap();
    if (m) scrollToPosition(positionOfLine(m, message.line));
    if (typeof message.cursor === "number") markCursor(message.cursor, message.column, true);
  } else if (message.type === "zoom") {
    zoomAction(message.action);
  } else if (message.type === "cursor") {
    markCursor(message.line, message.column, true);
  }
});

// The zoom kept with the panel; the drawing is on its way
drawAt(scaleOf(zoom));
busy(true);
vscode.postMessage({ type: "ready" });
