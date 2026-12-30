import { contourDependencies } from './contour-dependencies';
import { gradingLayers, layerPresets } from './grading/layers';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  beginDesk,
  draftResult,
  deskVersion,
  type GradeOrigin,
  restoreDesk,
  stageDesk,
  travelDesk,
  commitDesk,
} from './contour-session';
import { fitPair } from './contour-fit';
import { changedEdges, DraftReview } from './contour-draft';
import { seamWithinTolerance } from './contour-seams';
import { type ContourPlan, reviewContour } from './contour-review';
import { readShirtDraftProject } from './draft-project';
import { applyWorkspacePattern } from './workspace-pieces';
import { applyShirtCustomSeams } from './sewing';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdits } from './piece-edits';
import { appendContourMove, contourMove } from './contour-geometry';

async function joined(ratio = 1) {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000057',
    name: 'Three pieces',
    size: 'M',
  });
  const base = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: ['a', 'b', 'c'].map((id) => ({
      id,
      name: id,
      grades: {
        L: [
          { x: 0, y: 0 },
          { x: 104, y: 0 },
          { x: 104, y: 106 },
          { x: 0, y: 106 },
        ],
      },
      outline: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
    })),
  });
  const edge = (pieceId: string, i: number) => ({
    pieceId,
    from: pieceId + ':cut:' + i,
    to: pieceId + ':cut:' + (i + 1),
  });
  const initial = (id: string) => ({
    name: id,
    ...shirtPieceDimensions(base.pieces.find((p) => p.pieceId === id)!),
    moves: [],
  });
  function plan(edits: ShirtPieceEdits): ContourPlan {
    const candidate = applyShirtCustomSeams(applyShirtPieceEdits(base, edits), [
      {
        id: 'side',
        name: 'Side',
        direction: 'reversed',
        plannedRatio: ratio,
        a: edge('a', 1),
        b: edge('b', 1),
      },
      { id: 'top', name: 'Top', direction: 'same', a: edge('a', 2), b: edge('c', 2) },
    ]);
    return {
      candidate,
      edits,
      propose: (id, proposal) =>
        plan({ ...edits, [id]: appendContourMove(edits[id] ?? initial(id), proposal.move) }),
      adjust: (step) => {
        if (!('move' in step)) throw new Error('No notches.');
        const id = step.pieceId;
        return plan({ ...edits, [id]: appendContourMove(edits[id] ?? initial(id), step.move) });
      },
      apply: () => {
        throw new Error('A preview wrote to history.');
      },
    };
  }
  const ctx = { original: plan({}).candidate, active: 'a', skipped: new Set<string>() };
  const draft = plan({
    a: appendContourMove(initial('a'), contourMove([{ vertexId: 'a:cut:2', dx: 7, dy: 6 }])),
  });
  const review = reviewContour(ctx.original, draft.candidate, 'a', ctx.skipped);
  return {
    ctx,
    root: plan({}),
    draft: { plan: draft, review },
    side: review.seams.find((s) => s.id === 'side')!,
  };
}
describe('pair table adjustments', () => {
  it('keeps projected cutouts inside the draft silhouette', async () => {
    const { ctx, draft, side } = await joined();
    const { candidate } = draft.plan;
    const projection = candidate.tableProjection;
    const pieces = projection.pieces.map((piece) => {
      if (piece.pieceId !== ctx.active) return piece;
      const cut = piece.contours[0]!;
      const vertices = cut.vertices.map((v) => ({
        ...v,
        pointMm: { x: 25 + v.pointMm.x / 4, y: 25 + v.pointMm.y / 4 },
      }));
      const hole = { ...cut, contourId: 'opening', role: 'hole' as const, vertices };
      return { ...piece, contours: [...piece.contours, hole] };
    });
    const fixture = { ...candidate, tableProjection: { ...projection, pieces } };
    const html = renderToStaticMarkup(
      createElement(DraftReview, {
        ...ctx,
        originalChange: 'Point',
        initialSeam: side,
        history: [],
        snapshot: { ...draft, plan: { ...draft.plan, candidate: fixture } },
        name: (id: string) => id,
        navigate: () => {},
        renderSeam: () => null,
      }),
    );
    expect(html).toMatch(/data-draft-cut="a" d="M[^"]+Z M25,-25 /);
  });
  it('only hides verified seams and checks every pass against the active tolerance', async () => {
    const { ctx, draft, side } = await joined();
    const { tolerance } = draft.review;
    expect(seamWithinTolerance(side, tolerance)).toBe(false);
    const match = fitPair(ctx, draft, side, 'b', 'start').review.seams.find(
      (s) => s.id === side.id,
    )!;
    expect(seamWithinTolerance(match, tolerance)).toBe(true);
    expect(seamWithinTolerance({ ...match, row: undefined }, tolerance)).toBe(false);
    expect(
      seamWithinTolerance({ ...match, check: { ...match.check, kind: 'pair' } }, tolerance),
    ).toBe(false);
    const row = { ...match.row!, passes: [match.row!, side.row!] };
    expect(seamWithinTolerance({ ...match, row }, tolerance)).toBe(false);
    expect(seamWithinTolerance({ ...match, row }, { unit: '%', limit: 10 })).toBe(true);
  });
  it('shows both edges next to a moved point and ignores extra samples on a straight line', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(changedEdges([{ x: 0, y: 2 }, ...square.slice(1)], square)).toBe(
      'M0,-2 10,0M0,-10 0,-2',
    );
    const sampled = [square[0]!, { x: 5, y: 0 }, ...square.slice(1)];
    expect(changedEdges(sampled, square)).toBe('');
    sampled[1] = { x: 5, y: 2 };
    expect(changedEdges(square, sampled)).toBe('M0,0 10,0');
    expect(changedEdges(sampled, square)).toBe('M0,0 5,-2 10,0');
  });
  it('stages two corrections on different peers without overwriting the first one', async () => {
    const { ctx, draft, side } = await joined();
    expect(draft.review.seams).toHaveLength(2);
    const one = fitPair(ctx, draft, side, 'b', 'start');
    const two = fitPair(ctx, one, one.review.seams.find((s) => s.id === 'top')!, 'c', 'end');
    expect(two.review.seams).toHaveLength(2);
    for (const s of two.review.seams) expect(s.row!.differenceMm).toBeCloseTo(0, 2);
    expect(one.review.seams.find((s) => s.id === 'top')!.row!.differenceMm).toBeLessThan(-5);
    expect(side.row!.differenceMm).toBeLessThan(-5);
  });
  it('keeps the planned ease, and interprets the anchor in sewing order', async () => {
    const { ctx, draft, side } = await joined(1.05);
    const manual = fitPair(ctx, draft, side, 'b', 'start', 2);
    expect(manual.delta).toBeCloseTo(2);
    expect('move' in manual.step && manual.step.move.edgeLength?.anchor).toBe('end');
    const auto = fitPair(
      ctx,
      manual,
      manual.review.seams.find((s) => s.id === 'side')!,
      'b',
      'center',
    );
    const row = auto.review.seams.find((s) => s.id === 'side')!.row!;
    expect(row.b).toBeCloseTo(row.a * 1.05, 2);
  });
  it('rejects invalid magnitudes and unrelated or locked edges', async () => {
    const { ctx, draft, side } = await joined();
    for (const n of [NaN, 0, -500])
      expect(() => fitPair(ctx, draft, side, 'b', 'center', n)).toThrow();
    expect(() => fitPair(ctx, draft, side, 'c', 'end')).toThrow();
    expect(() =>
      fitPair(
        ctx,
        draft,
        { ...side, row: { ...side.row!, seam: { ...side.row!.seam, equalLength: true } } },
        'b',
        'end',
      ),
    ).toThrow();
  });
});

describe('material changes', () => {
  it('distinguishes new, missing, excluded and shape-only seams', async () => {
    const { ctx, draft } = await joined();
    const before = ctx.original;
    const one = { ...before, seams: before.seams.filter((s) => s.id !== 'top') };
    expect(reviewContour(before, one, 'a', ctx.skipped).notices).toContainEqual(
      expect.objectContaining({ id: 'top', status: 'Removed' }),
    );
    expect(reviewContour(one, before, 'a', ctx.skipped).notices).toContainEqual(
      expect.objectContaining({ id: 'top', status: 'Added' }),
    );
    expect(
      reviewContour(before, draft.plan.candidate, 'a', new Set(['side'])).notices,
    ).toContainEqual(expect.objectContaining({ id: 'side', status: 'Excluded' }));
    expect(reviewContour(before, before, 'a', ctx.skipped).changedIds.size).toBe(0);
    const piece = before.pieces.find((p) => p.pieceId === 'b')!;
    const moved = applyShirtPieceEdits(before, {
      b: appendContourMove(
        { name: 'b', ...shirtPieceDimensions(piece), moves: [] },
        contourMove([1, 2].map((i) => ({ vertexId: 'b:cut:' + i, dx: 3, dy: 0 }))),
      ),
    });
    expect(reviewContour(before, moved, 'a', ctx.skipped).changedIds).toEqual(new Set(['b']));
  });
  it('includes a mark-only dependency and does not claim another size was checked', async () => {
    const { ctx } = await joined();
    const mark = {
      pieceId: 'b',
      id: 'n',
      mode: 'notch' as const,
      points: [{ x: 1, y: 0.3 }],
      edges: ['b:cut:1', 'b:cut:2'] as const,
      edgeFraction: 0.3,
    };
    const before = {
      ...ctx.original,
      authoredPatternMarks: [mark],
      gradeContours: new Map([['b', new Map([['L', [{ x: 1, y: 0 }]]])]]),
    };
    const review = reviewContour(
      before,
      { ...before, authoredPatternMarks: [{ ...mark, edgeFraction: 0.5 }] },
      'a',
      ctx.skipped,
    );
    expect([...review.changedIds]).toEqual(['b']);
    expect([...review.marked]).toEqual(['b']);
    expect([...review.otherSizes]).toEqual(['L']);
  });
});

it('replays a multi-piece draft without rewriting a supplier grade, rejects stale commits and branches after undo', async () => {
  const { ctx, root } = await joined();
  const grade = JSON.stringify(ctx.original.gradeContours.get('b')?.get('L'));
  const session = beginDesk(ctx.original, root);
  const a = {
    pieceId: 'a',
    proposal: { move: contourMove([{ vertexId: 'a:cut:2', dx: 7, dy: 6 }]) },
  };
  const first = stageDesk(session, [a]);
  const review = reviewContour(ctx.original, first.plan.candidate, 'a', ctx.skipped);
  const fit = fitPair(
    ctx,
    { plan: first.plan, review },
    review.seams.find((s) => s.id === 'side')!,
    'b',
    'start',
  );
  const second = stageDesk(first, [fit.step]);
  const restored = travelDesk(second, false);
  expect(restored.plan.edits).toEqual(first.plan.edits);
  expect(travelDesk(restored, true).plan.edits).toEqual(second.plan.edits);
  expect(stageDesk(restored, [a]).future).toEqual([]);
  expect(JSON.stringify(second.plan.candidate.gradeContours.get('b')?.get('L'))).toEqual(grade);
  expect(review.otherSizes.has('L')).toBe(true);
  expect(() => commitDesk(second, { ...ctx.original })).toThrow('changed');
  expect(() => commitDesk(second, ctx.original)).toThrow('A preview wrote to history.');
  const commits: unknown[] = [];
  const staged = {
    ...second,
    plan: {
      ...second.plan,
      apply: (arg?: unknown) => {
        commits.push(arg);
      },
    },
  };
  commitDesk(staged, ctx.original, 'desk version');
  commitDesk(staged, ctx.original);
  expect(commits).toEqual([{ draft: 'desk version' }, undefined]);
  const mixed = {
    ...staged,
    past: [
      ...staged.past,
      { pieceId: 'a', operation: { kind: 'delete' as const, key: 'a:cut:2' } },
    ],
  };
  expect(() => commitDesk(mixed, ctx.original, 'next')).toThrow('separately');
  expect(commits).toHaveLength(2);
  const notch = {
    pieceId: 'a',
    operation: { kind: 'notch' as const, id: crypto.randomUUID(), at: { x: 1, y: 2 } },
  };
  expect(() =>
    commitDesk({ ...staged, past: [...staged.past, notch] }, ctx.original, 'next'),
  ).toThrow('separately');
  commitDesk({ ...staged, past: [notch] }, ctx.original, 'notch draft');
  const measured = {
    ...notch,
    operation: {
      ...notch.operation,
      reference: {
        edges: ['a:cut:1', 'a:cut:2'] as [string, string],
        distance: { from: 'start' as const, mm: 35 },
      },
    },
  };
  expect(() =>
    commitDesk({ ...staged, past: [...staged.past, measured] }, ctx.original, 'next'),
  ).toThrow('Review the notch at 35 mm');
  expect(commits).toEqual([{ draft: 'desk version' }, undefined, { draft: 'notch draft' }]);
  // A draft may only revise a notch it placed itself on this piece and route.
  const reference = measured.operation.reference;
  const revision = {
    pieceId: 'a',
    operation: {
      ...measured.operation,
      kind: 'revise-notch' as const,
      previous: 35,
      reference: { ...reference, distance: { ...reference.distance, mm: 40 } },
    },
  };
  const added = { ...session, past: [measured] };
  expect(() => stageDesk(session, [revision])).toThrow('Select the notch');
  expect(() => stageDesk(added, [{ ...revision, pieceId: 'b' }])).toThrow('Select the notch');
  for (const patch of [
    { previous: 33 },
    { id: crypto.randomUUID() },
    { reference },
    {
      reference: {
        ...revision.operation.reference,
        edges: ['a:cut:2', 'a:cut:1'] as [string, string],
      },
    },
    { reference: { ...reference, distance: { mm: 40, from: 'end' as const } } },
    {
      reference: {
        ...reference,
        distance: { mm: 40, from: 'start' as const, stitching: true as const },
      },
    },
  ]) {
    expect(() =>
      stageDesk(added, [{ ...revision, operation: { ...revision.operation, ...patch } }]),
    ).toThrow('Select the notch');
  }
  const removed = {
    pieceId: 'a',
    operation: { kind: 'remove-notch' as const, id: measured.operation.id },
  };
  expect(() => stageDesk({ ...added, past: [measured, removed] }, [revision])).toThrow(
    'Select the notch',
  );
  expect(() => stageDesk({ ...added, past: [measured, revision] }, [revision])).toThrow(
    'Select the notch',
  );
});

it('flags a translated edge even if both lengths match', async () => {
  const { ctx, root } = await joined();
  const translated = root.propose!('b', {
    move: contourMove([1, 2].map((i) => ({ vertexId: 'b:cut:' + i, dx: 3, dy: 0 }))),
  });
  const review = reviewContour(ctx.original, translated.candidate, 'a', ctx.skipped);
  expect(review.notices).toContainEqual(
    expect.objectContaining({ id: 'side', status: 'Shape changed' }),
  );
  expect(review.changedIds).toEqual(new Set(['b']));
});
it('restores the checked grade and display settings even when saved object keys changed order', async () => {
  const { ctx, root } = await joined();
  const origin: GradeOrigin = {
    pieceId: 'a',
    vertex: 'a:cut:2',
    point: 'P3',
    projectSize: ctx.original.projection.sizeToken,
    size: 'L',
    view: {
      mode: 'step',
      dimension: 'size',
      edit: true,
      rules: true,
      lens: false,
      zoom: 8,
      stack: { kind: 'xy', anchor: 'P3' },
    },
  };
  const state = stageDesk(beginDesk(ctx.original, root), [
    { pieceId: 'a', proposal: { move: contourMove([{ vertexId: origin.vertex, dx: 1, dy: 0 }]) } },
    { pieceId: 'a', proposal: { move: contourMove([{ vertexId: origin.vertex, dx: 0, dy: 2 }]) } },
  ]);
  const earlier = travelDesk(state, false);
  const saved = {
    version: deskVersion('v1', origin),
    origin,
    active: 'a',
    past: earlier.past,
    future: earlier.future,
    result: draftResult(earlier.plan),
  };
  const replay = (data: unknown) => restoreDesk(JSON.stringify(data), ctx.original, root, 'v1');
  const restored = replay(saved);
  expect(restored.origin).toEqual(origin);
  const display = {
    layers: layerPresets.check,
    restoreLayers: gradingLayers,
    grid: false,
    isolation: 'pair' as const,
    partner: 'b',
    shown: [origin.projectSize],
    restore: { active: 'L', visible: [origin.projectSize, 'L'] },
  };
  const ruler = { side: 'before' as const, stitching: true, mm: 45 };
  const measured = {
    ...origin,
    size: origin.projectSize,
    view: { ...origin.view, display, ruler },
  };
  const kept = { ...saved, version: deskVersion('v1', measured), origin: measured };
  expect(replay(kept).origin).toEqual(measured);
  const altered = (change: object) =>
    replay({
      ...kept,
      origin: { ...measured, view: { ...measured.view, display: { ...display, ...change } } },
    });
  expect(() => altered({ grid: true })).toThrow('changed');
  expect(() => altered({ layers: { ...gradingLayers, cut: 'bad' } })).toThrow('Invalid');
  expect(() => altered({ layers: { ...gradingLayers, unrecognized: 'off' } })).toThrow();
  expect(() => altered({ layers: { cut: 'pick' } })).toThrow();
  for (const change of [{ side: 'after' }, { stitching: false }, { mm: 60 }]) {
    const view = { ...measured.view, ruler: { ...ruler, ...change } };
    expect(() => replay({ ...kept, origin: { ...measured, view } })).toThrow('changed');
  }
  expect(travelDesk(restored.state, true).plan.edits).toEqual(state.plan.edits);
  expect(() => replay({ ...saved, origin: undefined })).toThrow('changed');
  expect(() => replay({ ...saved, origin: { ...origin, point: 'P1' } })).toThrow('changed');
  expect(() =>
    replay({ ...saved, origin: { ...origin, view: { ...origin.view, zoom: 0 } } }),
  ).toThrow('Invalid');
  const wrong = { ...origin, projectSize: 'wrong' };
  expect(() => replay({ ...saved, origin: wrong, version: deskVersion('v1', wrong) })).toThrow(
    'working piece',
  );
  const { name, ...rest } = earlier.plan.edits!.a;
  const reorder: ContourPlan = {
    ...earlier.plan,
    edits: { a: { ...rest, name } },
  };
  expect(draftResult(reorder, true)).not.toBe(draftResult(earlier.plan, true));
  expect(replay({ ...saved, result: draftResult(reorder) }).origin).toEqual(origin);
  const old = {
    ...saved,
    origin: undefined,
    version: 'v1',
    result: draftResult(earlier.plan, true),
  };
  expect(replay(old).state.past).toEqual(earlier.past);
  const moves = [earlier.plan.edits!.a.moves[0], state.plan.edits!.a.moves[0]];
  const result = () =>
    draftResult({
      ...state.plan,
      edits: { a: { ...state.plan.edits!.a, moves } },
    });
  const initial = result();
  moves.reverse();
  expect(result()).not.toBe(initial);
});

it('restores a long history and redo branch, rejecting stale checks and altered commands', async () => {
  const { ctx, root } = await joined();
  const step = {
    pieceId: 'a',
    proposal: { move: contourMove([{ vertexId: 'a:cut:2', dx: 0.01, dy: 0 }]) },
  };
  const state = stageDesk(beginDesk(ctx.original, root), Array(110).fill(step));
  expect(state.checkpoints.size).toBeLessThanOrEqual(6);
  const earlier = travelDesk(state, false);
  const saved = {
    version: 'v1',
    active: 'a',
    past: earlier.past,
    future: earlier.future,
    result: draftResult(earlier.plan),
  };
  const raw = JSON.stringify(saved);
  const restored = restoreDesk(raw, ctx.original, root, 'v1');
  expect(travelDesk(restored.state, true).plan.edits).toEqual(state.plan.edits);
  expect(() => restoreDesk(raw, ctx.original, root, 'v2')).toThrow('changed');
  expect(() => restoreDesk(raw.replace('0.01', '0.02'), ctx.original, root, 'v1')).toThrow(
    'differs',
  );
  expect(() => restoreDesk(raw.replace('0.01', 'null'), ctx.original, root, 'v1')).toThrow(
    'Invalid',
  );
  let branch = state;
  for (let i = 0; i < 30; i++) branch = travelDesk(branch, false);
  const after = stageDesk(branch, [
    { pieceId: 'b', proposal: { move: contourMove([{ vertexId: 'b:cut:2', dx: 1, dy: 1 }]) } },
  ]);
  expect(after.future).toEqual([]);
  expect(travelDesk(after, false).plan.edits).toEqual(branch.plan.edits);
});
it('reports a changed measurement and blocks the loss of its anchor only when previously resolved', async () => {
  const { ctx, draft } = await joined();
  const anchor = {
    kind: 'outline' as const,
    pieceId: 'a',
    line: 'cut' as const,
    from: 'a:cut:1',
    to: 'a:cut:2',
    ratio: 0,
  };
  const pom = {
    id: 'width',
    code: 'W',
    name: 'Width',
    parts: [{ a: anchor, b: { ...anchor, ratio: 1 }, mode: 'straight' as const }],
  };
  const next = draft.plan.candidate;
  const effects = contourDependencies(ctx.original, next, [pom]);
  const width = effects.find((e) => e.measurement?.id === 'width');
  expect(width).toMatchObject({
    pieceId: 'a',
    label: 'Width',
    measurement: { before: 100, name: 'Width', segments: [{ pieceId: 'a' }] },
  });
  expect(width?.measurement?.after).not.toBe(100);
  const missing = {
    ...next,
    pieces: next.pieces.map((p) =>
      p.pieceId !== 'a'
        ? p
        : {
            ...p,
            contours: p.contours.map((c) => ({
              ...c,
              vertices: c.vertices.map((v) =>
                v.vertexId === anchor.from ? { ...v, vertexId: 'missing' } : v,
              ),
            })),
          },
    ),
  } as typeof next;
  expect(contourDependencies(ctx.original, missing, [pom]).some((e) => e.blocked)).toBe(true);
  expect(contourDependencies(missing, missing, [pom])).toEqual([]);
});
