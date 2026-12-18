# Outline automation

For wizard behaviour, draft metadata and measured coverage, see [Automatic pattern drafts](automatic-draft.md).

## General rules for every repair

- Trace the defect to the earliest stage that has enough evidence to prevent it. Keep DXF
  readback as an independent check and use a bounded retry for residual defects.
- Base decisions on source geometry, stroke continuity, size relationships and recorded
  operator choices. Never branch on a filename, publisher, page, piece code, size label,
  operation number or fixed sheet coordinates from a sample.
- Use tolerances justified by the drawing or an existing geometric rule. Document the
  rationale before testing. Never tune a threshold to clear a particular file.
- Keep the reported file as a regression case. Verify the same mechanism on independent
  patterns and include a similar case where the correct outcome is to leave the geometry
  unchanged. Record any missing evidence before claiming general coverage.
- Count a repair only when readback confirms the intended geometry and preserved marks.
  Track draft downloads, suppressed prompts and unresolved findings separately.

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

## Stage 5. Repair after DXF readback

### Goal

Finish an automatic import without sending the operator from Check back to Pieces.
Repair supported findings, retain unresolved findings in a clearly marked local draft,
and keep the normal card application checks. Measure complete exports separately from
the number of prompts removed.

### Implementation order

1. Run the existing writer and gate. Identify findings by scope, block, size and check ID.
   Keep the first job immutable. Allow one speculative rewrite per scope and run the complete
   gate again. Keep the replacement only when a targeted failure clears, no new failures
   appear and manual data survives. Use the winning job for replay and grade mapping.
2. For G18, try an independently detected grainline from the same piece. Check that it fits
   the target cut. Preserve an operator line. For G16, trace short internal strokes to source
   objects, remove only confirmed lettering and rerun G18. Density alone cannot justify removal.
3. For G15, recover the ends of the unsupported span from its own printed route. Rebuild only
   that span using the local template or neighbouring sizes. For G19, exclude confirmed page
   marks locally and retry the route. Preserve genuine cut edges coinciding with a tile frame.
   Reject a switch to another size or a changed manual range. Recompute affected offsets and marks.
4. Allow local draft download for residual G15, G16, G18 and G19 findings only after checking
   readback, scale, conservation and simple closed cuts. Preserve the failed gate, report and
   draft marker. Keep Apply blocked. Never bypass unrelated blockers or change manual mode.
5. Exercise the real Lumiere PDF and compare the written blocks, marks and source ranges
   before and after repair. Record the card size mapping, missing inputs and actual stops.
   Test a valid neighbour, a false grain donor, ambiguous internal marks, a manual decision,
   a broken ring and a mixed set of export failures. Keep Check read-only.

### First implementation and Lumiere baseline

- The PDF writer can retry G18 once with a detected grain from a clean size of the
  same piece. A local draft download can retain G15, G16, G18 or G19 blockers.
  The original gate still blocks application. Other blockers prevent this download.
- In the local browser replay, Lumiere MDF451 used the 18 PDF sizes and a test card
  with main fabric and lining. Pieces asked no questions. The replay confirmed the
  cutting list and four names in Details. Only the lining file reached Check, with
  72 blocks. Investigate the missing main file before claiming complete export.
- The lining replay reproduced the 2.9 mm graded span with a 1.51 mm landing error
  and a 27 mm cut on a registration mark. G16 also blocked. G18 was absent in this
  run. This does not establish that the retry fixed it. G6 held LIN_SK_F_32 for
  a 12.7 mm seam offset deviation. Download stayed blocked. This run does not
  reproduce the original card mapping.
- Next, trace the fabric assignment and distinguish a failed derived seam from a
  failed cut. Verify the G15, G16 and G19 fixes against the retained first write.

### Stage 5 progress. Main fabric and derived seams

- Read a standalone fabric cutting instruction as evidence for main fabric alongside
  a separate lining instruction. Check the original line boundaries before normalizing
  text. The regression tests cover mirrored cuts, folded cuts, lining fabric and
  alternative materials. Opal and Albuca supplied independent label examples.
- If an automatic inward seam is a single simple loop that fails only the parallel
  distance check, recompute it on the writer's simplified outline. Measure the result
  against the original cut using the existing limit. Preserve the cut, manual lines,
  half-fold handling and all topology failures.
- A browser replay of Lumiere on a local card with main and lining and 18 PDF sizes
  downloaded two draft files. The test confirmed the cutting list and four names.
  Pieces and Check required no geometry edits. Each download matched its checked
  bytes and contained 72 cuts and 72 seams. Comparing layers 1, 4, 7, 8 and 14 with
  the two-file baseline, only the front skirt seam in size 32 changed in each file.
  Its deviation fell from 12.694 mm to 0.0103 mm. The largest deviation across the
  downloaded seams was 0.0244 mm rounded up.
- G15 (2 blocks), G16 (32 blocks) and G19 (2 blocks) remain in each file. These
  findings can overlap. Card application stays blocked. This replay covers one PDF
  and a test mapping. It does not establish a general repair rate.

### Stage 5 progress. Duplicate outline ink

- Some chains classified as internal still carry printed size evidence on every
  source path. Exclude an open chain from generic internal lines only when its
  entire sampled route follows the current boundary within the existing 0.3 mm
  snap tolerance. Check each segment including both ends before unfolding.
  Keep mixed or unknown sources, crossings, dedicated marks and manual features.
- The independent Albuca replay compared feature extraction for 18 closed candidates.
  Two candidates each lost the same two overlapping lines. All other feature types
  stayed identical. This comparison stops before writing.
- On the same Lumiere test mapping, G16 fell from 32 to 5 affected blocks per
  download. Each file retained 72 blocks. Readback found 2,406 fewer open layer 8
  entities across 46 blocks per file, with no additions or closed entities lost.
  Geometry on layers 1, 4, 7 and 14 stayed identical. Both downloaded files matched
  the checked bytes. This comparison does not certify every removed mark by eye.
- Pieces and Check opened no editing panels. Details required the cutting list and
  name confirmations. G15 and G19 still affect two blocks each per file. Inspect
  residual G16 sources before considering any further exclusions.

### Stage 5 progress. Graded spans and registration marks

- G15 checks the endpoints of a span after unfolding. At an exact fold endpoint,
  a one-sided graded span joins its reflection. The fold becomes internal and
  only the two outer ends land on source walls. Keep both halves in the length
  budget. Leave gaps to the fold, interior contacts and crossings unchanged.
- A shown draft may replace the graded fill. Bind an old span to the corresponding
  arc of the selected contour only when one support survives and a unique printed
  stroke follows the selected ring at the other end. Check the arc against the
  size's own dash pattern and reject conflicting ink. Only the original stroke
  supplements the source walls. Interpolated blanks cannot become walls.
- On the first paired Lumiere replay, the fold change alone cleared G15 for the
  back skirt in size 2 in both files. The size 24 issue remained. Its old start
  was on a size 22 chain. The selected arc follows the size 24 dash instead.
- The second replay cleared both G15 findings in both files. Both downloads
  matched the checked bytes. Each retained 72 cuts, 72 seams and identical
  geometry on layers 1, 4, 7, 8 and 14 across both changes. Grade markers
  remained on the written cuts. The test card used the 18 PDF sizes. No
  production card was applied. Independent PDF coverage of G15 is pending.
- G16 still affects five blocks per file and G19 affects two. Both G19 contacts
  lie on straight written segments over 737 mm long. The back skirt cut is
  near a registration mark for 27.48 mm. The front skirt seam is near a mark
  for 9.00 mm and lies 12.697 mm from the cut. In this sample both cuts follow
  the corresponding dash pattern across the contacts. Raw marks alone leave
  gaps. Test independent support on both sides and preserve rejection of
  coincident marks, turns onto marks and returns before changing G19.

### Stage 5 progress. Other sizes and page marks

- A detected open internal chain can combine dashes from different sizes.
  Exclude it from layer 8 only when every source label maps to another closed
  size of this piece, every named boundary supports the whole sampled chain
  within the existing snap tolerance, and one supporting size is ready without
  a system draft. Keep unknown labels, mixed internal paths, dedicated marks
  and manual features. The paired Albuca feature replay changed none of 18 sizes.
- In automatic drafts, report a nearby registration mark as a warning when a
  single straight segment extends across the contact and one minimum contact
  length beyond both ends. Require the size's dash pattern along the cut and
  source vertices before, within and after the contact. For an automatic seam,
  also check the written cut and the declared offset. Keep the existing source
  separation test. Coincidence, turns, missing evidence and hairpins still block.
  The manual import path retains its previous check.
- On 125 closed Leah candidates there were no qualifying contact runs with the
  420 original registration and label paths. Synthetic controls placed a parallel
  mark beside and on six long straight edges. Five separated cases qualified
  for a warning. None of the coincident cases did. This was a geometry probe,
  not a second end-to-end import or evidence of a general success rate.
- Apply the same source classification to the expected internal-line count
  before G28 compares it with the export. Keep the original thresholds and
  the operator removal count. G28 stayed clear on both final files.
- G22 now measures physical arc length, including the closing edge. Each
  midpoint contributes the length of its subsegment. On Lumiere SK_B_14 the
  previous 616 was a sample count. Of 278.4 mm away from the grade prediction,
  236.4 mm follows a neighbouring wall in the model. The printed paths overlap
  in this area. Keep the warning until the actual route can be verified.

### Stage 5 verification. Local download and readback

- The Lumiere wizard used a local test card with all 18 sizes and two fabrics.
  Pieces needed no answers. Details required the cutting list and four names
  in two actions. Check required no geometry edits. Review and download were
  explicit. Both browser downloads matched the generated bytes.
- Each automatic draft contained 72 cuts and 72 seams across four pieces.
  Compared with the previous graded-span exports, layers 1, 4, 7, 14 and
  GRADE_DRAWN matched. Layer 8 lost 427 open entities in 46 blocks per file.
  No closed entities changed. G16 cleared and G19 reported a warning in both
  files. Neither file had a blocking check.
- G3, G4, G5, G19 and G22 still warn. Investigate the 28.74 mm maximum deviation
  on SK_B_10 and the SK_B_14 route before treating these drafts as verified cuts.
  The replay did not use a live card, apply changes or open the holdout set.

### Stage 5 progress. Shared straight sides in a graded draft

- A predicted straight edge can fall between two printed rows when several
  consecutive sizes share one row. Try a local fit only for an interpolated
  prediction with two ready print anchors and a unique target size class.
  Search within the target pen's blank. Require the target's own marks along
  the edge and both corner arms, with no gaps larger than the blank. One
  anchor must cover the whole proposed edge within the existing cut tolerance.
  Reject competing fits, multiple repairs, non-simple rings and new or worse
  guard findings. The draft keeps its prediction label, references and the
  indices of the realigned edge. Manual choices and verified bridges take priority.
- G4 now enforces its declared 20 mm search radius even if the spatial index
  returns a more distant segment. Measure unsupported runs by arc length.
  A dense set of vertices must not inflate the reported length.
- On Lumiere the predicted SK_B_10 side moved about 3.5 mm onto its own row,
  shared with sizes 12 and 14. The other vertices stayed unchanged. Guard
  findings fell from four to one. The remaining corner miss is 0.63 mm.
  G4 now reports a maximum of 1.075 mm. The previous 28.740 mm exceeded the
  search radius, so the two maxima cannot measure the physical correction.
- Both browser downloads matched the wizard payload hashes. Each had 72 blocks.
  Only SK_B_10 changed in each file, on layers 1, 14 and one open entity on 8.
  Layers 4, 7 and GRADE_DRAWN matched. The SK_B_14 grade warning cleared
  without changing its cut. The separate G22 stroke check still reports five
  runs on that size. The SK_B_10 coverage gap of 119.9 mm remains.

### Browser replay of the nine previously reviewed patterns

The local download-only cards used the saved size lists. No outline actions
were needed on Pieces. No geometry correction panel appeared on the Check
screens reached. The harness answered some file prompts and confirmed existing
cutting lists and names. It did not supply missing grainlines, codes or folds.

| Pattern | Last step reached | Result |
| --- | --- | --- |
| Albuca | Download | 36 blocks, nine card sizes |
| Penelope | Download draft | 85 blocks, all 17 card sizes. The card omits PDF size 32. G16 and G19 still block normal release. |
| Georgina | Details | Grain direction |
| Altena | Details | Duplicate code and names |
| Spokane | Details | Name |
| Leah | Details | Grain direction and name |
| Asheville | Details | Duplicate code and names |
| Memoir View C | Details | Fold edge, offset and codes |
| Opal | Details | Grain direction |

The first four browser runs (Albuca, Georgina, Altena, Spokane) preceded the
printed-side change. Replaying their saved Pieces inputs with the new rule
found no side replacements. Georgina and Altena each needed a further pass
with the offered system stretch edits. No sizes waited after those edits.
Albuca and Penelope downloaded bytes matched the local writer output and
were read back. Penelope retained possible lettering and unresolved page
mark contacts on FP_R_2 and FP_L_22. A draft download does not certify the cut.
No live card was updated and no previously unseen file was opened.

### Stage 5 progress. Source pieces and partial exports

- A complete size run can still omit a whole piece. For a single PDF with
  one supported Pattern Pieces table, match consecutive printed letters to
  aligned names and cutting instructions in page coordinates. Read before
  discarding instruction pages. Skip ambiguous layouts and model-specific
  export counts. Equal totals alone cannot establish identity.
- In automatic mode, retry a sheet-area rejection when exactly one printed
  label matches the letter and name in the list. Reuse its original position
  for normal filling. Never promote the sheet boundary to an outline. Explicit
  seed selections still take precedence.
- G29 compares the list with distinct source seeds across the planned files.
  Mirrored copies, grades and repeated fabric assignments count once. Missing
  pieces block application but permit a marked local draft. Keep G22 blocking
  when the same size family also has a blocking G8 grading failure.
- Reading text from all pages of the 30 previously tested PDFs identified
  nine supported lists. Seven counts matched the previous family counts.
  Two were short. Other layouts remain unassessed. The second shortfall was a graded strip classified as a table.
- In a local wizard replay with a test card, the area filter had set aside
  a printed pants label. Restoring it brought the downloaded set from nine
  waistband cuts to 27 cuts including mirrored pants. The nine original
  waistband cuts were unchanged on readback. The largest predicted pants
  size shrank relative to its predecessor and had poor print support.
  Treat its geometry as unresolved. A separate four-piece mirrored control
  retained all 54 cuts without a list shortfall.

### Stage 5 progress. Graded strips classified as tables

- Retry a table-held text seed only when the printed letter and name uniquely
  match a list entry and exactly one cutting instruction starts inside the
  region bounds on the same page in the same text direction. Use the existing
  two-degree text convention. Leave manual selections and other holds alone.
- Local wizard replay on Islamorada recovered the casing. Pieces went from
  nine families and 81 cuts to ten families and 90 cuts with zero operator
  requests. The original size statuses and 13 draft classifications stayed
  unchanged. All nine additional rings passed the guard, though the first two
  ranks have reversed bounding lengths (902 and 851 mm). Verify the printed
  grade before treating them as correct. Details still needs names and grain.
  No DXF was produced. Marin retained the same 27 size decisions.

### Stage 5 progress. Naming from printed lists

- In a single-model PDF draft, use a unique list title verified against its
  printed seed and the largest closed outline. Use the full title for a missing
  code or an actual collision between two verified text identities after
  mirroring. Preserve distinct hands and pair references. Keep explicit names,
  native DXF identities and separately printed size regions outside this rule.
- The Islamorada wizard replay removed two missing codes and three duplicate
  identity findings. All 90 size rows still had cuts. Vertex counts, bounds and
  guard statuses matched the previous run. Marin retained its three families
  and all 27 size decisions. Both replays used a test card and confirmed the
  cutting list in Details. Neither requested edits in Pieces.
- The casing length order matches the printed key on page 3 and the ends on
  page 35. XS uses the long and two short dash pattern at 902 mm. S uses the
  triangular marks at 851 mm. Preserve the print and flag the grading concern.
- The spiral ruffle still lacks a proven grain direction. A centre neckline
  label alone gives no grain direction. The replay stopped in Details before
  DXF generation. The full run took about eleven minutes with repeated
  semantics passes. Naming findings are not a count of operator actions.

### Stage 5 progress. Fold checks and mirrored sheet evidence

- Reuse the closed outline's segment index when testing samples of a facing
  fold. Keep the existing distance limits and continue checking for cut-off
  facings after finding an interior fold. All 36 synthetic comparisons matched
  the full scan. In a local Islamorada replay, the first Details pass took
  about 21 seconds, down from 115. The wizard still runs several passes.
- In automatic draft mode, a naming outage stays visible. When the local
  reader has built pieces and no code question is pending, let the resolver
  handle unrelated questions. With external calls disabled and a test card,
  the wizard reached Check after one cutting-list confirmation in Details.
  No panel opened for Pieces or Check. The ruffle grain is a vertical fallback
  with confidence 0.2, recorded as a grain-axis assumption in the manifest.
- G19 now applies the per-size reflection from semantics to sheet marks before
  filtering against the reflected walls. Writer-created mirrors still receive
  their transform once at layout. A test retains a real contact and rejects a
  mark at the unrelated sheet location.
- All five G19 findings on derived hands cleared in the replay. The two
  in-memory draft DXFs were read back locally. All 117 blocks had closed cut
  lines across nine sizes. Every parsed block entity matched between the two
  runs, including notches and grainlines. The gate report changed. No file
  was downloaded through the UI or applied to a card.
- G22 still flags four blocks. G24 flags the area jump from 2XL to 3XL on the
  ruffle. Only XL and 2XL preserve the full inner spiral in this draft.
  Retain both checks. A closed contour alone does not establish a correct cut.
- A trace immediately before draft selection localized two failure modes.
  For six held sizes the proposed assembly already shortens the fill boundary
  by 251–921 mm. On 3XL the incoming ready outline is already only 908 mm
  long. The writer preserves these short paths. Check the shared concave
  boundary before assembly selection and before declaring a size ready.
  Longer fills alone do not prove the route, especially on M.

### Stage 5 progress. Retain a shared recess in a draft

- Compare a held size's own fill with its displayed assembly. Retain the fill
  when a continuous inward arc lost from the assembly follows the size's own
  chains and the same two ready printed outlines. Require a detour longer
  than a semicircle on its chord and deeper than the notch limit. Sample the
  entire replacement against the assembly, own chains and both witnesses.
  A single crossed join may be clipped at its intersection within the existing
  snap tolerance. Never accept a remaining self-intersection. Keep the guard
  findings and record the two supporting ranks as a retained-fill draft.
- The Islamorada replay reached Check with zero outline questions and one
  cutting-list confirmation on the test card. Local readback found 117 closed
  cuts and all nine sizes. The spiral was present on five sizes instead of two.
  Only XS, S and L changed cut geometry. Each gained a layer 4 mark whose
  intended use has not been independently verified.
- Keep the normal release blocked. G22 flags local bends on XS and L at 0.9
  and 0.8 mm. G24 now also sees the M area jump. M and 3XL lack a complete
  inner turn in the incoming fill. On 4XL and 5XL other changed stretches
  lack support. Do not copy the full geometry of a neighbouring size.
- Marin retained all 27 size decisions, bounds and vertex counts. The existing
  offset topology issue on the back still stopped Details. Both replays used
  previously inspected files with local test cards.

### Stage 5 checkpoint. Restore a missing shared boundary

A held draft may already contain a straight shortcut in its fill. Look for an
identical directed sequence of vertices on two ready printed sizes. Retain the
target endpoints, replace only the straight shortcut and reject competing
paths, self-intersections and unsupported recesses. Check the proposal against
both the original fill and the displayed assembly. Record the supporting ranks
and the restored-recess decision in the automatic draft.

The local Islamorada wizard replay on a test card reached Check with zero
outline prompts and one cutting-list confirmation in Details. Readback of the
worker draft found 117 closed cuts across nine sizes. Relative to the
retained-fill run, only the M ruffle changed cut shape. Its perimeter grew
from 912.1 to 1551.6 mm and its area went from 616.5 to 517.3 square cm.
G24 cleared for M. Six of nine sizes now retain the spiral. One layer 4 mark
appeared on M. The draft was neither downloaded through the UI nor applied.

#### Unresolved at integration

Use this [tester walkthrough](autopilot-qa.md) to reproduce the findings.
The baseline is `d5d427177` on `fix-pattern-pdf-open-lines`. Earlier counts
in this document describe intermediate runs. The following table records the
last observed outcomes, not acceptance targets.

| Case | Last observation | What would resolve it |
| --- | --- | --- |
| Islamorada, RUF, 3XL–5XL | The inner spiral disappears in all three written cuts. Only 3XL triggers G24. | Verify each inner and outer path against the PDF, including both joins. Check all nine sizes after readback. |
| Islamorada, RUF, XS and L | G22 reports a 6.8 mm bend up to 0.9 mm off on XS and a 2.3 mm bend up to 0.8 mm off on L. | Establish which stroke the cut follows through each bend and verify the corrected readback. |
| Islamorada, RUF, XS, S, M and L | Each restored outline gained a layer 4 mark. The automatic grain assumption is vertical with confidence 0.2. | Verify mark locations and counts independently. Confirm grain from source instructions or record it as unresolved. |
| Islamorada, other pieces | G22 flags BP_L and BLT_5XL. The belt deviation reaches 23.9 mm. | Verify the original stroke and the turn in the written file. Do not waive identity checks. |
| Marin, back | All 27 size decisions were preserved. Details stopped at `offset-topology`. | Reproduce the offset with the correct allowance and verify the resulting cut and seam. |
| Penelope, previous replay | G16 and G19 blocked normal release. A local draft covered 17 card sizes. PDF size 32 was outside that test card. | Check internal strokes and page marks against the PDF. Repeat with the requested size range. |

The Islamorada test used a local test card. It reached Check with one
cutting-list confirmation and no outline prompts. The internal draft contained
117 closed cuts. Normal release remained blocked. Neither a user download nor
an application to a live card was verified.

##### Engineering follow-up

- 3XL arrives ready with a shortcut. Complete the missing graded side from
  its own evidence before treating the size as a reference. G24 still blocks it.
- 4XL and 5XL lack support for other stretches of the fill. The common turn
  alone does not justify replacing the remaining contour.
- G22 still blocks BLT_5XL, BP_L, RUF_3XL, RUF_5XL, RUF_L and RUF_XS.
  Verify local stroke ownership and remove the causes before normal release.
- Check the new layer 4 marks on XS, S, M and L against the source. The ruffle
  grain direction remains a low-confidence assumption. Preserve the G3, G4,
  G5 and G8 warnings and keep the draft separate from approved geometry.
- This is a replay on previously inspected data. Independent coverage of the
  restored-recess rule and a complete export on a real card remain unverified.
