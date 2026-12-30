import { expect, it } from 'vitest';
import { followCutControls } from './path-controls';
import { recoverPath, sampleNodes, type PathNode } from '../desk-path';
import { shiftGradeAnchor } from './contour';

const span = {
  pieceId: 'front',
  sewing: false,
  start: 'd',
  end: 'b',
  nodes: [
    { x: 0, y: 0, outgoing: { x: 2, y: 1 } },
    { x: 10, y: 0, incoming: { x: 4, y: -2 } },
  ],
};
const samples = sampleNodes(span.nodes);
const ring = {
  vertices: [...samples.slice(1, -1).map((_, i) => String(i)), 'b', 'c', 'd'],
  outline: [...samples.slice(1), { x: 10, y: 10 }, samples[0]],
};
const state = {
  pieces: [],
  removed: [],
  editablePaths: [
    span,
    { ...span, sewing: true },
    { ...span, pieceId: 'back' },
    { ...span, end: 'lost' },
  ],
};
it('moves knots around the closing edge and rotates and scales relative handles only once', () => {
  const cut = ring.outline.map(({ x, y }) => ({ x: 25 - 2 * y, y: 10 + 2 * x }));
  const next = followCutControls(state, 'front', ring, cut);
  const paths = next.editablePaths!;
  expect(paths[0].nodes).toEqual([
    { x: 25, y: 10, outgoing: { x: -2, y: 4 } },
    { x: 25, y: 30, incoming: { x: 4, y: 8 } },
  ]);
  expect(paths.slice(1)).toEqual(state.editablePaths.slice(1));
  expect(span.nodes[0].x).toBe(0);
  expect(followCutControls(next, 'front', { ...ring, outline: cut }, cut)).toEqual(next);
});
it('moves only stitch handles when the matching sewing line changes', () => {
  const seam = ring.outline.map((p) => ({ x: p.x + 2, y: p.y - 1 }));
  const paths = followCutControls(state, 'front', ring, seam, true).editablePaths!;
  expect(paths[0]).toBe(span);
  expect(paths[1].nodes[0]).toMatchObject({ x: 2, y: -1 });
  expect(paths.slice(2)).toEqual(state.editablePaths.slice(2));
});
it('does not reinterpret stale handles after a local change of curvature', () => {
  const stale = {
    ...ring,
    outline: ring.outline.map(({ x, y }, i) => ({ x, y: i === 0 ? y + 1 : y })),
  };
  expect(followCutControls(state, 'front', stale, ring.outline).editablePaths![0]).toBe(span);
});

const curve: PathNode[] = [
  { x: 0, y: 0, outgoing: { x: 34, y: 36 } },
  { x: 90, y: 24, incoming: { x: 28, y: -7 }, outgoing: { x: 20, y: -5 } },
  { x: 150, y: 0, incoming: { x: 25, y: -12 } },
];
function setup(nodes = curve, partial = false) {
  const pts = sampleNodes(nodes);
  const outline = partial ? [{ x: -12, y: 0 }, ...pts, { x: 163, y: 0 }] : pts;
  const vertices = outline.map((_, i) => String(i));
  const bindings = new Map([
    ['shoulder', vertices[0]],
    ['side', vertices.at(-1)!],
  ]);
  const path = { ...span, start: vertices[0], end: vertices.at(-1)!, nodes };
  const document = { pieces: [], removed: [], editablePaths: [path] };
  const stations = (points: Readonly<typeof pts>) =>
    points.map((pointMm, i) => ({ pointMm, vertexId: vertices[i] }));
  expect(recoverPath(path, stations(outline))).toBeDefined();
  return { document, stations, piece: { outline, vertices, bindings }, path };
}

it.each([false, true])(
  'keeps the curve editable through a graded shoulder move, partial span %s',
  (partial) => {
    const { document, stations, piece, path } = setup(curve, partial);
    const next = shiftGradeAnchor(piece, 'shoulder', { x: -2, y: 3 }, false);
    const saved = followCutControls(document, 'front', piece, next).editablePaths![0];
    const restored = recoverPath(saved, stations(next));
    expect(restored).toBeDefined();
    expect(saved.nodes).toHaveLength(path.nodes.length);
    expect(saved.nodes[1].incoming).toBeDefined();
    expect(saved.nodes[1].outgoing).toBeDefined();
    expect(document.editablePaths[0].nodes).toEqual(curve);
    expect(recoverPath({ ...saved, nodes: path.nodes }, stations(next))).toBeUndefined();
    const undone = followCutControls(
      { ...document, editablePaths: [saved] },
      'front',
      { ...piece, outline: next },
      piece.outline,
    );
    expect(recoverPath(undone.editablePaths![0], stations(piece.outline))).toBeDefined();
  },
);

it('keeps the pins and both handles when an interior station moves under a local grade', () => {
  const { document, stations, piece } = setup();
  const middle = sampleNodes(curve.slice(0, 2)).length - 1;
  piece.bindings.set('middle', piece.vertices[middle]);
  const next = shiftGradeAnchor(piece, 'middle', { x: 0, y: 4 }, false);
  const saved = followCutControls(document, 'front', piece, next).editablePaths![0];
  expect(recoverPath(saved, stations(next))).toBeDefined();
  expect(saved.nodes[1].y).toBeCloseTo(28, 5);
  expect(saved.nodes[1].incoming).toBeDefined();
  expect(saved.nodes[1].outgoing).toBeDefined();
});

it.each(['soft', 'smooth', 'linear'] as const)(
  'retains the handles for a short %s reach with fixed tangents',
  (profile) => {
    const { document, stations, piece } = setup();
    const limit = { fraction: 0.35, pin: true };
    const next = shiftGradeAnchor(piece, 'shoulder', { x: -4, y: 8 }, false, piece.outline, {
      before: { fraction: 1, pin: false },
      after: limit,
      profile,
      clockwise: true,
    });
    const saved = followCutControls(document, 'front', piece, next).editablePaths![0];
    expect(recoverPath(saved, stations(next))).toBeDefined();
    expect(saved.nodes[0].outgoing).toBeDefined();
    expect(saved.nodes.at(-1)).toEqual(curve.at(-1));
    expect(saved.nodes).toContainEqual(
      expect.objectContaining({ x: 90, y: 24, outgoing: curve[1].outgoing }),
    );
  },
);
it('rejects a collapsed span rather than losing existing handles', () => {
  const { document, piece } = setup();
  const cut = piece.outline.map(() => ({ x: 1, y: 0 }));
  expect(() => followCutControls(document, 'front', piece, cut)).toThrow(/curve/i);
  expect(document.editablePaths[0].nodes).toEqual(curve);
});
