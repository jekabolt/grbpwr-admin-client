# Plan for Claude · PDF pattern import · 27 November 2026

Resume from the completed 36-PDF comparison. First explain three lost closures and two newly out-of-tolerance approved outlines. Preserve the two Memoir corrections Danila reviewed. Candidate `7a9422c8e` is available locally for diagnosis. Deployment is pending.

## 1. Open the right checkout and evidence

| What to open | What it contains |
| --- | --- |
| [Owner-approved plan](open-lines-plan.md), [import guide](../../src/lib/pattern-import/CLAUDE.md), [repository instructions](../../AGENTS.md) | Product goal, stages, acceptance criteria, admin workflow and commands |
| [Previous handoff](../../.runs/codex-handoff-25nov.md), [diagnosis and owner decisions](open-cells-diagnosis.md), [algorithm research and independent source check](research-25nov.md) | Earlier experiments, reasons for rejecting fixes, diagnostic scripts and source literature |
| [PR 470](https://github.com/jekabolt/grbpwr-admin-client/pull/470) | Main checkout is on `fix-pattern-pdf-open-lines` at `d22cdad84`. Local edits in Pieces UI, fill, walls, snap, landed-borrow, types, tests and documentation belong to concurrent work. Inspect `git status -sb`, `git diff` and untracked files before integrating. |
| `codex/printed-ramp-ownership`, worktree `/tmp/memoir-ownership-prod` | One-ended trace candidate, full SHA `7a9422c8ea612874e1b95710f1dc5ad1757cc936`, parent `486335fc061b3ecb646111520783f206f9434099`. Use `git show 7a9422c8e` for the complete patch and two test files. The product source at main HEAD differs. |
| [Corpus manifest](../../.runs/open-diagnosis-27nov/fullref/manifest.json), [PDF list](../../.runs/open-diagnosis-27nov/fullref/files.txt), [saved size cards](../../.runs/open-diagnosis-27nov/fullref/cards), [frozen reference](../../.runs/open-diagnosis-27nov/fullref/reference.json) | 35 reference PDFs plus Memoir View C. Manifest records local PDF paths and hashes. The reference contains 50 details and 611 judgments, including 523 previously approved and 88 previously rejected. |

Links into `.runs` refer to the primary checkout on Danila’s Mac. Open them there even when editing in a worktree. Several research documents and experimental artifacts are local. A fresh remote clone alone does not contain the whole handoff.

## 2. Keep the three experiments distinct

1. **Leah D / SKIRT BACK / 00.** The reader found the own corner `1907:1 → 2000 → 2001:0`. A later endpoint extension and snap could select a closer foreign row. The accepted local transition keeps the printed vertex near x=1036.6 at y=290.2 and leaves the opposite end available. Preserve both a verified shared edge and an ambiguity when two exits remain equally supported. The broad `landEnds` experiments called narrow and vertex caused regressions. Independent verification on the snap variant preserved all 110 previously closed Leah contours, added A/26 and held 53/55 approved sizes within tolerance. D/00 and C/00 still exceeded the whole-outline tolerance. [Independent run](../../.runs/approved-junction/verification.json) · [Reference comparison](../../.runs/approved-junction/pdf-reference.json)
2. **Memoir I / SLEEVES / 22, corner and ramp experiment.** Two-arm corners can match a unique size by dash proportions when the absolute scale changes. At a confirmed shared ramp, the two owning arms can distinguish their own continuation from a foreign copy of the same ink. Relative to the historical control, Memoir I/22 closed with exactly 156 approved vertices and Ventura size 22 also closed. Lita seed 2 size 16/18 opened. The 611 reference judgments showed no change. This experiment has a separate patch and report. [Diagnostic patch](../../.runs/open-diagnosis-27nov/general-corner-ramp-experiment.patch) · [Paired comparison](../../.runs/open-diagnosis-27nov/fullref/comparison.json)
3. **Memoir A / BACK / 24, one-ended trace.** Commit `7a9422c8e` adds `chains/printed-trace.ts` to ordinary `chains/build.ts` after `recoverPrintedGaps`. It also extends the two-ended straight-run check in `chains/printed-gap.ts`. Removing the two-period length limit alone changed zero outcomes on Memoir. The one-ended version traced 102 additional source elements from a ranked chain and closed A/24. Within 2 mm of the recovered chain were 138/139 samples of the earlier prediction, previously 0/139. This measures proximity to a prediction. Danila separately checked the actual ink and final Pieces crop. [Source glyphs](../../.runs/open-diagnosis-27nov/fullref/Memoir-A24-glyphs.png) · [A/24 approved crop](../../.runs/open-diagnosis-27nov/fullref/Memoir-A24-one-end.png) · [A/18 approved upper-left turn, 15.33 mm shift](../../.runs/open-diagnosis-27nov/fullref/Memoir-A18-before-after.png)

The one-ended implementation reads visible closed painted shapes on one PDF page and style. It learns distances, area and perimeter from adjacent owned marks and follows one compatible continuation. It can reuse ignored geometry and internal marks with empty evidence. Audit that last decision and changes to chain endpoints against downstream corner ownership. Area and perimeter alone can coincide for distinct shapes. Continuous paths, page boundaries, arbitrary irregular sequences and valid overlaps all need coverage in the full design.

## 3. Use the completed one-ended run as the baseline for investigation

[Control run](../../.runs/open-diagnosis-27nov/fullref/control/shot.json) · [One-ended run](../../.runs/open-diagnosis-27nov/fullref/one-end-corpus/shot.json) · [Changed reference judgments](../../.runs/open-diagnosis-27nov/fullref/one-end-reference-deltas.json) · [Geometry judge](../../.runs/open-diagnosis-27nov/fullref/judge.mjs)

Across 36 PDFs and 4,590 detail/size cells, closures went from 3,861 to 3,872. Fourteen cells newly closed and three lost closure. Compare each document’s `cells.json` by seed and size, and `run.json` for the wizard stage and refusal reason. The separate corner/ramp report named `comparison.json` does **not** measure the one-ended candidate.

| Newly closed | Detail / size |
| --- | --- |
| Memoir View C | A – BACK / 24, reviewed crop approved |
| Opal | A – FRONT SKIRT FACING / 24 |
| Leah | B – TOP FRONT / 24 |
| Madison | D – CUP SIDE / 24 and G – BUSTIER BACK / 26 |
| Memoir View A | G – CUP 2 / 14 |
| Reims | A – TOP BACK / 24 and G – CORSET FRONT MIDDLE / 18 |
| Taos | G – SKIRT / 6 and H – SKIRT LINING / 30 |
| Lumiere | B – TOP BACK / 24 |
| Ventura | F – LEFT SLEEVE LOWER / 18 |
| Altena | B – BACK / 0 and 2 |

None of those 14 has a corresponding coordinate reference in this set. Thirteen still need source overlays. Memoir A/18 was already closed and its pictured corner correction has separate approval.

| Priority failures | Evidence to reproduce |
| --- | --- |
| Three lost closures | Lumiere B – TOP BACK / 14 became `leak`. Georgina B – BACK SIDE / 14 became `tiny`, and / 18 became `leak`. |
| Two approved coordinate references moved | Taos B/2, 1.10 mm, and Georgina F/24, 1.09 mm. The stored judge samples both rings at 1 mm and uses a tolerance up to 1 mm, tightened to half the neighbouring-size separation. Candidate cells were exported at 0.1 mm precision. Rerun both sides at full precision for borderline deviations. |
| Eight changes on previously rejected references | Madison B/6, Memoir A O/24, Kalla F/10 and F/14, Kalla D/24, Lumiere C/24, Penelope B/26 and Sedona B/6–8 changed from reproducing a rejected outline to differing from it. Source review determines whether the new geometry is correct. |

## 4. Execute in this order

1. **Localize the five priority failures.** Replay the exact PDF and saved card on parent and candidate. Record the first new or lost source path, its previous role, the claimed size, both ends and the first differing decision in chains → sizes → Pieces. Check whether extending a chain left a previously verified corner attached to its old end. Track which failure needs which fix.
2. **Produce the review images.** For the five failures and 13 unreviewed closures, render source PDF, baseline and final Pieces outline at the same scale. Include the whole detail and a crop at the largest change, competing rows and junctions. Label file, detail, size and PDF page. Keep diagnostic predictions visibly separate from the final outline. Open actual PNGs for Danila. The [open-contour gallery](../../.runs/open-diagnosis-27nov/fullref/gallery/open-contours.pdf) belongs to the earlier run and helps locate problems. A blue search circle alone does not locate a gap. Green endpoints alone do not authorize a bridge.
3. **Implement the general rule at the earliest failing stage.** Preserve the native geometry of continuous paths. For separately painted elements use source geometry, local direction, an owned segment or legend, spacing and size evidence. An irregular sequence can be valid. Keep provenance and carry the size and detail through the junction. Preserve the sharp printed vertex, discard an unsupported overshoot and admit a shared edge when the adjoining sides support it. Leave equally supported branches ambiguous. Fixtures should cover unfamiliar shapes, variable lengths, curves, overlaps, corners, reversed traversal and genuinely missing ink. Keep specimen IDs, filenames and coordinates in fixtures.
4. **Use admin diagnostics to choose the next replay.** Save the stage, refusal codes, cell and source witness. Codes such as `not-bracketed`, `walk:blind`, `E2-end-offset` or `walk:crosses-own-line` describe the failed check. Trace back to the first unsupported span or rejected vertex before proposing a repair. Keep the owner-rejected Memoir J/30 and E/26 pairs as negative controls. A same-size dart can be internal. For genuinely unresolved choices, show the operator supported variants. Retire Card/Pieces “close the gap” only at the agreed stage in the owner plan.
5. **Verify and integrate.** Compare the same 36 PDFs with frozen cards and settings. Record gained/lost closures, moved approved outlines, traced source intervals, reached wizard stages and DXF output. Exercise ordinary browser import on Leah, Cassandra, Dyanna and Kalla per the owner plan. Preserve confirmed Memoir after images. Coordinate with the main checkout before merging. Keep product behavior independent of diagnostic environment flags. Report candidate SHA, images and unresolved failures before release.

### Reproduce locally

Use an isolated worktree with this repository’s dependencies and generated API types. In the candidate worktree:

```sh
runroot=/Users/danila/Desktop/grbpwr-admin-client/.runs/open-diagnosis-27nov/fullref
node_modules/.bin/vitest run src/lib/pattern-import/chains
AUTO_GAP_OFF=1 node scripts/pattern-import/dxf-shot.mjs . \
  --files "$runroot/files.txt" --cards "$runroot/cards" \
  --out "$(mktemp -d)" --par 2 --limit 0
```

The focused chains suite passed 32 tests on the candidate. Run the repo probes with `yarn test`, then `yarn build:check` and the browser check before declaring integration ready. The recorded type check, retried with a larger heap, stopped at `scripts/pattern-import/reference-export.ts:121` with TS2353 on property `key`. Reproduce on the parent before attributing that failure to this change.
