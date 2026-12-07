# Oahu run journal (operator-closing plan, stage 5 inputs)

Facts from driving the Oahu swimsuit sheet to Download on `claude/operator-keep-sizes`. One line
per fact; product findings and driver properties are kept apart.

## Product findings (open)

- The card parser smooths a 20 mm self-crossing loop out of a written cut (raw 650 vertices,
  parsed 647): no gate check reads the raw cut for self-intersection. First stage-5 task: an
  unconditional raw-vertex check that every written cut is a simple closed ring.
- FRONT: the CF notch is straightened away with the fold nick in 14-16 and 30-32 (accepted as a
  fact, not fixed now).
- Open (stage 5): the FRONT CF notch is neither printed nor read in six sizes, read as a mark in
  26-28, and straightened with the fold nick in 14-16 and 30-32. One notch, three outcomes; which
  of them the written card should carry is undecided.
- Known property: FP_14-16 is written turned 0.047° against its neighbours — its straightened fold
  edge's upper end sits 0.45 mm off the vertical; within G5's 0.5°.
- G4 on Oahu (22 places) is the own ink stopping 0.1–4.8 mm short of a printed corner, not a cut
  off the print: within 12 mm of every measured apex the cut lies on the extended printed legs
  (≤ 0.92 mm, mostly ≤ 0.4 mm). The walls end where the ink ends, so G4 reads the gap. Four FRONT
  top corners sit within 2 mm of a tile join (y ≈ 800 on the sheet).
- Cause of false G22 (stage 5, not fixed — goes to operator confirmation): a line printed once
  for several sizes (the FRONT CF fold, the belt's common top end) is read into one size row or
  none, so a cut on it reads as "off its own line". Such a line is not another size's.
- G4 now tells a cut off the print from a print that stops: a written point whose nearest wall is
  a free end (or no wall within 20 mm) is "no print under the cut", named with its length and left
  to G3. Consequence: a corner clipped by a chord that lies wholly inside such a bare stretch is
  invisible to G4 (test: walls 3 mm short, 3 mm chord passes; a 6 mm chord fails). Only the shape
  checks can catch it.
- G5 FRONT shape, 00-0: every size's neckline reaches the CF fold obliquely (17–59° turn after
  the unfold, 1.4–1.9 mm deep), as printed; only 00-0's turn counts as a corner.

- G3 BP_6-8 / FP_6-8 (90.1 % / 91.1 %): not tile joins (worst runs 18.5 / 16.0 mm from a border)
  and not breaks. The written cut runs parallel to its own ink at p50 0.31 / 0.26 mm, p95 ≈ 0.5 mm,
  i.e. on G3's 0.3 mm snap. Goes to operator confirmation; nothing tuned. Unverified reading, for
  6-8 only: the cut was traced along one edge of the stroke instead of its middle. Revisit only if
  the DXF read shows the same offset in other sizes.
- Card layout fact: `sanitizeLoop` (lib/nesting/geom/clipper.ts, called from
  lib/nesting/dxf/pieces.ts) unions a loop with NonZero fill and keeps the largest path — a
  self-crossing lobe of any size is removed with no threshold (before it only `stripDegenerate`
  1e-4 cm and exact-duplicate dedupe). Everything that reads the DXF through lib/nesting sees the
  "repaired" outline, so G27 on the written file is the only place a self-crossing can be stopped.
- G4 `noPrint`: every stretch of cut with no print under it is listed with its length and middle,
  passed or not, and shown on the check step per piece («no print under the cut») for the eye.

## Run 13 — the written file read (5 Dec 2026)

Pass 13: three pieces confirmed on the check step, gate passed, Download. Everything below is read
off the written DXF (`oahu-main-389d57c3.dxf`, 27 blocks), not off the session.

Passed:

- Card parse: 27 blocks, 0 failed; every layer 1 one closed simple ring (G27); seams present, no
  retraces; G1 / G13 / G25 ok; confirmations and their journal lines in the manifest; the belt's
  "cut 2" = `piecesPerGarment` 2.
- Corners: the ring passes every measured apex — belt 0.01–0.04 mm, FRONT top corners 0.03–0.62 mm
  (worst 14-16, at the y ≈ 800 tile join).
- FP / BP unfolded: mirror mismatch about each size's own fold line ≤ 0.010 mm in all 18 blocks;
  width = 2 × the session's half within 0.08 mm in the 17 whose fold is vertical.
- Grain: FP / BP 89.95° in all 18 blocks — 0.05° off the fold axis, centred inside the cut. Belt:
  0.00°, across the strip, in all 9. The operator's grain is 49.6 mm, inside the 70 mm strip; the
  written arrow is 180 mm. Format property, not a finding: the grain arrow is a fixed 180 mm shaft
  (write/plan.ts grainArrow, G5) and may run past the cut of a short piece; its middle must lie on
  the piece. Decided 5 Dec: keep; reopen only on a concrete failure in CLO or in the layout. The
  layout packs the cut ring only (nest/index.ts `variantPoly(dto.poly)`, bbox from the poly in
  geom/seam-allowance.ts applySeamAllowance); the arrow rides in `grain` / `inner`
  (dxf/pieces.ts groupToPieces) and widens no piece.
- Seam (layer 14) = cut − 9.5 mm: p50 9.50 in all 27 blocks; BP and belt 9.49–9.52 everywhere. FRONT
  departs at one point per size only — the seam's vertex on the fold axis at the neckline V
  (y ≈ 580), 9.59–10.93 mm: the join of a concave cut corner, not a drift. Known property.

Found:

- FP_14-16's fold line is tilted 0.047° (spec fold (384.816, 55.3)–(384.361, 608.0): its upper end
  sits 0.45 mm off the vertical; the size whose fold edge was straightened). About its own fold line
  the cut is mirror-exact (0.000 mm, as every FP / BP size: ≤ 0.010 mm). The 0.95 mm "asymmetry" and
  the −0.50 mm width read first were measured against the vertical, not against the unfold axis.
  Consequence: the size is written turned 0.047° against its neighbours; its grain is 0.1° off the
  fold axis (G5 allows 0.5°).
- BP_14-16 lost its internals: layer 8 1 line (31–37 in the other sizes), layer 13 no drill
  points (14 elsewhere). The 20 internal lines are printed once for all sizes and lie inside its
  ring. Cause: `cutOf` (pieces/operator-cut.ts) gave the operator's ring to `outer` but kept the
  'tiny' fill's `inside`, and the features are read from `inside`
  (semantics/features.ts classifyFeatures). FP_26-28 and BP_30-32, operator rings over a closed
  fill of the same area, were intact. Fixed: the content is read off the written ring
  (`pieces/ring-content.ts`). G28 now asks the operator about a size whose lines lie inside its
  cut and did not reach it.

Pass 14 (after the fix and G28): Download, gate passed with the same three confirmations; G28 ok
(485 lines inside the 27 cuts, all carried). Layer 1 of all 27 blocks is identical to pass 13.
Layers 8 / 13:

- BP_14-16 37 / 14 — the same as 18-20…26-28 (21 lines + 2 open + 14 drill squares; 14 points).
- FP_26-28 39 → 37, now equal to its neighbours: the fill's content held two 370 mm lines lying on
  the cut itself (the side edge, both halves), written as internal lines. The ring's content does
  not hold them.
- BP_30-32 37 → 39 in pass 14: the mirrored pair of a 'common' L tick (legs 4.8 / 4.7 mm) at the top
  of the fold, one leg on the fold line. A replaced ring has no walls to leave it out by, so
  floating point decided "inside". Fixed: a chain with a vertex within the snap (0.3 mm) of the
  ring lies on the cut, not inside it — for cutOf and G28 alike; notches are read apart from
  `inside` and stay.

Pass 15 (after that fix): gate passed; G28 ok, 453 lines inside the 27 cuts (32 edge-touching
chains no longer counted), all carried. Layer 1 of all 27 blocks identical to pass 14. Layer 8 /
13: BP 00-0…10-12 31 / 14, BP 14-16…30-32 37 / 14, FP the same pattern (31 / 37, 14), belt
unchanged.

Pass 16 (FP_26-28 accepted through the UI: queue row → review → "Accept current outline" →
back → Download): gate passed; layer 1 identical to pass 15 in 26 blocks, FP_26-28 differs by
≤ 0.57 mm. The accepted ring is the review's assembly from printed marks (`cornerBase`, side at
x 55.0 / 90.0 / 57.4 for y 300 / 450 / 600, on its own line between 22-24 and 30-32), not the held
fill (217 points, side on the 30-32 line at 27.9 / 61.1 / 28.8).

- Found (product, open): an accepted outline writes its side edges as internal lines — FP_26-28
  layer 8 37 → 39, 2 × 373 mm along the cut (every vertex ≤ 0.6 mm from the ring).
  `applyOutlineAcceptances` (pieces/accept-outline.ts) sets `outer` to the accepted ring as well
  as `operatorCorner`, so `replacedFill` (pieces/operator-cut.ts) sees no replacement and `cutOf`
  keeps the held fill's `inside` and `walls` — read for the fill on the 30-32 line. The 26-28
  edge lies inside that fill, so it is "inside"; it is not a wall because the fill's walls are
  the 30-32 line. The same walls make G4 read FP_26-28 as 36.1 mm off (confirmed in the run).
  Found by the pass through the real UI, not by a test: no test accepted an assembly over a held
  fill. Fixed: the ring's origin is recorded where the ring is set (`ringOrigin`: accept,
  corner replay, derived size) and `replacedFill` reads it. Pass 17: FP_26-28 layer 8 37, layer
  1 of all 27 blocks identical to pass 16, no G4 36.1 mm item (G3 FP_26-28 unmeasured, as in
  pass 15).

Pass 18 (after stage 2 items 1–3, regression): the written file is byte-identical to pass 17
(`oahu-main-9c3a2ef5`).

Stage 2, «this size is not here» (5 Dec):

- Pass 19 — BP 14-16 marked «not in this piece» through the pair's card in Outline details
  instead of confirming its corner: 26 blocks, no BP_14-16; G25 «listed as absent (1)»; manifest
  `absentSizes` = BP 14-16, why `operator`, reason `not-in-piece`; layer 1 of the other 26 blocks
  identical to pass 18. Found by the pass, not by a test: the queue row opens the pair's card on
  the details step, where the two answers were missing (they were only on the pieces-step card).
- Pass 20 — undo («Undo: the size is here»): no absent edit left, the size is open again (tiny,
  unconfirmed) and waits for the operator.
- Pass 21 / 23 — mark, undo, mark: the same file as pass 19; the check step's body names the size
  («! left out «B - BACK» size 14-16 (marked not in piece)»), as the Download screen does; the
  operator journal (manifest `replay`) holds three `pieces` / `absent-size` lines, the middle one
  `undone`. Found by pass 21: the first mark had no line (the edit list was updated before the
  handler compared it).
- Pass 24 — «not in this file» on BP 14-16: the consequence is said, then the sizes step, «leave
  out» 14-16: 24 blocks (no 14-16 for any piece), `absentSizes` empty, G25 / G27 / G28 ok, layer 1
  of the 24 blocks identical to pass 18. The other decisions survived the return through sizes:
  FP 26-28's accepted outline and BP 30-32's corner (edits and confirmations unchanged).
- Probes: Playwright chromium 1234 installed (owner's word, relayed); `yarn test` 80 / 80,
  including design-callout-pos, design-strip and detail-slot-door, which now cover the stage 2
  interface changes.

Stage 2 item 4, an allowance offset that cannot be written (5 Dec):

- A seam derived from the cut that is one simple loop and off its parallel only by distance is
  written as it came out, marked SEAM LINE UNVERIFIED on the piece and in the manifest
  (`seamUnverified`), and confirmed on the check step: G6 names the distance and the place, the
  confirmation is of the cut and the seam (a change to either asks again). A seam with a loop or a
  self-crossing, a hull collapse, or a derived cut off its parallel is never confirmable: the
  meaning step names the size and the worst place, with «fix the outline there» (the pieces step
  zooms to the place) and «not in this piece». Decision (а)/(г) is b9's; G1 and G27 unchanged.
- Pass 25 (regression, the pass-18 decisions): the written geometry is identical to pass 18; the
  manifest differs only in timestamps (createdAt, the three confirmations' `at`, gate duration).
  Oahu has no offset block, so the new paths are covered by tests only
  (`gate/seam-unverified.test.ts`, `steps/stop-actions.test.ts`).
- Stage 2 item 5 (texts): the dead-end phrases of the outline review are replaced with what to do
  and a link back to the pieces step; the «awaiting reconstruction» split of the issue list is gone.
- Stage 2 dead code: `gapRecovery` / `gapOptions` dropped — nothing set them. `findGap` stays: the
  autopilot metric runner calls it.
- Stage 2 item 6: «skip — decide for me» is shown only where skip has an answer (an untried
  registered guess, or only an offer left). Pass 26 (pairs 1:4, 1:8, 2:7): skip is gone from
  fabrics, stays on sizes, pieces and meaning; the DXF equals pass 25 but for timestamps.
- Stage 2: `repairPrintedMitres` removed (2ef901294). Pass 27: layer 1 unchanged.
- Harrington (MDF502 hoodie, 44 pages, 10 sizes 34–52), first pass to the check step, 5 Dec:
  - Offset: on 27 Nov it blocked as offset-hull on 3 pieces; now G6 passes on all 100 blocks and
    nothing is SEAM LINE UNVERIFIED, so the item-4 branches stay test-only. The fix that removed
    it is not identified (b2cfe018b, needles in the seam, is a guess, not checked).
  - Meaning: 17 questions. 1 fold (cutting list), the program's pre-tick right by the sheet
    (A BACK cut 1 on fold); 0 grain, 0 fabric; 16 grade asks (7 notch counts, 5 internal-line
    counts, 4 lone notches) offer no answer — noise for stage 6: a question that cannot be
    answered is not a question.
  - The pass is not clean: skip on «none of these is a piece» turned the autopilot on and it
    answered meaning and fabrics itself; the «no fabric question» finding (rib knit for cuffs and
    waistband) waits for a pass without the autopilot.
  - Of 4 outlines accepted without looking, 3 are wrong on the sheet (FRONT 38 a 2 mm spur on CF,
    BACK 46 a missed corner, HOOD 46 a zigzag); the gate blocked one of them (BACK 46, G5).
  - G4 blocks 25–29 mm on FRONT outlines that lie on their own size's ink (FRONT 36: one sample
    1.02 mm off, the rest within 1 mm). 10 % of the ring runs on chains the classes gave to sizes
    40 and 44 (a stroke printed once for several sizes); the walls of an accepted printed ring take
    only its own and common classes (`ink-contour/select.ts` `candidate` / `wallIndex`), so G4 and
    G25 measure that stretch as off. Measured on the bridge's ink preview (see below: simplified,
    so «within 1 mm» is the honest resolution).
  - Proposed and deferred (owner, 5 Dec: «останови правку общих штрихов до третьего файла»):
    `inkShared` — chains of other size classes the printed ring runs on where the size's own
    printed ink lies within the snap — fed to G4 (walls ∪ shared) and to G22/G25's own pen, never
    to `walls`. Kept outside the branch as a patch + test (`ink-shared.patch`, 5 tests). Deferred
    because the rule comes from one file with one size of five measured, and it loosens a check.
    What is already known: (1) it cannot go into `walls` — notch-marks, features, allowance,
    `inside` and the build read them (`git grep "\.walls\b" src/lib/pattern-import`); (2) it must
    not reach G3 — fed through `wallsOf`, Oahu pass 28 grew a G3 block (BLT_22-24, 68.6 mm of the
    other size's chain past the split, via wallsUsedBy); G4-only, pass 29 kept layer 1, G3, G22
    and the items to confirm as in pass 27; (3) on Oahu it does not touch the four G22 blocks: on
    BLT_6-8 (52 mm, 31.8 mm off its walls) and FP_6-8 the ring lies on chains of sizes 2-4 / 14-16
    and an ignore-row chain, with the 6-8 ink within ~1 mm on the preview, but the session's real
    6-8 ink is not within the 0.3 mm snap there (the function ran with the ink, found none). So
    those blocks are not «a shared stroke with its own ink under it» at snap resolution; they stay
    the operator's to confirm. Return condition: a third file where the same false G4/G22 class
    reproduces, with every affected size measured.
  - Until then a size on a shared stroke goes to the operator as is, with a false «worst
    25–29 mm» on a right outline — a known cost for stage 6: a sorted-by-worst list puts right
    outlines on top, which teaches confirming without looking.
- Harrington, passes r2–r4 (5 Dec), measured against the raw printed ink of the size's own pen
  (the session's `set.printedInk`, not the bridge preview; a scratch measure, not product code:
  distance from 0.5 mm ring samples to the segments between neighbouring marks of one ink line).
  Resolution: ~0.7 mm on size 38 (a dotted pen, one-point lines scattered ~0.5 mm); on 34, 40, 44,
  48 and 52 the ink holds 109–129 lines against 5–11 thousand on the even sizes, so a max there is
  a gap in the ink as often as a deviation — not measured until O4.
  - CORRECTION (5 Dec, O4) of the paragraph above: the line counts of the two groups do not
    compare. The legend (page 3, «Size Line Key») gives 34/40/44/48/52 dash pens and 36/38/42/46/50
    glyph pens (triangles, dots, circles). A dash size's ink is continuous: 109–129 lines, 10–12
    thousand points, 12.4–14.9 m of line. A glyph size's ink is one point per glyph: 5.7–11
    thousand one-point lines, 5–76 mm of line (46: 6.3 m, its dashes). So the dash sizes are the
    complete ones, and the coarse resolution is on the glyph sizes (half the glyph spacing): FRONT
    36 1.11, 50 1.34 and CUF 38 1.59 are bounded by it. «Sparse ink» on SL 34, WB 40, WB 52, CUF 52
    and HOOD 40 below is wrong: those are deviations from continuous ink — not yet interpreted.
    They repeat at the same corners across dash sizes: WB bottom corners 40 5.79, 52 5.31, 48 2.97,
    34 2.87, 44 1.92 mm; CUF 40 5.83, 52 5.33; HOOD top corner 40 6.07, 52 5.46, 34 3.24, 48 2.97,
    44 2.18; BACK 40 5.62 over 10.5 mm. Snapshots at 40 px/mm show the rings on the lines at the
    WB and HOOD corners; the cause of the number is not seen yet (sampling of the 2 mm marks at a
    corner is not excluded). Taken as a measuring trap until shown otherwise (b9, 5 Dec): not
    established, not to be worked on.
  - CORRECTION (5 Dec) of «3 of 4 outlines accepted without looking are wrong» above: as is, HOOD
    46 lies on its ink (max 0.65 mm) and BACK 46 too (max 0.90 mm). The HOOD 46 «zigzag 1.77» was
    the guard's corner_blind number, not a distance from the print. The BACK 46 run (28–43 mm on
    another size's line, 2.05 mm off) belonged to the r2 ring after a section was accepted on the
    CF corner_over (`previewCorner` with `acceptLocal`) and then «Accept current outline»; the ring
    as is has none. Which of the two actions brought it in was not separated. Finding for stage 3:
    an accepted section can lead an outline onto another size's line.
  - The one real deviation of the four: FRONT 38 at the corner, 1.59 mm over 3.5 mm. HOOD 40 after
    the corner fix: 1.82 mm 6 mm from the corner on sparse ink — not established (a gap in the ink
    or a kink the fix brought in); not to be confirmed as right on the check step.
  - FRONT rings against their own ink (share within 1 mm / max / longest stretch over 1 mm): 36
    0.999 / 1.11 / 0.5; 42 1.000 / 0.98 / 0; 46 0.999 / 1.05 / 0.5; 48 1.000 / 0.45 / 0; 50
    1.000 / 1.34 / 0.5. G4's 25–29 mm on 36, 42 and 50 and 3.8 / 1.4 mm on 46 / 48 are false.
  - HOOD corner: sizes 38 (0.65), 42 (0.65), 46 (0.61), 50 (0.45) lie on their ink there, so their
    «ready» is right; HOOD 40's G5 difference comes from 40 itself.
  - The operator's ring is measured against the print of its own size since 3a4933d0e (it left
    G3/G4 before). G4 names a place per stretch over its limit since 21e132106: on r4 FRONT 38
    names CF 28.8 mm and the corner (2.4 mm against the chains, 1.59 against the ink).
  - G4 on Harrington r3 (four accepted as is): 31 blocks to confirm (21 piece × size); against the
    ink 13 false, 3 likely false, 1 ambiguous (CUF 38, 1.59 mm over 2 mm on the dotted pen), 4 not
    measurable (SL 34, WB 40, WB 52, CUF 52 — sparse ink); confirmed real: 0. The one real
    deviation (FRONT 38's corner) was not named until 21e132106. With such a list a confirmation
    per piece cannot work — the operator cannot tell; «what to measure with» is the owner's.
  - The stretch under FRONT 36 that the gate reads as another size's: an r1 dump puts 142 mm of
    it within 0.3 mm of a chain in an ignore row (not 40 / 44 as written above), with 36's own ink
    0.45 mm away. Not re-checked on the current pass.
  - CORRECTION (5 Dec, O4, re-checked on a fresh headless read to the chains stage) of both
    entries: 205 mm of FRONT 36's 2071 mm ring has no 36 chain within 0.3 mm; 203.5 mm of it is
    the CF line (x ≈ 846), printed once for all sizes, where chains of seven size rows (34, 38, 40,
    44, 46, 48, 52) and one ignore-row chain (row 14, 187 mm) lie within 0.3 mm. Neither «40 and
    44» nor «an ignore row» alone is right. Chain ids differ between passes: today's 1437 is a
    251 mm armhole stroke in 36's pen (style 23, shared with row 1 = 36) sitting in ignore row 14,
    within 0.11 mm of FRONT 36 next to 36's own chain. The ten ignore rows hold 0.5–75 m each;
    what they are was not established. A shared line read as another size's is now a second file
    (Oahu: the fold, G22; Harrington: CF, G4/G22) — 2 of the 3 files the owner's return condition
    for `inkShared` asks for. CORRECTION (6 Dec, (iii) acceptance): Oahu's case is the belt end,
    not the fold. FRONT is written unfolded: the fold lies inside the cut, the 6-8 ring meets it at
    its two ends only, and the FP_6-8 G22 place sits 4.8 mm from the fold's bottom end (see (iii)
    below). The count stays 2 of 3 files: Oahu's belt end and Harrington's CF.
  - Stage 6 readability fact (5 Dec): on Harrington G4 gives 31 blocks to confirm, confirmed real
    0; FRONT 38's real corner was named only after «several places» (21e132106); after it FP_38
    has 7 places, of which 1 is real (the corner, 1.59 mm against the ink) and 1 at the resolution
    limit (the spur, 1.10 mm against the ink); the other 5 are the shared CF line.
  - FRONT notches on the sheet (O4): 18 marks in the notch row over the FRONT area (merged at
    1.6 mm). 3 on CF (y ≈ 1123 / 1130 / 1136) are printed once and touch all ten rings; the rest
    are graded, one per size or per two neighbouring sizes; 3 touch no ring. Marks within 0.5 mm
    of each ring, 34→52: 7 7 6 7 8 9 10 8 6 5; the written FRONT has 2 3 4 5 7 7 4 6 6 6. Where
    the difference is lost (notch-marks / ranking) was not traced; 52 writes one more than
    touches its ring.
  - CORRECTION (5 Dec, r7/r8 to check; every notch-row mark over FRONT replayed through the
    reader's own rules against every size's ring — the replay gives the written detected notches
    exactly): no notch loss on Harrington is established.
    - The count above counted strokes, not marks: the notches here are open crosses (two strokes
      of ~3 mm), and strokes lying along CF were counted as touches.
    - `readNotchMarks` (pieces/notch-marks.ts) takes closed compact marks only (`marksOf`); it
      never sees these crosses, so the class binding there plays no part. They are read by the
      fallback, `classifyFeatures` → `notchFrom` (semantics/features.ts): a stroke crossing the
      ring or within 1 mm of it, at ≥ 45° to it.
    - Shared marks are drawn (one cross for 38/40, 42/44, 46/48; one on CF for 34–46) and, where
      both rings cross them, both sizes carry them.
    - «FRONT 46 loses four places» and «ring 46 runs along the cross legs» (said to b9 on 5 Dec,
      not written here before) are wrong: the four marks — CF 1499.8, (733; 1591), (516; 1545),
      (482; 1218) — sit on vertices of 46's own outline (46's hem meets CF at y 1499.8, 44's at
      1503.8), and ring 46 lies on its own ink there (max 0.49–0.74 mm, snapshot at 25 px/mm).
      `notchFrom` refuses them by the angle because the outline turns there. Whether they are 46's
      notches or corner marks is not established.
    - Open, not examined: strokes along CF read as notches at 44 (846; 1503.8) and 50 (846;
      1489.8) where the ring steps; one cross read twice at 40 (2.2 mm apart; once at 38); derived
      notches 14.6 mm (38) and 16.3 mm (46) from the printed mark of the same track.
    - A guard «a printed notch a neighbouring size carries, within the existing 1 mm of this
      size's written cut, must be carried here too» was tried on the written Harrington and
      rejected (b9, 5 Dec): 24 size rows of 70 on 4 pieces of 7 that by all appearances are right.
      It is noisy for two reasons — a mark on a vertex of the size's own outline, and a doubtful
      neighbour notch (the CF strokes above) multiplied into every size. Without a turn threshold
      it cannot be fixed; not done. Its second item (a derived notch far from the printed mark)
      needs the grade tracks from `gradeNotches`; not done.
  - The three set-aside «strips between sizes» are the grading bands under pieces 5, 6 and 7.
  - No fabric step on the check run without the autopilot either: meaning went straight to check.
  - O3, cause (5 Dec; the function run on the sheet's own strings, labels seen on pages 10 (A7) and
    23 (C6) rendered at 4400 px): the WAISTBAND and CUFFS labels read «RIBBED KNIT FABRIC Cut 1» /
    «… Cut 2», not «RIB KNIT». `fabricKindsIn` (fabrics/lexicon.ts) returns nothing for them — the
    rib stems are `rib ` (whole word), `ribs `, `ribbing`, `rib knit`, `ribknit`, and «ribbed»
    matches none — so every piece stays main cloth and no fabric question is asked. Not fixed.
- Pass r8 to Download (5 Dec), an exercise of the pipeline on a second file, not a result: the
  outlines are as in r2 (BACK 46 and FRONT 38 wrong, above); the driver confirmed all ten piece
  rows without looking (31 G4, 12 G5-form, 15 G22 blocks). Read off the written DXF
  (`harrington-main-b53a08e2.dxf`, 100 blocks, 2.7 MB): 310 pieces read, 0 failed; G1, G2, G25,
  G27 (100 simple rings), G28 ok, gate passed; every block one closed cut (layer 1) with 0
  crossings and 0 retraces, one seam (14), one grain (7); ten confirmations in the manifest with
  cut hashes and places. Layer 4 equals the semantics notches per size; `GRADE_DRAWN` in FRONT
  38 (2), HOOD 40 / 46 (1), BACK 46 (4) — stretches drawn from the grade (write/drawn.ts), not
  read from the PDF. Two check-step wordings for stage 6: FRONT's header «worst 50 mm» is G22's
  place on FRONT 36 (172 mm long, 50 mm off, turning 0°; where it lies was not examined), BACK's
  is «worst: nothing within reach».
- O3 fixed (da0cc8cdb, 6 Dec): `ribbed ` is a rib stem. Harrington to the fabrics step (r9): pieces
  4 and 5 (waistband, cuffs) get the rib proposal (CONTRAST, 0.85, both sheet labels as evidence)
  and the question «2 pieces: which fabric on the BOM?»; the BOM has no rib knit line, so the step
  holds until the operator adds one or ticks another fabric. Stage-6 wording: the proposal is
  labelled with the raw sheet string «RIBBED KNIT FABRIC Cut 1».
- R2, a line answer destroyed its size (r10, 6 Dec; states before / after in
  `scratchpad/harr/r10`, rings compared point-to-segment at 0.5 mm): chain 1437 (armhole, 251 mm,
  36's pen, in ignore row 14) put into size 36 on the sizes step (`line-assign`, applied exact).
  Size 36's printed layer vanished (10 layers → 9) and all seven 36 outlines lost their
  printed-marks source: 3 leaks, 4 not-judged moved 0.35–1.53 mm; 20 pairs of the sparse-ink sizes
  moved ≤ 0.03 mm. A control (back to sizes and forward with no answer) changed 0 of 70 pairs.
  Cause: `worker/session.ts` dropped a size row's layer when the row's chains differed from the
  proposed set — written (2f09c0963, 1 Dec) for a legend split or move, where the row's pen is in
  question; line answers (LINEFIX, since 16 Oct) are applied before that comparison and fell under
  it. The layer is read by the legend pen (`readPdfLayers` on the proposed set), not by the row's
  chains. Fixed: `keptPrintedInk` (pieces/guard/pdf-ink.ts) compares the row after the legend
  edits and before the line answers. Accepted on r11: 10 layers; the seven 36 outlines identical
  to before; 69 of 70 pairs identical, pair 0:6 (a fill outline) lost one collinear vertex
  (8e-14 mm off its chord) at the end of 1437; the 20 small shifts of r10 are gone, so they came
  from the missing 36 layer.
- R3, for stage 6 (not fixed): a line answer resets the answers given per piece and per file, and
  the operator is not told. On r10/r11 the file allowance went from the default answer to unset,
  and on r11 the walk forward stopped on the details step at question 5 of 21 («cutting list folds
  right?»); without the answer the same walk passed details (what each of the 21 was before was
  not dumped, so which answers were dropped is read off the code, not measured). The
  mechanism read in code: `legendRevOf` (answers.ts) puts the line answers into the answers'
  scope, and `liveAnswers` drops everything bound to the old scope. The six pieces-step edits
  (4 corners, 2 accepted outlines) survived.
  Measured on r12 (Harrington, the same answer, inputs dumped before and after): the answers bound
  to the file are dropped — the allowance (`fileAllowance`, default seam 10 mm → unset), the cutting
  list's folds (`foldListChecked`, «FABRIC - CUT 1 ON FOLD» → none) and the fabric assignment
  (`assignment` → unset, so the fabrics question is asked again). The per-piece answers (names,
  quantities, overrides, grain, fold) live. For stage 6 in this form.
- (б), a line given to a size from the pieces step («this line: size N») — not built. On r12 the
  run without the answer (A1) and the run with 1437 → 36 (B) were both walked to the check step:
  G3, G4 and G22 are byte-identical (G4 31 blocks / 58 places, p95 1.012 / max 29.262 mm; G22 15
  blocks, 0.872), the size-36 places too (G4 FP_L_36 25.3 mm, FP_R_36 29.3 mm; G22 FP_L/FP_R_36
  50 mm, PCK_L/PCK_R_36 5.5 mm); 10 printed layers in both. With r11 (no ring changed) the answer
  changes nothing the operator sees on this file.
- (iii), a shared line as the operator's evidence — decided 6 Dec (the owner gave the choice to
  the reviewing session; the automatic `sharedChains` stays parked until a third file). A click
  «this line: all sizes of this piece» on the pieces step moves no line between rows and touches
  no outline or answer. Kept as a piece edit (`{ kind: 'shared-line', seed, sheet, keys, ranks }`),
  not as a `ChainAssign` target: `legendRevOf` hashes every line answer into the answers' scope,
  so a line answer would drop the file answers above (R3); a piece's revision (`pieceRev`) reads
  only its rings. Same L1 line keys as LINEFIX. Read
  only by G4 (walls ∪ declared line) and by G22's own pen — the wiring of the parked
  `ink-shared.patch` with the operator's list in place of `sharedChains`. Conditions: each stretch
  measured against a declared line stays on the check step with its place, length and distance to
  the size's own ink, marked where no own ink lies under it (Oahu's G22 blocks are that case); one
  manifest line per answer (key, sizes, mm). Hole it must not hide: an operator can declare a real
  departure onto another size's line; G3 is untouched, G4 stops seeing it there. Not covered: a
  line in ignore cannot be returned to an outline this way (item б), which stays with `line-assign`.
- (iii) as built and accepted (6 Dec; rules are b9's, numbers from runs on the current code):
  - The declared line explains, it never measures. G4 measures every point against the size's own
    walls exactly as without the answer; a point moves to a G4-shared row only when, without the
    answer, it is over G4's max (or no-print) AND lies within that same 1 mm of a declared line.
    The answer can create no place and excuse no departure: a ring 1.8 mm off the declared line
    keeps its G4 place. G22 takes the declared lines as excused stretches the same way; the
    distance off is still measured to the own line.
  - Only a straight line is declared shared (b9, 6 Dec). The click takes, among the lines within
    its reach, only straight ones (every point within snap of the chain's own end-to-end chord);
    the nearest, and within snap of the nearest distance the shortest (ties by id). Then every
    chain on the sheet lying wholly within snap of that line, inside the piece's rings box, is
    taken and lit before the operator confirms; a chain only partly on it (turning a corner) is
    not. Only non-straight lines under the click → nothing is declared; the sheet's bar says «this
    line is not straight — only a straight line can be declared shared», no confirm button. On the
    data side an edit whose keys find chains not on one straight line is dropped and listed with
    the stale keys («not a straight line — not declared»). The taken pieces are not each straight
    against their own chord (a short piece within snap of the line can bend up to ~2·snap), so the
    data check asks that some chain of the set is straight and all lie within snap of its line.
  - Interface findings (u2/u3, mouse clicks in the headless admin): the confirm sat in the side
    panel under an open question and could not be reached — moved into the sheet's tool bar. On
    Oahu a corner click first took chain 638, an L (belt end + side), which led to the rule above.
    A corner click on the fresh belt took the 9 chains of the middle click plus one 3.1 mm piece
    (x 531.1–534.2) beyond the rings box: the clicked (shortest straight) chain, which the box did
    not filter. Fixed: the clicked chain gives the line and is taken only inside the box (u5:
    corner click → the same 9 chains as sh34). A straight line wholly outside the piece declares
    nothing and says so. Side click at (533.5, 1300): 21 straight vertical pieces at x 533.3, no
    refusal (they are straight). Back to sizes and forward to pieces: both answers kept (9 / 18
    chains), 0 stale. Injected keys (u5): a key with no line → stale «gone»; the L chain 638's
    key → stale «not-straight», no chain taken; the good answer beside them keeps its 9. The rows
    show on the pieces step only with no question open (Oahu had one open). For stage 6 (not
    fixed): after every pieces edit the view jumps to the piece of the open question and the tool
    resets to pan. Also for stage 6 (the owner in the admin on Oahu, 6 Dec): «YES, KEEP» on «is
    this a piece?» starts moving the piece's seed with no word of it («click another spot inside
    piece 2»); a click after it broke the outlines of several sizes (2-4 and 14-16 «Filled area is
    too small», 6-8 with no outline) with no undo; the text «close it on the pieces step» is shown
    on the pieces step itself. Same day, outline details on Oahu FRONT 26-28: the owner found «no
    buttons to confirm» — the confirm row sits under the canvas in the scrolling panel, and the
    wheel over the canvas zooms instead of scrolling it. On Harrington BACK 46 the status says
    «answer at the right: not in this piece, not in this file», with no such buttons at the right.
  - Full pass Oahu sh35 (straight-only rule, before the box fix — the sets 129 and 397 take are
    the same after it; same args as sh34): gate.json byte-identical, the draft DXF identical
    (32460 entities).
  - A G4-shared row's number is the distance to the size's own print under the stretch: only
    samples with the body of an own stroke under them count; a sample whose nearest own stroke is
    that stroke's free end (G4's `freeEnds`, 1 mm) adds to «no own print for N mm». A glyph pen
    (lone points) keeps the distance to the nearest point and says «dotted print». Rows sort worst
    first; the piece row on check names the worst («shared line: own print up to X mm») apart from
    G4's worst. Shown, never blocking; confirmed with the piece.
  - Harrington, one click on FRONT's CF (chain 215): 45 chains taken, 0 outside the box; of the 27
    CF size-row chains 23 — the other 4 (1624, 1626, 1627, 1628) have no key: they are the
    sizes-step-only rows of `shownOnlyRows` (chains/build.ts), appended to `chainPreview` after
    the session's chains, and `lineKeys` keys only `set.chains`. The other 22 taken lie on the
    same x = 846 (21 of one dashed pen). G4 31 blocks / 58 places / 246 no-print → 25 / 39 / 213;
    G22 15 → 7 (every FRONT block gone); rings and the DXF outside the manifest byte-identical;
    the answer withdrawn gives the report without it. FRONT 34 gains no place. FRONT 38's real
    corner (hem, no-print 4 mm) stays in G4; the CF spur went to a row (own print 1.1 mm) — the
    rule as written, the expectation was changed. CORRECTION: the FRONT 38 «1.8 mm» place at
    y 658 is 1.8 mm off its own walls but 0.2 mm from the CF line, not 1.8 mm off the line. Left on
    CF in G4: FRONT 34's two ends — the neck end turns 1.4 mm off the line (past the corner); the
    hem end runs ~5 mm along the line's extension below the end of every printed CF piece (215
    ends at y 1518.4, the ring at 1523.8), no print of any row under it: a third cause, «the cut
    on the line's extension past the end of the print». Whether it is a real departure is a
    hypothesis, not checked on a picture.
  - Oahu (drive-shared, same args as run 30): BLT end (chain 129) 9 chains, 2 outside the box;
    FRONT fold (chain 397) 18. Without and with the answers: layer 1 and the whole draft identical,
    G4 11 / 40 → 11 / 40 (no place added or removed), G22 BLT_6-8 gone.
  - Boundary: a declared line explains only cut that runs on it. The fold of an unfolded piece
    lies inside the cut and explains nothing. FP_6-8's G22 (389.3; 610.2 on the sheet, 4.8 mm from
    the fold's bottom end, where the halves join) is another class; what it is is a hypothesis,
    not checked on a picture. It stays the operator's.
  - Belt end (established on a 40 px/mm picture): the rings of 10-12 and 26-28 lie on their own
    line (|Δy| ≤ 0.04 mm); their own print stops 3–9 mm short of the belt corners (10-12 end
    472.1–527.9, sides to y 1564.1 / 1560.9). Before the free-end rule the row read 5.9 / 2.5 mm —
    the distance across that gap to the end of a side stroke, not a departure.
  - After the free-end rule (Oahu sh34, Harrington r15; G4, G22, layer 1 and the draft unchanged):
    Oahu's 10-12 / 26-28 / 00-0 / 18-20 corner stretches (6.7, 2.9, 0.5 mm) lie wholly in the gap
    and read «no own print under this stretch»; BLT_6-8's 62.8 mm stays «own print up to 1.1 mm;
    dotted print». Harrington: 36 rows, same places; FRONT 34 / 40 hem ends (1.9 / 1.7 mm before)
    now «no own print», FRONT 44 «0.0 mm; no own print for 1.5 / 2.0 mm»; FRONT 38's spike stays
    1.1 mm, its CF pen is a glyph pen («dotted print»), as are 36 / 42 / 50 there.

Known limits:

- G28 catches an internal line lost, not one written twice: an edge line carried as internal
  counts as carried.
- The written file holds no trace of which sheet lines an internal mark came from, so G28 is fed
  by the session (`carryOf`), not by a read-back of the file.

## Driver properties (not product)

- In PASS mode the driver confirms every piece row on the check step without looking at its
  places; the product shows each place as a door to the piece first.

- The driver confirms a held fill by applying the corner fix at the first guard place without
  looking at the preview. The product shows the before/after (Assembly / Fill) and the patch
  preview before the confirm; the rebuilt side follows the size's own ink — correct behaviour.

## Test infrastructure

- `yarn test` (the probes, the only CI test step: `scripts/ci-check.sh` → `yarn test`, no heap
  flag) runs out of heap on this machine with node's default limit — on today's HEAD, on
  7f7470243 and on master (95139844d) alike, so not a regression of 5 Dec. With
  `NODE_OPTIONS=--max-old-space-size=8192` it passes (80/80). CI's runner may have a different
  default; a red CI on the probes is worth checking against this first.
- The bridge's `chains.printedInk` is a preview (`worker/preview.ts` `printedPreviewOf`, simplified
  at `max(0.05, extent/4000)` mm — ≈ 0.4 mm on the Oahu sheet). Measure against it at ~1 mm, never
  at the 0.3 mm snap.

- `pieces/raster.test.ts` «dilations and the mask box match the naive versions» fails under a
  loaded parallel run (seen on two commits that do not touch raster) and passes alone 3/3 — flaky
  under load, not a regression.

- 6 Dec (5a, finding, no rule): a closed outline that cuts off part of a piece is caught only by G8-monotone (area/perimeter across sizes). G3/G4 measure the cut against the walls it was built from, so a dropped part has no walls in `cand.walls`; the pieces guard does not compare areas. For stage 6/8.

## 5a screens, b9's return (6 Dec)

- A place edit asks the piece's grade questions again (by design, not narrowed: b9). On Oahu the
  route through points on BP 00-0, saved from Check, returned 3 questions of BP (two lone notches
  in 18-20 and «notches differ by size?»). Cause: every grade key ends in the piece's geometry
  hash (`semantics/grade-shape.ts` `geo`; the lone-notch key also carries the edge and place). The
  window now says «Saving re-asks N answers about this piece» before the save; the question asked
  again puts the earlier answer first, says «you answered: …», and highlights it — the operator
  still presses it. R3 above is another mechanism (`legendRevOf` / `liveAnswers` drop every answer
  of the old scope): it stays a finding for stage 6.
- The mended BP 00-0 spot stays 2.4 mm from the print: the route follows the size's marks, and
  between two marks it is straight — the route's own measure says the longest gap between its
  marks is 4.1 mm, and the spot sits in that gap. The tile now says «mended by you · still 2.4 mm
  from the print».
- Harrington: the DXF rule (geometry byte-identical, manifest only in time fields and `seen`) is
  not verified — there is no reference on the same operator path (r8 is old code). Oahu is the
  proof of the rule.
- Finding for stage 6 (not fixed): Harrington's first pieces question lists «piece 1…7» and
  «Piece 3 · –» without names, though the cutting list reads.
- Finding for stage 6: in «draw a stretch» the open outline's free ends are not marked on the
  sheet (Leah, dashed print): the tool was not shown by mouse on a real gap. Mark them only from
  the open outline's existing trace (no new detection).

## 5a screens A1–A8, b9's second return (7 Dec)

- The owner chose the blue line (use the suggested line) on FRONT 26-28, where my scripted runs
  pressed keep. The Pieces window now asks «Blue is the suggested line, red dashed is the outline
  now. Which one would you cut?» with the two answers side by side; the tools sit under «mend it
  yourself». On Oahu c8 (9-size card) the same three edits as c3–c7 came out:
  corner 1/4, corner 1/8, accept-outline 2/7.
- B (b9 accepted): FP 30-32 at the fold, snapshot c7 — a tooth 0.92 mm deep, 0.6 mm tall along
  another size's hem stroke; the guard is silent because the tooth lies on printed ink and its
  turns are under the 175° limit. Not a Check spot in that run. The owner's 0.4 mm on an
  18-size card is not reproduced.
- A3: a Check spot inside a print gap of the size's own stroke now says «The print has a gap of
  N mm here; the cut runs straight across it» and offers keep first. On Oahu c8, 22 of the gate's 55 place entries lie within half a gap
  of a no-print gap of the same block (e.g. BP 00-0: 2.4 mm in a 2.5 mm gap).
- Route through points on MDF207 PIECE 3 12/14 (two marks on either side of the missed corner):
  the route is 8.8 mm, its marks have no gap, and the corner is still missed by 0.30 mm — issues
  2 → 2, refused. The route does not change this number: the miss is at the corner, between the
  marks, not off them.
- Finding for stage 6 (not fixed): palto asks «pick the model — one run imports one model»
  (Mod. 123/124/125, no seed carries a variant label).
- palto «left» rows: every open size there gives «No smaller and larger outline of this piece is
  confirmed to derive this size from.»; the card says «This size has no closed outline here.» and
  offers only «Size N is not in this piece» / «This is not a piece» — the operator has no
  closing action for these rows (b9: do not promise drawing from one free end to the other).
- The excursion count (cuts that step onto another size's print and come back) is not possible
  from saved data: only Oahu has a saved specs.json, and its FP cut is unfolded, so the fold edge
  where the known tooth sits is inside the cut, not on it. A proxy over the other sizes' cuts
  finds 110 stretches, all ≤ 0.11 mm deep — line crossings of nested sizes, not excursions.
  No tool built.
- Process (7 Dec): src was edited twice while a driver ran (palto, MDF207); snapshots predate the edits (hmr off). Not to repeat.

**Stage 3, Tansy and Cassandra by mouse (7 December, autopilot off; commits c5f19df46, 7e1db2a0e,
7a32b29b8).**
- Tansy: 75 closed sizes (15 pieces × 4–8) carry no guard verdict (no size key read). Downstream
  nothing reads the guard status, so they go to the DXF like ready ones, with no Check row — the
  fourth quiet case. The new row «not checked against the print» names them and offers one chip
  per size («show me the line of size N»), the pen saved for the whole sheet.
- Pen per size, 3 clicks each (chip, a line, «for size N on all pieces»); 5 pens judge all 75:
  61 ready, 14 held (4: 13/2, 5: 12/3, 6: 11/4, 7: 13/2, 8: 12/3). The row is gone after the fifth
  pen; one undo brings it back with that size (15 not judged). The held ones open «left»: the step
  that had nothing to do now blocks on 14 sizes of 4 pieces (corner overshoot 3.0 mm, corners
  missed by 0.3 mm, a stretch on another size's line). The step's own blocking rule did not change;
  what changed is that these sizes are now judged.
- Two faults found on the way, fixed: the pen key trimmed the trailing zero pair of the dash
  period, so `polygonPen` (period lengths must match) lit no line, not even the clicked one; and
  with held rows open the rank the sheet pen sets re-ran the «new question» effect, which dropped
  the tool to pan — the click on the line did nothing (sizes 7 and 8 in two runs). After both: all
  five pens by mouse in one run.
- Cassandra (card 00–32): only 0 and 26 have no line now; 2, 6, 14, 18, 20 are drawn as separate
  strokes with no PDF dash. «left»: 14 held (a sharp turn), 18 and 24 leaks; 2 is derived. The
  pen, run on every line of a size through the same preview as a click: 14 — 14/14 light nothing;
  18 — 8/10 nothing, 2 light only the 2 lines already read as 18; 24 — 9/11 nothing, 2 light 3
  (2 already 24, 1 internal); 2 and 6 light notches, ignored and unrowed lines. A click on an 18
  line by mouse lit the outer size-32 line (shared straight edges); the panel said so («now read
  as size 32 … would reopen 1 outline»). The class occurs; the pen does not close it.
- Oahu / Harrington DXF bytes: not re-run in this window. The changes touch only the paths of
  `sizePens`, `shape-from` and `absent-size` edits, which neither file's reference pass has — a
  code argument, not a measurement.

## 7 Dec 2026 — guard 'not-judged' stops the pieces step (34020cfdc)

- Tansy (75 closed outlines, all 'not-judged'), by mouse, autopilot off: before — the primary
  says «next», a click coaches to the row, the step stays at pieces; blocker «5 sizes are not
  checked against the print». Pen on size 4 → 13 ready / 2 held / 56 unchecked, 2 sizes left;
  pen undo → 75 unchecked. «write size 4 as drawn» → 15 outlines confirmed, 4 sizes wait; its undo
  → 75 unchecked again. All five confirmed → the row says so per size, the primary is
  «use 15 pieces». Semantics then carry `notChecked: 'operator'` on 85 of 85 sizes (17 pieces).
  The check-step row was not reached by mouse: meaning stops on an unrelated question (seed 14,
  one-size-question). Snapshots: scratchpad tansy/asdrawn2 u0…u7.
