import { previewShirtStitchingSide, seamSpanFromSide } from './sewing';
import { trimSeamSamples } from './seam-span';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import type { ShirtCustomSeam, ShirtSeamSpan } from './sewing';
import type { WorkspacePatternPiece } from './workspace-pieces';
import type { PieceSizeSpec } from 'lib/pattern-import/types';
import { closestOnPolyline } from 'lib/pattern-import/semantics/geom';
import { signedArea } from 'lib/grade-map/geom';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { inheritedStitching } from './shirt-m-notch-migration';
import {
  partitionDraftCutSizeV1,
  splitDraftCutPathV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-cut-geometry-executor-v1';

export const sameCutPoint = (a: ShirtPoint, b: ShirtPoint) =>
  Math.hypot(a.x - b.x, a.y - b.y) < 1e-5;
function fractionAlong(p: ShirtPoint, a: ShirtPoint, b: ShirtPoint) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const length = x * x + y * y;
  if (!length || Math.abs((p.x - a.x) * y - (p.y - a.y) * x) > 1e-5 * Math.sqrt(length)) return -1;
  return ((p.x - a.x) * x + (p.y - a.y) * y) / length;
}

export type CutGuide = Readonly<{
  pieceId: string;
  internalIndex?: number;
  markId?: string;
  points: readonly ShirtPoint[];
}>;

/** Extend a saved internal line tangent to the nearest forward edge, up to 5 mm. */
export function cutPathForGuide(path: readonly ShirtPoint[], ring: readonly ShirtPoint[]) {
  if (path.length < 2) throw new Error('Choose an open internal line.');
  function endPoint(endpoint: ShirtPoint, neighbor: ShirtPoint) {
    const closest = closestOnPolyline(endpoint, ring, true);
    if (closest.d < 1e-5) return closest.q;
    const mm = Math.hypot(endpoint.x - neighbor.x, endpoint.y - neighbor.y);
    if (mm < 1e-5 || closest.d > 5)
      throw new Error('Bring both line ends within 5 mm of the cut edge.');
    const ray = { x: (endpoint.x - neighbor.x) / mm, y: (endpoint.y - neighbor.y) / mm };
    let best = 5 + 1e-7;
    let match: ShirtPoint | undefined;
    ring.forEach((start, index) => {
      const end = ring[(index + 1) % ring.length]!;
      const edge = { x: end.x - start.x, y: end.y - start.y };
      const cross = ray.x * edge.y - ray.y * edge.x;
      if (Math.abs(cross) < 1e-8) return;
      const x = start.x - endpoint.x,
        y = start.y - endpoint.y;
      const distance = (x * edge.y - y * edge.x) / cross;
      const t = (x * ray.y - y * ray.x) / cross;
      if (distance <= 0 || distance >= best || t < -1e-8 || t > 1 + 1e-8) return;
      best = distance;
      match = { x: endpoint.x + ray.x * distance, y: endpoint.y + ray.y * distance };
    });
    if (!match) throw new Error('Extend the line toward the cut edge so both ends reach it.');
    return match;
  }
  const first = endPoint(path[0]!, path[1]!);
  const last = endPoint(path.at(-1)!, path.at(-2)!);
  const inside = path.filter(
    (point, index) =>
      (index !== 0 || !sameCutPoint(first, point)) &&
      (index !== path.length - 1 || !sameCutPoint(last, point)),
  );
  return [first, ...inside, last];
}

export function clipCutToSewing(path: readonly ShirtPoint[], ring: readonly ShirtPoint[]) {
  const intersections: { segment: number; t: number; at: ShirtPoint }[] = [];
  path.slice(1).forEach((b, segment) => {
    const a = path[segment]!;
    ring.forEach((c, i) => {
      const d = ring[(i + 1) % ring.length]!;
      const ax = b.x - a.x,
        ay = b.y - a.y,
        bx = d.x - c.x,
        by = d.y - c.y;
      const denominator = ax * by - ay * bx;
      if (Math.abs(denominator) < 1e-8) return;
      const x = c.x - a.x,
        y = c.y - a.y;
      const t = (x * by - y * bx) / denominator;
      const u = (x * ay - y * ax) / denominator;
      if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return;
      const at = { x: a.x + t * ax, y: a.y + t * ay };
      if (!intersections.some((entry) => sameCutPoint(at, entry.at)))
        intersections.push({ segment, t, at });
    });
  });
  const [first, last] = intersections.sort((a, b) => a.segment + a.t - b.segment - b.t);
  if (!first || !last || intersections.length !== 2)
    throw new Error('The cut must enter and leave the sewing outline once.');
  return [
    first.at,
    ...path
      .slice(first.segment + 1, last.segment + 1)
      .filter((point) => !sameCutPoint(first.at, point) && !sameCutPoint(last.at, point)),
    last.at,
  ];
}

function insertCutStations(path: readonly ShirtPoint[], stations: readonly ShirtPoint[]) {
  return path.flatMap((first, i) => {
    const last = path[i + 1];
    if (!last) return [first];
    const additions = stations
      .map((point) => ({ point, t: fractionAlong(point, first, last) }))
      .filter(({ t }) => t > 1e-7 && t < 1 - 1e-7)
      .sort((a, b) => a.t - b.t);
    return [first, ...additions.map(({ point }) => point)];
  });
}

function foldForPanel(fold: NonNullable<PieceSizeSpec['fold']>, outline: readonly ShirtPoint[]) {
  const onFold = outline
    .map((point) => ({ point, t: fractionAlong(point, fold.a, fold.b) }))
    .filter(({ t }) => t >= -1e-7 && t <= 1 + 1e-7)
    .sort((a, b) => a.t - b.t);
  const first = onFold[0],
    last = onFold.at(-1);
  return first && last && !sameCutPoint(first.point, last.point)
    ? { ...fold, a: first.point, b: last.point }
    : null;
}

export function preparePanelCut(
  size: PieceSizeSpec,
  path: readonly ShirtPoint[],
  internalIndex?: number,
) {
  const from = path[0],
    to = path.at(-1);
  if (!from || !to) throw new Error('Choose a cutting line on a pattern piece.');
  const sameSewing =
    size.seam?.length === size.cut.length &&
    size.seam.every((point, i) => sameCutPoint(point, size.cut[i]!));
  const sewingOutline =
    size.seam &&
    (Math.sign(signedArea(size.seam)) === Math.sign(signedArea(size.cut))
      ? size.seam
      : [...size.seam].reverse());
  const stitchPath = sewingOutline && !sameSewing ? clipCutToSewing(path, sewingOutline) : path;
  const sewingParts =
    sewingOutline && !sameSewing ? splitDraftCutPathV1(sewingOutline, stitchPath) : undefined;
  if (sewingParts && !sewingParts.ok) throw new Error(sewingParts.detail);
  const cutPath =
    stitchPath === path ? path : insertCutStations(path, [stitchPath[0]!, stitchPath.at(-1)!]);
  const partition = partitionDraftCutSizeV1(
    {
      ...size,
      seam: null,
      grain: null,
      fold: null,
      internal: size.internal.filter((_, index) => index !== internalIndex),
    },
    from,
    to,
    cutPath,
  );
  if (!partition.ok) throw new Error(partition.detail);
  const parts = partition.sizes.map((part, index) => ({
    ...part,
    seam: sewingParts?.polygons[index]?.slice() ?? (sameSewing ? part.cut : null),
    fold: size.fold ? foldForPanel(size.fold, part.cut) : null,
  }));
  if (
    parts.some(({ cut, seam }) =>
      seam?.some((point) => !inside(point, cut) && closestOnPolyline(point, cut, true).d > 1e-5),
    )
  )
    throw new Error('The cut cannot keep the sewing line inside both panels.');
  if (size.fold && parts.some(({ fold }) => !fold))
    throw new Error('End the cut at the fold so both new panels can unfold in 3D.');
  const stitchArms =
    stitchPath === path
      ? []
      : [
          cutPath.slice(0, cutPath.findIndex((point) => sameCutPoint(point, stitchPath[0]!)) + 1),
          cutPath
            .slice(cutPath.findIndex((point) => sameCutPoint(point, stitchPath.at(-1)!)))
            .reverse(),
        ];
  return { parts, stitchPath, stitchArms, ends: [from, to] as const };
}

export function spanAlongCut(
  part: WorkspacePatternPiece,
  path: readonly ShirtPoint[],
): ShirtSeamSpan {
  const first = part.outline.findIndex((point) => sameCutPoint(point, path[0]!));
  const last = part.outline.findIndex((point) => sameCutPoint(point, path.at(-1)!));
  const count = part.outline.length;
  const matches = (start: number, points: readonly ShirtPoint[]) =>
    start >= 0 &&
    points.every((point, i) => sameCutPoint(point, part.outline[(start + i) % count]!));
  const backwards = !matches(first, path);
  if (backwards && !matches(last, [...path].reverse()))
    throw new Error('The panels do not share the same stations along the cut.');
  const start = backwards ? last : first,
    end = backwards ? first : last;
  const id = (index: number) => part.outlineVertexIds?.[index] ?? `${part.id}:cut:${index}`;
  return {
    pieceId: part.id,
    from: id(start),
    to: id(end),
    crossesOrigin: end < start || undefined,
    walkBackward: backwards ? true : undefined,
  };
}

export function transferCutSeams(
  fixture: ShirtFixture,
  sourceId: string,
  children: readonly WorkspacePatternPiece[],
  cutEnds: readonly ShirtPoint[],
  custom: readonly ShirtCustomSeam[],
  stitchArms: readonly (readonly ShirtPoint[])[] = [],
): ShirtCustomSeam[] {
  function transferSide(side: ShirtSide, stitchOn: 'sewing' | 'cut' | undefined): ShirtSeamSpan[] {
    if (side.pieceId !== sourceId) return [seamSpanFromSide(side)];
    const original = fixture.pieces.find(({ pieceId }) => pieceId === sourceId)!.contours[0]
      .vertices;
    // Use the logical boundary since pre-existing sew lines can be offset from their cut.
    const byId = new Map(original.map(({ vertexId, pointMm }) => [vertexId, pointMm]));
    const origin = side.vertexIds.map((id) => byId.get(id));
    if (origin.some((point) => !point))
      throw new Error('The original seam does not follow a cut boundary.');
    const points = trimSeamSamples(
      origin.map((point) => point!),
      side.trim,
    );
    const path = points.flatMap((a, i) => {
      const b = points[i + 1];
      if (!b) return [a!];
      const added = cutEnds
        .map((point) => ({ point, t: fractionAlong(point, a!, b) }))
        .filter(({ t }) => t > 1e-7 && t < 1 - 1e-7)
        .sort((a, b) => a.t - b.t);
      return [a!, ...added.map(({ point }) => point)];
    });
    const chunks: {
      child: WorkspacePatternPiece;
      start: number;
      end: number;
      first: number;
      last: number;
    }[] = [];
    path.slice(1).forEach((b, i) => {
      const a = path[i]!;
      const entries = children.flatMap((child) =>
        child.outline.flatMap((point, start) => {
          const end = (start + 1) % child.outline.length;
          const next = child.outline[end]!;
          const before = fractionAlong(a, point, next);
          const after = fractionAlong(b, point, next);
          if (before < -1e-7 || after > 1 + 1e-7 || after - before <= 1e-7) return [];
          return [{ child, start, end, first: Math.max(0, before), last: Math.max(0, 1 - after) }];
        }),
      );
      const [entry] = entries;
      if (!entry || entries.length !== 1)
        throw new Error('An existing sewing span could not be transferred to the cut panels.');
      const previous = chunks.at(-1);
      if (
        previous?.child === entry.child &&
        previous.end === entry.start &&
        previous.last < 1e-7 &&
        entry.first < 1e-7
      ) {
        previous.end = entry.end;
        previous.last = entry.last;
      } else chunks.push(entry);
    });
    const spans = chunks.map(({ child, start, end, first, last }) => {
      function throughAllowance(index: number, step: 1 | -1) {
        const outer = child.outline[index]!;
        // A seam that already ended here must keep its original endpoint.
        if (sameCutPoint(outer, points[0]!) || sameCutPoint(outer, points.at(-1)!)) return index;
        const arm = stitchArms.find((path) => path.length > 1 && sameCutPoint(path[0]!, outer));
        if (!arm || !child.sewing) return index;
        const inner = arm.at(-1)!;
        const projection = closestOnPolyline(outer, child.sewing, true).q;
        if (sameCutPoint(projection, inner)) return index;
        const count = child.outline.length;
        const at = (offset: number) => (index + step * offset + count) % count;
        return arm.every((point, i) => sameCutPoint(point, child.outline[at(i)]!))
          ? at(arm.length - 1)
          : index;
      }
      const sewnStart = stitchOn === 'sewing' && first < 1e-7 ? throughAllowance(start, -1) : start;
      const sewnEnd = stitchOn === 'sewing' && last < 1e-7 ? throughAllowance(end, 1) : end;
      const id = (index: number) => child.outlineVertexIds?.[index] ?? `${child.id}:cut:${index}`;
      return {
        pieceId: child.id,
        from: id(sewnStart),
        to: id(sewnEnd),
        crossesOrigin: sewnEnd < sewnStart,
        trim: first > 1e-7 || last > 1e-7 ? ([first, last] as const) : undefined,
        walkBackward: side.walkBackward,
      };
    });
    return side.walkBackward ? spans.reverse() : spans;
  }
  const touched = fixture.seams.filter((seam) =>
    seamChains(seam)
      .flat()
      .some((side) => side.pieceId === sourceId),
  );
  const affected = new Set(touched.map(({ id }) => id));
  const transfers = touched.map((seam): ShirtCustomSeam => {
    const stored = custom.find(({ id }) => id === seam.id);
    const operationNumber =
      stored?.operationNumber ??
      (!stored || stored.preserveBaseGeometry ? seam.operationNumber : undefined);
    const stitchOn = inheritedStitching(fixture, seam) ? 'sewing' : seam.stitchOn;
    const [a, b] = seamChains(seam).map((chain) =>
      chain.flatMap((side) => transferSide(side, stitchOn)),
    );
    if (!a?.length || !b?.length) throw new Error('Cut would remove an existing sewing operation.');
    return {
      id: seam.id,
      name: seam.name,
      operationNumber,
      direction: seam.direction,
      stitchOn: seam.stitchOn,
      notchSections: seam.notchSections,
      proportional: seam.proportional,
      plannedRatio: seam.plannedRatio,
      finish: seam.finish,
      zipper: seam.zipper,
      equalLength: seam.equalLength,
      pressFlat: seam.pressFlat,
      allowancePress: seam.allowancePress,
      sectionEase: seam.sectionEase,
      skipFoldMirror: seam.skipFoldMirror,
      a: a[0]!,
      b: b[0]!,
      aTail: a.slice(1),
      bTail: b.slice(1),
    };
  });
  const replacements = new Map(transfers.map((seam) => [seam.id, seam]));
  const stored = new Set(custom.map(({ id }) => id));
  return [
    ...custom.map((seam) => (affected.has(seam.id) ? replacements.get(seam.id)! : seam)),
    ...transfers.filter(({ id }) => !stored.has(id)),
  ];
}

/** Refuse an inexact transfer before writing either panel or its seams. */
export function assertCutSewingPreserved(
  before: ShirtFixture,
  after: ShirtFixture,
  sourceId: string,
  childIds: readonly string[],
) {
  const toleranceMm = 0.1;
  for (const seam of before.seams) {
    if (seam.stitchOn !== 'sewing' && !inheritedStitching(before, seam)) continue;
    const previous = seamChains(seam);
    if (!previous.flat().some(({ pieceId }) => pieceId === sourceId)) continue;
    const updated = after.seams.find(({ id }) => id === seam.id);
    if (!updated) throw new Error(`The cut cannot preserve ${seam.name}.`);
    const transferred = seamChains(updated);
    for (const side of [0, 1] as const) {
      const take = (fixture: ShirtFixture, chain: readonly ShirtSide[]) =>
        chain.map((span) => previewShirtStitchingSide(fixture, span, 'sewing', seam.proportional));
      const prior = take(
        before,
        previous[side].filter(({ pieceId }) => pieceId === sourceId),
      );
      const next = take(
        after,
        transferred[side].filter(({ pieceId }) => childIds.includes(pieceId)),
      );
      const length = (paths: typeof prior) =>
        paths.reduce((sum, span) => sum + (span?.lengthMm ?? 0), 0);
      if (
        prior.some((span) => !span) ||
        next.some((span) => !span) ||
        Math.abs(length(prior) - length(next)) > toleranceMm
      )
        throw new Error(
          `The cut would shift the sewing line of ${seam.name}. Choose a different cut angle.`,
        );
      const follows = (paths: typeof prior, target: typeof prior) =>
        paths.every((span) =>
          span!.samples.every((point) =>
            target.some((path) => closestOnPolyline(point, path!.samples, false).d <= toleranceMm),
          ),
        );
      if (!follows(prior, next) || !follows(next, prior))
        throw new Error(
          `The cut would shift the sewing line of ${seam.name}. Choose a different cut angle.`,
        );
    }
  }
}
