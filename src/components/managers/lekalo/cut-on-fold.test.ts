import { beforeAll, describe, expect, it } from 'vitest';
import { signedArea } from 'lib/pattern-import/write/geom';
import { cutOnFoldZipperGroups, shirtCutOnFold, unfoldShirtForFitting } from './cut-on-fold';
import { readShirtDraftProject } from './draft-project';
import { applyShirtDarts } from './darts';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { prepareFashionCraftZippers } from './fashioncraft-zippers';
import type { ShirtFixture } from './fixture';
import { applyShirtDrawnMarks, markPath, toPieceFraction } from './pattern-marks';
import { applyShirtCustomSeams, shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';
import { defaultZipper, setZipperOnRoute } from './zipper';

let sewn: ShirtFixture;
beforeAll(async () => {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000016',
    name: 'Fold test',
    size: 'M',
  });
  const outline = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 260 },
    { x: 0, y: 260 },
  ];
  const base = applyWorkspacePattern(fixture, {
    pieces: ['front', 'back'].map((id) => ({ id, name: id, outline })),
    removed: [],
  });
  const assembly = applyShirtCustomSeams(base, [
    {
      id: 'side',
      name: 'Side',
      direction: 'reversed',
      stitchOn: 'sewing',
      a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2', trim: [0.1, 0.2] },
      b: {
        pieceId: 'back',
        from: 'back:cut:3',
        to: 'back:cut:0',
        crossesOrigin: true,
        trim: [0.2, 0.1],
      },
    },
  ]);
  const seam = assembly.seams[0]!;
  const zipper = setZipperOnRoute(assembly, seam, {
    ...defaultZipper,
    installation: 'Exposed',
  })[0]![1];
  sewn = { ...assembly, seams: [{ ...seam, zipper }] };
});

const frontFold = {
  id: 'front-fold',
  pieceId: 'front',
  mode: 'cut-fold',
  points: [],
  edges: ['front:cut:3', 'front:cut:0'],
} as const;
const backFold = {
  id: 'back-fold',
  pieceId: 'back',
  mode: 'cut-fold',
  points: [],
  edges: ['back:cut:1', 'back:cut:2'],
} as const;
const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };

function width(piece: ShirtFixture['pieces'][number]) {
  const xs = piece.contours[0].vertices.map(({ pointMm }) => pointMm.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe('cut-on-fold fitting', () => {
  it('mirrors a blended dart cut and both sewing legs into the physical mesh', () => {
    const source = applyShirtDrawnMarks({ ...sewn, seams: [] }, [frontFold]);
    const piece = source.pieces.find(({ pieceId }) => pieceId === 'front')!;
    const corrected = applyShirtDarts(source, [{
      id: 'true-dart', pieceId: 'front', kind: 'edge', widthMm: 25, style: 'take-in',
      startId: 'front:cut:0', endId: 'front:cut:1', mouth: 0.5,
      tip: toPieceFraction(piece, { x: 104, y: 65 }), blend: true,
    }], true);
    const unfolded = unfoldShirtForFitting(corrected);
    const points = shirtGeneratedCut(unfolded, 'front')!;
    const xs = points.map(({ x }) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(400, 6);
    expect(unfolded.authoredDarts?.map(({ dart }) => dart.id)).toEqual(['true-dart', 'true-dart:fold-copy']);
    expect(unfolded.authoredDarts?.[1]?.left.every(({ x }) => x < 0)).toBe(true);
    const input = prepareFashionCraftInput(corrected, initialFashionCraftPlacements(corrected), body);
    expect(input.seams.map(({ operation }) => operation)).toEqual([10, 20]);
  });

  it('joins both reflected edges under one authored operation with independent physical zipper tracks', () => {
    const source = applyShirtDrawnMarks(sewn, [frontFold, backFold]);
    const plans = shirtCutOnFold(source);
    expect(source.pieces.map(width)).toEqual([200, 200]);
    expect(source.seams).toHaveLength(1);
    expect([...cutOnFoldZipperGroups(source.seams, plans)]).toEqual([
      source.seams[0]!.zipper!.group,
    ]);
    const unfolded = unfoldShirtForFitting(source);
    expect(unfolded.pieces.map(width)).toEqual([400, 400]);
    expect(unfolded.seams.map(({ operationNumber }) => operationNumber)).toEqual([10, 10]);
    const [seam, mirror] = unfolded.seams;
    expect(mirror!.zipper).toBe(seam!.zipper);
    expect(mirror!.sideA.trim).toEqual([0.2, 0.1]);
    expect(mirror!.sideA.walkBackward).toBe(true);
    expect(mirror!.sideA.lengthMm).toBeCloseTo(seam!.sideA.lengthMm);
    expect(mirror!.sideA.samples.every(({ x }) => x < 0)).toBe(true);
    expect(mirror!.sideB.samples.every(({ x }) => x > 200)).toBe(true);
    const input = prepareFashionCraftInput(source, initialFashionCraftPlacements(source), body);
    expect(input.seams.map(({ operation }) => operation)).toEqual([10, 10]);
    expect(new Set(input.seams[1]!.pairs.flat()).size).toBeGreaterThan(10);
    expect(input.seams[0]!.pairs.flat().some((i) => input.seams[1]!.pairs.flat().includes(i))).toBe(
      false,
    );
    const markers = prepareFashionCraftZippers(unfolded, input);
    expect(markers.filter(({ id }) => id.endsWith(':fold-copy'))).toHaveLength(3);
    expect(markers).toHaveLength(6);
    expect(unfoldShirtForFitting(unfolded)).toBe(unfolded);
  });

  it('unfolds a single marked panel and keeps its join to an ordinary panel on the authored side', () => {
    const source = applyShirtDrawnMarks(sewn, [frontFold]);
    const result = unfoldShirtForFitting(source);
    expect(result.pieces.map(width)).toEqual([400, 200]);
    expect(result.seams).toHaveLength(1);
    expect(cutOnFoldZipperGroups(source.seams, shirtCutOnFold(source)).size).toBe(0);
  });

  it('preserves the positions of attachments measured on the production half', () => {
    const drill = { id: 'drill', pieceId: 'front', mode: 'drill', points: [{ x: 0.2, y: 0.7 }] } as const;
    const source = applyShirtDrawnMarks(sewn, [frontFold, drill]);
    const result = unfoldShirtForFitting(source);
    expect(width(result.pieces[0]!)).toBe(400);
    expect(markPath(result, drill)).toEqual(markPath(source, drill));
  });

  it('unfolds an oblique cut edge and its inset sewing contour', () => {
    const angle = Math.PI / 6;
    function rotate(x: number, y: number) {
      return {
        x: x * Math.cos(angle) - y * Math.sin(angle),
        y: x * Math.sin(angle) + y * Math.cos(angle),
      };
    }
    const outline = [rotate(0, 0), rotate(200, 0), rotate(200, 260), rotate(0, 260)];
    const sewing = [rotate(6, 8), rotate(194, 8), rotate(194, 252), rotate(6, 252)];
    const pattern = applyWorkspacePattern(sewn, {
      removed: ['front', 'back'],
      pieces: [{ id: 'angled', name: 'Angled', outline, sewing }],
    });
    const marked = applyShirtDrawnMarks(pattern, [
      {
        id: 'angled-fold',
        pieceId: 'angled',
        mode: 'cut-fold',
        points: [],
        edges: ['angled:cut:3', 'angled:cut:0'],
      },
    ]);
    const result = unfoldShirtForFitting(marked);
    expect(
      signedArea(result.pieces[0]!.contours[0].vertices.map(({ pointMm }) => pointMm)),
    ).toBeCloseTo(104000);
    expect(signedArea(shirtStitchingContour(result, 'angled')!)).toBeCloseTo(388 * 244);
    expect(shirtStitchingContour(marked, 'angled')).toEqual(sewing);
  });

  it('keeps an internal fold line as a construction mark', () => {
    const source = applyShirtDrawnMarks(sewn, [
      {
        ...frontFold,
        edges: undefined,
        points: [
          { x: 0.5, y: 0 },
          { x: 0.5, y: 1 },
        ],
      },
    ]);
    expect(unfoldShirtForFitting(source)).toBe(source);
  });
});
