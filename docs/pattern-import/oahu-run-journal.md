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
