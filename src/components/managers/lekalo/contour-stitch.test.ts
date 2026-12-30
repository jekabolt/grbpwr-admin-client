import { sampleNodes } from './desk-path';
import { lerp } from 'lib/grade-map/geom';
import { it, expect, describe } from 'vitest';
import { readFile } from 'node:fs/promises';
import { distanceToPolyline, dist } from 'lib/grade-map/geom';
import { prepareLekaloShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions, isShirtPieceEdit } from './piece-edits';
import { equalizeShirtLockedSeams } from './seam-length-locks';
import {
  applyShirtCustomSeams,
  shirtSeamDisplayLengths,
  shirtStitchingContour,
  shirtConstructionFeatures,
} from './sewing';
import { moveStations, outwardNormal, appendContourMove } from './contour-geometry';
import { materialMotion, rebuildCut, stitchPiece, motionPoints } from './contour-stitch';
import { readShirtDraftProject } from './draft-project';
import { applyWorkspacePattern, assertPatternOutline } from './workspace-pieces';
import { insertContourStations, removeContourInsertion } from './contour-insert';
import { gradedLengthEdges, gradedLengthRows } from './grade-lengths';
import { contourMove } from './contour-geometry';
import { syncSymmetryEdits } from './symmetry';

describe('stitch contour', () => {
  it('retains individual widths including a fold when moving an edge', () => {
    const inner = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 50 },
      { x: 0, y: 50 },
    ];
    const outer = [
      { x: 0, y: -15 },
      { x: 128, y: -15 },
      { x: 128, y: 60 },
      { x: 0, y: 60 },
    ];
    const moved = inner.map((p) => ({ ...p, x: p.x ? 125 : 0 }));
    expect(rebuildCut(outer, inner, moved)).toEqual(outer.map((p) => ({ ...p, x: p.x ? 133 : 0 })));
  });
  it('moves an imported side seam by exactly 5 mm without widening the allowance or changing other sizes', async () => {
    const file = 'allsizes-l-m-s-xl-xs.dxf';
    const base = await prepareLekaloShirtFixture(
      Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
      file,
      'M',
    );
    const id = 'BP_1',
      piece = base.pieces.find((p) => p.pieceId === id)!;
    const ring = stitchPiece(base, piece)!.contours[0].vertices;
    expect(ring.length).not.toEqual(piece.contours[0].vertices.length);
    const n = outwardNormal(ring, 0, true)!;
    const move = moveStations(
      ring,
      [ring[0]!.vertexId, ring[1]!.vertexId],
      { x: n.x * 5, y: n.y * 5 },
      { before: 0, after: 0 },
    );
    const edit = appendContourMove(
      { name: 'Back', ...shirtPieceDimensions(piece), moves: [] },
      materialMotion(base, id, move),
    );
    const saved = JSON.parse(JSON.stringify(edit));
    expect(isShirtPieceEdit(saved)).toBe(true);
    const next = applyShirtPieceEdits(base, { [id]: saved });
    const sew = shirtStitchingContour(next, id)!;
    for (const i of [0, 1]) expect(dist(sew[i]!, ring[i]!.pointMm)).toBeCloseTo(5, 6);
    expect(sew.slice(2)).toEqual(ring.slice(2).map((v) => v.pointMm));
    const gap = (f: typeof base) => {
      const [a, b] = f.pieces
        .find((p) => p.pieceId === id)!
        .contours[0].vertices.map((v) => v.pointMm);
      return distanceToPolyline(
        { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
        shirtStitchingContour(f, id)!,
        true,
      );
    };
    expect(gap(base)).toBeCloseTo(10, 1);
    expect(gap(next)).toBeCloseTo(gap(base), 1);
    expect(next.gradeContours).toEqual(base.gradeContours);
    for (const i of [425, 0]) {
      const down = moveStations(
        ring,
        [ring[i]!.vertexId],
        { x: 0, y: -8 },
        { before: 100, after: 100 },
      );
      const hem = applyShirtPieceEdits(base, {
        [id]: { ...edit, moves: [materialMotion(base, id, down)] },
      });
      const actual = hem.pieces.find((p) => p.pieceId === id)!;
      assertPatternOutline(
        actual.contours[0].vertices.map((v) => v.pointMm),
        piece.contours[0].vertices.map((v) => v.pointMm),
      );
    }
    const marks = (f: typeof base) => shirtConstructionFeatures(f, id)!.notches;
    expect(marks(base).length).toBeGreaterThan(0);
    marks(next).forEach((m, i) =>
      expect(dist(m.seg[0], m.seg[1])).toBeCloseTo(
        dist(marks(base)[i]!.seg[0], marks(base)[i]!.seg[1]),
        6,
      ),
    );
  }, 120000);
});

const rect = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
async function sample() {
  const { fixture: source } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Stitch QA',
    size: 'M',
  });
  const state = {
    removed: [],
    pieces: ['a', 'b'].map((id, i) => ({
      id,
      name: id,
      outline: rect(0, 0, 120, 100),
      sewing: rect(10, 10, 100, 80),
      sourceCenterMm: { x: 60 + 200 * i, y: 50 },
      grades: { L: rect(0, 0, 130, 110) },
    })),
  };
  const raw = applyWorkspacePattern(source, state);
  const base = {
    ...raw,
    gradedFusingSources: new Map([
      ['a', new Map([['L', { sewing: rect(10, 10, 110, 90), internals: [] }]])],
    ]),
  };
  const piece = base.pieces[0]!,
    edit = { name: 'a', ...shirtPieceDimensions(piece), moves: [] };
  const stitch = stitchPiece(base, piece)!;
  const edge = stitch.contours[0].vertices.slice(1, 3).map((v) => v.vertexId);
  const shift = materialMotion(
    base,
    'a',
    moveStations(stitch.contours[0].vertices, edge, { x: 5, y: 0 }, { before: 0, after: 0 }),
  );
  return { source, base, piece, edit, stitch, state, shift };
}
it('edits the M stitch measurement, keeps the independent native L and refuses missing XL', async () => {
  const { base, edit, shift } = await sample();
  const next = applyShirtPieceEdits(base, { a: appendContourMove(edit, shift) });
  const edge = gradedLengthEdges(next, next.pieces[0]!).edges.find(
    (e) => e.kind === 'outline' && e.points.every((p) => p.y === 10),
  )!;
  const [m, l, xl] = gradedLengthRows(next, edge, ['M', 'L', 'XL']);
  expect(m?.mm).toBeCloseTo(105);
  expect(l?.mm).toBeCloseTo(110);
  expect(l?.projected).toBeUndefined();
  expect(xl?.unavailable).toBe('No grade');
});
it('propagates a reflected stitch edit with linked cut and opposite station order', async () => {
  const { base, edit, shift } = await sample();
  const linked = syncSymmetryEdits(
    base,
    [{ a: 'a', b: 'b', sewing: true }],
    {},
    { a: appendContourMove(edit, shift) },
  );
  const next = applyShirtPieceEdits(base, linked);
  expect(shirtPieceDimensions(next.pieces[1]!).widthMm).toBeCloseTo(125);
  const left = (f: typeof next) => Math.min(...shirtStitchingContour(f, 'b')!.map((p) => p.x));
  expect(left(next) - left(base)).toBeCloseTo(-5);
});
it('keeps new stitch points attached to a straight cut and removable before dependent edits', async () => {
  const { base, edit, state, stitch, source } = await sample();
  const change = insertContourStations(
    source,
    base,
    state,
    stitch,
    edit,
    0,
    { kind: 'split', ratio: 0.5 },
    true,
  );
  const split = applyWorkspacePattern(source, change.nextState);
  const id = [...change.targets.keys()][0]!;
  const updated = appendContourMove(
    change.edit,
    materialMotion(split, 'a', contourMove([{ vertexId: id, dx: 0, dy: -4 }])),
  );
  const next = applyShirtPieceEdits(split, { a: updated });
  const cut = next.pieces[0]!.contours[0].vertices.map((v) => v.pointMm);
  expect(cut).toHaveLength(5);
  expect(cut[1]!.y).toBeCloseTo(-4, 1);
  expect(shirtStitchingContour(next, 'a')![1]!.y).toBeCloseTo(6);
  expect(() => removeContourInsertion(change.nextState, 'a', id, updated)).toThrow();
  const removed = applyWorkspacePattern(
    source,
    removeContourInsertion(change.nextState, 'a', id, edit),
  );
  expect(removed.pieces[0]!.contours[0].vertices).toHaveLength(4);
  expect(shirtStitchingContour(removed, 'a')).toEqual(shirtStitchingContour(base, 'a'));
});
it('distinguishes cut-only motion, legacy edits and malformed stitch payloads', async () => {
  const { base, piece, edit, shift } = await sample();
  const legacy = contourMove([
    { vertexId: piece.contours[0].vertices[0]!.vertexId, dx: -2, dy: 0 },
  ]);
  const cut = materialMotion(base, 'a', legacy);
  const modified = applyShirtPieceEdits(base, { a: appendContourMove(edit, cut) });
  expect(shirtStitchingContour(modified, 'a')).toEqual(shirtStitchingContour(base, 'a'));
  expect(appendContourMove(appendContourMove(edit, legacy), shift).moves.length).toBe(2);
  expect(isShirtPieceEdit({ ...edit, moves: [{ ...shift, stitch: { offsets: [null] } }] })).toBe(
    false,
  );
  expect(() =>
    applyShirtPieceEdits(base, {
      a: appendContourMove(edit, {
        ...shift,
        stitch: { offsets: [{ vertexId: 'missing', dx: 1, dy: 2 }] },
      }),
    }),
  ).toThrow(/stitch point/);
});

it('keeps the original order of dense cut stations across back, front and sleeve curves', async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  const base = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
    file,
    'M',
  );
  let trials = 0;
  for (const id of ['BP_1', 'FP_L', 'SL_L']) {
    const piece = base.pieces.find((p) => p.pieceId === id)!;
    const cut = piece.contours[0].vertices.map((v) => v.pointMm);
    const stations = stitchPiece(base, piece)!.contours[0].vertices;
    const before = stations.map((v) => v.pointMm);
    for (let i = 0; i < stations.length; i += 16) {
      const normal = outwardNormal(stations, i, false)!;
      const move = moveStations(
        stations,
        [stations[i]!.vertexId],
        { x: normal.x * 5, y: normal.y * 5 },
        { before: 60, after: 60 },
      );
      const after = motionPoints(stations, move);
      const out = rebuildCut(cut, before, after);
      assertPatternOutline(after, before);
      assertPatternOutline(out, cut);
      trials++;
    }
  }
  expect(trials).toBe(89);
}, 120000);

it('compacts 250 consecutive dual edits while retaining a variable allowance profile', async () => {
  const { base, piece, edit, shift } = await sample();
  const profile = {
    defaultMm: 10,
    edges: [{ from: 'a:sewing:1', to: 'a:sewing:2', mm: 14 }],
    corners: [],
  };
  let saved: import('./piece-edits').ShirtPieceEdit = { ...edit, allowanceProfile: profile };
  for (let i = 0; i < 250; i++)
    saved = appendContourMove(saved, {
      ...shift,
      offsets: shift.offsets!.map((o) => ({ ...o, dx: o.dx / 250, dy: o.dy / 250 })),
      stitch: {
        offsets: shift.stitch!.offsets.map((o) => ({ ...o, dx: o.dx / 250, dy: o.dy / 250 })),
      },
    });
  expect(saved.moves).toHaveLength(1);
  const next = applyShirtPieceEdits(base, { a: JSON.parse(JSON.stringify(saved)) });
  const sa = shirtConstructionFeatures(next, piece.pieceId)!.seamAllowance!;
  expect(Math.max(...sa.sewing.map((p) => p.x))).toBeCloseTo(115);
  expect(Math.max(...sa.cut.map((p) => p.x))).toBeCloseTo(129);
  expect(next.allowanceProfiles?.get('a')).toEqual(profile);
});

it('matches a locked seam on the other pattern without changing its allowance width', async () => {
  const { base, edit, shift } = await sample();
  const edge = (pieceId: string) => ({ pieceId, from: pieceId + ':cut:0', to: pieceId + ':cut:1' });
  const seams = [
    {
      id: 'locked',
      name: 'Hem',
      equalLength: true,
      direction: 'same',
      stitchOn: 'sewing',
      a: edge('a'),
      b: edge('b'),
    },
  ] as const;
  const saved = equalizeShirtLockedSeams(base, { a: appendContourMove(edit, shift) }, seams, 'a');
  expect(saved.b?.moves.at(-1)?.stitch?.offsets.length).toBeGreaterThan(0);
  const next = applyShirtCustomSeams(applyShirtPieceEdits(base, saved), seams);
  const [a, b] = shirtSeamDisplayLengths(next, next.seams.find((s) => s.id === 'locked')!);
  expect(a).toBeCloseTo(105);
  expect(b).toBeCloseTo(a);
  const { cut, sewing } = shirtConstructionFeatures(next, 'b')!.seamAllowance!;
  expect(distanceToPolyline({ x: 60, y: sewing[0]!.y }, cut, true)).toBeCloseTo(10);
});

it('keeps the allowance ordered after re-editing independent Pen handles on Shirt M', async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  const source = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
    file,
    'M',
  );
  const id = 'BP_1',
    piece = source.pieces.find((p) => p.pieceId === id)!;
  const ring = stitchPiece(source, piece)!.contours[0].vertices;
  const a = ring[0]!,
    b = ring[1]!;
  const center = lerp(a.pointMm, b.pointMm, 0.43);
  // Last case reproduces the snapped side seam and handle on a 390px viewport.
  for (const { scale, anchor } of [
    { scale: 1, anchor: { ...center, x: center.x + 6 } },
    { scale: 2.38, anchor: { ...center, x: center.x + 6 * 2.38 } },
    { scale: 49.49787764115763 / 21, anchor: { x: 316.942749, y: -134.95457430962824 } },
  ]) {
    let state: import('./workspace-pieces').WorkspacePatternGeometry = { pieces: [], removed: [] };
    let edit: import('./piece-edits').ShirtPieceEdit = {
      name: 'back',
      ...shirtPieceDimensions(piece),
      moves: [],
    };
    let before = source;
    for (const shift of [0, 9, -4]) {
      const base = applyWorkspacePattern(source, state);
      const stitch = stitchPiece(before, before.pieces.find((p) => p.pieceId === id)!)!;
      const nodes = [
        a.pointMm,
        {
          ...anchor,
          incoming: { x: 0, y: 21 * scale },
          outgoing: { x: shift * scale, y: (shift ? 19 : 21) * scale },
        },
        b.pointMm,
      ];
      const pts = stitch.contours[0].vertices;
      const stop = pts.findIndex((v) => v.vertexId === b.vertexId);
      const op = {
        kind: 'reshape' as const,
        start: a.vertexId,
        end: b.vertexId,
        seed: crypto.randomUUID(),
        sewing: true,
        nodes,
        points: sampleNodes(nodes),
        lo: 0,
        hi: pts.slice(0, stop).reduce((s, v, i) => s + dist(v.pointMm, pts[i + 1]!.pointMm), 0),
      };
      const result = insertContourStations(source, base, state, stitch, edit, 0, op, true, op.seed);
      state = result.nextState;
      edit = result.edit;
      const blank = applyWorkspacePattern(source, state);
      before = applyShirtPieceEdits(blank, { [id]: edit });
      const actual = before.pieces.find((p) => p.pieceId === id)!;
      const cut = actual.contours[0].vertices.map((v) => v.pointMm);
      const orig = blank.pieces
        .find((p) => p.pieceId === id)!
        .contours[0].vertices.map((v) => v.pointMm);
      const reverse = cut.flatMap((p, i) => {
        const b = cut[i + 1],
          q = orig[i]!,
          r = orig[i + 1];
        if (!b || !r) return [];
        const dot = (b.x - p.x) * (r.x - q.x) + (b.y - p.y) * (r.y - q.y);
        return dot < 0 ? [{ i, d: dot / dist(q, r), orig: dist(q, r), p, b }] : [];
      });
      expect(reverse).toEqual([]);
      assertPatternOutline(cut, orig);
    }
  }
});
