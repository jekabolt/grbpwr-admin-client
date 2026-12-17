import { beforeAll, describe, expect, it } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import type { PieceSizeSpec } from 'lib/pattern-import/types';
import {
  assertCutSewingPreserved,
  cutPathForGuide,
  preparePanelCut,
  spanAlongCut,
  transferCutSeams,
} from './cut-seams';
import { unfoldShirtForFitting } from './cut-on-fold';
import { readShirtDraftProject } from './draft-project';
import { shirtPatternWriteJob } from './export-pattern';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { applyShirtCustomSeams, type ShirtCustomSeam } from './sewing';
import { applyWorkspacePattern, workspaceCutPiece } from './workspace-pieces';
import { draftMSequence, draftMWorkspaceSha256 } from './shirt-m-notch-data';
import { inheritedStitching, restoredOperationOrder } from './shirt-m-notch-migration';

const outline = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 90 },
  { x: 0, y: 90 },
];
const shape = (id: string, dx: number) => ({
  id,
  name: id,
  outline: outline.map(({ x, y }) => ({ x: x + dx, y })),
});
let draft: ShirtFixture;
let fixture: ShirtFixture;
let size: PieceSizeSpec;
beforeAll(async () => {
  const project = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000037',
    name: 'Cut and sew',
    size: 'M',
  });
  draft = project.fixture;
  fixture = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [shape('front', 0), shape('back', 180)],
  });
  size = shirtPatternWriteJob(fixture, project.source).pieces[0]!.sizes[0]!;
});

describe('cut and sew', () => {
  it('extends a selected guide and creates two physically coincident stitch paths', () => {
    const guide = [
      { x: 3, y: 41 },
      { x: 49, y: 43 },
      { x: 97, y: 49 },
    ];
    const path = cutPathForGuide(guide, outline);
    expect(path[0]!.x).toBeCloseTo(0);
    expect(path.at(-1)!.x).toBeCloseTo(100);
    const { parts, stitchPath } = preparePanelCut(
      {
        ...size,
        internal: [
          {
            kind: 'internal',
            origin: 'operator',
            pts: guide,
            closed: false,
            ranges: [],
            confidence: 1,
          },
        ],
      },
      path,
      0,
    );
    expect(parts.map(({ internal }) => internal.length)).toEqual([0, 0]);
    expect(parts.reduce((sum, part) => sum + part.areaMm2, 0)).toBeCloseTo(size.areaMm2);
    const derived = parts.map((part, i) => workspaceCutPiece(`Panel ${i + 1}`, part, 1));
    const [a, b] = derived.map((part) => spanAlongCut(part, stitchPath));
    const result = applyShirtCustomSeams(
      applyWorkspacePattern(draft, { removed: [], pieces: derived }),
      [
        {
          id: 'join',
          name: 'Cut seam',
          direction: 'same',
          stitchOn: 'cut',
          a: a!,
          b: b!,
        },
      ],
    );
    const matched = pairShirtPatternSeam(result, result.seams[0]!, 10, 'cut');
    expect(matched.status).toBe('matched');
    if (matched.status !== 'matched') throw new Error(matched.message);
    expect(matched.pairs.every(({ a, b }) => dist(a.pointMm, b.pointMm) < 1e-6)).toBe(true);
  });

  it('assigns opposite-wound imported sewing paths to the correct panel', () => {
    const seam = [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 80 },
      { x: 10, y: 80 },
    ];
    const cut = preparePanelCut({ ...size, seam: [...seam].reverse() }, [
      { x: 0, y: 35 },
      { x: 50, y: 42 },
      { x: 100, y: 48 },
    ]);
    const { parts, stitchPath } = cut;
    expect(stitchPath[0]!.x).toBeCloseTo(10);
    expect(stitchPath.at(-1)!.x).toBeCloseTo(90);
    for (const [index, panel] of parts.entries()) {
      expect(panel.seam).toEqual(expect.arrayContaining([stitchPath[0], stitchPath.at(-1)]));
      expect(panel.seam!.some(({ y }) => y === 10)).toBe(panel.cut.some(({ y }) => y === 0));
      expect(() =>
        spanAlongCut(workspaceCutPiece(`Panel ${index}`, panel, 1), stitchPath),
      ).not.toThrow();
    }
  });

  it('keeps both fold edges and sews the new seam on each reflected half', () => {
    const folded: PieceSizeSpec = {
      ...size,
      fold: {
        kind: 'fold',
        origin: 'operator',
        confidence: 1,
        ranges: [],
        a: { x: 0, y: 90 },
        b: { x: 0, y: 0 },
      },
    };
    const { parts, stitchPath } = preparePanelCut(folded, [
      { x: 100, y: 44 },
      { x: 0, y: 44 },
    ]);
    expect(parts.every(({ fold }) => fold?.a.x === 0 && fold?.b.x === 0)).toBe(true);
    const derived = parts.map((part, i) => workspaceCutPiece(`Panel ${i}`, part, 1));
    const [a, b] = derived.map((part) => spanAlongCut(part, stitchPath));
    const sewn = applyShirtCustomSeams(
      applyWorkspacePattern(draft, { removed: [], pieces: derived }),
      [
        {
          id: 'join',
          name: 'Cut seam',
          direction: 'same',
          stitchOn: 'cut',
          a: a!,
          b: b!,
        },
      ],
    );
    expect(unfoldShirtForFitting(sewn).seams.map(({ id }) => id)).toEqual([
      'join',
      'join:fold-copy',
    ]);
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    expect(
      prepareFashionCraftInput(sewn, initialFashionCraftPlacements(sewn), body).seams,
    ).toHaveLength(2);
    expect(() =>
      preparePanelCut(folded, [
        { x: 50, y: 0 },
        { x: 50, y: 90 },
      ]),
    ).toThrow('at the fold');
  });

  it('transfers sewn spans across the split without changing order or original seam length', () => {
    const join: ShirtCustomSeam = {
      id: 'side',
      name: 'Side',
      direction: 'reversed',
      stitchOn: 'sewing',
      a: {
        pieceId: 'front',
        from: 'front:cut:1',
        to: 'front:cut:2',
        trim: [0.1, 0.1],
        walkBackward: true,
      },
      b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
    };
    const keep: ShirtCustomSeam = {
      ...join,
      id: 'next',
      name: 'Next',
      direction: 'same',
      a: { pieceId: 'back', from: 'back:cut:0', to: 'back:cut:1' },
      b: { pieceId: 'back', from: 'back:cut:2', to: 'back:cut:3' },
    };
    const source = applyShirtCustomSeams(fixture, [join, keep]);
    const { parts, ends } = preparePanelCut(size, [
      { x: 100, y: 44 },
      { x: 0, y: 44 },
    ]);
    const derived = parts.map((part, i) => workspaceCutPiece(`Panel ${i}`, part, 1));
    const seams = transferCutSeams(source, 'front', derived, ends, [join, keep]);
    expect(seams.map(({ id }) => id)).toEqual(['side', 'next']);
    expect(seams[0]!.aTail).toHaveLength(1);
    const saved = applyShirtCustomSeams(
      applyWorkspacePattern(draft, {
        removed: [],
        pieces: [shape('back', 180), ...derived],
      }),
      seams,
    );
    const combined = saved.seams[0]!.sideA.lengthMm + saved.seams[0]!.sideATail![0]!.lengthMm;
    expect(combined).toBeCloseTo(source.seams[0]!.sideA.lengthMm, 7);
    expect(saved.seams[0]!.sideA.walkBackward).toBe(true);
  });

  it('only recovers unedited contours and a known partial sequence in its own archive', () => {
    const source = { sha256: draftMWorkspaceSha256 };
    const seam = { operationNumber: 100 };
    expect(inheritedStitching(source, seam)).toEqual({ orderedNotches: false, finish: 'turn' });
    expect(inheritedStitching(source, { ...seam, stitchOn: 'cut' })).toBeUndefined();
    expect(inheritedStitching(draft, seam)).toBeUndefined();
    const span = { pieceId: 'side', from: 'a', to: 'b' };
    const saved: ShirtCustomSeam[] = draftMSequence.map(({ id, operation }) => ({
      id,
      name: 'side',
      a: span,
      b: span,
      direction: 'same',
      operationNumber: [100, 110, 120].includes(operation) ? operation : undefined,
    }));
    expect(
      restoredOperationOrder(source, saved).every((row) => row.operationNumber === undefined),
    ).toBe(true);
    expect(restoredOperationOrder(draft, saved)).toBe(saved);
    const changed = saved.slice().reverse();
    expect(restoredOperationOrder(source, changed)).toBe(changed);
  });

  it.each(['explicit', 'legacy'] as const)(
    'keeps %s inset stitching through an angled cut at its imported sequence',
    (kind) => {
      const inset = [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 80 },
        { x: 10, y: 80 },
      ];
      const base = kind === 'legacy' ? { ...draft, sha256: draftMWorkspaceSha256 } : draft;
      const panel = applyWorkspacePattern(base, {
        removed: [],
        pieces: [
          { ...shape('front', 0), sewing: inset },
          { ...shape('back', 180), sewing: inset.map(({ x, y }) => ({ x: x + 180, y })) },
        ],
      });
      const source = applyShirtCustomSeams(panel, [
        {
          id: 'existing',
          name: 'Existing side',
          direction: 'same',
          stitchOn: kind === 'legacy' ? undefined : 'sewing',
          a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2' },
          b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
        },
        {
          id: 'later',
          name: 'Later',
          direction: 'same',
          stitchOn: 'sewing',
          a: { pieceId: 'back', from: 'back:cut:0', to: 'back:cut:1' },
          b: { pieceId: 'back', from: 'back:cut:2', to: 'back:cut:3' },
        },
      ]);
      const cut = preparePanelCut({ ...size, seam: inset }, [
        { x: 0, y: 35 },
        { x: 100, y: 65 },
      ]);
      const derived = cut.parts.map((part, i) => workspaceCutPiece(`Panel ${i}`, part, 1));
      const revised = applyWorkspacePattern(source, { removed: ['front'], pieces: derived });
      const edits = transferCutSeams(source, 'front', derived, cut.ends, [], cut.stitchArms);
      const [a, b] = derived.map((part) => spanAlongCut(part, cut.stitchPath));
      const result = applyShirtCustomSeams(revised, [
        ...edits,
        {
          id: 'join',
          name: 'Cut seam',
          direction: 'same',
          stitchOn: 'cut',
          a: a!,
          b: b!,
        },
      ]);
      expect(result.seams.map(({ id, operationNumber }) => [id, operationNumber])).toEqual([
        ['existing', 10],
        ['later', 20],
        ['join', 30],
      ]);
      expect(() =>
        assertCutSewingPreserved(
          source,
          result,
          'front',
          derived.map(({ id }) => id),
        ),
      ).not.toThrow();
      const joined = pairShirtPatternSeam(result, result.seams[0]!, 10);
      expect(joined.status).toBe('matched');
      if (joined.status !== 'matched') throw new Error(joined.message);
      expect(joined.chainMetrics.lengthsM).toEqual([0.07, 0.07]);
      const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
      const input = prepareFashionCraftInput(result, initialFashionCraftPlacements(result), body);
      expect(input.seams.find(({ id }) => id === 'existing')!.chainMetrics?.lengthsM).toEqual([
        0.07, 0.07,
      ]);
      const withoutArms = applyShirtCustomSeams(
        revised,
        transferCutSeams(source, 'front', derived, cut.ends, []),
      );
      expect(() =>
        assertCutSewingPreserved(
          source,
          withoutArms,
          'front',
          derived.map(({ id }) => id),
        ),
      ).toThrow('shift the sewing line');
    },
  );

  it('refuses a guide whose end cannot safely reach the edge', () => {
    expect(() =>
      cutPathForGuide(
        [
          { x: 7, y: 41 },
          { x: 99, y: 43 },
        ],
        outline,
      ),
    ).toThrow('5 mm');
    expect(() =>
      preparePanelCut(size, [
        { x: 0, y: 35 },
        { x: 40, y: -3 },
        { x: 100, y: 51 },
      ]),
    ).toThrow('inside the fabric');
  });
});
