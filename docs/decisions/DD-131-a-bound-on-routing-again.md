# DD-131: A Bound on Routing Again

**Status**: Taken back before its release by [DD-136](DD-136-lines-slid-not-routed-again.md): nothing is routed again.
It bounded [DD-127](DD-127-two-arrows-in-the-other-order.md) and
[DD-129](DD-129-lines-balanced-about-a-lane-boundary.md). The files and names under Implementation are gone with it.

**Question**: Routing again (two arrows that cross twice in the other order, DD-127; lines
balanced about a lane's boundary, DD-129) took far more than their records said: with both,
the hub diagrams (many arrows into one step) took 5.8 times the search of the version
before, the worst 14.4 times. Where does it go, and how much of it is worth its cost?

**The account** (steps of the search, against the released 0.2.x; `randomDiagram`,
`richDiagram`, `hubDiagram`):

| | 42 samples | 400 small | 300 rich | 40 hubs |
|---|---|---|---|---|
| Before > with DD-127 and DD-129 | 514,374 > 989,740 | 1,531,807 > 2,881,119 | 13,675,845 > 29,537,555 | 1,633,594 > 9,416,963 |
| Extra | 475,366 | 1,349,312 | 15,861,710 | 7,783,369 |
| – other order (DD-127) | 24% | 61% | 60% | 68% |
| – balance (DD-129) | 76% | 39% | 34% | 32% |
| – both layouts of overview mode (DD-126) | 0% | 0% | 5% | 0% |
| Spent on tries not kept | 81% | 71% | 70% | 77% |
| Tries of another order, kept | 6, 1 | 60, 12 | 219, 51 | 200, 43 |
| Routings for balance, kept | 68, 27 | 442, 174 | 542, 190 | 176, 55 |
| Saved already by the known searches (DD-129) | 427,431 | 1,495,358 | 12,037,965 | 7,194,083 |

The three highest factors are hubs 33 (14.4), 28 (13.2), and 23 (11.7): 55 to 63 arrows
that gather in a few steps, with so many pairs that cross twice that 11 or 12 tries are made,
and 4 to 6 routings for balance after them. The arrows of a pair belong to one trunk, so a
move changes the tree that every later arrow into that step joins, and nearly nothing of
the known searches holds.

**Decision**:
1. **Cheaper with every drawing the same**: before the first arrow with another place in the
   order, all searches are known; and a try of another order ends as soon as its lines so far
   have as many pairs that cross twice as the drawing to beat, or more of any other fault. Each
   line only adds to those counts, so the rest cannot win. (Lines in conflict are routed
   once more without mending, which such a try no longer gets; no drawing of the four sets differs.)
2. **All routings again of one layout together take at most as many steps as its passes did**
   (`EXTRA_SHARE` 1), or 20,000 steps where that is more (`EXTRA_FLOOR`). The routing
   that reaches the bound is cut off there, as at the limit of DD-073; the best drawing so far
   is the one. Counted in steps, so it is the same on every machine. A width to fit makes
   several layouts, and overview mode up to two (DD-126): each has its own share.
3. **Spent on the pairs first, then on the balance**, as the two follow each other anyway. A
   pair that crosses twice misleads a reader, a line beside the boxes only looks pushed. Within
   each, the first tries pay most: of the first three tries of another order on the hubs and
   300 rich seeds 30% are kept, from the seventh on 9%; the first routing for balance is kept in
   35 to 73%, and the later ones cost less.
4. The limits of DD-127 (600,000 steps, 12 tries) and DD-129 (300,000, 6) stay: they are of
   another kind. They leave alone the diagrams where even one more routing takes seconds, and
   they keep what a routing leaves for the next one out of memory there.

**Cheaper, without loss** (steps in all; no drawing differs):

| | 42 samples | 400 small | 300 rich | 40 hubs |
|---|---|---|---|---|
| Before | 989,740 | 2,881,119 | 29,537,555 | 9,416,963 |
| Tries end early | 963,771 | 2,705,647 | 27,661,218 | 8,524,846 |
| All known before the first moved arrow | 947,023 | 2,572,436 | 25,810,137 | 6,824,683 |

**What each bound keeps** (floor 20,000 but for the last two rows of each set). In brackets: drawings
better and worse than the released version in that count; all others are the same in it.
"Pushed": lines beside the boxes with a nearer track free; "uneven" and "distance" as in DD-129, in px.

| Set | Bound | Crossing twice | Crossings | Close runs | Pushed | Uneven | Distance | Work | Over 2x | Worst |
|---|---|---|---|---|---|---|---|---|---|---|
| 42 samples | released | 3 | 3,029 | 9 | 41 | 63 | 8,163 | 1 | | |
| | 0.25 | 3 | 3,029 | 9 | 24 (+12 −0) | 63 | 7,275 (+20 −0) | 1.35x | 1 | 2.8x |
| | 0.5 | 3 | 3,029 | 9 | 24 (+12 −0) | 63 | 7,275 (+20 −0) | 1.47x | 1 | 2.8x |
| | **1 (chosen)** | 3 | 3,029 | 9 | 24 (+12 −0) | 63 | 7,275 (+20 −0) | 1.70x | 1 | 2.8x |
| | 2 | 2 (+1 −0) | 3,028 (+1 −0) | 9 | 24 (+12 −0) | 63 | 7,287 (+20 −1) | 1.77x | 3 | 3.0x |
| | none | 2 (+1 −0) | 3,028 (+1 −0) | 9 | 21 (+14 −0) | 63 | 6,963 (+22 −0) | 1.84x | 3 | 4.4x |
| | 1, no floor | 3 | 3,029 | 9 | 24 (+12 −0) | 63 | 7,275 (+20 −0) | 1.68x | 0 | 2.0x |
| | 1, floor 10,000 | 3 | 3,029 | 9 | 24 (+12 −0) | 63 | 7,275 (+20 −0) | 1.68x | 0 | 2.0x |
| 400 small | released | 36 | 1,211 | 316 | 140 | 920 | 13,830 | 1 | | |
| | 0.25 | 23 (+9 −0) | 1,192 (+8 −0) | 310 (+8 −3) | 35 (+84 −0) | 700 (+5 −0) | 9,870 (+134 −1) | 1.51x | 32 | 3.7x |
| | 0.5 | 22 (+10 −0) | 1,191 (+9 −0) | 309 (+9 −3) | 35 (+84 −0) | 700 (+5 −0) | 9,870 (+134 −1) | 1.56x | 32 | 3.7x |
| | **1 (chosen)** | 22 (+10 −0) | 1,191 (+9 −0) | 309 (+9 −3) | 33 (+85 −0) | 700 (+5 −0) | 9,798 (+135 −1) | 1.62x | 32 | 3.7x |
| | 2 | 19 (+11 −0) | 1,182 (+10 −0) | 302 (+11 −3) | 32 (+86 −0) | 638 (+6 −0) | 9,774 (+136 −1) | 1.64x | 34 | 3.7x |
| | none | 17 (+12 −0) | 1,178 (+11 −0) | 302 (+11 −3) | 30 (+88 −0) | 638 (+6 −0) | 9,714 (+138 −1) | 1.68x | 34 | 6.1x |
| | 1, no floor | 26 (+7 −0) | 1,197 (+7 −0) | 310 (+6 −2) | 50 (+72 −0) | 840 (+3 −1) | 10,398 (+120 −2) | 1.52x | 0 | 2.0x |
| | 1, floor 10,000 | 25 (+8 −0) | 1,194 (+8 −0) | 313 (+7 −3) | 42 (+79 −0) | 730 (+4 −0) | 10,098 (+130 −1) | 1.56x | 28 | 3.7x |
| 900 rich | released | 453 | 18,374 | 2,232 | 833 | 37,539 | 165,729 | 1 | | |
| | 0.25 | 391 (+46 −1) | 18,265 (+46 −11) | 2,219 (+18 −8) | 579 (+171 −7) | 33,614 (+46 −1) | 150,207 (+264 −12) | 1.34x | 68 | 4.0x |
| | 0.5 | 378 (+51 −1) | 18,218 (+52 −11) | 2,214 (+22 −9) | 574 (+176 −7) | 33,381 (+48 −2) | 149,133 (+275 −13) | 1.42x | 68 | 4.0x |
| | **1 (chosen)** | 336 (+77 −1) | 18,144 (+72 −16) | 2,201 (+32 −13) | 502 (+216 −12) | 29,523 (+68 −6) | 145,151 (+342 −22) | 1.56x | 71 | 4.0x |
| | 2 | 304 (+92 −0) | 18,047 (+88 −15) | 2,176 (+46 −16) | 425 (+258 −8) | 28,292 (+86 −11) | 139,719 (+404 −23) | 1.72x | 224 | 4.6x |
| | none | 277 (+99 −0) | 17,975 (+95 −16) | 2,155 (+49 −18) | 364 (+288 −8) | 26,262 (+96 −11) | 136,703 (+439 −19) | 1.82x | 224 | 10.1x |
| | 1, no floor | 339 (+76 −1) | 18,151 (+70 −16) | 2,201 (+32 −13) | 519 (+204 −11) | 30,004 (+63 −6) | 146,351 (+326 −24) | 1.56x | 12 | 4.0x |
| | 1, floor 10,000 | 339 (+76 −1) | 18,150 (+71 −16) | 2,201 (+32 −13) | 512 (+209 −12) | 30,004 (+63 −6) | 145,847 (+332 −22) | 1.56x | 39 | 4.0x |
| 40 hubs | released | 228 | 6,027 | 241 | 167 | 11,093 | 54,718 | 1 | | |
| | 0.25 | 210 (+8 −0) | 5,981 (+7 −0) | 243 (+2 −3) | 161 (+5 −0) | 10,979 (+2 −2) | 54,370 (+7 −2) | 1.46x | 4 | 3.4x |
| | 0.5 | 202 (+12 −0) | 5,949 (+12 −0) | 241 (+4 −3) | 157 (+6 −1) | 10,537 (+4 −2) | 53,488 (+11 −3) | 1.57x | 4 | 3.4x |
| | **1 (chosen)** | 187 (+19 −0) | 5,923 (+18 −0) | 259 (+7 −5) | 154 (+10 −2) | 10,095 (+7 −2) | 53,526 (+13 −8) | 1.94x | 4 | 3.4x |
| | 2 | 160 (+23 −0) | 5,848 (+23 −0) | 275 (+8 −6) | 141 (+14 −2) | 9,795 (+12 −3) | 52,334 (+19 −7) | 2.69x | 31 | 3.4x |
| | none | 142 (+26 −0) | 5,806 (+26 −0) | 249 (+12 −5) | 116 (+24 −4) | 7,571 (+21 −0) | 47,628 (+34 −3) | 4.18x | 31 | 10.3x |
| | 1, no floor | 192 (+18 −0) | 5,927 (+18 −0) | 255 (+7 −4) | 157 (+8 −2) | 9,983 (+7 −1) | 53,562 (+11 −8) | 1.93x | 0 | 2.0x |
| | 1, floor 10,000 | 192 (+18 −0) | 5,927 (+18 −0) | 255 (+7 −4) | 157 (+8 −2) | 9,983 (+7 −1) | 53,562 (+11 −8) | 1.94x | 1 | 2.5x |

**Why 1 and 20,000**: from 0.5 to 1 a tenth more work on the rich seeds cures 42 more pairs (378 to
336 of 453), while from 1 to 2 three times as many of them take more than twice the work, and
the hubs 2.7 times instead of 1.9. The floor gives a small diagram all its tries for some
hundredths of a second: without it 10 pairs of the 400 small seeds are cured instead of 14.

So the bound gives up 59 of the 176 pairs cured on the 900 rich seeds without one, and 138 of the
469 lines that no longer stood beside the boxes; on the hubs 45 of 86 and 38 of 51. Two samples of 42
are drawn otherwise than without a bound: the assembly (one pair that crosses twice is back, and lines beside
the boxes) and agent-sales (one line stands 12 px further from its boundary).

**What is left over twice**: diagrams of fewer than 20,000 steps, by the floor, and overview mode where
it routes both layouts (DD-126), the worst among them (4.0). The clock says somewhat more than the
steps, as each routing also makes its record and is judged: 2.5 times for the hubs, 1.9 for the
samples, on a busy machine. The first hub takes 121,220 steps; it took 386,122, and 60,610 before DD-127.

**Alternatives considered** (on 42 samples, 110 small, 100 rich, 40 hubs):
- A part kept back for the balance (half a routing) → 56 to 58 pairs left on the rich seeds instead of 47, for 59 to
  67 lines beside the boxes instead of 70
- A try only where half a routing still fits, instead of one that is cut off → an eighth less
  work on the hubs, 201 pairs left instead of 192, and the last cheap routings for balance are lost
- The bound over the known searches too (`fullWork`) → would charge for what costs nothing
- Balanced routings ended early as well → which arrows moved is needed for the next, smaller try
- The known searches hold again once the moved arrows stand as before → on the hubs up to 80% of
  what tries of another order still search ends in the known route; whether it must needs an exact
  comparison of who runs where, a second mechanism beside the marks

**Implementation**: `again` in `layoutInFlow` (`layout.ts`); `RouterInput.watch`,
`untilNotFewer` in `routeorder.ts`; the replays' first place that differs in `routeAll`
(`router.ts`). `layoutWithEffort` takes the share, Infinity for no bound: a test in
`test/effort.test.js` holds that this gives the drawings of before, byte for byte.
