# Automatic pattern drafts

Turn on Autopilot when selecting a PDF. After Pieces finishes, the wizard advances to Details without asking for outline edits. A read or processing failure still stops the import. Details can ask about folds, grain, names and allowances. An open size can still block a piece.

The wizard preserves manual decisions. It can reuse a displayed outline, correct a corner, assemble existing strokes, or predict geometry from other sizes. The [integration plan](autopilot-integration-plan.md) explains the order and safeguards.

See the [tester walkthrough](autopilot-qa.md) for the import steps, examples of error messages and a bug report template.

## Check and export

Check displays the written DXF on one canvas. Sizes of each piece overlap in their written positions. Zoom or select a size to inspect it. Neither mode opens an editor for lines, sizes or notches. Choose the DXF format and RUL base size before writing.

The embedded manifest records `automaticDraft: true` even when only the final checks were relaxed. It records the method, reference sizes and extrapolation where applicable. Findings remain available in the output. A draft can follow the wrong stroke or omit a size. Review the cut before production. Applying a draft to a card requires an explicit action.

## Verification limits

Across nine saved inputs, the number of pending outline decisions fell from 108 to zero. The wizard reused 51 displayed outlines, corrected 10 corners, assembled 19 outlines and used 17 shape predictions and 11 graded outlines. Five predictions fell outside the reference range. These counts measure skipped prompts. Individual cuts still need validation.

- Albuca reached local download. Readback found 36 cuts, 36 seam lines and 66 notches across nine sizes. A paired run preserved all 8,613 points of the manual front L decision in order and retained the operator label on both mirrored blocks.
- Memoir View B reached Details. Piece C, size 18 retained 714 vertices and a 4.82 mm bridge. One predicted corner lacked print evidence. The run stopped before DXF export.
