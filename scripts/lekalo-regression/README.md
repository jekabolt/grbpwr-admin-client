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
