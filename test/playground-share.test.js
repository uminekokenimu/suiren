/**
 * The link that holds a diagram (DD-160): what goes into it comes back to
 * the letter, whatever cannot be read is told by its kind, a changed letter
 * never gives another diagram, a small link cannot fill the memory, and the
 * fixed links of version 1 in playground-links.js still open.
 * tools/visual-pages.mjs uses the button and the links in Chromium, and the
 * links also in Firefox and WebKit.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { deflateRawSync, deflateSync, inflateSync } from "node:zlib";
import { LINK_PROBLEMS, MAX_PACKED, MAX_UNPACKED, SHARED_OPTIONS, SHARE_PROBLEMS, isSharePart, makeSharePart, readSharePart } from "../examples/browser-share.js";
import { SAMPLES } from "../examples/browser-samples.js";
import { FIXED } from "./playground-links.js";

const examples = fileURLToPath(new URL("../examples", import.meta.url));
const files = readdirSync(examples, { recursive: true }).filter((f) => f.endsWith(".swim")).sort();

/** Every combination of the options, each written out in full */
const COMBINATIONS = Array.from({ length: 2 ** SHARED_OPTIONS.length }, (_, bits) =>
  Object.fromEntries(SHARED_OPTIONS.map((name, k) => [name, (bits & (1 << k)) !== 0])));
const NO_OPTIONS = COMBINATIONS[0];

/** A link of version 1 made without the module: from bytes, from words, from a value */
const linkOf = (bytes) => `#v1=${deflateSync(bytes).toString("base64url")}`;
const linkOfJson = (value) => linkOf(Buffer.from(JSON.stringify(value)));

async function comesBack(text, options = {}) {
  const { part } = await makeSharePart(text, options);
  assert.match(part, /^#v1=[A-Za-z0-9_-]+$/);
  assert.deepStrictEqual(await readSharePart(part), { text, options: { ...NO_OPTIONS, ...options } });
  return part;
}

/** Runs with one of the browser's classes replaced */
async function withGlobal(name, value, run) {
  const kept = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  try {
    return await run();
  } finally {
    Object.defineProperty(globalThis, name, kept);
  }
}

describe("the fixed links of version 1 still open (DD-160)", () => {
  for (const { name, part, text, options } of FIXED) {
    it(name, async () => {
      assert.deepStrictEqual(await readSharePart(part), { text, options });
    });
  }

  it("holds the zlib form of a JSON object with the text and the options that are on, and nothing else", async () => {
    const { part } = await makeSharePart("A = 受付\n", { horizontal: true, uniform: true, side: true, laneOrder: true, theme: "dark", fit: true });
    const held = JSON.parse(inflateSync(Buffer.from(part.slice("#v1=".length), "base64url")).toString("utf8"));
    assert.deepStrictEqual(held, { text: "A = 受付\n", horizontal: true, uniform: true, side: true, laneOrder: true });
    const plain = await makeSharePart("A = 受付\n", { horizontal: false });
    assert.deepStrictEqual(JSON.parse(inflateSync(Buffer.from(plain.part.slice(4), "base64url")).toString("utf8")), { text: "A = 受付\n" });
  });
});

describe("a diagram comes back out of its link (DD-160)", () => {
  for (const sample of SAMPLES) {
    it(`the sample ${sample.id}, with every combination of the options`, async () => {
      for (const options of COMBINATIONS) await comesBack(sample.source, options);
    });
  }

  it(`all ${files.length} .swim files of examples/, with every combination of the options`, async () => {
    assert.ok(files.length >= 40 && files.some((f) => f.startsWith("large")), files.join(", "));
    for (const file of files) {
      const text = readFileSync(join(examples, file), "utf8");
      for (const options of COMBINATIONS) await comesBack(text, options);
    }
  });

  const ringi = readFileSync(join(examples, "business/ringi.swim"), "utf8");
  const length = `#v1=${deflateSync(JSON.stringify({ text: ringi })).toString("base64url")}`.length;
  it(`examples/business/ringi.swim in ${length} characters`, async () => {
    const part = await comesBack(ringi);
    assert.ok(part.length > 700 && part.length < 1100, `${part.length} characters`);
  });

  const texts = {
    "Japanese": "受付 = 受付係\n受付: (開始) --> 受付: ((終了))\n",
    "characters outside the first plane": "A = 😀 𠮷野家 👩‍👩‍👧\n",
    "tabs and blanks at the ends": "\tA\t=\tOne  \n  \n\t",
    "CRLF, CR, and LF": "A = One\r\nA: x\rA: y\n",
    "an empty text": "",
    "a byte order mark, NUL, and half of a pair": "\ufeffA\u0000\ud83d",
    "markup": "<img src=x onerror=\"alert(1)\"></textarea><script>alert(1)</script>&amp;",
  };
  for (const [name, text] of Object.entries(texts)) it(name, () => comesBack(text, { uniform: true }).then(() => {}));
});

describe("what cannot be read is told by its kind (DD-160)", () => {
  const problem = async (part, kind) => assert.deepStrictEqual(await readSharePart(part), { problem: kind }, part.slice(0, 60));

  it("an address without a link of this page", async () => {
    for (const part of ["", "#", "#source", "#v1", "#v=abc", "#v0=abc", "#v01=abc", "#V1=abc", "#x&v1=abc", "v1=abc"]) {
      assert.strictEqual(isSharePart(part), false);
      await problem(part, "none");
    }
  });

  it("a later version", async () => {
    for (const part of ["#v2=", "#v2=abc", "#v10=%%%", `#v3=${FIXED[0].part.slice(4)}`]) {
      assert.strictEqual(isSharePart(part), true);
      await problem(part, "newer");
    }
  });

  it("cut off, at every length", async () => {
    for (const { part } of FIXED) {
      for (let length = "#v1=".length; length < part.length; length++) await problem(part.slice(0, length), "damaged");
    }
  });

  it("any one letter changed to any other: refused, or the same diagram, and never another one", async () => {
    const { part, text, options } = FIXED[0];
    let tries = 0;
    let refused = 0;
    for (let at = "#v1=".length; at < part.length; at++) {
      for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") {
        if (letter === part[at]) continue;
        tries++;
        const changed = part.slice(0, at) + letter + part.slice(at + 1);
        const read = await readSharePart(changed);
        if ("problem" in read) refused++;
        else assert.deepStrictEqual(read, { text, options }, changed);
      }
    }
    assert.strictEqual(tries, 10_206);
    // A few give the same: what the packed form does not use, such as the last bits of the last letter
    assert.ok(refused > tries - 100, `${refused} of ${tries} were refused`);
  });

  it("the form without a checksum, which is no link of version 1", async () => {
    await problem(`#v1=${deflateRawSync(JSON.stringify({ text: "A = One" })).toString("base64url")}`, "damaged");
  });

  it("characters outside base64url, bytes that are no deflate, no UTF-8, no JSON, and JSON of another shape", async () => {
    const { part } = FIXED[0];
    for (const other of [`${part}=`, `${part}.`, `${part} `, part.replace("_", "/"), `${part}%20`, `${part}&x=1`, "#v1=受付"]) await problem(other, "damaged");
    await problem(`#v1=${Buffer.from("no deflate at all").toString("base64url")}`, "damaged");
    await problem(`#v1=${Buffer.from([0xff, 0xff, 0xff, 0xff]).toString("base64url")}`, "damaged");
    await problem(linkOf(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x7d])), "damaged");
    for (const words of ["", "A = One", '{"text":"A']) await problem(linkOf(Buffer.from(words)), "damaged");
    for (const value of [null, 1, "text", [], ["text"], {}, { text: 1 }, { text: null }, { Text: "A" }]) await problem(linkOfJson(value), "damaged");
  });

  it("too large: a small link that unpacks beyond the limit is not unpacked to its end", async () => {
    const bomb = linkOf(Buffer.alloc(60_000_000, "a"));
    assert.ok(bomb.length < MAX_PACKED, `${bomb.length} characters`);
    let unpacked = 0;
    const Real = globalThis.DecompressionStream;
    const counting = function (format) {
      const { readable, writable } = new Real(format);
      const count = new TransformStream({ transform(chunk, controller) { unpacked += chunk.length; controller.enqueue(chunk); } });
      return { readable: readable.pipeThrough(count), writable };
    };
    await withGlobal("DecompressionStream", counting, () => problem(bomb, "too-large"));
    assert.ok(unpacked > MAX_UNPACKED && unpacked < 2_000_000, `${unpacked} bytes were unpacked of 60,000,000`);
  });

  it("too large: exactly the limit is read, one byte more is not", async () => {
    const around = JSON.stringify({ text: "" }).length;
    const text = "a".repeat(MAX_UNPACKED - around);
    assert.strictEqual((await readSharePart(linkOfJson({ text }))).text, text);
    await problem(linkOfJson({ text: `${text}a` }), "too-large");
  });

  it("too large: longer data than the limit is not unpacked at all", async () => {
    const never = function () {
      assert.fail("nothing may be unpacked");
    };
    await withGlobal("DecompressionStream", never, () => problem(`#v1=${"A".repeat(MAX_PACKED + 1)}`, "too-large"));
  });

  it("a browser that cannot unpack, or does not know the format", async () => {
    const unknowing = function (format) {
      throw new TypeError(`Unsupported compression format: '${format}'`);
    };
    for (const missing of [undefined, unknowing]) {
      await withGlobal("DecompressionStream", missing, () => problem(FIXED[0].part, "unsupported"));
      await withGlobal("CompressionStream", missing, async () => assert.deepStrictEqual(await makeSharePart("A = One"), { problem: "unsupported" }));
    }
  });

  it("no link is made that would not open, and whatever the limit allows gets one", async () => {
    assert.deepStrictEqual(await makeSharePart("a".repeat(MAX_UNPACKED)), { problem: "too-large" });
    // Letters without a pattern, which hardly pack: the longest data there is
    let seed = 1;
    const noise = Array.from({ length: MAX_UNPACKED - JSON.stringify({ text: "" }).length }, () => String.fromCharCode(35 + ((seed = (seed * 48271) % 2147483647) >> 8) % 57)).join("").replaceAll("\\", "/");
    const part = await comesBack(noise);
    assert.ok(part.length > 60_000 && part.length < MAX_PACKED, `${part.length} characters`);
    // Even bytes that do not pack at all
    assert.ok(linkOf(randomBytes(MAX_UNPACKED)).length < MAX_PACKED);
  });

  it("each kind has one sentence, and no link has none", () => {
    assert.deepStrictEqual(Object.keys(LINK_PROBLEMS).sort(), ["damaged", "newer", "too-large", "unsupported"]);
    for (const words of [...Object.values(LINK_PROBLEMS), ...Object.values(SHARE_PROBLEMS)]) assert.match(words, /^[A-Z][^.]*\.$/);
  });
});

describe("a link with more than this page knows (DD-160)", () => {
  it("unknown keys are ignored, and an option is on only when it is true", async () => {
    const read = await readSharePart(linkOfJson({ later: { a: [1] }, theme: "dark", __proto__: null, text: "A = One", horizontal: true, uniform: 1, side: "true", laneOrder: false }));
    assert.deepStrictEqual(read, { text: "A = One", options: { ...NO_OPTIONS, horizontal: true } });
  });
});
