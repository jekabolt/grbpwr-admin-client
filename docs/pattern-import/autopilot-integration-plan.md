# Outline automation

For wizard behaviour, draft metadata and measured coverage, see [Automatic pattern drafts](automatic-draft.md).

## Decision order

1. Preserve manual edits and their source ranges. A system choice must never set an operator acceptance flag.
2. For a closed size, evaluate the exact displayed contour. Keep its identity through selection, semantics and writing. A fill and a displayed assembly can differ.
3. For corner warnings, try a local correction within 4 mm of arc length on either side. Preserve the rest of the outline. Skip a notch or its mouth. Repeat the print and self-intersection checks.
4. For an open size, preserve confirmed strokes and bridges. Fill only missing stretches when possible. Use the printed route, a local template or the grade between neighbouring sizes. Retain the endpoints and source of each replacement.
5. Where evidence runs out, keep predictions identifiable as drafts. Record their references and whether they extrapolate. Leave the size open if no simple ring is available.

## Verification

- Compare both directions between the cut and print. A small offset along the same stroke can be valid. Check for a switch to another size, an internal dart, a shortcut across a corner and a return along a different branch. Proximity alone cannot establish ownership.
- Test shared edges and transverse marks separately. Preserve the incoming and outgoing sides. Check for a genuine bevel or rounded corner before generalising a corner correction.
- Test a retained manual choice alongside automatic ones. Compare the downloaded DXF against the accepted geometry, including seam lines, grainlines, notch locations and the manifest.
- Count actual wizard prompts and whole pieces that reach export separately. Record the first blocking stage and distinguish a saved-stage replay from a browser run. Keep held-out files separate from rule development.
