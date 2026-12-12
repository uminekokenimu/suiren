// The Markdown preview's script (DD-052, DD-055, DD-094), appended by
// prepare.mjs to the code of suiren/interactive, suiren's anchors, and
// zoom.js inside one function: attachInteractions and the zoom's limits and
// helpers are in scope. VS Code's own scroll sync moves the page, using the
// line anchors each diagram carries (lineAnchors); this script marks the
// steps written on the line under the cursor, scrolls a wide diagram
// sideways to them, keeps the lane names above a tall diagram in view while
// the page scrolls past it, and zooms each diagram by itself (buttons above
// it, Ctrl+wheel over it), placing its line anchors again at every zoom.
attachInteractions(document.body, {});

const style = document.createElement("style");
style.textContent = [
  ".suiren-diagram-block .suiren-cursor .suiren-node { stroke: var(--vscode-focusBorder, #0078d4) !important; stroke-width: 3px !important; }",
  ".suiren-diagram-block .suiren-scroll-header { will-change: transform; }",
  // The zoom buttons, as the .swim preview's (swim.mjs), with a border in high contrast themes
  ".suiren-zoom { display: flex; justify-content: flex-end; gap: 2px; margin-bottom: 4px; }",
  ".suiren-zoom button { font: inherit; font-size: 12px; line-height: 18px; min-width: 28px; padding: 1px 6px; color: var(--vscode-button-secondaryForeground, inherit); background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2)); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: 2px; cursor: pointer; }",
  ".suiren-zoom button:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.35)); }",
  '.suiren-zoom button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder, #0078d4); }',
].join("\n");
document.head.appendChild(style);

let marked = [];
/** Marks the steps written on a line (0-based, as VS Code counts) */
function markLine(line) {
  for (const group of marked) group.classList.remove("suiren-cursor");
  marked = [];
  // VS Code's markdown.preview.markEditorSelection
  if (!document.body.classList.contains("showEditorSelection")) return;
  for (const block of document.querySelectorAll(".suiren-diagram-block[data-suiren-lines]")) {
    let lines;
    try {
      lines = JSON.parse(block.getAttribute("data-suiren-lines"));
    } catch {
      continue;
    }
    const ids = lines[String(line)] ?? [];
    if (ids.length === 0) continue;
    const groups = [...block.querySelectorAll(".suiren-node-group")].filter((g) => ids.includes(g.getAttribute("data-id")));
    for (const group of groups) group.classList.add("suiren-cursor");
    marked.push(...groups);
    // Sideways only: the page itself belongs to VS Code's scroll sync
    const box = block.querySelector(".suiren-scroll");
    if (box && groups.length > 0) {
      const b = box.getBoundingClientRect();
      const g = groups[0].getBoundingClientRect();
      if (g.left < b.left || g.right > b.right) box.scrollLeft += g.left - b.left - (b.width - g.width) / 2;
    }
  }
}

/** Keeps the lane names of a tall diagram at the top while the page scrolls past it */
function stickLaneNames() {
  for (const box of document.querySelectorAll(".suiren-diagram-block[data-suiren-lines] > .suiren-scroll")) {
    const header = box.querySelector(".suiren-scroll-header");
    // Horizontal lanes keep their names at the left, in the box's own sideways scroll
    if (!header || box.querySelector('svg[data-orientation="horizontal"]')) continue;
    // A title above the lane names scrolls away first (DD-081)
    const title = box.querySelector(".suiren-scroll-title")?.offsetHeight ?? 0;
    const r = box.getBoundingClientRect();
    const shift = Math.max(0, Math.min(-r.top - title, r.height - title - header.offsetHeight));
    header.style.transform = shift > 0 ? `translateY(${shift}px)` : "";
  }
}

// Zoom (DD-094): each diagram by itself, as the .swim preview zooms (DD-056)
/** Space markdown.ts leaves between the lane names and an anchored row (its ANCHOR_MARGIN): it does not scale */
const ANCHOR_MARGIN = 8;
/**
 * The zoom of each diagram, by the id of its body SVG (made from the block's
 * name): a scale, or "fit" or "width". Kept while the page lives, so a
 * redraw after an edit, which brings new elements at 100%, keeps it.
 */
const zooms = new Map();
/** The scale each diagram's elements are drawn at */
const scales = new WeakMap();
/** Where markdown.ts put each line anchor, at 100% and without the buttons */
const anchorTops = new WeakMap();

const diagramBlocks = () => [...document.querySelectorAll(".suiren-diagram-block[data-suiren-lines]")];
const scrollBox = (block) => block.querySelector(":scope > .suiren-scroll");
const keyOf = (block) => block.querySelector(".suiren-scroll-body > svg")?.id ?? "";

/** The scale of a zoom: a number, or what fits the column ("width") or also the view's height ("fit"), never above 100% */
function scaleOf(block, zoom) {
  if (typeof zoom === "number") return zoom;
  const box = scrollBox(block);
  const size = naturalSize(box);
  if (!size) return 1;
  const width = box.clientWidth / size.width;
  const bar = block.querySelector(":scope > .suiren-zoom")?.offsetHeight ?? 0;
  return clampZoom(Math.min(1, zoom === "fit" ? Math.min(width, (window.innerHeight - bar) / size.height) : width));
}

/**
 * Places the line anchors for a scale: VS Code's scroll sync reads where
 * they are whenever it scrolls, so a step's row keeps landing just below the
 * lane names. markdown.ts put each at (row - lane names) - margin; the
 * drawing scales, the margin does not. An anchor at 0 marks the top of the
 * drawing (a title's line) and stays there.
 */
function placeAnchors(block, scale) {
  const offset = scrollBox(block).offsetTop;
  for (const anchor of block.querySelectorAll(":scope > .suiren-line-anchor")) {
    if (!anchorTops.has(anchor)) anchorTops.set(anchor, parseFloat(anchor.style.top) || 0);
    const base = anchorTops.get(anchor);
    const at = base === 0 ? 0 : Math.max(0, Math.round((base + ANCHOR_MARGIN) * scale - ANCHOR_MARGIN));
    anchor.style.top = `${offset + at}px`;
  }
}

/** The words of a diagram's buttons: those of its accessible text (the editor's language) */
const wordsOf = (block) => (block.querySelector("svg[lang]")?.getAttribute("lang") ?? "").startsWith("ja") ? ZOOM_WORDS.ja : ZOOM_WORDS.en;

/** Puts the zoom buttons above a diagram, as the .swim preview has them */
function addButtons(block) {
  const words = wordsOf(block);
  const bar = document.createElement("div");
  bar.className = "suiren-zoom";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", words.bar);
  for (const [action, text, title] of [["out", "\u2212", words.out], ["reset", "100%", words.reset], ["in", "+", words.in], ["fit", words.fit, words.fitTitle], ["width", words.width, words.widthTitle]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("data-zoom", action);
    button.title = title;
    button.setAttribute("aria-label", title);
    button.textContent = text;
    if (action === "fit" || action === "width") button.setAttribute("aria-pressed", "false");
    bar.appendChild(button);
  }
  block.insertBefore(bar, block.firstChild);
}

/**
 * Draws a diagram at its zoom, keeping the point under the pointer in place
 * (the page scrolls by what grew above it; VS Code's sync then gives the
 * editor the lines in view, through the anchors placed first), or, from the
 * buttons, the middle of the box sideways and the buttons where they are.
 */
function drawBlock(block, zoom, at = null) {
  const box = scrollBox(block);
  if (!box) return;
  const next = clampZoom(scaleOf(block, zoom));
  const k = next / (scales.get(block) ?? 1);
  const r = box.getBoundingClientRect();
  const fx = at ? at.x - r.left : box.clientWidth / 2;
  const left = (box.scrollLeft + fx) * k - fx;
  drawBoxAt(box, next);
  scales.set(block, next);
  box.scrollLeft = Math.max(0, left);
  placeAnchors(block, next);
  const bar = block.querySelector(":scope > .suiren-zoom");
  if (bar) {
    bar.querySelector('[data-zoom="reset"]').textContent = `${Math.round(next * 100)}%`;
    for (const mode of ["fit", "width"]) bar.querySelector(`[data-zoom="${mode}"]`).setAttribute("aria-pressed", String(zoom === mode));
  }
  if (at && k !== 1) window.scrollBy(0, (at.y - r.top) * (k - 1));
  stickLaneNames();
}

function setZoom(block, zoom, at = null) {
  zooms.set(keyOf(block), zoom);
  drawBlock(block, zoom, at);
}

/** The buttons: "in", "out", "reset", "fit", "width" */
function zoomAction(block, action) {
  const scale = scales.get(block) ?? 1;
  if (action === "in") setZoom(block, Math.min(ZOOM_MAX, scale * ZOOM_STEP));
  else if (action === "out") setZoom(block, Math.max(ZOOM_MIN, scale / ZOOM_STEP));
  else if (action === "reset") setZoom(block, 1);
  else if (action === "fit" || action === "width") setZoom(block, action);
}

/** Gives new diagrams (the first drawing, or a redraw after an edit) their buttons and their zoom */
function refresh() {
  for (const block of diagramBlocks()) {
    if (scales.has(block) || !scrollBox(block)) continue;
    addButtons(block);
    scales.set(block, 1);
    drawBlock(block, zooms.get(keyOf(block)) ?? 1);
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest?.(".suiren-zoom > [data-zoom]");
  const block = button?.closest(".suiren-diagram-block[data-suiren-lines]");
  if (block) zoomAction(block, button.getAttribute("data-zoom"));
});
document.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    const block = event.target.closest?.(".suiren-diagram-block[data-suiren-lines]");
    if (!block || !scrollBox(block)?.contains(event.target)) return;
    event.preventDefault();
    const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * 0.0015)));
    setZoom(block, clampZoom((scales.get(block) ?? 1) * factor), { x: event.clientX, y: event.clientY });
  },
  { passive: false }
);
// VS Code replaces the elements of a changed part of the page; new diagrams get their zoom before they are painted
let refreshing = false;
new MutationObserver(() => {
  if (refreshing) return;
  refreshing = true;
  queueMicrotask(() => {
    refreshing = false;
    refresh();
  });
}).observe(document.body, { childList: true, subtree: true });

window.addEventListener("scroll", stickLaneNames, { passive: true });
window.addEventListener("resize", () => {
  for (const block of diagramBlocks()) {
    const zoom = zooms.get(keyOf(block));
    if (zoom === "fit" || zoom === "width") drawBlock(block, zoom);
  }
  stickLaneNames();
});
window.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "onDidChangeTextEditorSelection" && typeof data.line === "number") markLine(Math.floor(data.line));
  // Content updates replace the diagrams
  setTimeout(stickLaneNames, 0);
});
refresh();
stickLaneNames();
