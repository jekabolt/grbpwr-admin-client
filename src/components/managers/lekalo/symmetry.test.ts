import { materialMotion, stitchStations } from './contour-stitch';
import { contourMove } from './contour-geometry';
import { reviewContour } from './contour-review';
import { beforeAll, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { rebaseSpreadSeams } from './fullness-seams';
import { seamSpanBetweenPositions } from './seam-span';
import { applyShirtCustomSeams, resolveSide, type ShirtCustomSeam } from './sewing';
import { mirrorShirtSeam, symmetryMatch, syncSymmetryEdits, syncSymmetrySeams } from './symmetry';
import {
  applyWorkspacePattern, copyWorkspacePatternPiece, editWorkspaceOutline, syncSymmetryContours,
  saveWorkspaceBoundaries, symmetryCompatible, workspacePatternSchema, type WorkspacePatternGeometry,
} from './workspace-pieces';

const outline = [{ x: 0, y: 0 }, { x: 130, y: 0 }, { x: 160, y: 70 }, { x: 10, y: 100 }];
let draft: ShirtFixture;
let base: ShirtFixture;
let state: WorkspacePatternGeometry;
let aMirror: string;
let bMirror: string;
let seam: ShirtCustomSeam;

beforeAll(async () => {
  ({ fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000075', name: 'Symmetry QA', size: 'M',
  }));
  const bare = { removed: [], pieces: [
    { id: 'a', name: 'Body', outline },
    { id: 'b', name: 'Sleeve', outline: outline.map(({ x, y }) => ({ x: x * 0.6 + 210, y: y * 0.75 })) },
  ] };
  const clean = applyWorkspacePattern(draft, bare);
  const a = copyWorkspacePatternPiece(clean, 'a', 'Body mirror', 'x');
  const b = copyWorkspacePatternPiece(clean, 'b', 'Sleeve mirror', 'x');
  aMirror = a.id;
  bMirror = b.id;
  state = { ...bare, pieces: [...bare.pieces, a, b], symmetryLinks: [
    { a: 'a', b: a.id, sewing: true }, { a: 'b', b: b.id, sewing: true },
  ] };
  base = applyWorkspacePattern(draft, state);
  seam = {
    id: 'operation', name: 'Join', direction: 'reversed', plannedRatio: 1.15, proportional: true,
    a: seamSpanBetweenPositions(base.pieces[0]!, 3.78, 4.65)!,
    b: seamSpanBetweenPositions(base.pieces[1]!, 0.2, 0.7)!,
  };
});

it('keeps mirrored edited endpoints and supports edits from either part', () => {
  const links = state.symmetryLinks!;
  const sourceEdit = { name: 'Body', ...shirtPieceDimensions(base.pieces[0]!),
    moves: [{ vertexId: 'a:cut:0', dx: -8, dy: 5, radius: 34 }] };
  const edits = syncSymmetryEdits(base, links, {}, { a: sourceEdit }, 'a');
  const first = applyShirtPieceEdits(base, edits);
  const source = first.pieces[0]!;
  const mirror = first.pieces[2]!;
  expect(symmetryMatch(source, mirror)).toBeDefined();
  const next = syncSymmetryEdits(base, links, edits, { ...edits, [aMirror]: {
    ...edits[aMirror]!, widthMm: 165,
  } }, aMirror);
  expect(next.a?.widthMm).toBe(165);
  expect(symmetryMatch(applyShirtPieceEdits(base, next).pieces[0]!,
    applyShirtPieceEdits(base, next).pieces[2]!)).toBeDefined();
});

it('keeps mirrored inset stitch stations and their cut edits paired from either side', () => {
  const links = state.symmetryLinks!;
  const sourceEdit = { name:'Body', ...shirtPieceDimensions(base.pieces[0]!), stitchInsetMm: 7.5, moves:[] };
  const edits = syncSymmetryEdits(base,links,{}, { a: sourceEdit },'a');
  const first = applyShirtPieceEdits(base, edits);
  expect(first.stitchInsets?.get(aMirror)).toBe(7.5);
  const v=stitchStations(first,first.pieces[2]!)![0]!;
  const move=materialMotion(first,aMirror,contourMove([{vertexId:v.vertexId,dx:1,dy:1}]));
  const next=syncSymmetryEdits(base,links,edits,{...edits,[aMirror]:{...edits[aMirror]!,moves:[move]}},aMirror);
  const updated=applyShirtPieceEdits(base,next);
  expect(symmetryMatch(updated.pieces[0]!,updated.pieces[2]!)).toBeDefined();
  expect(next.a!.moves[0]!.stitch!.offsets[0]).toMatchObject({dx:-1,dy:1});
});

it('previews both linked panels for a grouped contour move', () => {
  const shape = { name: 'Body', ...shirtPieceDimensions(base.pieces[0]!), moves: [contourMove([
    { vertexId: 'a:cut:0', dx: -8, dy: 5 }, { vertexId: 'a:cut:1', dx: -3, dy: 2 },
  ])] };
  const edits = syncSymmetryEdits(base, state.symmetryLinks!, {}, { a: shape }, 'a');
  const next = applyShirtPieceEdits(base, edits);
  expect(symmetryMatch(next.pieces[0]!, next.pieces[2]!)).toBeDefined();
  const review = reviewContour(base, next, 'a', new Set());
  expect(review.pieces.has(aMirror)).toBe(true);
});

it('adds the corresponding point to the other outline and retains existing station IDs', () => {
  const selected = state.pieces[0]!;
  const edited = editWorkspaceOutline(selected, 'a:cut:1', 'split', base.pieces[0]!.sourceCenterMm, 0.31);
  const next = { ...state, pieces: [edited, ...state.pieces.slice(1)] };
  const synchronized = syncSymmetryContours(base, applyWorkspacePattern(draft, next), next, state.symmetryLinks!);
  const resolved = applyWorkspacePattern(draft, workspacePatternSchema.parse(JSON.parse(JSON.stringify(synchronized))));
  expect(resolved.pieces[2]!.contours[0].vertices).toHaveLength(5);
  expect(symmetryMatch(resolved.pieces[0]!, resolved.pieces[2]!)).toBeDefined();
  expect(resolveSide(resolved, mirrorShirtSeam(base, state.symmetryLinks!, seam)!.a).samples).toHaveLength(3);
});

it('mirrors wrapped trimmed stitches, propagates edits from the peer, and unlinks without deleting either seam', () => {
  const links = state.symmetryLinks!;
  const mirrored = mirrorShirtSeam(base, links, seam)!;
  const a = resolveSide(base, seam.a);
  const b = resolveSide(base, mirrored.a);
  const match = symmetryMatch(base.pieces[0]!, base.pieces[2]!)!;
  expect(mirrored.a.pieceId).toBe(aMirror);
  expect(mirrored.b.pieceId).toBe(bMirror);
  expect(b.lengthMm).toBeCloseTo(a.lengthMm, 7);
  expect(b.samples[0]?.x).toBeCloseTo(match.map(a.samples.at(-1)!).x, 7);
  expect(b.walkBackward).toBe(true);
  const linked = syncSymmetrySeams(base, links, [], [seam]);
  expect(applyShirtCustomSeams(base, linked).seams).toHaveLength(2);
  const edited = syncSymmetrySeams(base, links, linked, [
    linked[0]!, { ...linked[1]!, name: 'Adjusted join', plannedRatio: 1.04 },
  ]);
  expect(edited[0]!.name).toBe('Adjusted join');
  expect(edited[0]!.plannedRatio).toBe(1.04);
  const unlinked = syncSymmetrySeams(base, [], edited, edited, true);
  expect(unlinked).toHaveLength(2);
  expect(unlinked.some(({ symmetryPeer }) => symmetryPeer)).toBe(false);
  expect(syncSymmetrySeams(base, links, edited, [edited[1]!])).toEqual([]);
});

it('preserves independent sewing when a linked pattern has With sewing off', () => {
  const links = state.symmetryLinks!.map((link) => ({ ...link, sewing: false }));
  expect(syncSymmetrySeams(base, links, [], [seam])).toEqual([seam]);
});

it('protects conflicting M:N courses and an edit that would strand a mirror seam', () => {
  const links = state.symmetryLinks!;
  const linkable = { ...seam, bTail: [seamSpanBetweenPositions(base.pieces[1]!, 1.1, 1.6)!] };
  const expected = mirrorShirtSeam(base, links, linkable)!;
  const occupied = { ...expected, id: 'existing', b: expected.bTail![0]!, bTail: [expected.b] };
  expect(() => syncSymmetrySeams(base, links, [], [linkable, occupied], true)).toThrow('overlaps an existing operation');
  const pair = syncSymmetrySeams(base, links, [], [linkable]);
  expect(() => syncSymmetrySeams(base, links, pair, [{ ...pair[0]!, a: pair[1]!.b }, pair[1]!]))
    .toThrow('Turn off linked sewing');
});

it('reflects separate editable sewing boundaries and grade-only geometry edits', () => {
  const a = state.pieces[0]!, pair = state.pieces[2]!;
  const inset = [{ x: 10, y: 8 }, { x: 125, y: 8 }, { x: 145, y: 65 }, { x: 18, y: 89 }];
  const aToB = symmetryMatch(base.pieces[0]!, base.pieces[2]!)!;
  const withSewing = { ...state, pieces: state.pieces.map((entry) => entry.id === a.id ? { ...a, sewing: inset } :
    entry.id === pair.id ? { ...pair, sewing: [...inset].reverse().map(aToB.map) } : entry) };
  const prior = applyWorkspacePattern(draft, withSewing);
  const aSewing = prior.tableProjection.pieces.find(({ pieceId }) => pieceId === a.id)!.contours[1]!;
  const edited = saveWorkspaceBoundaries(withSewing, [{
    pieceId: a.id, role: 'sewing-boundary',
    points: aSewing.vertices.map(({ pointMm }, i) => i === 1 ? { ...pointMm, y: pointMm.y + 3 } : pointMm),
    vertexIds: aSewing.vertices.map(({ vertexId }) => vertexId),
  }]);
  const grade = { ...edited, pieces: edited.pieces.map((entry) => entry.id === a.id ? {
    ...entry, grades: { L: outline.map(({ x, y }) => ({ x: x * 1.1, y: y * 1.1 })) },
  } : entry) };
  const synced = syncSymmetryContours(prior, applyWorkspacePattern(draft, grade), grade, grade.symmetryLinks!, withSewing);
  const projected = applyWorkspacePattern(draft, synced);
  expect(symmetryCompatible(projected, a.id, pair.id)).toBe(true);
  expect(projected.gradeContours.get(pair.id)?.get('L')).toHaveLength(4);
  expect(synced.boundaryEdits?.filter(({ role }) => role === 'sewing-boundary')).toHaveLength(2);
});

it('keeps the physical trim endpoints after inserting matched outline points', () => {
  const edited = editWorkspaceOutline(state.pieces[0]!, 'a:cut:0', 'split', base.pieces[0]!.sourceCenterMm, 0.5);
  const next = { ...state, pieces: [edited, ...state.pieces.slice(1)] };
  const synced = syncSymmetryContours(base, applyWorkspacePattern(draft, next), next, state.symmetryLinks!);
  const updated = applyWorkspacePattern(draft, synced);
  const operation = { ...seam, a: seamSpanBetweenPositions(base.pieces[0]!, 0.2, 0.8)! };
  const previous = syncSymmetrySeams(base, state.symmetryLinks!, [], [operation]);
  const identity = (point: { x: number; y: number }) => point;
  let rebased = previous;
  for (const id of ['a', aMirror]) rebased = rebaseSpreadSeams(base, updated, rebased, id, { map: identity, mapBoundaryEndpoint: identity });
  for (const [i, op] of rebased.entries()) {
    const saved = resolveSide(updated, op.a).samples;
    const before = resolveSide(base, previous[i]!.a).samples;
    expect(saved[0]!.x).toBeCloseTo(before[0]!.x, 7);
    expect(saved.at(-1)!.x).toBeCloseTo(before.at(-1)!.x, 7);
  }
});

it('recognizes an already sewn pair with both courses traversed in reverse', () => {
  const mirrored = mirrorShirtSeam(base, state.symmetryLinks!, seam)!;
  const reverse = (span: typeof seam.a) => ({ ...span, walkBackward: span.walkBackward ? undefined : true as const });
  const peer = { ...mirrored, id: 'existing', a: reverse(mirrored.a), b: reverse(mirrored.b) };
  const linked = syncSymmetrySeams(base, state.symmetryLinks!, [], [seam, peer], true);
  expect(linked).toHaveLength(2);
  expect(linked[0]!.symmetryPeer).toBe('existing');
  expect(linked[1]!.symmetryPeer).toBe(seam.id);
});
