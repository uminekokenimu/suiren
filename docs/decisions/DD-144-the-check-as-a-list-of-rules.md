# DD-144: The Check as a List of Rules

**Status**: Current. The words stand in a file of their own, `src/checkwords.ts`, by
[DD-149](DD-149-the-words-in-files-of-their-own.md), which decides it for every module at once (the second
alternative below was weighed for this module alone).

**Question**: The check looks for some twenty kinds of likely mistakes. It did so in one function of
258 lines, in which each search used what the ones before it had left in variables. Whoever changed
one had to read all of them, and none could be tried without a text. What form does the check have?

**Decision**:
1. **The facts.** What several rules ask is worked out once, in `factsOf`, from what was read, and is
   one plain object, `Facts`: what the reader gives (the content, the places, the references, the arrows
   by line, the comments), and what follows from it (the steps, lanes, and phases by name with their first
   places, the steps named like a lane, the arrows out of each step, the decisions with one way out).
   No fact holds a word of a message. What one rule alone needs stays with that rule.
2. **The rules.** A rule is a function that gets the facts and gives what it found: how severe, which kind,
   where, which steps, how to say it in the words of a language, and how to mend it. It changes nothing
   and asks nothing else, so the rules give the same in any order.
3. **The list.** `RULES` names them in the order in which they are told. Warnings come first and then the
   lines of the text; the order of the list decides only between findings of one severity on one line, and
   there it matters: a reader takes the first one for the cause of the others. So a line read as
   a lane comes before the empty lane that it makes, and what a name holds before the loose ends of its step.
4. **One rule may tell several kinds** where they are told step by step: what the name of a step holds
   (four kinds), and the two loose ends. As two rules, the findings of two steps on one line would
   change places.
5. **A tie between two rules is a fact.** Where one is silent because another speaks, both ask the
   same fact: `single` (an arrow without an answer is not told where its decision is told to have one way
   out) and `namedLikeLane` (the loose end of such a step gets no fix of its own).
6. **A fix is a proposal.** Its maker is a function that gets the facts and what the rule found, and gives a
   title, the edits, and, where a source that still parses is not enough, what must be true of the diagram
   after them (`holds`): that no phase lost its steps, that the finding is gone and no new warning came.
   No maker tries its own edits. `offered` does, once for each proposal and only when a fix is
   asked for, and it alone decides which are offered.
7. **The swap of two lanes is no rule** (DD-132): it draws the diagram, and only when asked. It comes after
   the list.

**To add a rule**: write a function from `Facts` to findings; put it into `RULES` where its finding should
stand among others on one line; add its kind to `CheckKind` and its sentence to both tables of words;
a fix is a maker that
gives proposals; add its row to `test/checkrules.test.js`, with a text on which it alone speaks. What a second rule needs as
well goes into the facts.

**What stays**: every finding, every message, every fix, and their order.

**Files**: `src/check.ts` has the makers of the fixes, the rules, and the entrances, `src/checkwords.ts` the words,
`src/checkfacts.ts` the facts, and
`src/checknames.ts` what looks at one name and at nothing around it.

**Alternatives considered**:
- A rule for each kind → two findings on one line would change places (point 4)
- The words in a file of their own, and the rules in another → the tables of words of every module stand in the
  file that tells them, where `test/locale.test.js` looks for a message in one language only

**Implementation**: the files named above. `test/checkrules.test.js` holds the list and the rules,
`test/check.test.js` and `test/reading.test.js` what is found.
