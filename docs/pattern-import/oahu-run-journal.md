# Oahu run journal (operator-closing plan, stage 5 inputs)

Facts from driving the Oahu swimsuit sheet to Download on `claude/operator-keep-sizes`. One line
per fact; product findings and driver properties are kept apart.

## Product findings (open)

- The card parser smooths a 20 mm self-crossing loop out of a written cut (raw 650 vertices,
  parsed 647): no gate check reads the raw cut for self-intersection. First stage-5 task: an
  unconditional raw-vertex check that every written cut is a simple closed ring.
- FRONT: the CF notch is straightened away with the fold nick in 14-16 and 30-32 (accepted as a
  fact, not fixed now).

## Driver properties (not product)

- The driver confirms a held fill by applying the corner fix at the first guard place without
  looking at the preview. The product shows the before/after (Assembly / Fill) and the patch
  preview before the confirm; the rebuilt side follows the size's own ink — correct behaviour.

## Test infrastructure

- `pieces/raster.test.ts` «dilations and the mask box match the naive versions» fails under a
  loaded parallel run (seen on two commits that do not touch raster) and passes alone 3/3 — flaky
  under load, not a regression.
