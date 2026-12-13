import { dist, mod, pathOf, pointAt, project } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { splitDraftCutPathV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-cut-geometry-executor-v1';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  seamSpanFromSide,
  shirtConstructionFeatures,
  shirtSeamCheckGeometry,
  shirtStitchingContour,
  type ShirtCustomSeam,
  type ShirtSeamSpan,
} from './sewing';
import { savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import {
  collarLeafFacingId,
  collarLeafId,
  collarUnitIds,
  collarStandFacingId,
  collarStandId,
} from './collar-unit-ids';
export {
  collarLeafFacingId,
  collarLeafId,
  collarSources,
  collarStandFacingId,
  collarStandId,
  collarUnitIds,
} from './collar-unit-ids';
import type { PatternMark } from './pattern-marks';
import {
  assertPatternOutline,
  fitWorkspaceGrain,
  type WorkspacePatternPiece,
} from './workspace-pieces';

export const collarCenterNotchId = 'shirt-collar-unit-center-back-notch';
const epsilon = 0.00005;
const close = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) < epsilon;
const total = (line: readonly ShirtPoint[]) => pathOf(line, false)?.total ?? 0;
const blend = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function readCollarNeckline(fixture: ShirtFixture) {
  const unit = fixture.panelLayout?.stage?.unit;
  if (!unit) throw new Error('Missing neckline sections.');
  return unit.neckline.map(({ seam: id, piece: owner, label }) => {
    const seam = fixture.seams.find((value) => value.id === id);
    const geometry = seam && shirtSeamCheckGeometry(fixture, seam);
    const side = geometry?.sides.flat().find(({ pieceId }) => pieceId === owner);
    if (!seam || !side || side.samples.length < 2)
      throw new Error('Restore the three verified neckline seams before linking the collar.');
    return { seam, side, label, mm: total(side.samples) };
  });
}

function orderedNeckNotches(
  fixture: ShirtFixture,
  section: ReturnType<typeof readCollarNeckline>[number],
) {
  const operation = { ...section.seam, notchSections: true as const };
  const path = pathOf(section.side.samples, false)!;
  const saved = savedShirtPatternSeam(fixture, operation, 'sewing');
  const bodySide = saved.b.spans[0]?.pieceId === section.side.pieceId ? saved.b : saved.a;
  return bodySide.notches?.map(({ point }) => project(path, point).s) ?? [];
}

export function collarBackNotch(fixture: ShirtFixture): PatternMark | undefined {
  const back = readCollarNeckline(fixture)[1]!;
  if (orderedNeckNotches(fixture, back).some((arc) => Math.abs(arc - back.mm / 2) <= 0.2)) return;
  const { vertexIds } = back.side;
  return {
    id: collarCenterNotchId,
    pieceId: back.side.pieceId,
    mode: 'notch',
    edges: [vertexIds[0]!, vertexIds.at(-1)!],
    stitchOn: 'sewing',
    edgeFraction: 0.5,
    points: [],
  };
}

function insertOnRing(ring: readonly ShirtPoint[], additions: readonly ShirtPoint[]) {
  const anchors = additions.map((point) => closestOnPolyline(point, ring, true));
  if (anchors.some(({ d }) => d > 0.25))
    throw new Error('A collar control point has moved off its stitch line.');
  return ring
    .flatMap((point, index) => [
      point,
      ...anchors
        .filter(({ seg, t }) => seg === index && t > 1e-6 && t < 1 - 1e-6)
        .sort((a, b) => a.t - b.t)
        .map(({ q }) => q),
    ])
    .filter((point, index, line) => index === 0 || !close(point, line[index - 1]!));
}

function pointsBetween(ring: readonly ShirtPoint[], start: number, end: number) {
  return start <= end
    ? ring.slice(start, end + 1)
    : [...ring.slice(start), ...ring.slice(0, end + 1)];
}

function outlineRun(ring: readonly ShirtPoint[], a: ShirtPoint, b: ShirtPoint, longer = false) {
  const first = ring.findIndex((point) => close(point, a));
  const last = ring.findIndex((point) => close(point, b));
  if (first < 0 || last < 0 || first === last)
    throw new Error('A collar seam endpoint could not be located.');
  const forward = pointsBetween(ring, first, last);
  const backward = pointsBetween(ring, last, first).reverse();
  return total(forward) >= total(backward) === longer ? forward : backward;
}

function guideAtX(guide: readonly ShirtPoint[], x: number) {
  const last = guide.findIndex((point, i) => i > 0 && point.x >= x);
  if (last < 1) throw new Error('A collar notch lies beyond the stand seam.');
  const a = guide[last - 1]!,
    b = guide[last]!;
  return blend(a, b, (x - a.x) / (b.x - a.x));
}

function collarTemplate(source: ShirtFixture) {
  const stage = source.panelLayout?.stage;
  if (!stage?.unit) throw new Error('Missing collar split paths.');
  const outer = source.pieces.find(({ pieceId }) => pieceId === stage.first);
  const inner = source.pieces.find(({ pieceId }) => pieceId === stage.second);
  const features = shirtConstructionFeatures(source, stage.first);
  const original = shirtStitchingContour(source, stage.first);
  if (!outer || !inner || !features || !original)
    throw new Error('Missing collar layers or stitching line.');
  const [left, right] = stage.unit.splitPaths.map((path) => {
    const matches = features.internal.filter(
      (line) => line.pts.length > 1 && line.ranges.some((ref) => ref.path === path),
    );
    if (matches.length !== 1) throw new Error('Check collar split paths.');
    return [...matches[0]!.pts].sort((a, b) => a.x - b.x);
  });
  if (!left || !right) throw new Error('The original stand line must cross both collar ends.');
  const guide = [...left.slice(0, -1), blend(left.at(-1)!, right[0]!, 0.5), ...right.slice(1)];
  guide[0] = closestOnPolyline(guide[0]!, original, true).q;
  guide[guide.length - 1] = closestOnPolyline(guide.at(-1)!, original, true).q;
  if (guide.some((point, i) => i > 0 && point.x <= guide[i - 1]!.x))
    throw new Error('The collar stand guide doubles back.');

  const lowerStations = readCollarNeckline(source).map(({ seam }) => {
    const lower = shirtSeamCheckGeometry(source, seam)
      ?.sides.flat()
      .find(({ pieceId }) => pieceId === outer.pieceId);
    if (!lower) throw new Error('The collar no longer has the original neckline stations.');
    return [lower.samples[0]!, lower.samples.at(-1)!] as const;
  });
  const lowerEnds = [lowerStations[0]![0], ...lowerStations.map((pair) => pair[1])].map(
    (point) => closestOnPolyline(point, original, true).q,
  );
  const sourceRing = insertOnRing(original, lowerEnds);
  const split = splitDraftCutPathV1(sourceRing, guide);
  if (!split.ok) throw new Error(split.detail);
  const stand = split.polygons.find((ring) => ring.some((point) => close(point, lowerEnds[0]!)));
  const leaf = split.polygons.find((ring) => ring !== stand);
  if (!stand || !leaf) throw new Error('The collar stand could not be isolated.');
  const lower = lowerEnds
    .slice(0, -1)
    .map((a, index) => outlineRun(stand, a, lowerEnds[index + 1]!));
  if (lower.some((run) => run.some((point, i) => i > 0 && point.x < run[i - 1]!.x - epsilon)))
    throw new Error('The lower stand edge doubles back at a neckline station.');
  const center = pointAt(pathOf(lower[1]!, false)!, total(lower[1]!) / 2);
  const tableOffsets = Object.fromEntries(
    collarUnitIds.map((id, i) => [id, stage.unit!.tableOffsetsMm[i]!]),
  );
  return {
    outer,
    inner,
    features,
    stand,
    leaf,
    guide,
    lower,
    lowerEnds,
    center,
    tableOffsets,
    outerId: stage.seam,
  };
}

function segmentScale(line: readonly ShirtPoint[], target: number) {
  function length(scale: number) {
    return line.slice(1).reduce((sum, point, index) => {
      const prior = line[index]!;
      return sum + Math.hypot((point.x - prior.x) * scale, point.y - prior.y);
    }, 0);
  }
  let minimum = 0.75,
    maximum = 1.25;
  if (target < length(minimum) || target > length(maximum))
    throw new Error('The neckline change is too large for this collar. Use a smaller change.');
  for (let i = 0; i < 44; i++) {
    const middle = (minimum + maximum) / 2;
    if (length(middle) < target) minimum = middle;
    else maximum = middle;
  }
  return (minimum + maximum) / 2;
}

export function linkCollarGeometry(source: ShirtFixture, fixture: ShirtFixture) {
  const template = collarTemplate(source);
  const neck = readCollarNeckline(fixture);
  const { lower, lowerEnds, stand, leaf, guide, center, outer, inner, tableOffsets, outerId } =
    template;
  const scales = neck.map(({ mm }, index) => segmentScale(lower[index]!, mm));
  const x = lowerEnds.map((point) => point.x);
  const mapped = x.reduce<number[]>(
    (values, coordinate, index) => [
      ...values,
      index === 0
        ? coordinate
        : values[index - 1]! + (coordinate - x[index - 1]!) * scales[index - 1]!,
    ],
    [],
  );
  const centerIndex = 1;
  const centerMappedX = mapped[centerIndex]! + (center.x - x[centerIndex]!) * scales[centerIndex]!;
  const centerShift = center.x - centerMappedX;
  const map = (point: ShirtPoint, facing = false) => {
    const index = point.x <= x[1]! ? 0 : point.x <= x[2]! ? 1 : 2;
    return {
      x: mapped[index]! + (point.x - x[index]!) * scales[index]! + centerShift,
      y: point.y + (facing ? inner.sourceCenterMm.y - outer.sourceCenterMm.y : 0),
    };
  };
  const lowerNotches = [lowerEnds[1]!, center, lowerEnds[2]!];
  const upperNotches = lowerNotches.map((point) => guideAtX(guide, point.x));
  const bodyNotches = neck.flatMap((section, index) => {
    const path = pathOf(
      lower[index]!.map((point) => map(point)),
      false,
    )!;
    return orderedNeckNotches(fixture, section).map((arc) =>
      pointAt(path, section.side.walkBackward ? section.mm - arc : arc),
    );
  });
  const fullLower = lower.flatMap((line, index) => (index ? line.slice(1) : line));
  const outerLeaf = outlineRun(leaf, guide[0]!, guide.at(-1)!, true);
  const standSides = [
    outlineRun(stand, lowerEnds[0]!, guide[0]!),
    outlineRun(stand, lowerEnds.at(-1)!, guide.at(-1)!),
  ];

  function tablePoint(id: string, point: ShirtPoint, facing: boolean) {
    const mapped = map(point, facing);
    return { x: mapped.x, y: mapped.y + tableOffsets[id]! };
  }

  function makePiece(
    id: string,
    name: string,
    points: readonly ShirtPoint[],
    marks: readonly ShirtPoint[],
    facing: boolean,
  ) {
    const pointsMapped = points.map((point) => tablePoint(id, point, facing));
    assertPatternOutline(pointsMapped, points);
    const additional =
      id === collarStandId || id === collarStandFacingId
        ? bodyNotches.map((point) => ({
            x: point.x,
            y:
              point.y +
              tableOffsets[id]! +
              (facing ? inner.sourceCenterMm.y - outer.sourceCenterMm.y : 0),
          }))
        : [];
    const notchPoints = [
      ...marks.map((point) => tablePoint(id, point, facing)),
      ...additional,
    ].filter((point, index, list) => list.findIndex((other) => dist(point, other) < 0.2) === index);
    const ring = insertOnRing(pointsMapped, notchPoints);
    const notches = notchPoints.map((point) => {
      const edge = closestOnPolyline(point, ring, true);
      const path = pathOf(ring, true)!;
      const station = project(path, edge.q).s;
      const from = pointAt(path, mod(station - 0.5, path.total));
      const to = pointAt(path, mod(station + 0.5, path.total));
      const length = dist(from, to);
      const hand =
        ring.reduce((area, a, i) => {
          const b = ring[(i + 1) % ring.length]!;
          return area + a.x * b.y - a.y * b.x;
        }, 0) > 0
          ? 1
          : -1;
      const tip = {
        x: edge.q.x - ((to.y - from.y) * 3 * hand) / length,
        y: edge.q.y + ((to.x - from.x) * 3 * hand) / length,
      };
      return {
        kind: 'notch' as const,
        origin: 'operator' as const,
        confidence: 1,
        ranges: [],
        depthMm: 3,
        at: edge.q,
        seamSourceAt: edge.q,
        seg: [edge.q, tip] as [ShirtPoint, ShirtPoint],
      };
    });
    const center = (facing ? inner : outer).sourceCenterMm;
    const templateFeatures = facing
      ? shirtConstructionFeatures(source, inner.pieceId)
      : template.features;
    const originalGrain = templateFeatures?.grain;
    const grain = fitWorkspaceGrain(
      originalGrain
        ? {
            ...originalGrain,
            a: tablePoint(id, originalGrain.a, false),
            b: tablePoint(id, originalGrain.b, false),
          }
        : null,
      ring,
    );
    const piece: WorkspacePatternPiece = {
      id,
      name,
      outline: ring,
      outlineVertexIds: ring.map((_, index) => id + ':cut:' + index),
      sourceCenterMm: { x: center.x, y: center.y + tableOffsets[id]! },
      sewing: ring,
      features: {
        pieceLabel: name,
        materialLabel: templateFeatures?.materialLabel ?? null,
        quantity: 1,
        grain,
        grainDirected: templateFeatures?.grainDirected,
        fold: null,
        internal: [],
        notches,
        drills: [],
        pointMarks: [],
        textMarks: [],
      },
    };
    return piece;
  }

  const outside = makePiece(
    collarStandId,
    'Collar stand',
    stand,
    [...lowerNotches, ...upperNotches],
    false,
  );
  const inside = makePiece(
    collarStandFacingId,
    'Collar stand facing',
    stand,
    [...lowerNotches, ...upperNotches],
    true,
  );
  const top = makePiece(collarLeafId, 'Collar', leaf, upperNotches, false);
  const under = makePiece(collarLeafFacingId, 'Undercollar', leaf, upperNotches, true);

  function span(
    piece: WorkspacePatternPiece,
    sourcePath: readonly ShirtPoint[],
    facing: boolean,
  ): ShirtSeamSpan {
    const first = tablePoint(piece.id, sourcePath[0]!, facing);
    const last = tablePoint(piece.id, sourcePath.at(-1)!, facing);
    const a = piece.outline.findIndex((point) => close(point, first));
    const b = piece.outline.findIndex((point) => close(point, last));
    if (a < 0 || b < 0 || a === b) throw new Error('The linked collar seam lost an endpoint.');
    const length = total(sourcePath.map((point) => map(point, facing)));
    const forward = Math.abs(total(pointsBetween(piece.outline, a, b)) - length) < 0.02;
    const backward = Math.abs(total(pointsBetween(piece.outline, b, a)) - length) < 0.02;
    if (!forward && !backward)
      throw new Error('The linked collar seam lost its original sewing path.');
    const [start, end] = forward ? [a, b] : [b, a];
    return {
      pieceId: piece.id,
      from: piece.outlineVertexIds![start]!,
      to: piece.outlineVertexIds![end]!,
      crossesOrigin: end < start || undefined,
      walkBackward: !forward ? true : undefined,
    };
  }
  const join = (
    id: string,
    name: string,
    a: ShirtSeamSpan,
    b: ShirtSeamSpan,
    operationNumber?: number,
  ): ShirtCustomSeam => ({
    id,
    name,
    a,
    b,
    direction: 'same',
    stitchOn: 'sewing',
    operationNumber,
  });
  const neckSeams = neck.map(({ seam, side }, index) => ({
    ...join(
      seam.id,
      seam.name,
      span(outside, lower[index]!, false),
      seamSpanFromSide(side),
      seam.operationNumber,
    ),
    notchSections: true as const,
    direction: seam.direction,
  }));
  const operations = [
    ...neckSeams,
    join(
      outerId,
      'Collar outer edge + ends',
      span(top, outerLeaf, false),
      span(under, outerLeaf, true),
    ),
    join(
      'shirt-collar-unit-upper',
      'Collar to stand',
      span(outside, guide, false),
      span(top, guide, false),
    ),
    join(
      'shirt-collar-unit-upper-facing',
      'Undercollar to stand facing',
      span(inside, guide, true),
      span(under, guide, true),
    ),
    ...standSides.map((path, index) =>
      join(
        'shirt-collar-unit-end-' + (index + 1),
        'Close stand end ' + (index + 1),
        span(outside, path, false),
        span(inside, path, true),
      ),
    ),
    join(
      'shirt-collar-unit-lower-facing',
      'Close stand at neckline',
      span(outside, fullLower, false),
      span(inside, fullLower, true),
    ),
  ];
  return {
    pieces: [outside, inside, top, under],
    operations,
    neckline: neck,
    standLower: lower.map((path) => path.map((point) => map(point))),
    upper: guide.map((point) => map(point)),
    drawing: { stand: stand.map((point) => map(point)), leaf: leaf.map((point) => map(point)) },
    markers: {
      lower: lowerNotches.map((point) => map(point)),
      upper: upperNotches.map((point) => map(point)),
    },
  };
}

export function lowerFrontNeckline(
  section: ReturnType<typeof readCollarNeckline>[number],
  drop: number,
) {
  if (!Number.isFinite(drop) || Math.abs(drop) > 15)
    throw new Error('Enter a front neck change from −15 to +15 mm.');
  const ends = [section.side.samples[0]!, section.side.samples.at(-1)!];
  const [front, shoulder] = ends.sort((a, b) => a.y - b.y);
  const width = shoulder!.x - front!.x;
  if (Math.abs(width) < 20) throw new Error('The front neckline has no stable direction.');
  return (point: ShirtPoint) => {
    const towardShoulder = Math.max(0, Math.min(1, (point.x - front!.x) / width));
    const distance = Math.max(0, front!.y - point.y);
    const height = Math.max(0, 1 - distance / 36);
    const across = 1 - towardShoulder ** 2 * (3 - 2 * towardShoulder);
    return { x: point.x, y: point.y - drop * across * height * height };
  };
}
