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
- FP / BP unfolded: mirror mismatch about the fold axis ≤ 0.16 mm in 17 of 18 blocks; width = 2 ×
  the session's half within 0.08 mm in the same 17.
- Grain: FP / BP 89.95° in all 18 blocks — 0.05° off the fold axis, centred inside the cut. Belt:
  0.00°, across the strip, in all 9; it is the 180 mm fixed shaft centred on a 70 mm strip, so its
  ends lie outside the cut by design (the G5 rule for a source's arrow: its middle on the piece).
- Seam (layer 14) = cut − 9.5 mm: p50 9.50 in all 27 blocks; BP and belt 9.49–9.52 everywhere. FRONT
  departs at one point per size only — the seam's vertex on the fold axis at the neckline V
  (y ≈ 580), 9.59–10.93 mm: the join of a concave cut corner, not a drift.

Found:

- FP_14-16 is not mirror-exact: 0.95 mm at the top strap corners (y ≈ 48–52), width 0.50 mm
  under 2 × half. The other eight FRONT sizes are ≤ 0.16 mm. Something after the unfold changed one
  side of this size only; this is the size whose CF notch was straightened with the fold nick.
  Deferred to stage 5 with the CF-notch question.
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
- BP_30-32 37 → 39: it gained the mirrored pair of a 'common' L tick (two 4.8 mm legs) at the top
  of the fold. One leg lies on the fold line, so the ring's own edge runs through it. A fill keeps
  such a chain among its walls; a replaced ring has no walls, and floating-point position decides
  whether the chain is "inside". Open: how a ring that replaced the fill treats a chain on its own
  edge.

Known limits:

- The written file holds no trace of which sheet lines an internal mark came from, so G28 is fed
  by the session (`carryOf`), not by a read-back of the file.

## Driver properties (not product)

- In PASS mode the driver confirms every piece row on the check step without looking at its
  places; the product shows each place as a door to the piece first.

- The driver confirms a held fill by applying the corner fix at the first guard place without
  looking at the preview. The product shows the before/after (Assembly / Fill) and the patch
  preview before the confirm; the rebuilt side follows the size's own ink — correct behaviour.

## Test infrastructure

- `pieces/raster.test.ts` «dilations and the mask box match the naive versions» fails under a
  loaded parallel run (seen on two commits that do not touch raster) and passes alone 3/3 — flaky
  under load, not a regression.
