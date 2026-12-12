// Zoom shared by the two previews (DD-056, DD-094), put by prepare.mjs
// before webview-main.js (the .swim preview) and preview-main.js (the
// Markdown preview): the limits, the step, the words of the buttons, and how
// a scroll box of renderScrollable is drawn at a scale. Zooming scales the
// drawn SVGs (their width and height from their view boxes), so lines and
// text stay sharp and the box has true scroll sizes.

/** Zoom limits and the step of the buttons and commands */
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.25;

/** Words of the zoom buttons, as the .swim preview's toolbar has them (swim.mjs) */
const ZOOM_WORDS = {
  en: { bar: "Zoom", out: "Zoom out", in: "Zoom in", reset: "Actual size", fit: "Fit", fitTitle: "Show the whole diagram", width: "Width", widthTitle: "Fit the width" },
  ja: { bar: "拡大縮小", out: "縮小", in: "拡大", reset: "実寸", fit: "全体", fitTitle: "図全体を表示", width: "幅", widthTitle: "幅に合わせる" },
};

/** A scale within the limits */
const clampZoom = (z) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

/** The header and body SVGs of a scroll box, and the title's above them (DD-081) */
const boxSvgs = (box) => [...(box?.querySelectorAll(".suiren-scroll-header > svg, .suiren-scroll-body > svg, .suiren-scroll-title > svg") ?? [])];

/** Whether a scroll box holds horizontal lanes (DD-043), whose names are a column at the left */
const isHorizontal = (box) => Boolean(box?.querySelector('svg[data-orientation="horizontal"]'));

/** A scroll box's diagram size at 100%, from the SVGs' view boxes */
function naturalSize(box) {
  const view = (selector) => box?.querySelector(`${selector} > svg`)?.viewBox.baseVal;
  const [head, body] = [view(".suiren-scroll-header"), view(".suiren-scroll-body")];
  if (!head || !body) return null;
  // The title spans the whole width above the rest
  const title = view(".suiren-scroll-title") ?? { width: 0, height: 0 };
  return isHorizontal(box)
    ? { width: Math.max(title.width, head.width + body.width), height: title.height + Math.max(head.height, body.height) }
    : { width: Math.max(title.width, head.width, body.width), height: title.height + head.height + body.height };
}

/** Draws a scroll box's SVGs at a scale */
function drawBoxAt(box, scale) {
  for (const svg of boxSvgs(box)) {
    svg.setAttribute("width", String(svg.viewBox.baseVal.width * scale));
    svg.setAttribute("height", String(svg.viewBox.baseVal.height * scale));
  }
}
