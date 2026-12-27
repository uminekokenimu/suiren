# DD-138: The Parts, and Who May Use Whom

**Status**: Current. It goes on from
[DD-071](DD-071-the-layout-and-the-router-in-parts.md), whose order of the modules stays.

**Question**: The layout and the router were cut into modules, yet placing steps and routing arrows were
one lump: the layout worked out sizes, places, lines, and retries in one stream, and the modules handed each
other their working data. None of them could be run, tried, or replaced alone. What should the parts be,
and what holds them apart?

**Decision**:
1. **A part stands as a program of its own.** It takes and gives plain data that a person could write by
   hand, and nothing else passes between parts: no function, no working table. So each can be tried
   on input written by hand, and its result put into a file.
2. **The forms come first**, the code follows them. They are in `src/forms.ts`, apart from `types.ts`,
   which holds what the tool as a whole takes and gives. The options of the layout are forms, since
   several parts read them. A form is added with the code that uses it.
3. **Placement and routing do not know each other.** One integrating part knows both: it runs them, has
   the result measured (DD-137), and chooses. It computes no place and no line itself, or the two grow
   together again in it. The routing is asked in rectangles and points, not in lanes and decisions.
4. **One table says which part may use which.** It is data, `test/parts.json`, with the files of each
   part; [ARCHITECTURE.md](../ARCHITECTURE.md#parts-and-who-may-use-whom-dd-138) shows it. Every part
   may use the forms, and the plain helpers in `src/helpers.ts`: functions of a few lines that measure no
   text and use nothing but forms, such as the lines of a source text and escaping.
5. **A test holds it** (`test/parts.test.js`): every file is in one part, and every import, of types
   too, is allowed by the table or stands in the list of exceptions. An exception whose import is gone
   fails the test until it is deleted, so the list only gets shorter.

**What goes against it**: nothing. 0 imports go against the table (0 pairs of files), and the list of
exceptions is empty.

The placed diagram is a form, and finishing makes the finished diagram from it (DD-140). Asking makes
the request to the routing from it, in rectangles and points (DD-141). Labelling puts the texts on the
lines and evens the lines with them (DD-142). The integrating part runs the parts and chooses (DD-143).
The router reads the request itself (DD-145), and a request always names its lines (DD-147).

**Limits**: The test sees imports, not what passes in a call: that only plain data passes has to be
shown by the tests of each part.

**Alternatives considered**:
- A folder for each part → every file would move, and the table says the same
- A rule for each pair of modules, as in `test/boundaries.test.js` → it grows with every module and does
  not show the whole. The rules there stay: they hold the order within the layout and the router
- Exceptions as a number instead of a list → a new one could take the place of one that is gone

**Implementation**: `test/parts.json`, `test/parts.test.js`, `src/forms.ts`, `src/helpers.ts`.
