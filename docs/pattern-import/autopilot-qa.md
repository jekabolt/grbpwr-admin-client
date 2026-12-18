# Test a PDF pattern import with Autopilot

Run this check on a saved **test tech card** with a size range. Use the original PDF, its size legend and cutting instructions. Record the build, browser, card sizes and materials. Stop before applying changes to a card unless the test explicitly covers saving.

Report three results separately. Did Pieces need help? Did the written shapes match the PDF? Could you download or apply the output? A run can pass the first check and fail the other two.

## Run the wizard

1. **File.** In the card's pattern area, find **+ drop pattern files** with **DXF or PDF**. If it only says **DXF**, check the saved card, size range and import availability. Drop one PDF. A file dropped on the card can start reading automatically. Otherwise choose **Read 1 file**. Verify **Autopilot on**. For a fresh run, turn off reuse of previous answers if offered. Record whether answers were reused.
2. **Scale & Sheet.** Let the wizard advance. If it pauses, compare the scale square, page order, overlaps and missing tiles with the PDF. Record the first mismatch. A page border or alignment cross must never become part of a cut.
3. **Sizes.** Compare the printed legend with the card range. Record both lists and any mapping you change. A size outside the card range is different from a requested size disappearing during export.
4. **Pieces.** Let processing finish. Expect automatic advance to Details with **zero outline decisions**. Report any required outline confirmation, correction panel, manual bridge or forced return to Pieces. If processing fails, capture the last message and elapsed time. Count a loading screen separately from a question.
5. **Details.** This can still appear under the Pieces heading. Record the question and piece before answering. Use the guide below. Wait for recalculation after each answer. If the same question returns, record the size and exact button you used. If the source gives no answer, report the stop without guessing.
6. **Fabrics.** If shown, compare assignments with the cutting list. Check main fabric, lining and contrast separately. Record the chosen DXF format and base size if applicable. Confirm that every expected material has an output file.
7. **Check / Download.** Look for **Cut layout**. Start with **All sizes**, then isolate individual sizes in the selector. Check is read-only. Report any request to redraw lines, change sizes, edit notches or go back to Pieces. Record the final status for each filename. If the wizard proceeds directly to review, record that too.
8. **Review.** Compare the piece list, size range and files before downloading. On a download-only card, **Review, then download .dxf** opens a summary. The next download button saves the files. If a local file is available, reopen it in a DXF viewer or CLO 3D and compare the same pieces, scale, grainlines and notches. If download is blocked, report the last visible screen. Do not mark the file as verified.

## Inspect a cut on Check

Click a cut or choose **Inspect** in the layout header. Select the piece and size in the side panel. Use the wheel to zoom, drag to pan and **Fit piece** to reset the view. **Back to layout** returns to the previous size filter. These controls do not change the DXF or answer wizard questions.

- **Overlay** shows the green DXF cut over the source. **Original** hides the result and **Result** hides the source. The full sheet is a vector preview. Zoom and pan until the area of interest lies in the centre of the view and the PDF page number appears. Only the centre tile is rendered from the PDF. If alignment or the tile is unavailable, compare against the original separately. Allow for unfolding and added seam allowance.
- **Grading** compares the selected cut with the previous available size in dashed grey and the next in blue. Check the labels for skipped sizes.
- **Notches** marks written layer 4 entities in blue. Click a notch to zoom in and compare it with the original. Check the PDF separately for missing marks, which cannot appear in the DXF list.
- **Auto repairs** displays recorded repair paths and audited endpoints. An endpoint pair does not establish the route between them. Some repairs have no saved location.
- **Flagged cuts** lists cuts named by failed checks. Open a finding for its report. Click a location to focus on the red marker when coordinates are available. An area warning can concern the whole shape. Use **Compare adjacent sizes** for that case. No findings does not prove a correct cut.

## Answer Details from the source

| Question or message | What to check |
| --- | --- |
| Is the seam allowance included? | **Yes, included** keeps the printed cutting edge. **No, add allowance** treats it as a stitching line and adds the stated width in millimetres. Look for an explicit instruction. The outline alone cannot establish this. |
| Which pieces are cut on fold? | Match each checked piece to “cut on fold” in the cutting list. Confirm the list only after checking the preselected entries. |
| Check the fold edge / fold edge not found | Locate the fold annotation or arrows on the actual piece. Select the indicated edge. A long straight side alone is insufficient. Report a repeated failure with the affected size and a screenshot of the selected edge. |
| Grain direction? | Find the grainline arrow or an explicit grain instruction. A vertical screen orientation does not prove grain direction. |
| How many copies or pairs? | Read the quantity for **one garment** and the unit in the question. “Cut 2 mirrored” means two opposite copies, or one pair. “Cut 1 on fold” means one piece cut on folded fabric. |
| Duplicate code / code used twice | Compare the PDF labels and left/right hands. Check for two different pieces sharing a code or a single piece detected twice. Record both identities. |
| Offset broke the shape / offset crosses itself | Generating the parallel cut or seam failed. Record the allowance, piece and size. Do not change the width just to advance. |
| Outline not closed / two pieces in one region | The importer has a gap or combined separate pieces. Capture the source location. A request to fix this in the unavailable Pieces editor is a workflow defect. |

## Read the result

- **Warnings** can remain while the wizard advances. Expand the header warnings and capture the full text. A warning count does not tell you how many questions require answers.
- **File blocked** means normal release failed. A visible layout can still come from an internal draft. Click the status in the Cut layout header to open Inspect. Choose an affected cut to see its geometry. Expand any disclosure arrow to see the detailed reasons. Capture the filename, affected blocks and measurements.
- **Draft only · Apply blocked** permits **Download draft DXF** for inspection. Keep it separate from approved files. A successful download does not clear a finding.
- **! left out** on the review screen lists exclusions. **No source** means an unmapped card size. Other reasons include a piece marked absent, a blocked piece, an explicit omission or a piece in no fabric file. Compare each exclusion with the original and the requested card range. Report every unexpected loss.
- **No pieces written in this size** means the selected size has no visible cut. **Outline unavailable** means the viewer could not read a usable closed cut. **No file written** means there is no draft file to display. Capture the selected size and any listed blocks.

### Decode a finding

In `SK_B_L`, first check the size list. If `L` is the size, select it and locate `SK_B`. Keep the full identifier in the report. An underscore can also separate a hand or part code. A message naming **File** can apply across the whole export.

For example, `grade-draw 2.9 mm: an end does not land on a drawn wall (0 / 1.51 mm)` describes a reconstructed segment 2.9 mm long. Its first end meets the outline and its second end misses by 1.51 mm. Capture the second join and both neighbouring sizes. Preserve any coordinates exactly as shown. They may refer to the written layout rather than the PDF page.

For `BLT_5XL`, the reported bend is 52.5 mm long, up to 23.9 mm away from the expected stroke, and turns 90°. The first number tells you how much of the route to inspect. The second tells you how far it strays. Capture the full turn and the original size legend. If the line crosses another stroke and continues straight, report that separately from a switch onto that stroke.

The interface can show only the wording. The IDs below help match a technical report when available.

| Wording or ID | Where to look |
| --- | --- |
| Reconstructed line ends away from the printed outline · G15 | Inspect both ends of the bridge for a gap or a jump to another size. |
| Short lines / lettering / watermark · G16 | Compare internal strokes with labels, logos and real construction marks. A count of short strokes alone does not prove an error. |
| Grainline picked up from text · G18 | Check whether the arrow ends on lettering instead of the printed grainline. |
| Registration mark · G19 | Look for a hook or run along a page cross or border. Record whether the cut merely crosses it or actually turns onto it. Check the mirrored hand as well. |
| Bend off its own line · G22 | Trace the same dash pattern before and after the bend. Record the length and maximum offset. A sideways shift on the same stroke differs from following another size and returning. |
| Unexpected area growth · G24 | Compare the affected size with both neighbours. Look for a filled-in opening, a shortcut across a curve or two pieces joined together. |
| Incomplete pattern · G29 | Compare distinct PDF pieces across all fabric files. Count a mirrored pair from one source once. Size copies and repeated fabric assignments do not restore a missing source piece. |

## Visual regression check

Use [the current issue list](autopilot-integration-plan.md#unresolved-at-integration) for the recorded build. Reproduce the same card range before comparing counts.

**Albuca** is a useful first run. A previous download-only test with nine mapped sizes produced 36 blocks. Compare the card and material setup before using that count. **Penelope** exercises draft-only download and exclusions. **Marin** exercises an offset failure in Details. These are previous observations, not reasons to pass a new failure.

**Islamorada, RUF, XS through 5XL.** This reference shows the nine cuts read from the internal DXF separately so the difference is visible. The wizard normally overlays them. Compare 2XL with 3XL first. The three bottom-row outlines close across the spiral. Record this as lost geometry even if no prompt appears. Inspect XS and L closely because their inner turns are present but local deviations remain.

![Nine ruffle cuts. XS through 2XL retain an inner spiral. 3XL through 5XL lose it.](images/islamorada-ruffle-readback.png)

For every file, inspect the smallest and largest size, a middle size, and both neighbours of each suspicious change. Look for missing or duplicated pieces, reversed hands, identical cuts where the PDF grades them, spikes, short diagonal cuts across corners and jumps between strokes. Use the downloaded file to check marks and grain. The Cut layout preview shows cut outlines only.

## Report one issue per reproducible failure

Copy this template. Include the first failing step even if a later retry succeeds.

```text
Build / browser / test card:
PDF filename, view and page:
Card sizes / PDF sizes / material / DXF format:
Autopilot on or off / previous answers reused:
First failing step / time spent / exact action:
Pieces outline prompts / Details answers / Check edit prompts:
Output filename / piece code / size / adjacent sizes:
Exact message and measurements:
Expected from the PDF / observed in the wizard or DXF:
Left out items / draft download / normal download / Apply status:
Reproduced on a fresh run:
Attachments: source crop, full wizard screenshot, isolated size, permitted test DXF
```
