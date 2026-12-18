# Pattern upload

Read this when a pattern file is dropped on a tech-card material slot and the import stops, or a cut line has a gap after the read. What counts as an etalon PDF is `docs/pattern-pdf-etalon.md`. The sentence on the plaque for a format refusal is `refusalMessage` in `adapters/sniff/errors.ts`.

A file is added when the wizard applies its pieces to the card. A stop belongs to one class. Close **meet**. Leave **refusal** and **later** until a new sample is the task, then add that sample under its class.

## Meet

Ends that continue one stroke meet during the fill, before the pieces step. The operator does not close that gap. `facingBridges` in `pieces/bridges.ts` draws the segment when both dangling ends point at each other and sit within 12 mm. A dangling end that stops short of another wall still meets that wall within 3 mm (`wallBridges`). One size is closed on the first fill. A graded sheet keeps the close only when the area still matches the other sizes.

A cut line and its stitch line stay two contours: they do not point at each other, so the facing close does not pair them. Welding ends is not the etalon pair check. A checker that required every closed loop to be a constant-offset pair rejected `Kombinezon.pdf` and was removed. Leave it removed.

The loop test that treats a chain as closed is 0.5 mm (`itemsOf` in `pieces/walls.ts`). A gap the fill did not take is still a leak on the pieces step; the size stays open until a supported outline is found or the operator draws the stretch (see "Open outlines and saved bridges").

Seen on `FREE-MDF335-The-mood-Exp-Backpack-A4-patterns.pdf` and `MDF339-Expedition-Back-Pack-Free-Sewing-Pattern-A4-Patterns-Mood-Fabrics-Sewciety-Blog.pdf`. Both are 24 pages and 21 tiles on one sheet. After assembly, free ends sit past 0.5 mm from the end they continue: 183 within 0.5–2 mm, 143 within 2–5 mm, 163 within 5–12 mm. The pieces step draws 11 pieces, and piece 1 is one filled region with three closed outlines inside it. Apply is blocked by `front piece +1: line around tile marks` (G19, the cut follows a registration mark) and by a 386 cm² outline inside FP_S (G20).

Seen on `2-A4-MDF-349-The-Leah-Shift-Dress-00-32-.pdf` (18 sizes, pieces closed on sizes 00 and 0 but the sizes step drew them open). Four causes, three closed:

- a shared edge (centre front, a shared hem) is drawn once, in whichever pen, so it sits in another size's row. The sizes step lights the row's own lines only; `steps/borrowed-edges.ts` (`litOutline`) now closes the lit outline over shared edges, which are the lines the ends of at least three other sizes stop on.
- `furniture` in `chains/classify.ts` threw a long straight dashed edge out as a "dashed guide" when its pen drew no curve. Tile scale moves a dash by a few percent (9.4 to 9.75 mm) and the half-mm pen key told one pen apart as two. The pen now matches within 6 %.
- `bridgeSameRank` in `sizes/land.ts` joined a dotted line across at most 25 mm and 1 mm sideways. A dotted pen wanders, and a curve with no dots on it is longer: a dotted pen may now join across 40 mm, sideways 30 % of the gap.
- Open: `F` (the collar) at size 2. Its end edge and the last 55 mm of its outer arc are not drawn in that pen (8–9 mm dashes of another pen sit there, unranked), `repairPass` refuses (`no-model:inconsistent`). The sizes step shows that hole as it is.

Seen on `A4-MDF348-The-Cassandra-Kaftan-Dress-Sizes-00-32.pdf`: 8 of 18 sizes had no line (`size-empty`). Their lines are separate solid dashes (6.1 mm, 7.7 mm apart) and the tracker joins at most 3 mm, so they stayed «fragment < 8 mm». `ChainOpts.dashTrains` (`chains/link.ts` pass 2b) joins regular trains of such dashes; `buildChainsDetailed` turns it on only for a file that leaves a size empty, and keeps it only when fewer are empty, because on Dyanna it made the read worse (43 → 50 not closed). Also `legendRun` in `sizes/recover.ts` counted a key entry with no sample as a sample and refused the run the text states. Still open there: sizes 0, 2, 6, 26 have no line (sizes 18 and 24 have part of theirs in the `internal` row).

Done when those two files assemble with those ends joined, piece 1 is that piece's own outline, and `Kombinezon.pdf` still reads.

## Refusal

The file has no pattern drawing. The plaque is `cannot read the files`. These samples are `pdf-no-curves` (the pages are pictures, including a picture too large to trace):

- `Clove-Slipper-Pattern.pdf` — 4 pages, 6 pictures
- `Felt-Bag-Organizer.pdf` — 6 pages, 6 pictures
- `Leather-Card-Holder-Template.pdf` — 1 page, 1 picture
- `Leather-Fanny-Pack-Pattern.pdf` — 2 pages, 2 pictures
- `LeatherPencilCaseTemplate.pdf` — 1 page, 1 picture
- `FINAL-TIE-PATTERN.pdf` — a 6000×10000 picture; the trace refuses it and the plaque is the same
- `Skirt-Pocket.pdf` — the junk sample named in the etalon doc

The slot refuses before the wizard opens when the card has no size range (`no sizes yet`) or the file is over 40 MB (`too large, 40 MB at most`).

## Later

A vector file whose pages are classed cover or instructions. Assemble then stops with `no pattern tiles — the pages were read as cover / instructions only`.

- `Final-Book-Clutch-Pattern.pdf` — 15 pages, 73 closed paths, 1 picture, no tile.
- `Bucket-Hat-Instructions-1.pdf` — 3 pages, all unsure. Page 1 holds a 272 mm line and 5.16 m of strokes. 185 open strokes, 70 ends within 0.5–2 mm of another end. Those ends are Meet, on a page the wizard set aside.

## Diagnose a wizard stop

Record the input, step and visible message. Compare the file's size list with the card before changing a size mapping.

For a missing or incorrect outline, follow the [decision order](../../../docs/pattern-import/autopilot-integration-plan.md). For a wizard prompt or export issue, check [draft behaviour](../../../docs/pattern-import/automatic-draft.md). Compare the displayed contour with the written cut before attributing an error to the PDF.

### How to verify

- Pieces bench: `npx vite-node scripts/pattern-import/pieces-bench.ts <shot> …` replays the pieces
  step from saved snapshots in minutes (header of the file: capture, `--ref`, `--env`, `--par`).
  Use it for every patch; a full `dxf-shot.mjs` corpus run only at a milestone.
- Reference set (`scripts/pattern-import/reference.json`): pieces the owner judged by eye, per size
  ok / bad, kept as outline points. `reference-check.ts reference.json --base <clone with .runs>`
  finds each size again by geometry: ok → held / MOVED / LOST, bad → RETURNED / changed. Exit 1 on
  MOVED or LOST only. Tolerance per size: min(1 mm, half the distance to the neighbouring size);
  noise on unchanged code ≤ 0.4 mm. Pieces of set `confirm` (holdout40) never tune a rule. To grow
  it: `reference-export.ts` → review page → `reference-build.ts`. One piece:
  `single-reference-check.ts`.
- Run `npx vitest run src/lib/pattern-import src/components/managers/tech-card/components/pattern-import` and `yarn build:check`. Format only the files you changed.

### Dead ends — do not retry

- `adoptDashes`; pass 2b always on; `joinGapMm` 4; geometry-only rank moves; companion-proximity
  "shared edge".
- Raising `drawMaxShare`, dropping `walk:blind`, or cutting loops in `ringCheck`.
- Grade slope only from diverging rays; a shared edge given to the smallest outline that contains
  it; joint ray alignment of nests (closed 18 Nov: 0 wrong, but covers 36–75 % of a piece).
- A whole-outline jump detector (p95 off the neighbours' grade): 3 of 32 bad sizes caught on unseen
  pieces. Local checks by sheet strokes or own-chain cover as a stop-gate: 20 of 25 bad caught, 65
  of 210 ok flagged — a correct outline on another size's line is normal.
- Shared-line ownership as a consecutive block of sizes: holds on 94 % of `tune`, 60 % of `confirm`.
- More point rules in the fill (bridges, lone stretches, plugging with smaller sizes): they raised
  closed cells 6390 → 6633 while files reaching DXF stayed at 10.
- PDF layers as the size signal: 4 of 692 archive PDFs keep per-size layers.

### Traps

- The fill reacts far from a moved wall. Rank ids change between runs: compare by position.
- `SegGrid` stores (chain, segment) once; a huge search radius hangs it.
- A mark circle is split into a varying number of points by the reader: compare mark shapes by
  type, perimeter and area, never by point count.
- The files a change touches most are the heaviest to replay: sample by base time too.
