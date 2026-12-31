# Lekalo pattern regression suite

Run from the client root with the usual project dependencies. The suite reads local copies, works in memory and writes private diagnostics under the ignored `test-results` directory. It does not call the admin API.

```sh
# Only needed to create a fresh local index. Use directories of pattern sources.
LEKALO_MANIFEST=test-results/20d/local.json node scripts/lekalo-regression/index.mjs /path/to/zip /path/to/dxf
LEKALO_MANIFEST=test-results/20d/local.json yarn test:lekalo:collection
node scripts/lekalo-regression/report.mjs
```

The existing workstation index defaults to `test-results/20d/in.json`. A manifest is a JSON array with `id`, `path`, `name` and optional `rul`. Relative paths resolve from the client root. Preserve the original upload name in `name` when filenames in a snapshot are digests. The indexer refuses to overwrite an existing manifest. It visits ordinary files recursively and looks for a ZIP containing project.json or a DXF optionally paired with a same-stem RUL. The short case key uses the first 14 hexadecimal digits of SHA-256 of the DXF or ZIP and, when paired, a hyphen and the first 10 digits for the rules. A DXF seen both with and without rules can therefore have two cases.

## Reading the comparison

- `before-20e.json` records 251 source cases before the changes. Set `LEKALO_BASELINE=scripts/lekalo-regression/before-20e.json` for that comparison. The normal run uses `accepted.json`, reviewed after 20E. The original pre-20D expectations remain in `before-20d.json`.
- Each expectation holds the stage, piece count, size count, blocker count and seam count. The current version adds fingerprints of the active size and size run with RUL status, and of the rejection or blocked geometry. No pattern data, paths or filenames are checked in.
- `saved` means ZIP reconstruction, a quantity edit, save, reopen and checks of geometry, marks, seam bindings and fitting extensions. `roundtrip` means a card DXF passed production checks and reopened. `import` and `export` are known refusals at those stages. A passing regression run can include these refusals.
- A missing or changed source, duplicate case, new exception, reduced coverage, loss on readback or changed failure is a failing run. Inspect new cases and improvements before promoting them. Never update the reference automatically.
- The output folder defaults to `test-results/20e/review`. Use `LEKALO_REPORT` to select another directory, then pass that directory to `report.mjs` as its sole argument. Review `summary.json`, `results.jsonl` and `review.html`. Only after checking all changes, promote the anonymous `candidate.json` to `accepted.json`.

## Recovery checks

Run the public synthetic grading, notch, fold and layer tests with the private recovery suite below. The private cases use the original size of each 20D notch failure and exercise a deliberate mark decision, save and reopen of a local project. No changes are written back to a source pattern. Passing here does not release other sizes or approve the operator's choice.

```sh
LEKALO_COLLECTION=1 node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/{compare,native,decisions}.test.mjs
```

## Browser checks

Build with `yarn build:check`. The checks below use the local bundle and intercepted API requests. Use an isolated folder of test ZIPs. To include the conflicting archive case on all three devices, link the archive with id `3203d6cbccd6fd` as `outline-conflict.zip` in the isolated browser folder. The test verifies both dimensions before accepting the editable copy and checks that the original server project is detached. In the collection test, `saved` for a file with `outlineChanges` describes the result after accepting the editable version. The mismatch is part of the diagnostic fingerprint.

The archive script exercises all of them on desktop and a named touch subset for mixed finishes, turn-ups, holds and a multi-piece garment.

```sh
node scripts/lekalo-native-review.mjs --dist
LEKALO_ZIP_SET=/path/to/projects node scripts/lekalo-archive-review.mjs --dist
LEKALO_RANGE_ZIP=/path/to/a/size-range.zip node scripts/lekalo-range-release.mjs --dist
for width in 390 1180 1440; do
  LEKALO_CARD_SOURCE=/path/to/pocketing.dxf LEKALO_CARD_WIDTH=$width node scripts/lekalo-card-release.mjs --dist
done
```


The seven-piece card fixture above must contain only UNI blocks. The delivery check expects all seven pieces to be ungraded in the first card write. On desktop use `LEKALO_CPU=6` for a slower Chromium renderer or `LEKALO_SLOW_SYNC=1` for delayed loading of the operations chunk. The test still requires one upload and one card write, including after an interrupted attachment and retry. A separate session downloads and byte-compares the delivered DXF.

## Production readiness and source marks

A DXF case now compares the background check with the actual production write and verifies that a blocking diagnostic resolves to a real size and piece. Keep the report from the collection run. The mark replay reads its first blocking notch, checks the edited size through ZIP, and separately simulates decisions in every size. Internal conversions here are deliberate test inputs. A successful write proves file integrity for those choices only. It does not approve their manufacturing intent.

```sh
export LEKALO_REPORT=test-results/production-corpus
yarn test:lekalo:collection
LEKALO_MARK_REPORT="$LEKALO_REPORT" node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/production.test.mjs
```

The following commands run on a local production build with the same isolated API as the archive test. The browser test without private inputs uses a generated panel, an internal conversion, a manual slide, cancellation, history, a download and reimport. Set `LEKALO_STALE=1` for a conflicting edit in a second tab. The Chrome touch test adds a second contact mid-drag and dispatches a touch cancellation. WebKit tablet and phone profiles provide viewport and touch coverage. Physical iPad and Pencil behavior need separate testing.

```sh
LEKALO_STALE=1 node scripts/lekalo-production-review.mjs --dist
for width in 390 1180; do
  LEKALO_MULTI_TOUCH=1 LEKALO_WIDTH=$width node scripts/lekalo-production-review.mjs --dist
done
LEKALO_MARK_REPORT="$LEKALO_REPORT" LEKALO_SERIES="$LEKALO_REPORT" node scripts/lekalo-production-review.mjs --dist
for width in 390 1180 1440; do
  LEKALO_WIDTH=$width node scripts/lekalo-regression/production-ui.mjs --dist
done
LEKALO_UI_ALL=1 LEKALO_ZIP_SET=/path/to/projects node scripts/lekalo-archive-review.mjs --dist
```

The series test uses the local regression set's five-size RUL example with four internal marks in each size. The matrix checks file status, direct navigation, views for support sheets, previews, refusals and horizontal overflow. Results are private. Set `LEKALO_UI_ROOT` to change the output directory, `LEKALO_UI_PROFILE` to run a single archive profile (desktop, tablet or phone) and `LEKALO_UI_CASES` to filter by comma-separated case IDs or archive basenames. Archive tests reload the saved payload and confirm one write, two reads, stable corner identities and retained sewing data. The file suite records `archiveDxf` and `archiveTarget` separately from ZIP persistence. It rebuilds authored marks, fasteners, darts, elastic and finishing cuts before running the production check. A conflicting outline is opened separately and never overwritten. The UI test rechecks the DXF status and follows same-size piece links after reloading. Each uncaught worker failure fails the run, including failures during navigation.

## Stitch line and cut edge

Use an isolated, local corpus. The opt-in pair pass keeps the accepted baseline unchanged. It measures the original production layers, tries 7.5 mm in each supported direction and checks explicit zero separately. Smaller trial widths are diagnostics only. It also reopens one valid nonzero proposal per editable archive that needs a pair. The drawing with conflicting outlines is reviewed through the conflict flow.

```sh
export LEKALO_REPORT=test-results/pair-collection
LEKALO_COLLECTION=1 LEKALO_PAIRS=1 node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/collection.test.mjs
LEKALO_PAIR_REPORT="$LEKALO_REPORT" node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/notch-travel.test.mjs
LEKALO_MARK_REPORT="$LEKALO_REPORT" node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/production.test.mjs
LEKALO_PAIR=1 LEKALO_STALE=1 LEKALO_MARK_REPORT="$LEKALO_REPORT" LEKALO_SERIES="$LEKALO_REPORT" node scripts/lekalo-production-review.mjs --dist
for width in 390 1180 1440; do
  LEKALO_PAIR=1 LEKALO_WIDTH=$width node scripts/lekalo-regression/production-ui.mjs --dist
done
LEKALO_PAIR=1 LEKALO_PAIR_SAVE="$LEKALO_REPORT" LEKALO_UI_ALL=1 LEKALO_ZIP_SET=/path/to/projects node scripts/lekalo-archive-review.mjs --dist
```

The archive runner matches local ZIP basenames to manifest IDs for the additional save and reopen checks. It exercises projects with a missing stitch line and marked edges, verifies their notch strokes and contours across a mocked server save, and never writes to the input directory. Use a fresh LEKALO_UI_ROOT for each matrix run. A safe refusal to form an outline is recorded in the report. Investigate every new refusal and any changed production error before accepting new baselines.

## Release findings, grading and interrupted saves

Use the local collection and a fresh production build. The browser scripts intercept project requests and keep the original files unchanged. Each run appends to its report folder, so use a separate folder for a new build.

```sh
export LEKALO_REPORT=test-results/grade-review
yarn build:check
LEKALO_PAIRS=1 yarn test:lekalo:collection
LEKALO_COLLECTION=1 node_modules/.bin/vitest run --maxWorkers=1 scripts/lekalo-regression/grading-production.test.mjs
for width in 1440 1180 390; do
  LEKALO_WIDTH=$width LEKALO_UI_ROOT="$LEKALO_REPORT/ui" node scripts/lekalo-regression/production-ui.mjs --dist
  LEKALO_WIDTH=$width LEKALO_GRADE_EDIT=1 LEKALO_UI_CASES=43ddab60b7e95f LEKALO_UI_ROOT="$LEKALO_REPORT/edit" node scripts/lekalo-regression/production-ui.mjs --dist
done
LEKALO_UI_ROOT="$LEKALO_REPORT/recovery" node scripts/lekalo-regression/save-recovery.mjs --dist
```

The navigation run verifies the first finding, alternate pairs, both visible sizes and the location of a turn. A separate edit run uses the right sleeve without a rule file. It establishes two points with the standard Grading tool, edits L, checks M and exercises undo, redo and a fresh DXF check. The model test uses the dense shirt with a rule file, checks the lock and compares the saved and reopened output.

The recovery run needs the local project with ID `bdb748576c7c20`. Both pages share one isolated version history. It verifies competing writes, dropped requests and replies, a stale reload prompt and unavailable browser storage. The HTTP transport test in `project-store-transport.test.ts` needs a loopback socket.

## Production overview and group edits

The group tests exercise both interpretations of one outline, explicit zero allowance, locked pieces, unchanged references and grain direction. With the local collection they also compare 15 DXF crossings to independently measured source geometry. For the blazer, keep the measured arc tolerance separate from the release threshold.

Use a separate directory for the group UI run. Include the single-size ZIPs with `archiveDxf === 'stitch'` in the collection report. Do not mix individual pair edits into this run. The browser checks apply 7.5 mm and 90 degrees as test inputs, compare the original, undo and redo each group, then check every affected piece in the reopened archive. First-save recovery uses a synthetic lost response on an isolated origin.

```sh
LEKALO_COLLECTION=1 yarn vitest run scripts/lekalo-regression/production-groups.test.mjs
for profile in desktop tablet phone; do
  LEKALO_GROUPS=1 LEKALO_UI_PROFILE=$profile LEKALO_ZIP_SET=/path/to/single-outlines LEKALO_UI_ROOT=test-results/groups node scripts/lekalo-archive-review.mjs --dist
done
for width in 390 1180 1440; do
  LEKALO_SURVEY=1 LEKALO_WIDTH=$width LEKALO_UI_CASES=db86ba2d970a60,1687fb05d8297d,b68d83b5966dc3,e01babea7d5ce0 node scripts/lekalo-regression/production-ui.mjs --dist
done
LEKALO_FIRST_SAVE=1 node scripts/lekalo-regression/save-recovery.mjs --dist
```

To verify the authored notch on CLR_4 before and after saving, run the archive review with `LEKALO_SURVEY=1 LEKALO_UI_ALL=1 LEKALO_UI_CASES=76348bf4f0a2e9` and set `LEKALO_ZIP_SET` to the archive directory. This exercises the second issue while the DXF is blocked on BP.

Include the hoodie `4dfa6c6d89e113` and trousers `74eb694d93f019` in the group run for the mirror consent, device rotation and collapsing belt loop checks. To catch WebKit falling back to parsing on the main thread, check the five graded shirt ZIPs on both loads. Use files named by ID in the isolated directory.

```sh
for profile in desktop tablet phone; do
  LEKALO_GRADE_WORKER=1 LEKALO_UI_PROFILE=$profile LEKALO_ZIP_SET=/path/to/zip-copies \
  LEKALO_UI_CASES=db02f45be31db1,14aa05672aed4d,686db7478c06a5,350baa056e3494,23b5eb830d376a \
  LEKALO_UI_ROOT=test-results/graded-worker node scripts/lekalo-archive-review.mjs --dist
done
```

Deploy the server that accepts `SavePatternProjectRequest.creation_id` before the new client. Existing clients can omit this field. Do not retry an uncertain create as an unkeyed write. The recovery screen checks the saved ZIP against the server response.
