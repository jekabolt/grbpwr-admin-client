import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { distanceToPolyline, pathOf, pointInRing } from 'lib/grade-map/geom';
import { readShirtDraftProject } from './draft-project';
import { makeShirtTechPack } from './export-tech-pack';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { authoredFlatStitch, edgeFlatStitch } from './flat-stitch-notation';
import { prepareLekaloShirtFixture } from './fixture';
import {
  applyShirtFasteners, canonicalPlacketFasteners, canonicalPlacketMarks,
  effectiveShirtFasteners, fastenerPoint, readShirtFasteners,
} from './fasteners';
import { neighboringButtonSpacing, prepareFastenerSlide } from './fastener-slide';
import { shirtPatternWriteJob } from './export-pattern';
import { planAuthoredYoke } from './fashioncraft-authored-yoke';
import { applyShirtDrawnMarks } from './pattern-marks';
import { applyShirtPieceEdits, readShirtPieceEdits } from './piece-edits';
import { readShirtConstructionEdits } from './shirt-construction-edits';
import { readShirtReference } from './shirt-reference';
import { applyShirtCustomSeams } from './sewing';
import { stitchDefaults } from './stitch-finish';
import { prepareTopstitches } from './topstitch';
import type { ShirtClothFrame, ShirtPlacement } from './simulation';
import { flatCaption, flatPaths, flatStitchLegend, shirtFlatsSvg, shirtTechFlats, techPackFlats } from './tech-flats';
import { applyWorkspacePattern, readWorkspacePattern } from './workspace-pieces';

vi.mock('components/managers/tech-card/assembly-print/paper-pdf', () => ({
  paperFontData: async () => ({ regular: '', bold: '' }),
  registerPaperFonts: () => 'helvetica',
}));

const rectangle = (x: number, y: number, width: number, height: number) => [
  { x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height },
];

async function setup() {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000001', name: 'Flats test', size: 'M',
  });
  const pieceId = 'panel';
  const fixture = applyWorkspacePattern(draft, { removed: [], pieces: [
    { id: pieceId, name: pieceId, outline: rectangle(0, 0, 200, 300) },
  ] });
  const placement: ShirtPlacement = {
    pieceId, sourceOriginM: [0, 0, 0], translationM: [0, 0, 0],
    rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  };
  return { fixture, placements: [placement] };
}

function cloth(isCurrent = () => true): ShirtClothFrame {
  const quad = (x: number, y: number, w: number, h: number, z: number) =>
    [0, 1, 2, 0, 2, 3].flatMap((i) => {
      const point = rectangle(x, y, w, h)[i]!;
      return [point.x, point.y, z];
    });
  const range = (patternPieceId: string, triangleOffset: number) =>
    ({ patternPieceId, triangleOffset, triangleCount: 2, color: 0 });
  return {
    positionsM: new Float32Array([
      ...quad(0, 0, 0.2, 0.3, 0.05), ...quad(0, 0, 0.2, 0.3, -0.05),
      ...quad(0.13, 0.12, 0.05, 0.08, 0.055),
    ]),
    ranges: [range('front', 0), range('back', 2), range('pocket', 4)],
    threadSegmentsM: new Float32Array([0.03, 0.18, 0.051, 0.09, 0.18, 0.051]),
    frameNumber: 1, maximumSeamGapMm: 0, seamPairsForOperation: () => new Float32Array(), isCurrent,
  };
}

it('projects only visible construction and stitches, without showing mesh triangles', async () => {
  const { fixture, placements } = await setup();
  const flats = shirtTechFlats(fixture, placements, cloth())!;
  expect(flats.source).toBe('drape');
  expect(flats.front.map(({ kind }) => kind)).toEqual(['outline', 'seam', 'stitch']);
  expect(flats.back.map(({ kind }) => kind)).toEqual(['outline']);
  expect(flats.front.find(({ kind }) => kind === 'seam')!.points[0]!.x).toBeGreaterThan(flats.width / 2);
  expect(shirtFlatsSvg(flats, false)).not.toContain('data-line="stitch"');
  expect(shirtFlatsSvg(flats, true)).toContain('data-line="stitch"');
  expect(shirtTechFlats(fixture, placements, cloth(() => false))?.source).toBe('placement');
});

it('keeps the pieces preview vector-based for an unsewn draft', async () => {
  const { fixture, placements } = await setup();
  const { blob } = await makeShirtTechPack(fixture, { placements }, ['Overview', 'Flats'], 'mm');
  const pdf = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  const content = [...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((match) =>
    inflateSync(Buffer.from(match[1]!, 'latin1')).toString(),
  ).join('\n');
  expect(content).toContain('(Front) Tj');
  expect(content).toContain('(Back) Tj');
  expect(content).toContain('Placement preview');
  expect(content.match(/^S$/gm)?.length).toBe(2);
  expect(pdf).not.toContain('/Subtype /Image');
});

it('carries real Topstitch, Bartack and Overlock types through the fitted thread preview', async () => {
  const { fixture, placements } = await setup();
  const top = { id: 'topstitch', pieceId: 'panel', points: [{ x: 25, y: 80 }, { x: 140, y: 80 }], stitchMm: 3, finish: stitchDefaults };
  const bartack = {
    ...top, id: 'bartack', points: [{ x: 120, y: 30 }, { x: 120.5, y: 31 }, { x: 121, y: 30 }],
    stitchMm: 1, finish: { ...stitchDefaults, technique: 'Bartack' as const },
  };
  const geometry = {
    ...fixture,
    authoredTopstitches: [top, bartack],
    authoredEdgeStitches: new Map([['panel', [{
      kind: 'overlock-three' as const, needle: false,
      points: [{ x: 7, y: 10 }, { x: 4, y: 12 }, { x: 7, y: 14 }],
    }]]]),
  };
  const input = prepareFashionCraftInput(geometry, initialFashionCraftPlacements(geometry), {
    bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12),
  });
  const prepared = prepareTopstitches(geometry, input);
  expect(prepared.ranges.map(({ stitch }) => stitch.label)).toEqual(['Topstitch', 'Bartack', 'Overlock · 3 threads']);
  expect(prepared.ranges[1]!.segmentCount).toBe(2);
  expect(prepared.ranges[2]!.segmentOffset + prepared.ranges[2]!.segmentCount).toBe(prepared.anchors.length / 2);
  expect(flatStitchLegend(shirtTechFlats(geometry, placements)!)).toEqual([
    authoredFlatStitch(bartack.finish), edgeFlatStitch('overlock-three'), authoredFlatStitch(top.finish),
  ]);

  const withFinish = applyShirtCustomSeams(geometry, [{
    id: 'outside', name: 'Side & <under>', operationNumber: 20, direction: 'same',
    a: { pieceId: 'panel', from: 'panel:cut:0', to: 'panel:cut:1' },
    b: { pieceId: 'panel', from: 'panel:cut:1', to: 'panel:cut:2' },
    finish: { kind: 'overlocked', allowances: 'keep' },
  }]);
  const frame: ShirtClothFrame = {
    ...cloth(),
    threadSegmentsM: new Float32Array([
      0.03, 0.18, 0.051, 0.09, 0.18, 0.051,
      0.06, 0.12, 0.051, 0.0602, 0.12, 0.051,
      0.015, 0.03, 0.051, 0.017, 0.04, 0.051,
    ]),
    threadStitches: prepared.ranges.map(({ stitch }, index) => ({ segmentOffset: index, segmentCount: 1, stitch })),
    seamPairsForOperation: () => Float32Array.from(
      Array.from({ length: 10 }, (_, i) => [0.06, 0.15 + i * 0.01, 0.05, 0.065, 0.15 + i * 0.01, 0.05]).flat(),
    ),
  };
  const flats = shirtTechFlats(withFinish, placements, frame)!;
  expect(flatStitchLegend(flats).map(({ label }) => label)).toEqual(['Bartack', 'Overlock · 3 threads', 'Topstitch']);
  expect(flats.back.some(({ stitch }) => stitch)).toBe(false);
  expect(flats.finishMarks.front).toHaveLength(1);
  expect(flats.finishMarks.back).toHaveLength(0);
  expect(flats.front.filter(({ kind }) => kind === 'seam')).toHaveLength(1);
  expect(flats.front.find(({ kind }) => kind === 'seam')!.points[0]!.x).toBeLessThan(flats.width / 2);
  expect(flats.back.some(({ kind }) => kind === 'seam')).toBe(false);
  expect(shirtFlatsSvg(flats, true)).toContain('Side &amp; &lt;under&gt;');
  expect(shirtFlatsSvg(flats, false)).not.toContain('Overlocked seam');

  const { blob } = await makeShirtTechPack(withFinish, { placements }, ['Flats']);
  const content = pdfStreams(await blob.arrayBuffer());
  expect(content).toContain('A front and back layout is unavailable for this sewing setup.');
  expect(content).not.toContain('(Front) Tj');
});

function pdfStreams(bytes: ArrayBuffer) {
  const pdf = Buffer.from(bytes).toString('latin1');
  return [...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((match) =>
    inflateSync(Buffer.from(match[1]!, 'latin1')).toString(),
  ).join('\n');
}

const originalPath = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!originalPath)('assembles the actual shirt from seams, with the overlap and hem in SVG and PDF', async () => {
  const source = await readFile(originalPath!);
  const base = await prepareLekaloShirtFixture(Uint8Array.from(source).buffer);
  const originals = canonicalPlacketFasteners(base);
  const original = originals[1]!;
  const slide = prepareFastenerSlide(base, original, 'b');
  const gaps = neighboringButtonSpacing(base, original, originals);
  const nudged = slide.nudge(1)!;
  const nudgedGaps = neighboringButtonSpacing(base, nudged, originals);
  expect(nudgedGaps.above!).toBeCloseTo(gaps.above! - 1, 5);
  expect(nudgedGaps.below!).toBeCloseTo(gaps.below! + 1, 5);
  for (const side of ['a', 'b'] as const) {
    const before = fastenerPoint(base, original[side]);
    const after = fastenerPoint(base, nudged[side]);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeCloseTo(1, 5);
  }
  expect(slide.nudge(10_000)).toBeUndefined();
  const movedPair = slide.move(slide.constrain({ x: slide.origin.x + 20, y: slide.origin.y + 5 }));
  const withMovedPair = applyShirtFasteners(base, [movedPair]);
  expect(effectiveShirtFasteners(withMovedPair)).toEqual(originals.map((pair) =>
    pair.id === movedPair.id ? movedPair : pair));
  for (const side of ['a', 'b'] as const) {
    const before = fastenerPoint(base, original[side]);
    const after = fastenerPoint(withMovedPair, movedPair[side]);
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.y - before.y).toBeCloseTo(5, 3);
  }
  const exportJob = shirtPatternWriteJob(withMovedPair, { fileName: 'shirt.dxf', bytes: Uint8Array.from(source).buffer });
  for (const side of ['a', 'b'] as const) {
    const { pieceId } = original[side];
    const originalMark = canonicalPlacketMarks(base, pieceId)[1]!;
    const size = exportJob.pieces.find(({ identity }) => identity === pieceId)!.sizes[0]!;
    expect(size.drills).not.toContain(originalMark);
    const point = fastenerPoint(withMovedPair, movedPair[side]);
    if (side === 'a') expect(size.drills.some(({ at }) => at.x === point.x && at.y === point.y)).toBe(true);
    else expect(size.internal.some(({ label }) => label === movedPair.name + ' buttonhole')).toBe(true);
  }
  const movedFlats = techPackFlats(withMovedPair, { placements: [] })!;
  expect(movedFlats.front.filter(({ kind }) => kind === 'hardware')).toHaveLength(originals.length);

  const cuff = base.pieces.find(({ pieceId }) => pieceId === 'SL_R')!.cameraMm;
  const front = base.pieces.find(({ pieceId }) => pieceId === 'FP_R')!.cameraMm;
  const fixture = {
    ...base,
    authoredTopstitches: [{
      id: 'flats-topstitch', pieceId: 'FP_R', finish: stitchDefaults, stitchMm: 3,
      points: [{ x: front.minX + 80, y: front.minY + 45 }, { x: front.maxX - 40, y: front.minY + 45 }],
    }, {
      id: 'flats-bartack', pieceId: 'FP_R', finish: { ...stitchDefaults, technique: 'Bartack' as const }, stitchMm: 1,
      points: [{ x: front.minX + 85, y: front.minY + 250 }, { x: front.minX + 92, y: front.minY + 250 }],
    }],
    authoredEdgeStitches: new Map([['SL_R', [{
      kind: 'overlock-three' as const, needle: false,
      points: [{ x: cuff.maxX - 75, y: cuff.minY + 10 }, { x: cuff.maxX - 72, y: cuff.minY + 12 }],
    }]]]),
  };
  const flats = techPackFlats(fixture, { placements: [] })!;
  expect(flats.source).toBe('pattern');
  const moved = initialFashionCraftPlacements(fixture)
    .map((placement): ShirtPlacement => ({ ...placement, translationM: [4, -5, 6] }));
  expect(techPackFlats(fixture, { placements: moved })).toEqual(flats);

  const silhouette = (side: 'front' | 'back') => {
    const paths = flats[side].filter(({ kind }) => kind === 'outline');
    expect(paths).toHaveLength(1);
    const points = paths[0]!.points;
    expect(points[0]).toEqual(points.at(-1));
    return points;
  };
  const frontOutline = silhouette('front'), rearOutline = silhouette('back');
  expect(flats.constructionIssues).toEqual([]);
  expect(flatPaths(flats.back, false).map(({ construction }) => construction))
    .toEqual(expect.arrayContaining(['Back pleat', 'Pleat return', 'Hem fold']));
  for (const limit of [Math.min, Math.max]) {
    expect(Math.abs(limit(...frontOutline.map(({ x }) => x)) -
      limit(...rearOutline.map(({ x }) => x)))).toBeLessThan(1.5);
  }
  const placket = flats.front.filter(({ construction, points }) =>
    construction === 'Front overlap' && points.length === 2 && Math.abs(points[0]!.x - flats.width / 2) < 20 &&
    Math.abs(points[0]!.x - points[1]!.x) < 0.01 && Math.abs(points[0]!.y - points[1]!.y) > flats.height * 0.65);
  expect(placket).toHaveLength(2);
  expect(placket[0]!.points[0]!.x).toBeLessThan(flats.width / 2);
  expect(placket[1]!.points[0]!.x).toBeGreaterThan(flats.width / 2);
  expect(flats.back.some(({ construction, points }) => construction === 'Hem fold' &&
    points.every(({ y }) => y > flats.height * 0.90))).toBe(true);
  expect(flatStitchLegend(flats).map(({ label }) => label)).toEqual([
    'Bartack', 'Overlock · 3 threads', 'Topstitch',
  ]);
  const svg = shirtFlatsSvg(flats, true);
  expect(svg).toContain('From patterns and sewing');
  expect(svg).toContain('data-stitch="Overlock · 3 threads"');
  expect(shirtFlatsSvg(flats, false)).not.toContain('data-line="stitch"');

  const { blob } = await makeShirtTechPack(fixture, { placements: [] }, ['Flats']);
  const bytes = await blob.arrayBuffer();
  const content = pdfStreams(bytes);
  for (const text of ['Front', 'Back', 'From patterns and sewing', 'Bartack', 'Topstitch'])
    expect(content).toContain(`(${text}) Tj`);
  expect(Buffer.from(bytes).toString('latin1')).not.toContain('/Subtype /Image');
}, 30_000);

it('checks the saved Layer assembly project against its sewn back, not a canonical substitute', async () => {
  const page = await readFile(new URL('./open-layer-assembly-d675805e.html', import.meta.url), 'utf8');
  const payload = page.match(/^const \{project, items\} = (.+);$/m)?.[1];
  expect(payload).toBeTruthy();
  const { project: draft, items } = JSON.parse(payload!) as {
    project: Parameters<typeof readShirtDraftProject>[0];
    items: Record<string, string>;
  };
  const saved = new Map(Object.entries(items));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  try {
    const { fixture: source } = await readShirtDraftProject(draft);
    const workspace = applyWorkspacePattern(source, readWorkspacePattern(source));
    const base = applyShirtPieceEdits(workspace, readShirtPieceEdits(workspace));
    const { seams, marks } = readShirtConstructionEdits(base);
    const fixture = applyShirtFasteners(
      applyShirtDrawnMarks(applyShirtCustomSeams(base, seams), marks), readShirtFasteners(base),
    );
    const shirtReference = readShirtReference(workspace)!;
    const project = { placements: [], shirtReference };
    const flats = techPackFlats(fixture, project)!;
    expect(fixture.canonicalShirt).toBe(false);
    expect(flats.constructionIssues).toEqual([]);

    const id = (role: 'BP' | 'BP_1' | 'BP_2') => shirtReference.find((entry) => entry.role === role)!.pieceId;
    const expected = planAuthoredYoke(fixture, { yoke: id('BP'), back: id('BP_1'), facing: id('BP_2') })!.finishedPattern!;
    expect(expected.plan.pleat.intakeMm).toBeCloseTo(50.206, 2);
    const back = flatPaths(flats.back, false);
    const outline = back.find(({ kind }) => kind === 'outline')!.points;
    const crease = back.find(({ construction }) => construction === 'Back pleat')!.points;
    const underside = back.find(({ construction }) => construction === 'Pleat return')!.points;
    const hem = back.find(({ construction, points }) =>
      construction === 'Hem fold' && points.every(({ y }) => y > flats.height * 0.92))!.points;
    expect(hem.length).toBeGreaterThanOrEqual(2);
    expect(hem[0]!.x).toBeLessThan(flats.width * 0.29);
    expect(hem.at(-1)!.x).toBeGreaterThan(flats.width * 0.71);
    for (const point of hem) {
      expect(pointInRing(point, outline)).toBe(true);
      expect(distanceToPolyline(point, outline, false)).toBeGreaterThan(2);
    }
    const yoke = back.find(({ kind, points }) => kind === 'seam' &&
      distanceToPolyline(crease[0]!, points, false) < 0.1);
    expect(yoke).toBeTruthy();
    for (const point of [yoke!.points[0]!, yoke!.points.at(-1)!]) {
      const connected = back.some(({ kind, points }) =>
        kind === 'seam' && points !== yoke!.points && distanceToPolyline(point, points, false) < 0.30);
      expect(connected).toBe(true);
    }
    expect(distanceToPolyline(crease.at(-1)!, outline, false)).toBeLessThan(0.7);
    expect(underside[0]!.x - crease[0]!.x).toBeGreaterThan(8);
    expect(underside.at(-1)).toEqual(crease.at(-1));
    expect(flats.front.filter(({ construction }) => construction === 'Collar stand')).toHaveLength(2);
    expect(flats.front.filter(({ construction }) => construction === 'Collar roll')).toHaveLength(1);
    const opening = flats.front.filter(({ construction }) => construction === 'Collar stand');
    const rails = flats.front.filter(({ construction }) => construction === 'Front overlap' || construction === 'Placket underlap');
    expect(rails.map(({ construction }) => construction).sort()).toEqual(['Front overlap', 'Placket underlap']);
    expect(rails.map(({ points }) => points[0])).toEqual(opening.map(({ points }) => points.at(-1)));
    const silhouette = flats.front.find(({ kind }) => kind === 'outline')!.points;
    const armholes = flats.front.filter(({ kind, points }) =>
      kind === 'seam' && Math.abs(points[0]!.x - flats.width / 2) > 85 && points.length > 10);
    expect(armholes).toHaveLength(2);
    for (const { points } of armholes) {
      expect(distanceToPolyline(points.at(-1)!, silhouette, false)).toBeLessThan(0.1);
      expect(distanceToPolyline(points[0]!, silhouette, false)).toBeLessThan(0.35);
    }
    const sleeve = armholes.find(({ points }) => points[0]!.x < flats.width / 2)!.points;
    const cuffIndex = silhouette.findIndex((point) => point.x === Math.min(...silhouette.map(({ x }) => x)));
    const cuffStart = silhouette[cuffIndex]!, cuffEnd = silhouette[cuffIndex + 1]!;
    const cuffWidth = Math.hypot(cuffStart.x - cuffEnd.x, cuffStart.y - cuffEnd.y);
    const underarmWidth = Math.abs(armholes[0]!.points.at(-1)!.x - armholes[1]!.points.at(-1)!.x);
    const hemY = Math.max(...silhouette.map(({ y }) => y));
    const hemPoints = silhouette.filter(({ y }) => y > hemY - 0.8);
    const hemWidth = Math.max(...hemPoints.map(({ x }) => x)) - Math.min(...hemPoints.map(({ x }) => x));
    // The hem is still narrower, with less taper in the orthographic drawing.
    expect(hemWidth / underarmWidth).toBeGreaterThan(0.93);
    expect(hemWidth / underarmWidth).toBeLessThan(0.98);
    const railWidth = Math.abs(rails[0]!.points[0]!.x - rails[1]!.points[0]!.x);
    // A sewn sleeve presents a projected section of its 388 mm net opening.
    // The earlier rendering squeezed that section to about 106 mm.
    expect(cuffWidth * 25 / railWidth).toBeGreaterThan(145);
    expect(cuffWidth * 25 / railWidth).toBeLessThan(170);
    expect(sleeve.at(-1)!.y).toBeLessThan(cuffEnd.y);
    const collarOpening = flats.front.find(({ kind }) => kind === 'interior')!;
    expect(Math.max(...collarOpening.points.map(({ y }) => y))).toBeLessThan(opening[0]!.points[0]!.y);
    const placketCenter = (rails[0]!.points[0]!.x + rails[1]!.points[0]!.x) / 2;
    expect(flats.front.some(({ kind, points }) => kind === 'stitch' &&
      points.every(({ x }) => Math.abs(x - placketCenter) < 0.6) &&
      Math.abs(points[0]!.y - points.at(-1)!.y) > (hemY - opening[0]!.points[0]!.y) * 0.50)).toBe(false);

    const sleeveIds = shirtReference.filter(({ role }) => role === 'SL_L' || role === 'SL_R').map(({ pieceId }) => pieceId);
    const chart: number[] = [];
    const positions: number[] = [];
    const ranges: ShirtClothFrame['ranges'][number][] = [];
    for (const pieceId of sleeveIds) {
      const { cameraMm } = fixture.pieces.find((piece) => piece.pieceId === pieceId)!;
      const { minX, minY, maxX, maxY } = cameraMm;
      const corners = [
        [minX - 2, minY - 2], [maxX + 2, minY - 2], [maxX + 2, maxY + 2], [minX - 2, maxY + 2],
      ] as const;
      ranges.push({ triangleOffset: chart.length / 6, triangleCount: 2, patternPieceId: pieceId, color: 0 });
      for (const index of [0, 1, 2, 0, 2, 3]) {
        const [x, y] = corners[index]!;
        chart.push(x, y);
        positions.push(y * Math.cos(0.78) / 1000, y * Math.sin(0.78) / 1000, x / 1000);
      }
    }
    const fitting = {
      ...cloth(), maximumSeamGapMm: 2, patternPositionsMm: Float32Array.from(chart),
      positionsM: Float32Array.from(positions), ranges,
    };
    const hybrid = techPackFlats(fixture, project, fitting)!;
    expect(hybrid.fitAssisted).toBe(true);
    expect(flatCaption(hybrid)).toContain('3D proportions');
    expect(hybrid.front).not.toEqual(flats.front);
    expect(techPackFlats(fixture, project, { ...fitting, isCurrent: () => false })).toEqual(flats);
    expect(techPackFlats(fixture, project, { ...fitting, maximumSeamGapMm: 70 })).toEqual(flats);
    expect(shirtFlatsSvg(hybrid, false)).toContain('3D proportions');

    for (const { points } of flats.back.filter(({ kind }) => kind === 'stitch'))
      for (const point of points)
        expect(pointInRing(point, outline) || distanceToPolyline(point, outline, false) < 0.4).toBe(true);
    expect(pathOf(crease, false)!.total).toBeGreaterThan(250);
    const svg = shirtFlatsSvg(flats, false);
    for (const label of ['Hem fold', 'Back pleat', 'Pleat return', 'Front overlap', 'Collar roll', 'Collar stand'])
      expect(svg).toContain(`data-construction="${label}"`);
    expect(svg).toContain('data-line="interior" fill=');
    expect(svg).not.toContain('data-line="stitch"');
    const { blob } = await makeShirtTechPack(fixture, project, ['Flats'], 'mm', { stitches: false });
    expect(pdfStreams(await blob.arrayBuffer())).toContain('(Back: knife pleat and folded return) Tj');
    const extraOperation = { ...fixture.seams[0]!, id: 'additional-exterior-sewing', name: 'Additional exterior sewing' };
    const incomplete = techPackFlats({ ...fixture, seams: [...fixture.seams, extraOperation] }, project)!;
    expect(incomplete.constructionIssues).toEqual([
      'Additional exterior sewing: the seam could not be placed on these views.',
    ]);
    expect(shirtFlatsSvg(incomplete, false)).toContain('Construction to review');
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);
