# DD-160: A Link That Holds the Diagram

**Status**: Current (2026-12-30). Extends DD-122 (the playground).

**Context**: A diagram made in the playground could be passed on only as a picture or as a text to
paste. The page stores nothing and its policy allows no connection, so a link can name no stored
copy: it has to hold the diagram itself.

**Decision**:

1. **The form of version 1.** The part of the address behind the page's own is

   ```text
   #v1=<data>
   data   = base64url (RFC 4648, section 5) without padding, of
            the zlib form (RFC 1950: two bytes of header, the deflate,
            an Adler-32 checksum of the unpacked bytes) of
            the UTF-8 bytes, without a byte order mark, of
            one JSON object
   object = { "text": string,            the editor's text, exactly
              "horizontal": true,        Horizontal lanes
              "uniform": true,           Uniform sizes
              "side": true,              Groups side by side
              "laneOrder": true }        Auto lane order
   ```

   `text` is required. An option is written only when it is switched on, and counts as on only
   when its value is `true`. A reader ignores every key that it does not know, and refuses data
   whose checksum does not match: a link in a ticket that quietly shows a slightly different
   diagram would be worse than one that does not open.
2. **No promise that a link opens later.** A link is a convenience of this page, not a place to
   keep a diagram: a later change of the page or of the language may stop a link from opening.
   The page says so beside every link it makes. A link that it cannot read is told as such and
   never shown as another diagram. Two fixed links in `test/playground-links.js` tell when a
   change would break the links made so far, so that breaking them is a choice and not an
   accident. What keeps old links readable where that is wanted:
   - A key may be added to version 1 only if a reader that ignores it still shows the right diagram.
     Anything else is a new version with a new prefix (`#v2=`).
   - Raising a limit below breaks no link; lowering one does.
3. **Behind `#`.** A browser does not send that part of an address to a server, so the site that
   serves the page never receives the diagram. A program that the link is sent with does, and so
   does everyone who has the link; the page says so beside every link it makes.
4. **What the link holds.** The text and the four options that change the drawing. The theme and
   "Fit width" belong to the reader's own screen and stay out.
5. **Limits.** At most 64 KiB (65,536 bytes) come out of a link, and at most 100,000 characters of
   data are unpacked, which is more than any text within the first limit needs (about 87,400 if it does
   not pack at all). The limits start low: raising one breaks no link. The largest example
   (`examples/large/machine.swim`) needs 58,297 bytes with all four options on; a larger example
   means raising the limit. The data is unpacked in slices of 512 bytes, and the work stops at the first slice that passes the limit, since a
   small link can hold a text a thousand times its size. The page makes no link that it would not open.
6. **Only a press makes a link.** An address that followed the typing would put every draft into the
   history of the browser, and into every copy of the address made without that intent. A press
   leaves the address alone too. An opened link stays in the address while the page holds exactly its
   diagram, and goes, without a new entry in the history, at the first change of the text or of one
   of the four options. The link shown after a press goes at the same moment.
7. **A reader's text is not overwritten without a word.** If the editor holds a text that is neither
   blank nor put there by the page, the page asks first. A text from a link is data: it reaches the
   page as the value of the editor and through the library's drawing, never as markup. "Opened from a link."
   says that it came from somebody else. If it cannot be drawn, no earlier drawing stands below its error.
8. **No other diagram, not even for a moment.** A page opened at a link shows nothing until the link is
   read, then its diagram; the sample comes only when the link cannot be read, with the reason.
9. **A second press copies where the first may not.** Some browsers allow a copy only as the direct
   effect of a press, and the link is made a moment after it. The page then selects the link and points
   to the button **Copy** beside it, whose press copies the link that already exists.

**Alternatives considered**:
- The text in the query (`?d=`) → sent to the server with every visit, and kept in its logs
- Plain base64 or percent encoding → a Japanese letter takes four or nine characters; the link of
  `examples/business/ringi.swim` has 955 characters behind the address, its text 1,846 bytes
- A compression library → a dependency, for what browsers have (`CompressionStream` with `deflate`)
- Raw deflate (`deflate-raw`) → eight characters shorter, and without a checksum: a link with one
  changed letter may open as another diagram without a word
- `gzip` → a stronger checksum for 24 characters, more than a letter changed on the way needs

**Left out**: the two versions of "Compare", short links (they need a server), a stored copy. Drawing a
text of the largest size that a link may hold keeps the tab busy for a moment (a chain of 2,900
steps takes about 2 seconds in Node.js), as the same text does when it is pasted.

**Verification**:
- `test/playground-share.test.js`: the fixed links, the way there and back for every example, each kind
  of failure, the limits. Each of the 162 characters of a fixed link is changed to each of the 63 other
  letters: of these 10,206 tries every one is refused or gives exactly the fixed diagram.
- `tools/visual-pages.mjs`: the button, both ways to copy, opening, the question, a damaged and a hostile
  link in Chromium, under the policy.
- The three engines: `node tools/visual-pages.mjs --links-in <engine>` takes `chromium`, `firefox`, or
  `webkit`. In that engine the fixed links open, a link made there opens in a new page, and links that
  cannot be read say so. Whether the engine allows the copy is printed, not demanded. The whole check
  does the same in Chromium, and `.github/workflows/visual.yml` has a step for each of the other two.
- `test/pages.test.js`: the site holds the module.
