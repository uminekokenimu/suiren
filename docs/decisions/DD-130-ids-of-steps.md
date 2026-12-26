# DD-130: Ids of Steps: Numbers, Where a Text Asks for Them

**Status**: Current. `hasIdForm` (Implementation) was removed before its release (DD-134).

**Question**: A step is its lane and its name. Renamed, it is another step to everything that
keeps something about it, and its name is written again at every arrow. How can a text give a
step an identity that stays, without making the usual way to write harder?

**Decision**:
1. **A line `ids` switches ids on for one text**, after the first line and before the first
   step, once. As a statement it was an error before, so no valid text changes its meaning; in a
   list and after an arrow at a line's end, `ids 21` is a step's name as before. Without the
   line, `S@5: Receive` and `@5` in the middle of a statement stay names.
2. **The id stands before the colon**: `S@5: Receive`, `S+W@5: Meet`, `@5: Receive` with the
   lane carried over, and `@5` alone. No name can stand there, so names, shapes, and steps
   across lanes need no new rule, and the name stays in the flow where the step first appears.
3. **Numbers only**, 1 to 6 digits without a leading zero. A word goes stale at the first
   rename; a number has nothing to go stale. A word where an id belongs (`S@pay: Pay`, `@pay`)
   is an **error and not a name**, so that words can be allowed later without changing what any
   valid text means. For the same reason a name that begins with `@` is refused in a text
   with ids unless an id stands before it (`S@7: @home`): as `S: @5` it would be a new step beside the
   one that was meant, without a word.
4. **`@5` stands for the first place that names it**, lane, shape, and name, also when that
   place comes later. The order of the flow is still that of the first mentions.
5. **One id, one step**: an id with two names or in two lanes, and a step with two ids, are
   errors that name both lines. A step may have no id.
6. **The number on the line is the highest ever given**, so the id of a deleted step does not
   come back as another one. A number above it is no error.
7. **An id is never drawn**, and it is not the number of `swimlane numbered`. A step's internal
   ID stays `LANE:Name`; `Node.idNumber` has the number, which the layout does not pass on, so
   that the SVG is the same byte for byte.
8. `locate()` gives the places of ids that stand alone in a list of their own (`idMentions`):
   everything that edits a name reads `mentions`, where every place has one.

**There and back** (`suiren ids`, `writeIds`): a text can be written with an id at every name, with
the name at a step's first place alone, with both everywhere, and with names only.
- Only the characters of the references and the `ids` line change. The parser gives where every
  reference begins and ends; nothing finds them a second time.
- **The rule that makes it exact**: the short form leaves a name out only if the long form
  would write the very same characters again. A place that writes the step in another way
  (`S@3: Check` for `S@3: <Check>`, or without its lane) keeps its name.
- Forms: `remove(add(t)) = t`, `remove(short(t)) = t`, `long(short(l)) = l`, and `short(long(s)) = s`
  by bytes, for a text `t` without ids, `l` in the long form, `s` in the short one.
- What comes out is read again and compared with what went in. A name can mean something
  else where only the id stood (`note @5 = Text`, with a name that holds ` = `): that place
  is an error, and the text is not written.
- `suiren ids` keeps the rule of the command line for its files (DD-123): every input is read
  and every text turned before any file is written. An error in one file or block writes none of
  the run (exit 1), a file that cannot be read or written ends it with 2, and the files go into
  place whole, each document being the one input that its output may replace.
- The `ids` line goes below the first line, or above the first statement of a text without
  one, so that a comment that serves as the title stays first.

**The difference of two versions** (`diff.ts`): steps are matched by id first, and what no id matches by
lane and name as before, also a step whose id the other text does not have.
- Same id, another name or lane: one changed step (`aspects`: `name`, `lanes`; `oldName`,
  `oldLanes`), and its arrows are compared after the match, so one that only follows is no change.
  Without ids in both texts nothing changes: data, words, and drawing are the same bytes.
- An id given by hand to another step makes the two one step with another name: that is what an id
  means.
- A renamed step may take the name of one that is gone. Both are in the drawing then, and the gone
  one's internal ID has a space at its end there, which no step of a text has.
- The drawing gets no new mark: the step is drawn as it is now with the badge of a changed one, as
  one with another shape is. The name before stands in the words, the data, and the accessible text.

**The check** (`check.ts`) has two notes, in texts with the `ids` line only:
- `missing-id`: the steps without an id, **in one finding** at the first of them. Its fix is what
  `suiren ids --add` does to those steps alone. One finding for each step was the other way: each
  fix alone would take the same next number, so that two applied together are refused, and
  switching ids on for a text of a thousand steps would give a thousand notes.
- `low-ids-line`: a number on the line below the highest id of the text; the fix raises it. A line
  without a number is no finding, as the number may be left out.
- Two steps whose names look the same and that have two ids get no note of their own: `similar-names`
  warns about them already, without a fix, since a fix would join two ids. A second finding on
  the same two steps would say nothing more.

**The guide for language models** has a section on ids. It was full (15,986 of its 16,000
characters, DD-082), so six rows of its table of mistakes went whose rule stands in its list of
rules or in the row beside them, and the checks by eye that repeated the rules.

**The rest of the tool** says about a text with ids what it says about the text without: names in
every finding, difference, scenario, and result, no id. Two things follow from ids that
stand alone. The check looks for arrows between all places of a step, named or not. And it leaves
out a fix that makes more of a name than a name (`x -> B: y` into two steps, a label out of
`|yes| Pay`) where some place has only the id, and one that would join two ids: the text
after it would mean something else, or be refused.

**In the editor** (`vscode/`) an id is read, not renamed: a hover says what it stands for, `@`
completes, and definition and references go between id and name. A line that does not parse is
left out there as before, but the steps it names with an id stay (`namedIds` in `swim.mjs`):
in the short form a step has its name in one place, and every line that has only its id would be
lost with it. The colors of ids do not depend on the `ids` line, which a TextMate grammar
cannot look up.

**Not caught**: a wrong number that another step has. No syntax can see it; the name written
beside the id is checked.

**Alternatives considered**:
- A declaration beside the lanes (`s1 = S: Receive`) → a valid lane today, and a mistyped `s9`
  is a new step without a word; no name is left in the flow
- A tag behind the name (`Receive #s1`) → `Item #1` is a name; a line that begins with `#s1` is a
  comment and vanishes
- Ids without the line → `A: x --> @1` is a valid name today
- The name before in the drawing (struck through, or behind the new one) → a second line in the box,
  or a mark that only this kind of change has; the words under the picture say it
- No notation, ids in a file beside the text → a rename by hand is still guessed
- Ids for answers, lanes, and phases → an answer is found by its ends and its label
- Ids by default, or drawn → names are what people read

**Checked**: the 43 samples (with `examples/large/`), the 30 diagrams of the documents, 20 hard
texts, and the texts of 300 seeds of each of two generators came back by bytes in every form, also from
forms with ids alone at random places; every form gives the same diagram, and drawn (each sample but
the large ones, the hard ones, 100 of the random ones) the same bytes. On about 700 texts the check
finds the same in the long and in the short form as without ids, and 3,588 of its fixes lead to the
same diagram. 16 in each form are not offered: 13 would join two ids, and in 3 the mistake has
become a step with an id of its own (`@2: Ａ: Ship`), so the edit would leave the id in the wrong place.

**Implementation**: `parser.ts`: `idParts` takes a reference apart; a text with the line is read
twice (`resolveIds` between the two), since an id may stand above its name. `ids.ts` (`idEdits`, `writeIds`,
`hasIdForm`) makes the edits; `idFiles` in `cli.ts` places them in a Markdown file.
Tests: `test/ids.test.js`, `test/heavy/ids.test.js`, with `test/idforms.js`, which holds the properties.
