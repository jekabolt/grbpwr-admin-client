# Pattern import · plan to bring every non-junk file to export

Written 4 December 2026 from an independent audit of `codex/guard` (50 commits after `61fbdb667`)
and the owner's decisions of the same day. It supersedes the "Verify the whole set" section of
`.runs/unseen-dec3/plan-operator-tools.md` and narrows `open-lines-plan.md`: the automatic
outline work stops here, the rest goes to the operator.

## Goal

Every file that is not junk reaches DXF export with no piece and no size lost.

**Junk** (owner, 4 Dec): a scan or photo of paper with no usable drawing. A drawing made on a
computer is a pattern even when it is stored as page pictures.

- `skirts/Skirt-Pocket.pdf` — scan of a hand-drawn sketch — junk.
- `accessories/Updated-Book-Clutch-Pattern.pdf` — clean computer drawing saved as page images
  (about 519 dpi, no vector path at all) — **not** junk.

## Decisions this plan rests on

1. **The automatic tools are enough.** No new automatic outline, corner or recovery rule in
   `pieces/ink-contour/`, `pieces/guard/`, `sizes/`. Fixes and deletions only.
2. **What the program does not close, the operator closes.** Every stop of the wizard offers an
   action. The operator states a fact (which pen is which size, where the line runs, "this size is
   not in the file"); the program builds the geometry.
3. **No sample runs as proof.** A run answers "is the rule right on unseen files", and the answer
   differs per file. With rules frozen the question becomes "is there always an exit, and is
   nothing lost" — a property of the program, checked by tests (see Verification).
4. **Anything not confirmed by ink is drawn and marked, and stays a cut** (owner, 11 and 12 Nov,
   confirmed 4 Dec). The mechanism is the one in `write/drawn.ts`: the outline stays one closed
   polyline on layer 1 — the card, CLO and our reader count pieces by it — and the mark is a copy
   of the stretch on `GRADE_DRAWN` plus a word in the piece annotation. A whole outline on a layer
   of its own is not used: other CADs take the cut from layer 1 only, the size would vanish there.

## What the audit found

- The core is general and transfers: the outline built from legend-named marks
  (`ink-contour/build.ts`, `graph.ts`), the whole-perimeter proof (`own-perimeter.ts`), the guard,
  the neighbour derivation with its hold-out check (`gfit/adjacent.ts`). On 28 unseen files:
  ready outlines on new Mood files 611 against 256; 1 error in 64 "ready" frames.
- Around the core sit about a dozen local recoveries, each keyed to one paint signature. On the
  unseen files they changed nothing; on the work files most change one pair on one file.
- 25 % of sizes (435 of 1 736) on the unseen files could be closed by no action.
- Sizes leave the DXF silently in three places (stage 1).
- The operator's free tools were removed (`6614ca4a6`) or hidden behind `?debug`.
- In the 27 Nov control run 0 of 36 files reached export: 30 stopped on the pieces step, and all 6
  that passed it stopped later (fold, grain, `offset-hull`, gate checks).

## Stages

Each stage ends in something seen in the admin. Order matters: nothing is deleted before the
operator has an action that covers it.

### 0. Freeze and the junk rule

- Freeze per decision 1.
- `docs/pattern-pdf-etalon.md` states the owner's definition (done 4 Dec). The code still
  implements the old one — `pdfHasNoCurves` in `worker/session.ts`, `etalon/junk.ts`,
  `scripts/pattern-import/junk-check.ts` refuse every picture-only PDF — until stage 7.
- Operator action **"this is not a pattern"** on the files step: the file is closed as junk with
  that reason. The program does not decide junk by a threshold.
- A file whose pattern pages are partly vector, partly pictures is processed, never refused: the
  vector pages go on, every picture sheet is shown, and export is blocked until each has an
  answer — "no pieces on this sheet" or "trace it" (the second after stage 7).
- Done when: a file can be closed as junk by hand, and a mixed file lists its picture sheets.

### 1. Nothing is lost

- `semantics/build.ts:819` — sizes with `operatorCorner`, `operatorSection`, `adjacentGrade` stay in
  the cut on layer 1, marked per decision 4 (`OPERATOR ACCEPTED`, `DERIVED FROM 22-24` in the
  annotation, the copy on `GRADE_DRAWN`). Today they are written only as reference polylines on
  `OPERATOR_CONFIRMED` / `GRADE_DERIVED`, outside the garment blocks. The work in
  `wt-accept-outline` keeps only accepted outlines; extend it to the other two.
- `pieces/printed-size-scope.ts` — sizes outside a printed "sizes X–Y" range are not dropped
  silently; they are listed in "not in this file".
- New gate check: for every piece, written sizes = card sizes, or the missing ones are listed.
  Absence is recorded per **piece × size**, not only per file (a pocket drawn for sizes 10–14
  only). The list has two sources, each with its reason: the printed range (`printedSizeRange`,
  automatic) and the operator's action of stage 2. It goes to the manifest and the summary.
- Done when: a confirmed corner stays a cut size in the admin, and the downloaded DXF read back
  holds every size of the piece.

### 2. Exits on the pieces step

- **Accept current outline** for an outline the guard held, one pair at a time, with the warning
  places shown (`.runs/unseen-dec3/claude-accept-current-outline.md`). No batch acceptance: among
  held outlines on unseen files the owner confirmed 3 errors in 11.
- Tool strip (`+ piece`, `use line`, `ignore line`) without `?debug` (`ui-bits.tsx` `debugUi`,
  `steps/pieces.tsx`).
- Two actions on the row of an open size, worded so they cannot be confused:
  **"this size is not in this piece"** (new, one pair, undo returns the row to the queue) and
  **"this size is not in the file"**, leading to the existing "leave out" on the sizes step (Kids
  Doctor: sizes 9, 11, 13 read from "7 to 14"). Both are explicit clicks, never offered by a rule;
  where the action sits in the UI is the owner's decision.
- Done when: a size with no outline offers at least one closing action besides "not a piece".

### 3. Size pen

- **Pen by click**: the operator clicks the line of a size; its stroke style becomes that size's
  pen (`guard/legend-pen.ts`), the file's pieces are rebuilt. Covers an unread legend and
  "sizes drawn alike".
- Legend label fix in `sizes/printed-dash.ts`: a prefix before `SIZE` ("GIRLS SIZE 4") is read.
  Limit the change in `wt-legend` to this.
- Done when: on the Tansy file the 75 unjudged pairs get a verdict after one action per size.

Found on the second file (Harrington MDF502, 5–6 Dec; details in
`docs/pattern-import/oahu-run-journal.md` on `claude/operator-keep-sizes`):

- The pen was not the problem on Oahu or Harrington: both legends are read. What is missing is the
  fate of **one line**, a different action from "pen by click":
  - a line printed once for several sizes (Oahu: the fold and the belt end; Harrington: centre
    front, 203.5 mm of the FRONT 36 outline) gives false G4/G22 items in every confirmation of
    those pieces. Two files of the three the owner asked for before any automatic rule.
  - a line drawn with a size's pen that landed in an ignored row (Harrington: a 251 mm armhole in
    the pen of 36).
- The existing answer (`ChainAssign`, sizes step: "to row N" / "ignore") destroyed the size it
  touched: the row's printed-ink layer was dropped, 7 outlines of size 36 changed, 3 were lost.
  Fixed as a defect of an operator action (`keptPrintedInk`, 3a4f84073): after the fix 69 of 70
  outlines are byte-identical, the 70th differs by one collinear vertex.
- "This line: all sizes" as evidence for G4/G22 only (no class change, no rebuild), with the
  measured stretch kept on the check step and in the manifest — decided on 6 Dec (the owner left
  the choice to the plan's goals): built as an operator answer only. The automatic `inkShared`
  rule stays parked until a third file.
- Not established: whether one line answer switches off the `!set.assigned?.length` recoveries of
  other pieces (no outline changed on Harrington).

### 4. A side with no ink

- **Bridge** by two clicks — the infrastructure is intact (`pieces/bridges.ts`, the `bridge` edit,
  `pieces/operator.ts`); the stretch is marked as drawn in.
- **Route through points** — a path between two clicks along the strokes of that size's pen.
- **Neighbour outline pressed to ink** (`pieces/landed-borrow.ts`), offered for confirmation. This
  also covers the first and last size of a run, where the automatic derivation cannot work.
- **Derive a size between its neighbours**, by an explicit click, for a size the card has and the
  file does not draw, when it lies inside the run (the file draws 8 and 10, the card has 9). The
  mechanism is `deriveAdjacent` with its hold-out check; the size is marked as derived. Nothing is
  derived past the first or the last drawn size: there is nothing to check it against, it stays in
  "not in this file".
- **Last exit: the operator draws the stretch.** Points from one free end of the line to the
  other; the stretch is marked as drawn in. The guard then shows its remarks and does not block —
  a person has decided. Taking a size off the export is a second, explicit action for a size that
  is truly not in the file; it is listed in "not in this file". It is not the way out of a gap:
  a dropped size is a lost shape.
- Done when: a long gap with no intact neighbour stretch no longer leaves the row with no action.

**Reopened on 7 December.** The stage was accepted on 6 December with "draw a stretch" proven by
tests only. On the owner's pass of a Burda coat the row of an open outline had text and no
action, and the free ends of the gap were not marked: the done-when above is not met. The owner:
"no fitting; every tool must work". From now on a tool counts as working only when it is shown
by mouse on a place where the case arose by itself, with the click count and a before/after
picture, and the result changed what the tool is for; no constant, threshold or snap distance is
changed to make a tool pass on a file, and no branch on a file's features. One file is not
proof: each "works" lists the files it was shown on. The executor keeps a tool table (tool ·
where shown · clicks · what changed · or "not shown" / "does not work: why"); the stage closes
by that table, not by a report.

Measured on 7 December (saved pass of the coat, `palto/p1/pieces.json`; a number, not a
diagnosis): piece "22" size 72 has 125 mm of print attributed to it (99 fragments), size 76 has
492 mm of dashes; the outline is about two metres. These sizes lack not a stretch but almost the
whole line, and the trace holds one `leakAt` point, no pair of free ends. So the coat is a case
for stage 3 (pen by click) and for "neighbour outline pressed to ink" at the end of a run (72 is
the smallest size; "no smaller and larger outline" cannot be met for it). The gap panel is not
built on the coat and free ends are not computed (that would be new recognition). Two items of
this stage — neighbour pressed to ink, derive between neighbours — exist only as automatic steps
in the library; the operator has no button for either. Order from here: display returns → the
tool table again → stage 3 on the coat and Tansy, mockup first.

Tool table before the returns (executor's mouse passes only): shown with a changed result on
one file — "use the suggested line" (Oahu; Leah 18 to be confirmed), "keep" on Pieces (Oahu).
"Route through points" saves on Oahu without changing the distance. Not shown at all: adjust
corner and drag, draw a stretch, fill from a spot, follow / ignore this line, line shared by
sizes, join / split, size not in this piece, not a piece, not in this file.

After the display returns (commit 0670230d2) the table is unchanged in substance: the two
accepting actions work on Oahu; "route through points" changed no number on Oahu or MDF207
(there the corner stays missed by 0.30 mm and the route is refused); every drawing or
re-assigning tool is still "not shown"; the 13 open sizes of the coat have no closing action.
Mockup for a size with no line: `~/Desktop/pieces-no-line-mockup.html` — "show me the line of
size N" (stage 3 pen) first, "take the shape from size M" (prediction checked against print,
confirmed by the operator, marked as derived) second, "not in this piece" last. Measured for it:
the program's prediction for piece 22 size 72 lies within 0.5 mm of some printed line for 97 %
of 2.69 m; 76 mm do not. The owner accepted the mockup on 7 December; stage 3 and the
"shape from size M" button are being built by it. Both are operator actions only, with no
automatic use, no threshold changed and no branch on a file; acceptance is the tool table on
the coat, Tansy and a third file, with Oahu and Harrington geometry byte-identical.

Fork settled on 7 December — what "drawn the same way" means. `guard/legend-pen.ts` keys a pen
by the PDF dash array; the coat draws all five sizes in one PDF style and tells them apart only
by a rhythm of short subpaths, so that pen cannot separate them. For such files the click takes
the clicked line's "look" (`chains/classify.ts` `clusterLooks`, existing constant 0.88,
unchanged) and gives those lines to the size through the existing line-assignment mechanism.
Conditions: the preview shows the very lines on the sheet, how many now belong to another size,
how many closed outlines of other sizes would reopen and how many later answers would be reset;
nothing is excluded by rule and nothing is lost silently. "Shape from size M" is the library's
own prediction (`gradeHint.pred`) as it is — no pressing to print exists in the code and none is
added; the preview measures, with the existing snap tolerance, the length with no print under
it and the length that runs on another size's closed outline.

Found on Oahu FRONT 30-32 (picture `oahu/c7/B-top-6mm.png`): at the crossing of the fold with
another size's hem line the cut steps 0.92 mm along the foreign line and returns. The outline
check says "ready" (the tip lies on print, though another size's; turns 63°, 52°, 116° are below
the fold-back threshold) and the place does not become a check place. A wrong outline of this
kind reaches the file with no click. No rule added from one file: the executor lists such
steps over the saved passes of the files at hand first.

### 5. Exits after the pieces step

- **Four checks are unconditional** — a failure means the file is physically unusable, not
  doubtful: `G1` (the DXF does not read back); `G2` (scale); the conservation check of stage 1;
  every cut outline is one simple closed line with no self-crossing. Each of the four still has a
  door (to the scale step, to the outline edit), or it is a new dead end.
- Every other block of the details step and every other blocking gate check: an action that
  clears it, or "accept as is" with a mark in the DXF and the summary. Without an exit today:
  `offset-hull`, `offset-self-intersection`, `offset-topology`, `G16-glyphs`; `G3`, `G4`, `G15`
  offer only "use line".
- Stops before the pieces step ("no pattern tiles", "1 page missing", "how many sizes") already
  have answers; the stop message must lead to them.
- Done when: the dead-end test (Verification 1) passes for every stop reason of every step.

Found on the first file taken to Download (Oahu Swim Suit, 4 Dec):

- `offset-hull` on a ready size with a correct outline — zero-width needles in the seam line built
  by `semantics/offset.ts` (seam = cut − 9.5 mm, layer 14). A defect of the construction, fixed as
  such: exact out-and-back vertices are removed from the offset result; the threshold and the
  check do not change. `OffsetReport` gets the place of the largest deviation.
- A block of the details step tied to a piece and size becomes a row of the pieces queue with its
  place, even when the size is ready, with the actions of a held outline. Where the offset line is
  not the cut line: "write without this line for the size", marked. Where it is the cut line there
  is no "accept as is" — only mending the outline at that place.
- "skip — decide for me" on "cutting list folds right?" turns the autopilot on and leaves the
  question: a false exit, to remove or make real.

### 5a. Redesign of the whole import path (added by the owner on 6 December)

The owner walked Oahu through the wizard himself and could not tell what a screen asked of him
or what would be written. Order: right after stage 4, before "pen by click". Checks and
thresholds do not change here — only what the operator sees and clicks.

- **Rule of the redesign**: an error the program cannot close is closed by the operator, so every
  such state shows (1) what is wrong, in the cutter's words and with a picture of the place,
  (2) the tool that mends it, visible without scrolling, (3) what will be written if he does
  nothing. A screen element that does none of the three is removed.
- **Inventory first**, one table per step (file, scale & sheet, sizes, pieces, details, fabrics,
  check, download): every question, plate, chip, button and hint; when it appears; what it does;
  keep / reword / merge / remove. Leftovers of earlier versions of the tool go here.
- **Mockups before code**, shown to the owner step by step: the check step first (draft:
  `check-step-mockup.html`), then pieces, then the rest. Built from `DESIGN.md` tokens and the
  existing `ui` primitives; no new primitive without the owner's OK.
- Known from the owner's walk (6 Dec), all to be covered:
  - "is this a piece?" asked for a named piece with ready sizes; "YES, KEEP" silently starts
    moving the piece's point, one more click breaks several sizes, no undo;
  - "skip — decide for me" turns the autopilot on without saying so;
  - accept buttons of the outline view below the canvas, unreachable by the wheel (pinned on 6 Dec);
  - the check step: 43 places as rows of check codes and coordinates on a file thought correct;
    the operator cannot tell a real deviation from print noise and confirms blind;
  - after every edit the view jumps to the open question and the tool resets;
  - texts that point at the step one is already on, or at buttons that are not there.
- **Less noise on the check step** (owner, 6 Dec: «хочу уменьшить кол-во шума. если нужно ждать
  до прогона 3 файла — ждем»). Two kinds, kept apart:
  - by display, now, nothing passes that did not pass before: one item per spot (a spot named by
    two checks, or twice by the two halves of an unfolded piece, is shown once); "no print under
    the cut" in its own group, last; a picture of each spot with the raw print of the size under
    the cut, so the eye tells noise from a departure;
  - by changing what the check measures against (raw printed ink of the size instead of the
    class chains) — **waits for the third file**. Evidence so far: Harrington (31 G4 blocks, one
    confirmed real) and Oahu (15 pictures of the 28 worst places, the cut on its own print in
    every one but an ambiguous one). The third file is the next one taken to Download by the
    plan (Tansy, "pen by click"); the same pictures are made there before any change.
- Done when: the owner takes Oahu and Harrington from the file to Download by mouse, with the
  autopilot off, without asking what a screen wants; the dead-end test still passes; the DXF of
  both files is byte-identical to the pass before the redesign.

**Accepted by the owner on 6 December** (after the one-page map of the path,
`~/Desktop/import-path-map.html`, built from a code inventory of all nine steps):

- A — the mend opens where the problem is seen: a spot on the check step and a red mark on the
  pieces step open the outline editor on that place and return to where the operator came from.
- B — a question is shown once, in the step's block; the primary button names what is left and
  leads to the first open question; `skip — decide for me` answers the current question only,
  the autopilot is switched by its own switch.
- C — every tool of the pieces step is visible without `more tools`; `is this a piece?` becomes
  "the piece is too small: not a piece / fill from another spot" (`yes, keep` records nothing).
- D — per "no tool" row of the map: fix the `something else` dead end on sizes, add "apply again"
  after a failed upload, give a derived size an entry to the outline editor, remove reading flags,
  in-tolerance blue seams and columns that carry no action; a missing test square and an
  unsupported format stay as statements.
- E — one visible list on the check step of what goes into the file without a confirmation; it
  does not become a required confirmation (that would change what blocks the download).
- The number and order of steps do not change.

Order: check with the editor window → pieces → shell → the other steps. A mockup goes to the
owner before the code of each. Check-step mockup, second version, from the real places of the
Oahu pass: `~/Desktop/check-step-mockup.html`.

Both mockups were accepted by the owner on 6 December: the check step (`check-step-mockup.html`;
"a mockup with these mistakes suits me" — after the legend, the question to the operator and a
caption without the check's own claim were added to the edit window) and the pieces step
(`~/Desktop/pieces-step-mockup.html`, the real state of Oahu before the operator's answers: one
size with no outline, two outlines to look at). Decided on the owner's delegation ("if it has to be done — do it"): the existing confirmation
record gets one flag per place — whether the operator opened it before confirming; no new record,
nothing changes in what blocks the download, and not at all if the DXF bytes would change.
Open for the implementation: whether a place
accepted on the pieces step is asked again on the check step (hypothesis from one search — the
gate does not mention `accept-outline`); a closed outline that cuts off a part of the piece.

Found while starting the implementation (peer, Oahu pass sh36, 6 December):

- The gate knows an operator's decision only when a size has no walls; an accepted outline and a
  confirmed corner are measured as any cut. On Oahu BP 30-32 (corner confirmed on pieces) is asked
  again on check: 2 places of 1.2 mm. Decided: nothing is silenced — a check place on a size that
  carries an operator's decision gets a caption saying so and sorts last; it still counts in the
  confirmation.
- A closed outline that cuts off a part of the piece is caught only by G8-monotone; G3/G4 measure
  the cut against the walls it was built from and do not see the part, the guard does not compare
  areas. No rule added; a finding for stages 6 and 8.
- The confirmation record lives inside the DXF (`GRBPWR-MANIFEST`), so the `seen` flag changes the
  file's bytes. Comparison rule from now on: geometry byte-identical, the manifest differs only in
  time fields and `seen`.
- The edit window must accept a check place on any closed outline (today only a guard issue of a
  held outline); same preview and guard checks, no threshold changes.

**5a, first acceptance pass (6 December, commits 173560148 engine, cc24f5386 interface).** Engine
and the DXF comparison rule are accepted on Oahu: taken to Download by mouse with autopilot off; a
place mended from Check with return to Check; without the mend the geometry is byte-identical to
the previous pass and the manifest differs only in `createdAt` and `gate.durationMs`; with the mend
the body differs only inside the mended size. `seen`: 45 true, 10 false (all ten are declared
shared lines, shown in the collapsed list). Harrington reached Download by mouse; its DXF was not
compared (no reference on the same operator path). Screens are returned with display notes: mend
tools show their inner controls before a tool is chosen; the reason is still named "corner
overshoot"; two legends under the picture; a stale block about another piece under the selected
row on Pieces; a mended place does not say that its distance did not change.

Decided in this pass:

- A mend from Check re-asks the Meaning answers of the piece (question key carries the geometry of
  the whole piece). The key is **not** narrowed — an old answer would stay in force on a changed
  outline, which is a loosening and waits for the third file. Instead the window warns before save
  how many answers will be asked again, and a re-asked question shows the previous answer first
  without choosing it.
- On Pieces "accept current outline" duplicated "the cut is right — keep it" (same edit) and is
  removed; "confirm outline" stays under a name that says it takes the suggested line.
- "Draw a stretch" was not shown on Leah: free ends of an open outline are not marked on the sheet.
  Marking them is display work for stage 6, only from the existing trace; the note stays open.

**5a, second pass (6 December, commit 4ba9a3ddd).** The place window, Check and Pieces are
accepted on Oahu screenshots: one tool at a time in the window, one legend, reasons in plain
words taken from the outline that "keep it" accepts, the stale block gone, a mended place says
"mended by you · still N mm from the print", the re-asked question shows the previous answer.
The mended place on BP 00-0 keeps 2.4 mm because the place lies in a 4.1 mm gap of the print.
Waiting for the owner's look in the admin; the shell is the next step, mockup first.

**5a, the owner's own pass (6 December, on the stand, Oahu and a Burda coat).** The acceptance by
screenshots missed what the owner hit; 5a is reopened.

- Pieces opens with no row expanded and an old question block under the list — two entries to
  the same task.
- The place window on Pieces asks about "the black line" where the picture has a red dashed
  outline and a blue suggestion; two equally black buttons; the owner chose the suggested line on
  FRONT 26-28 where the earlier passes pressed "keep".
- On Check the mend tools are offered where nothing can be mended: the place lies in a gap of the
  print, a dragged section must lie on the size's print, so the tool refuses; the refusal reads as
  a hint and the save button is simply absent. The earlier "mended from Check" proof changed no
  distance. From now on that acceptance counts only on a place where the mend reduces the
  distance.
- A real spur on FRONT 30-32 (about 1.5–2 mm by eye, not measured) is rated 0.4 mm and sorted
  next to last; Pieces did not flag the size. Measurement ordered; no rule changed yet.
- The fold question and the notch questions cannot be answered from the screen: no cutting list,
  no piece names, no fold edge, no place of the notch. Mockup by me before the shell.
- An open outline (leak) has no edit panel at all: the window works on closed outlines only, the
  row card has text and no action. Oahu and Harrington have no leak rows, so no screenshot ever
  showed one. The gap panel (the stretch of the sheet enlarged, both free ends marked, "draw a
  stretch" armed) moves from stage 6 into 5a; mockup first. Acceptance of Pieces now requires a
  file with real gaps: `~/Downloads/palto.pdf` (Burda coat, 37 pages, sizes 72–88, several models
  on one sheet).
- Open with the owner: whether a cut running straight across a gap of the print counts as lying
  on the print (a loosening; he decided earlier to wait for the third file).

### 6. Operator's workload

- Undo of one action, not only the last edit.
- Decisions survive a reload (drafts live in tab memory today); check that `corner` edits keep
  their piece through import replay (`autopilot/replay-record.ts`).
- Queue ordered by how many rows one action closes; keyboard for next / accept / skip.

Found on Harrington (5–6 Dec):

- The "to confirm" list is not readable there: G4 sends 31 blocks, none confirmed real against the
  raw printed ink of the size; the one real deviation (FRONT 38 corner, 1.59 mm) was named only
  after G4 learned to list every stretch over the threshold, and then among five false places.
- A line answer resets the answers of the details step (file allowance; the fold question came
  back) without telling the operator.
- The corner tool cannot close FRONT 38: the remainder (0.42 mm) is under the guard's 0.3 mm
  threshold only in theory — the dotted pen of size 38 scatters by about 0.5 mm. The exit is
  "Accept current outline".
- Wording: "worst 50 mm" (a G22 place) and "worst: nothing within reach" in piece headers; the
  fabric proposal is labelled with the raw sheet text ("RIBBED KNIT FABRIC Cut 1").

### 7. Picture-only patterns

- Wire `adapters/raster/` (tracing, calibration — written, switched off for PDFs in
  `worker/session.ts`) for PDF pages that are pictures. Scale comes from the image placement on
  the page. No text is read: the operator names the pieces.
- The operator confirms "this is a pattern" on the traced result; the grey-pixel share is a hint,
  not a rule.
- First step: one file (`Updated-Book-Clutch-Pattern.pdf`) through the tracer by hand, before any
  estimate. `Final-Book-Clutch-Pattern.pdf` (vector cover, every tile a picture) stops today on
  "no pattern tiles" and takes the same path.

### 8. Removal — by the journal, not by a run

- Nothing is deleted now. The extra stages nearly always decline silently and cost about 12 % of
  the pieces step. The ablation (`.runs/unseen-dec3/measurement-repair/ablation-report.md`,
  stopped at 5 of 32 work files and 24 of 30 unseen) is not continued.
- The operator's journal (Verification 5) counts, per stage of `ink-contour/select.ts`, the real
  imports on which it changed at least one pair.
- After 30 real files the stages with zero are deleted in one commit.
- Not candidates whatever the count: `replayCornerChoices` (gives the operator the editing base;
  changed 14 of 24 unseen files), `interiorFoldEdges` (holds four Kalla outlines), `build`.
- `restoreRetracedCorner` is the only stage that takes readiness away from a ready outline. It
  stays; its rows carry that reason in the queue, and "accept current outline" answers them.

## Failure classes against operator tools (7 December)

The owner asked for every failure the reports recorded to be matched with an operator tool.
Until this date tools were accepted on the three files at hand, not against that list. The
catalogue (37 classes, from `open-cells-diagnosis.md`, `open-lines-plan.md`, `research-25nov.md`,
`claude-handoff-27nov.md`, `family-fit.md`, `grade-loo-report.md`, this plan and
`src/lib/pattern-import/CLAUDE.md`) gives this state:

- Shown to work by mouse (Oahu only): accepting the suggested or the current outline — part of
  "step onto a neighbour's stroke", "corner misplaced", "check noise".
- Built, not accepted: size pen by click and "shape from size M" — "no own ink", "dashes never
  joined", "legend not read", "size not bracketed".
- Button exists, never shown on a real case: shared line for all sizes, follow / ignore a line,
  line to another row, fill from another spot, join / split, not a piece, not in the file.
- Refuses where needed: drag and route (corner classes), mend in a print gap.
- No tool: prediction shifted (265 cells), own line complete but the fill leaks (25), wrong end
  pair or dart leg taken as edge, no size closes with cause unknown (175 cells), short gap
  (bridge removed), row of marks lost, piece cannot be built, tile placement refused, pages read
  as instructions, raw names. One tool covers the geometric ones: the operator draws the stretch
  by hand on an open outline. It is the next thing to build after stage 3.
- Reaches the operator with nothing pointing at it: a wrong-size line that closes, a closed
  outline that cuts off part of the piece, a step onto another line rated "ready". No tool can
  close what is not shown; these need a way to look, not a rule.
- Screens that cannot be answered: fold, grain, quantity, notch.

Acceptance of each tool is on the example file the reports name for its class, not on Oahu.

Decided by the owner on 7 December: a stretch drawn by the operator passes export. It is its own
kind in G15 — the caps for automatic bridges (32 mm an edge, 6 edges, 60 mm a block) stay and do
not apply to it — both ends must sit on a printed line or on the size's outline, its length is
recorded per size and each stretch comes to the check step as a place. The owner's condition: it
is not a plain straight line; it takes its shape from a correctly laid line of another size
between the two ends the operator sets. A point-by-point line, smoothed, is the last rung, for
when no other size has that stretch. Mockup: `~/Desktop/pieces-draw-stretch-mockup.html` (coat
piece 22, size 76: a 49 mm gap at a corner, where a straight line would leave the shape of size
80 by up to 7.1 mm). Open: how the borrowed stretch is moved to meet the two ends.

## Dead ends found by reading the code (7 December, no file run)

An inventory of every stop, every refusal of an operator edit and every silent drop on the
branch `claude/operator-keep-sizes` (read by an assistant; lines not re-checked by hand). Stops
where the operator has no action that keeps every shape and size:

1. Pieces, sizes drawn alike (`grade-ambiguous`, `sizes-not-distinguished`): pen, shape and draw
   are not offered; every answer but "try another spot" drops a size or the piece.
2. Pieces, open outline with no prediction: the card keeps only the pen (until "draw the missing
   stretch" is built).
3. Pieces, a held closed outline the accept refuses and the tools refuse: only "not a piece".
4. Meaning, allowance offset cannot be written (`offset-*`): never confirmable, the second action
   drops the size, and in one case there is no button at all.
5. Meaning, area shrinks over sizes (`non-monotone`): a link to the pieces step, where nothing
   waits.
6. Check G1, G2, G16: no fix, only "download report".
7. Sheet, "no pattern tiles" and "tile placement is refused": no accept; whether the hand grid
   resolves them is not determined.
8. Before the wizard: unsupported or too large a file, a card with no sizes — no action inside.

Sizes that leave the file with no row the operator sees: a size outside a region's printed
"sizes X–Y" (manifest only, G25 passes it); a size dropped by the shape fix (piece note only);
a size whose rank has no card size (sizes rows only). Stage 1 named three places; these are to
be checked against them.

## Observations, not rules (7 December)

- Leah, piece 2 (A – top back): a set-aside outline (seed 7 once brought back) is the outer cut
  line of size 32 of piece 2 itself. The quiz asks «part of piece 2?» because it shares a full
  edge with that piece only. Joining it opens every size it has no line in; the merge rule stays
  (the owner via b9). No rule «do not ask when the ring equals a size of the same piece» — one
  file. A join the program chose that opens closed sizes is taken back (`steps/join-guard.ts`).
- Recompute times on Leah for the profile task: an edit 25 s; bringing back set-aside outlines
  74 s; a join 53 s; taking a join back 7.5 s.

## Tolerance and order of work (owner, 7 December)

The owner set 0.5 mm as the allowed difference between the cut and the print: anything further
from the print must reach the operator as a place on the check step. It is a target for the
check step, not a change of any existing threshold. It only makes sense with the gauge against
raw print, which waits for the third file; until then the count of places under it is unknown.

Order from here:

1. Stage 3 acceptance table: pen and "shape from size M" on the coat, Tansy, Cassandra.
2. Show by mouse the tools that already exist, on the files the reports name (no new code).
3. Build "draw the missing stretch" (accepted mockup) and stop drag / route refusing a valid
   edit; offer pen, shape and stretch in the row "sizes drawn alike".
4. Exits for the dead ends of the meaning and check steps; the three unseen size drops become
   rows of "left out of the file" on the check step.
5. Check flag "the cut runs on the line of another size" (from the measure built for the shape
   preview).
6. Mockups, before code: fold and notch questions; a review screen (all sizes over the sheet).
7. Stage 7 (picture sheets), stage 6 (workload), stage 8; the tool table again, by class.

## Verification

1. **Dead-end test.** A unit test over the table "stop reason / size state → available actions":
   for every combination the list is not empty. Covers every wizard step.
2. **Conservation check in the product** (stage 1): runs on every import; card sizes = cut sizes +
   sizes listed as absent.
3. **DXF read-back**: the written file is read back and compared with the shown outlines, marked
   layers included.
4. **Unit tests on synthetic fixtures** for every operator action: nothing changes outside its
   stretch, undo restores the state, reopening restores the decision.
5. **The operator's journal** instead of samples: every real import records what the program
   offered and what the operator did. Three numbers: actions per file; sizes with no available
   action (must be 0); share of accepted offers. A non-junk file that did not reach export is
   recorded with its stop reason.
6. **One-file replay** (`scripts/pattern-import/pieces-bench.ts`) only for the file on which a
   concrete error reproduces.

A blind check by the owner stays necessary in one case: a change of a guard threshold.

## Decided by the owner on 4 December

Each is written into its stage above.

1. A gap nothing confirms: the operator draws the stretch; dropping the size is a separate
   explicit action (stage 4).
2. Unconditional checks: `G1`, `G2`, conservation of sizes, a simple closed cut outline (stage 5).
3. A file with vector and picture pattern pages is processed, with an answer required per picture
   sheet (stage 0).
4. "Marked" means a marked cut on layer 1, by the `write/drawn.ts` mechanism (decision 4, stage 1).
5. Stages are removed by the journal after 30 real files, not by finishing the ablation (stage 8).

## Documents this plan changes

- `docs/pattern-pdf-etalon.md` — the junk definition.
- `src/lib/pattern-import/CLAUDE.md` — the plan pointer, the operator's part, the samples.
- `docs/pattern-import/open-lines-plan.md` — stages 3 to 8 and the "operator does not draw" rule
  are replaced by this plan.
- `.runs/unseen-dec3/plan-operator-tools.md`, `plan-next.md`, `claude-accept-current-outline.md`
  (local, not in git) — a note at the top of each says what this plan changes in them.
