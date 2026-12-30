import { it, expect } from 'vitest';
import { readFileSync as read } from 'node:fs';
import { basename } from 'node:path';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  applyShirtPieceEdits,
  shirtPieceDimensions,
} from '../../src/components/managers/lekalo/piece-edits';
import { shirtPatternWriteJob } from '../../src/components/managers/lekalo/export-pattern';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
} from '../../src/components/managers/lekalo/export-project';
import { misplacedMarks } from '../../src/components/managers/lekalo/native-marks';

// Actual 20D readback failures. Never change the collection or approve a production release.
const cases = [
  ['a152c65e342870', 'S', 13.025, true],
  ['39a985f3ff33ec-48a2d70f03', 'XS', 125.12, false],
  ['cf58a39f6f84d1', 'L', 14.98, false],
];
it.runIf(!!process.env.LEKALO_COLLECTION).each(cases)(
  'keeps the original and the per-mark decision for %s / %s',
  async (id, token, distance, overlap) => {
    const manifest = JSON.parse(read(process.env.LEKALO_MANIFEST || 'test-results/20d/in.json'));
    const item = manifest.find((c) => c.id === id);
    const file = new File([read(item.path)], item.name);
    const rul = item.rul ? new File([read(item.rul)], basename(item.rul)) : undefined;
    const { fixture, source } = await readShirtPatternSource({ file, rul }, token);
    const job = shirtPatternWriteJob(fixture, source);
    const hit = job.pieces.find((p) =>
      misplacedMarks(p.sizes[0]).some((m) => Math.abs(m.d - distance) < 0.02),
    );
    expect(hit).toBeDefined();
    const raw = hit.sizes[0],
      k = hit.identity;
    const issues = misplacedMarks(raw);
    const specific = issues.find((m) => Math.abs(m.d - distance) < 0.02);
    expect(specific.collision).toBe(overlap);
    const piece = fixture.pieces.find((p) => p.pieceId === k);
    const resolve = (nativeMarks) => ({
      [k]: { name: hit.displayName || k, ...shirtPieceDimensions(piece), moves: [], nativeMarks },
    });
    if (overlap)
      expect(() =>
        applyShirtPieceEdits(fixture, resolve([{ key: specific.key, action: 'edge' }])),
      ).toThrow();
    const edits = resolve(
      issues.map((m) => ({ key: m.key, action: m.inside ? 'internal' : 'edge' })),
    );
    const edited = applyShirtPieceEdits(fixture, edits);
    const get = (f, s) => shirtPatternWriteJob(f, s).pieces.find((p) => p.identity === k).sizes[0];
    const after = get(edited, source);
    expect(misplacedMarks(after)).toEqual([]);
    const internal = issues.filter((m) => m.inside);
    expect(after.notches.length).toBe(raw.notches.length - internal.length);
    expect(after.internal.length).toBe(raw.internal.length + internal.length);
    for (const m of internal)
      expect(
        after.internal.some((line) => JSON.stringify(line.pts) === JSON.stringify(m.n.seg)),
      ).toBe(true);
    expect(after.cut).toEqual(raw.cut);
    expect(after.seam).toEqual(raw.seam);
    expect(get(fixture, source)).toEqual(raw);
    const { blob } = await makeShirtProjectDownload(edited, source, {
      gradingRules: rul,
      editable: { edits, seams: [], geometry: { pieces: [], removed: [] } },
      placements: fixture.pieces.map(({ pieceId }) => ({
        pieceId,
        sourceOriginM: [0, 0, 0],
        translationM: [0, 0, 0],
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
    });
    const archive = await readShirtProjectArchive(new File([blob], 'review.zip'));
    const loaded = await readShirtPatternSource(archive.document, token);
    const restored = applyShirtPieceEdits(loaded.fixture, archive.editable.edits);
    expect(get(restored, loaded.source)).toEqual(after);
  },
  180000,
);
