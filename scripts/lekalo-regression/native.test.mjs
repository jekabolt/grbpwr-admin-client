import {
  copyWorkspacePatternPiece,
  saveWorkspaceBoundaries,
  applyWorkspacePattern,
} from '../../src/components/managers/lekalo/workspace-pieces';
import { groupLooseDrawing } from '../../src/components/managers/lekalo/loose-pattern';
import { verifyWrittenSize } from '../../src/components/managers/lekalo/outline-readback';
import { it, expect } from 'vitest';
import { nativeSample, unlabelledSample } from './native-sample.mjs';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  applyShirtPieceEdits,
  isShirtPieceEdit,
  shirtPieceDimensions,
} from '../../src/components/managers/lekalo/piece-edits';
import {
  makeShirtCardPatternDxf,
  makeShirtPatternDxf,
  shirtPatternWriteJob,
} from '../../src/components/managers/lekalo/export-pattern';
import { misplacedMarks } from '../../src/components/managers/lekalo/native-marks';
import {
  nativeRanks,
  gradeEvidence,
  declaredHalf,
  followsFold,
  fusedCutOnly,
  nativeGrain,
} from '../../src/components/managers/lekalo/native-release';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
} from '../../src/components/managers/lekalo/export-project';

async function sample(options) {
  const file = new File([nativeSample(options)], 'sample.dxf');
  const { fixture, source } = await readShirtPatternSource({ file });
  const item = fixture.pieces[0],
    id = item.pieceId;
  const edits = (e) => ({
    [id]: { name: 'Panel', ...shirtPieceDimensions(item), moves: [], ...e },
  });
  const edit = (e) => applyShirtPieceEdits(fixture, edits(e));
  const size = (f) => shirtPatternWriteJob(f, source).pieces[0].sizes[0];
  return { fixture, source, id, edit, size, edits };
}

it('keeps unresolved notch positions, requires a deliberate per-mark choice and preserves that choice through ZIP', async () => {
  const { fixture, source, id, edit, size, edits } = await sample({ stitch: true });
  const raw = size(fixture);
  const marks = misplacedMarks(raw);
  expect(marks.map((p) => p.d)).toEqual([25, 25]);
  expect(() => makeShirtPatternDxf(fixture, source)).toThrow(/Notch/);
  const nativeMarks = marks.map(({ key }, i) => ({ key, action: i ? 'internal' : 'edge' }));
  const accepted = edit({ nativeMarks });
  const result = size(accepted);
  expect(result.notches).toHaveLength(1);
  expect(result.notches[0].at.x).toBeCloseTo(0);
  expect(result.internal.at(-1).pts).toEqual(raw.notches[1].seg);
  expect(size(fixture)).toEqual(raw);
  expect(() => edit({ nativeMarks: [{ key: 'a'.repeat(64), action: 'edge' }] })).toThrow(
    /original notch/,
  );
  expect(isShirtPieceEdit(edits({ nativeMarks: [nativeMarks[0], nativeMarks[0]] })[id])).toBe(
    false,
  );
  const out = await makeShirtCardPatternDxf(accepted, source, {
    fileName: 'release.dxf',
    techCardId: 31,
    scope: shirtPatternWriteJob(accepted, source).scope,
    explainIncomplete: true,
  });
  const again = await readShirtPatternSource({ file: new File([out.blob], 'release.dxf') });
  const restored = size(again.fixture);
  expect(restored.internal).toHaveLength(1);
  expect(restored.notches).toHaveLength(1);
  const { blob } = await makeShirtProjectDownload(accepted, source, {
    editable: { edits: edits({ nativeMarks }), seams: [], geometry: { pieces: [], removed: [] } },
    placements: fixture.pieces.map(({ pieceId }) => ({
      pieceId,
      sourceOriginM: [0, 0, 0],
      translationM: [0, 0, 0],
      rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    })),
  });
  const archive = await readShirtProjectArchive(new File([blob], 'review.zip'));
  expect(archive.editable.edits[id].nativeMarks).toEqual(nativeMarks);
  expect(size(applyShirtPieceEdits(fixture, archive.editable.edits))).toEqual(result);
});

it('refuses to merge a distant mark onto a second notch', async () => {
  const { fixture, size } = await sample({ stitch: true });
  const raw = size(fixture);
  const mark = raw.notches[0];
  raw.notches = [mark, { ...mark, at: { x: 0, y: mark.at.y } }];
  expect(misplacedMarks(raw)[0].collision).toBe(true);
});

it('keeps a stitch-only import editable, but requires an allowance before cutting', async () => {
  const { fixture, source, edit, size } = await sample({ layer: 14, marks: false });
  expect(size(fixture).pendingCut).toBe(true);
  const copy = copyWorkspacePatternPiece(fixture, fixture.pieces[0].pieceId, 'Mirror', 'x');
  const workspace = applyWorkspacePattern(fixture, {
    pieces: [copy],
    removed: [fixture.pieces[0].pieceId],
  });
  expect(size(workspace).pendingCut).toBe(true);
  expect(() => makeShirtPatternDxf(workspace, source)).toThrow(/Stitch outline only/);
  expect(() => makeShirtPatternDxf(fixture, source)).toThrow(/Stitch outline only/);
  const derived = size(edit({ allowanceMm: 8 }));
  expect(derived.pendingCut).toBeUndefined();
  expect(derived.bbox.minX).toBeCloseTo(-8);
  expect(derived.seam).toEqual(size(fixture).seam);
  expect(size(edit({ zeroAllowance: true })).pendingCut).toBeUndefined();
});

it('does not silently invent a stitch edge, and explicit zero survives a card round trip', async () => {
  const { fixture, source, edit, size } = await sample({ marks: false });
  expect(size(fixture).seam).toBeNull();
  const approved = edit({ zeroAllowance: true });
  expect(size(approved).seam).toEqual(size(approved).cut);
  const result = await makeShirtCardPatternDxf(approved, source, {
    fileName: 'ready.dxf',
    techCardId: 31,
    scope: shirtPatternWriteJob(approved, source).scope,
    explainIncomplete: true,
  });
  expect(result.blob.size).toBeGreaterThan(0);
});

const square = (n) => [
  { x: 0, y: 0 },
  { x: n, y: 0 },
  { x: n, y: n },
  { x: 0, y: n },
];
it('requires two independently labelled, identical grades including their stitches and original blocks', () => {
  const sizes = ['S', 'M'].map((sizeToken, rank) => ({
    sizeToken,
    rank,
    cut: square(100),
    seam: square(90),
  }));
  const blocks = sizes.map((s) => ({
    identity: 'A',
    size: s.sizeToken,
    cut: { pts: s.cut },
    seam: { pts: s.seam },
    sizeSource: 'label',
    group: s.rank,
    block: 'A_' + s.sizeToken,
  }));
  const get = () =>
    gradeEvidence(
      { pieces: [{ identity: 'LKA', sourceIdentity: 'A', sizes }] },
      nativeRanks(blocks),
    )('LKA', 1);
  expect(get()).toEqual({ coincidentDxfRank: 0 });
  blocks[1].seam = { pts: square(92) };
  expect(get()).toBeUndefined();
  blocks[1].seam = { pts: square(90) };
  blocks[1].group = 0;
  expect(get()).toBeUndefined();
  blocks[1].group = 1;
  sizes[1].cut = square(99);
  expect(get()).toBeUndefined();
});

it('moves only a generated interlining guide with the cut and respects an explicit replacement', async () => {
  const labels = ['Material: Interlining', 'Category: Interlining', 'Annotation: FUSED']
    .map((value) => [0, 'TEXT', 8, 15, 10, 50, 20, 50, 40, 4, 1, value].join('\n'))
    .join('\n');
  for (const stitch of [false, true]) {
    const input = nativeSample({ marks: false, stitch }).replace(
      '0\nENDBLK',
      labels + '\n0\nENDBLK',
    );
    const { fixture, source } = await readShirtPatternSource({
      file: new File([input], 'panel.dxf'),
    });
    const pieceId = fixture.pieces[0].pieceId;
    const readSize = (f) => shirtPatternWriteJob(f, source).pieces[0].sizes[0];
    const raw = readSize(fixture);
    expect(raw.seam).toBeTruthy();
    const cut = raw.cut.map((p) => ({ ...p, x: p.x * 1.1 }));
    const apply = (f, role, points) =>
      applyWorkspacePattern(
        f,
        saveWorkspaceBoundaries({ pieces: [], removed: [] }, [{ pieceId, role, points }]),
      );
    const moved = readSize(apply(fixture, 'cut-boundary', cut));
    expect(moved.seam).toEqual(stitch ? raw.seam : cut);
    if (!stitch) {
      const inset = raw.cut.map(({ x, y }) => ({ x: 5 + x * 0.9, y: 5 + y * 0.9 }));
      const custom = apply(fixture, 'sewing-boundary', inset);
      expect(readSize(apply(custom, 'cut-boundary', cut)).seam).toEqual(inset);
    }
    expect(readSize(fixture)).toEqual(raw);
  }
});

it('restricts special cases to labelled fusing, a real fold edge and a parallel DXF grain', () => {
  const block = {
    cut: { pts: square(100) },
    labels: { material: 'interlining', category: 'interlining', annotation: ['FUSED'] },
    grain: { form: 'axis', others: [] },
  };
  expect(fusedCutOnly(block, false)).toBe(true);
  expect(declaredHalf(block)).toBe(false);
  block.labels.annotation = ['cut on fold'];
  expect(fusedCutOnly(block, false)).toBe(false);
  expect(declaredHalf(block)).toBe(true);
  block.labels.annotation = ['Do not cut on fold'];
  expect(declaredHalf(block)).toBe(false);
  expect(followsFold({ x: 0, y: 0 }, { x: 0, y: 100 }, square(100))).toBe(true);
  expect(followsFold({ x: 0, y: 0 }, { x: 100, y: 100 }, square(100))).toBe(false);
  const g = {
    origin: 'detected',
    evidence: ['dxf-layer'],
    a: { x: 115, y: 0 },
    b: { x: 115, y: 95 },
  };
  const moved = nativeGrain(g, block);
  expect(moved.a.x).toBeLessThan(100);
  expect(moved.a.x).toBeCloseTo(moved.b.x);
  expect(moved.b.y).toBeGreaterThan(moved.a.y);
  expect(nativeGrain({ ...g, origin: 'operator' }, block).a).toEqual(g.a);
});

it('keeps unlabelled drawings available for read-only layer inspection', async () => {
  const file = new File([unlabelledSample()], 'loose.dxf');
  await expect(readShirtPatternSource({ file })).rejects.toMatchObject({
    page: { paths: expect.any(Array) },
    message: expect.stringMatching(/labels/),
  });
});

it('separates flat outlines only with unique owners and closed geometry', () => {
  const cut = { id: 1, pts: square(100), style: 0, closed: true };
  const seam = { id: 2, pts: square(90), style: 1, closed: true };
  const page = {
    paths: [cut, seam],
    styles: [{ layer: 'CUT' }, { layer: 'SEAM' }],
    texts: [{ id: 3, layer: 'LABEL', text: 'Panel', anchor: { x: 50, y: 50 } }],
  };
  const input = { doc: { pages: [page] }, meta: { groups: [], tally: { rows: [] } } };
  expect(groupLooseDrawing(input).source.meta.groups[0].paths).toEqual([2, 1]);
  expect(input.meta.groups).toEqual([]);
  seam.closed = false;
  seam.pts.push(seam.pts[0], seam.pts[0]);
  seam.pts.unshift(seam.pts[0]);
  const normalized = groupLooseDrawing(input);
  expect(normalized.source.doc.pages[0].paths[1].pts).toEqual(square(90));
  expect(seam.pts).toHaveLength(7);
  seam.closed = true;
  seam.pts = square(110);
  expect(() => groupLooseDrawing(input)).toThrow(/outside/);
  seam.pts = square(90);
  page.texts.push({ ...page.texts[0], id: 4 });
  expect(() => groupLooseDrawing(input)).toThrow(/labels/);
});

it('rejects a changed mirror axis, quantity or grain when the contours still match', () => {
  const cut = square(100);
  const fold = { a: cut[0], b: cut[3] };
  const size = {
    cut,
    fold,
    seam: cut,
    sizeToken: 'M',
    notches: [],
    drills: [],
    grain: { ...fold, recenteredNative: true },
  };
  const job = (changes = {}, quantity = 2) => ({
    pieces: [
      { identity: 'A', halfFold: {}, piecesPerGarment: quantity, sizes: [{ ...size, ...changes }] },
    ],
  });
  expect(() =>
    verifyWrittenSize(job(), job({ fold: { a: fold.b, b: fold.a } }), 'M'),
  ).not.toThrow();
  expect(() => verifyWrittenSize(job(), job({}, 1), 'M')).toThrow(/quantity/);
  expect(() => verifyWrittenSize(job(), job({ fold: { a: cut[0], b: cut[1] } }), 'M')).toThrow(
    /Fold axis/,
  );
  expect(() => verifyWrittenSize(job(), job({ grain: { a: cut[0], b: cut[1] } }), 'M')).toThrow(
    /Grain axis/,
  );
});
