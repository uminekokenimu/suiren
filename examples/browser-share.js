// A link that holds the diagram itself (DD-160): the part of an address behind
// "#", made from the editor's text and the options that change the drawing,
// and read back. A browser sends that part to no server. No DOM here:
// browser-example.js holds the button and the address,
// test/playground-share.test.js checks the form in Node.js.
//
// The form of version 1 (the page promises nobody that a link opens later):
//
//   #v1=<base64url, no padding, of the zlib form of the UTF-8 bytes of a JSON object>
//
//   { "text": string, "horizontal"?: true, "uniform"?: true, "side"?: true, "laneOrder"?: true }
//
// The zlib form (RFC 1950, "deflate" to a browser) ends in a checksum of the
// bytes, so that a link with a changed letter is refused and never opens as
// another diagram.

/** What stands in front of a link's data */
const PREFIX = "#v1=";

/** The options that a link carries, by their keys in it: only those switched on are written */
export const SHARED_OPTIONS = /** @type {const} */ (["horizontal", "uniform", "side", "laneOrder"]);

/** The longest data (behind "#v1=") that is unpacked, in characters: whatever MAX_UNPACKED allows is shorter, packed */
export const MAX_PACKED = 100_000;

/** The most bytes that are unpacked (the largest example needs 58,297). Raising it breaks no link; lowering it does */
export const MAX_UNPACKED = 64 * 1024;

/** How many packed bytes are unpacked at a time: deflate makes at most about a thousand times as many of them */
const SLICE = 512;

/** The length, in characters, above which a link may not survive every program it is sent with */
export const LONG_LINK = 2000;

/**
 * @typedef {{ horizontal?: boolean, uniform?: boolean, side?: boolean, laneOrder?: boolean }} SharedOptions
 *
 * @typedef {"none" | "newer" | "damaged" | "too-large" | "unsupported"} LinkProblem
 * Why there is no diagram: the address holds no link of this page, one of a
 * later form, one that is damaged or cut off, one beyond the limits, or this
 * browser cannot pack and unpack.
 */

/** What the page says about a link that it cannot read; nothing about an address without one */
export const LINK_PROBLEMS = {
  newer: "The link cannot be opened: it was made by a newer playground than this one.",
  damaged: "The link cannot be opened: it is damaged or was cut off on its way.",
  "too-large": "The link cannot be opened: it holds more than this page unpacks.",
  unsupported: "The link cannot be opened: this browser is too old to unpack it.",
};

/**
 * The largest diagram, and the most routing work, that the page draws
 * unasked when the text came by a link (DD-163): the `limits` of the
 * library. A link is short and its text is somebody else's, and without
 * limits 4 kB of text can keep the tab busy for a quarter of a minute. Every
 * sample of the page and every example of the repository but the 1000-part
 * machine is drawn within them, unchanged, and a text over the routing work
 * is refused after about a quarter of a second. Raising them breaks no
 * link. The extension for VS Code has the same limits for the blocks of its
 * Markdown preview (vscode/swim.mjs).
 */
export const LINK_LIMITS = Object.freeze({ lanes: 40, nodes: 300, edges: 300, work: 400_000 });

/** What the page says about the diagram of a link that is over LINK_LIMITS, beside the button that draws it */
export const HEAVY_LINK = "The diagram of the link was not drawn: it is larger than this page draws unasked, and drawing it can keep this tab busy for a long time. Its text is in the editor; it is drawn when you change it or press the button.";

/** What the page says when it cannot make a link */
export const SHARE_PROBLEMS = {
  "too-large": "No link was made: the text is too large for one.",
  unsupported: "No link was made: this browser is too old to pack one.",
};

/** A packing or unpacking stream, or null where the browser has none */
function deflateStream(name) {
  try {
    return new globalThis[name]("deflate");
  } catch {
    // The class is missing, or does not know the format
    return null;
  }
}

/**
 * Sends bytes through a stream, a slice at a time and no faster than the
 * result is read, and stops when the result passes `max` bytes.
 *
 * @returns {Promise<Uint8Array | null>} null when there is more than `max`
 */
async function through(stream, bytes, max) {
  let at = 0;
  const slices = new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) controller.close();
      else controller.enqueue(bytes.slice(at, (at += SLICE)));
    },
  }, { highWaterMark: 0 });
  const reader = slices.pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return whole;
}

/** Bytes as base64url without padding */
function toBase64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The bytes of base64url without padding; null for anything else */
function fromBase64url(data) {
  if (!/^[A-Za-z0-9_-]+$/.test(data) || data.length % 4 === 1) return null;
  return Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

/**
 * The part of an address that holds a diagram.
 *
 * @param {string} text - The editor's text, drawable or not
 * @param {SharedOptions} [options] - Those switched on are written, any other is left out
 * @returns {Promise<{ part: string } | { problem: "too-large" | "unsupported" }>} `part` starts with "#";
 *   a link that this page would not open again is not made
 */
export async function makeSharePart(text, options = {}) {
  const held = { text };
  for (const name of SHARED_OPTIONS) if (options[name] === true) held[name] = true;
  const bytes = new TextEncoder().encode(JSON.stringify(held));
  if (bytes.length > MAX_UNPACKED) return { problem: "too-large" };
  const stream = deflateStream("CompressionStream");
  if (stream === null) return { problem: "unsupported" };
  const data = toBase64url(await through(stream, bytes, Infinity));
  return data.length > MAX_PACKED ? { problem: "too-large" } : { part: PREFIX + data };
}

/**
 * Whether the part of an address behind "#" is a link of this page, of this version or a later one.
 *
 * @param {string} part - As `location.hash` gives it
 * @returns {boolean}
 */
export function isSharePart(part) {
  return /^#v[1-9]\d*=/.test(part);
}

/**
 * The diagram that a part of an address holds. The text is data that somebody
 * else may have written: show it as text and draw it with the library, never
 * use it as markup.
 *
 * @param {string} part - As `location.hash` gives it, with its "#"
 * @returns {Promise<{ text: string, options: Required<SharedOptions> } | { problem: LinkProblem }>}
 */
export async function readSharePart(part) {
  if (!isSharePart(part)) return { problem: "none" };
  if (!part.startsWith(PREFIX)) return { problem: "newer" };
  const data = part.slice(PREFIX.length);
  if (data.length > MAX_PACKED) return { problem: "too-large" };
  const packed = fromBase64url(data);
  if (packed === null) return { problem: "damaged" };
  const stream = deflateStream("DecompressionStream");
  if (stream === null) return { problem: "unsupported" };
  let held;
  try {
    const bytes = await through(stream, packed, MAX_UNPACKED);
    if (bytes === null) return { problem: "too-large" };
    held = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    return { problem: "damaged" };
  }
  if (typeof held?.text !== "string") return { problem: "damaged" };
  // Keys that are not known here are ignored, and an option is on only when it is true
  const options = Object.fromEntries(SHARED_OPTIONS.map((name) => [name, held[name] === true]));
  return { text: held.text, options };
}
