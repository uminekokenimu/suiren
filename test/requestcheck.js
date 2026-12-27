/**
 * The yardstick for requests to the routing (DD-145, DD-147): what a request
 * may say, for the tests alone. The tool routes only what asking makes, so it
 * does not check it again; here every request is checked, those that asking
 * makes and those written by hand. By the habit for options (DD-108) what
 * cannot be routed is a `RangeError` that names the place in the request,
 * what is allowed there, and what was given:
 * `In the request, 'links[3].to' must be the id of a box, got "stroe"`.
 */

import { boundsWords, shown } from "../dist/options.js";
import { route } from "../dist/routing.js";
import { findLines } from "./routelines.js";

const ANY = {};
const SIZE = { above: 0 };
/** The ground of a picture begins at 0, down the flow and across it */
const ON_GROUND = { min: 0 };
const WHOLE = { min: 0, whole: true };
/** The words of a request that are chosen from a few */
const OUTLINES = ["diamond", "pill"];
const HEADS = ["end", "both", "none"];
/** Room for the rounding of sums, in px: a part that ends on the edge of its box lies in it */
const ROUNDING = 0.001;

/**
 * Draws the lines of a request written by hand: finds them places where it
 * names none, checks it, and routes it.
 *
 * @param request - The request; `lines` may be left out
 * @returns The lines, as the routing gives them
 * @throws RangeError for a request that cannot be read
 */
export function routeChecked(request) {
  const lined = { ...request, lines: request.lines ?? findLines(request.boxes) };
  checkRequest(lined);
  return route(lined);
}

/**
 * Checks a request before it is routed. A request can come from a file or
 * be written by hand, so the kinds of its values are checked too, not
 * only what the types cannot say.
 *
 * @param request - The request
 * @throws RangeError at the first place that cannot be read
 */
export function checkRequest(request) {
  object("", request);
  const { boxes, links, lines, bands, limit } = request;
  list("boxes", boxes);
  const ids = new Set();
  for (let k = 0; k < boxes.length; k++) checkBox(boxes[k], k, ids);
  list("links", links);
  for (let k = 0; k < links.length; k++) {
    const link = links[k];
    object(`links[${k}]`, link);
    if (!ids.has(link.from)) throw wrong(`links[${k}].from`, "the id of a box", link.from);
    if (!ids.has(link.to)) throw wrong(`links[${k}].to`, "the id of a box", link.to);
    if (link.kind !== undefined && typeof link.kind !== "string") throw wrong(`links[${k}].kind`, "a text", link.kind);
    if (link.heads !== undefined && !HEADS.includes(link.heads)) throw wrong(`links[${k}].heads`, '"end", "both", or "none"', link.heads);
    for (const mark of ["back", "labelled"]) checkMark(`links[${k}].${mark}`, link[mark]);
  }
  object("lines", lines);
  for (const way of ["down", "across"]) {
    list(`lines.${way}`, lines[way]);
    for (let k = 0; k < lines[way].length; k++) {
      const line = lines[way][k];
      object(`lines.${way}[${k}]`, line);
      if (!within(line.at, ON_GROUND)) throw outside(`lines.${way}[${k}].at`, ON_GROUND, line.at);
      if (line.choice !== undefined && !within(line.choice, ON_GROUND)) throw outside(`lines.${way}[${k}].choice`, ON_GROUND, line.choice);
      if (line.about !== undefined && !within(line.about, ANY)) throw outside(`lines.${way}[${k}].about`, ANY, line.about);
    }
  }
  if (bands !== undefined) {
    list("bands", bands);
    bands.forEach((band, k) => {
      object(`bands[${k}]`, band);
      if (!within(band.x, ANY)) throw outside(`bands[${k}].x`, ANY, band.x);
      if (!within(band.width, SIZE)) throw outside(`bands[${k}].width`, SIZE, band.width);
    });
  }
  // What is left of a limit may be nothing, and Infinity is no limit
  if (limit !== undefined && (typeof limit !== "number" || Number.isNaN(limit))) throw wrong("limit", boundsWords(ANY), limit);
}

/** Checks a box, and that its id is the first of its kind. */
function checkBox(box, k, ids) {
  object(`boxes[${k}]`, box);
  const { id, x, y, width, height, outline, parts, ties, group, comb } = box;
  if (typeof id !== "string") throw wrong(`boxes[${k}].id`, "a text", id);
  if (ids.has(id)) throw wrong(`boxes[${k}].id`, "an id that no other box has", id);
  ids.add(id);
  if (!within(width, SIZE)) throw outside(`boxes[${k}].width`, SIZE, width);
  if (!within(height, SIZE)) throw outside(`boxes[${k}].height`, SIZE, height);
  if (!within(x, { min: width / 2 })) throw wrong(`boxes[${k}].x`, "a number of half its width or more, so that the box lies on the ground, which begins at 0", x);
  if (!within(y, { min: height / 2 })) throw wrong(`boxes[${k}].y`, "a number of half its height or more, so that the box lies on the ground, which begins at 0", y);
  for (const mark of ["thin", "across"]) checkMark(`boxes[${k}].${mark}`, box[mark]);
  if (outline !== undefined && !OUTLINES.includes(outline)) throw wrong(`boxes[${k}].outline`, '"diamond" or "pill"', outline);
  if (outline !== undefined && box.thin) throw wrong(`boxes[${k}].outline`, "left out for a thin bar", outline);
  if (group !== undefined && typeof group !== "string") throw wrong(`boxes[${k}].group`, "a text", group);
  if (comb !== undefined && !within(comb, WHOLE)) throw outside(`boxes[${k}].comb`, WHOLE, comb);
  if (parts !== undefined) checkRects(`boxes[${k}].parts`, parts, box);
  if (parts !== undefined && parts.length === 0) throw wrong(`boxes[${k}].parts`, "a list of one part or more", parts);
  if (ties !== undefined) checkRects(`boxes[${k}].ties`, ties, box);
  if (ties !== undefined && parts === undefined) throw wrong(`boxes[${k}].ties`, "left out for a box without parts", ties);
}

/** Checks a mark, which is there or not: a thing without it leaves it out. */
function checkMark(place, value) {
  if (value !== undefined && value !== true) throw wrong(place, "true or left out", value);
}

/** Checks a list of rectangles, and that each lies in its box: a link that ends at the box finds no part that lies elsewhere. */
function checkRects(place, rects, box) {
  const inside = (from, size, middle, whole) => from >= middle - whole / 2 - ROUNDING && from + size <= middle + whole / 2 + ROUNDING;
  list(place, rects);
  rects.forEach((rect, k) => {
    object(`${place}[${k}]`, rect);
    for (const side of ["x", "y"]) if (!within(rect[side], ANY)) throw outside(`${place}[${k}].${side}`, ANY, rect[side]);
    for (const side of ["width", "height"]) if (!within(rect[side], SIZE)) throw outside(`${place}[${k}].${side}`, SIZE, rect[side]);
    if (!inside(rect.x, rect.width, box.x, box.width) || !inside(rect.y, rect.height, box.y, box.height)) throw wrong(`${place}[${k}]`, "a rectangle inside its box", rect);
  });
}

/** Whether a value is a finite number inside some bounds. */
function within(value, bounds) {
  const { min, above, whole } = bounds;
  return Number.isFinite(value) && (min === undefined || value >= min) && (above === undefined || value > above) && (!whole || Number.isInteger(value));
}

/** Refuses what is no object. */
function object(place, value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw place === "" ? new RangeError(`The request must be an object, got ${shown(value)}`) : wrong(place, "an object", value);
}

/** Refuses what is no list. */
function list(place, value) {
  if (!Array.isArray(value)) throw wrong(place, "a list", value);
}

/** The error of a number that is none, or not inside its bounds. */
function outside(place, bounds, value) {
  return wrong(place, boundsWords(bounds), value);
}

/** The error of a place in a request: where it is, what is allowed there, and what was given. */
function wrong(place, allowed, value) {
  return new RangeError(`In the request, '${place}' must be ${allowed}, got ${shown(value)}`);
}
