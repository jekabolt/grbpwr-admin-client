import { Ray, Triangle, Vector3 } from 'three';
import { referenceViews, type ShirtReference } from './shirt-reference';
import { pathOf, pointAt } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';
import { effectiveShirtFasteners, fastenerPoint, type ShirtFastener } from './fasteners';
import { placketBorderAt } from './placket-border';
import { indexPomSurface } from './pom-surface';
import { seamChains } from './seam-chain';
import { previewShirtStitchingSide, shirtStitchingContour } from './sewing';
import type { ShirtClothFrame } from './simulation';
import { worldShirtSurfacePoint } from './surface-measurements';

type Vec3 = readonly [number, number, number];
type Run = Readonly<{
  pieceId: string;
  cut: readonly ShirtPoint[];
  sewing: readonly ShirtPoint[];
  cutClosed?: boolean;
  atCut?: boolean;
  reference?: readonly ShirtPoint[];
}>;
type Layer = Readonly<{ pieceId: string; label: string; color: number }>;

export type AssemblyInspection = Readonly<{
  id: string;
  label: string;
  layers: readonly Layer[];
  seams: readonly ShirtSeam[];
  fasteners: readonly ShirtFastener[];
  declaredOutsideFirst?: readonly string[];
  insideHint?: Vec3;
  focusFastener?: string;
}>;

export type AssemblyInspectionCamera = Readonly<{
  centerM: Vec3;
  direction: Vec3;
  radiusM: number;
}>;

const palette = [0x7565be, 0x287a77, 0xa86a38, 0x567ca4];
const nearColor = 0xffc371;
const seamColor = 0x373832;
const maxAllowanceMm = 100;

export function assemblyInspections(
  fixture: ShirtFixture,
  selected?: ShirtSeam,
  selectedFastener?: string,
  reference?: ShirtReference,
): AssemblyInspection[] {
  const sides = (seam: ShirtSeam) =>
    seamChains(seam)
      .flat()
      .map(({ pieceId }) => pieceId);
  const related = (ids: readonly string[]) =>
    fixture.seams.filter((seam) => sides(seam).every((id) => ids.includes(id)));
  function layers(entries: readonly (readonly [string | undefined, string?])[]) {
    const seen = new Set<string>();
    return entries.flatMap(([pieceId, label]): Layer[] => {
      if (
        !pieceId ||
        seen.has(pieceId) ||
        !fixture.pieces.some((piece) => piece.pieceId === pieceId)
      )
        return [];
      seen.add(pieceId);
      return [
        {
          pieceId,
          label:
            label ??
            fixture.pieceDisplayNames.get(pieceId) ??
            fixture.panelLayout?.labels?.[pieceId] ??
            pieceId,
          color: palette[(seen.size - 1) % palette.length]!,
        },
      ];
    });
  }
  const targets: AssemblyInspection[] = [];
  if (selected) {
    const guides =
      fixture.layerGuides?.filter(({ afterSeamId }) => afterSeamId === selected.id) ?? [];
    const namedLayers = layers([
      ...sides(selected).map((id) => [id] as const),
      ...guides.flatMap(({ a, b }) => [[a.pieceId] as const, [b.pieceId] as const]),
    ]);
    if (namedLayers.length)
      targets.push({
        id: 'seam:' + selected.id,
        label: selected.operationNumber + ' · ' + selected.name,
        layers: namedLayers,
        seams: [selected],
        fasteners: [],
      });
  }
  // Inspection groups and the camera fallback belong to the pattern.
  // Layer edits override saved levels, including explicit zeroes.
  const layout = fixture.panelLayout;
  const source = reference && referenceViews(reference);
  const order = (ids: readonly string[]) => {
    const level = (id: string) =>
      fixture.layerByPiece ? fixture.layerByPiece.get(id) : layout?.layers?.[id];
    const levels = ids.map(level);
    if (levels.some((value) => value === undefined) || new Set(levels).size !== ids.length) return;
    return [...ids].sort((a, b) => level(b)! - level(a)!);
  };
  const groups: AssemblyInspection[] = [];
  for (const { id, label, stack, context = [], insideHint } of layout?.inspections ??
    source?.inspections ??
    []) {
    const ordered = order(stack);
    const entries = layers([...(ordered ?? stack), ...context].map((pieceId) => [pieceId]));
    if (!stack.every((id) => entries.some((layer) => layer.pieceId === id))) continue;
    groups.push({
      id: 'group:' + id,
      label,
      layers: entries,
      seams: related(entries.map(({ pieceId }) => pieceId)),
      fasteners: [],
      insideHint,
      declaredOutsideFirst: ordered,
    });
  }
  targets.push(...groups);
  const fasteners = effectiveShirtFasteners(fixture);
  const row = layout?.buttonRow === undefined ? source?.buttonRow : layout.buttonRow;
  const picked = fasteners.find((pair) => pair.id === selectedFastener);
  const closure =
    picked ??
    (row && fasteners.find(({ a, b }) => a.pieceId === row.button && b.pieceId === row.hole));
  if (closure) {
    const { a, b } = closure;
    targets.push({
      id: 'closure',
      label: 'Closure',
      layers: layers([
        [b.pieceId, 'Buttonhole side'],
        [a.pieceId, 'Button side'],
      ]),
      seams: [],
      fasteners: fasteners.filter(
        (pair) => pair.a.pieceId === a.pieceId && pair.b.pieceId === b.pieceId,
      ),
      declaredOutsideFirst: order([b.pieceId, a.pieceId]),
      focusFastener: picked?.id,
    });
  }
  if (selected) {
    const at = targets.findIndex(({ id }) => id === 'seam:' + selected.id);
    const group = groups.find(({ layers }) =>
      sides(selected).every((pieceId) => layers.some((layer) => layer.pieceId === pieceId)),
    );
    if (at >= 0 && group) {
      const operation = targets[at]!;
      const extra = operation.layers.filter(
        ({ pieceId }) => !group.layers.some((layer) => layer.pieceId === pieceId),
      );
      targets[at] = {
        ...group,
        id: operation.id,
        label: operation.label,
        layers: [...group.layers, ...extra],
        seams: operation.seams,
      };
    }
  }
  return targets;
}

function nearest(point: ShirtPoint, path: readonly ShirtPoint[], closed = false) {
  let best: { at: ShirtPoint; distance: number } | undefined;
  for (let i = 0; i < path.length - (closed ? 0 : 1); i++) {
    const a = path[i]!,
      b = path[(i + 1) % path.length]!;
    const x = b.x - a.x,
      y = b.y - a.y;
    const squared = x * x + y * y;
    if (!squared) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * x + (point.y - a.y) * y) / squared));
    const at = { x: a.x + t * x, y: a.y + t * y };
    const distance = Math.hypot(point.x - at.x, point.y - at.y);
    if (!best || distance < best.distance) best = { at, distance };
  }
  return best;
}

function transverseCut(
  at: ShirtPoint,
  along: ShirtPoint,
  outline: readonly ShirtPoint[],
  closed = true,
  reference?: readonly ShirtPoint[],
) {
  const size = Math.hypot(along.x, along.y);
  if (size < 1e-6) return;
  const nx = -along.y / size,
    ny = along.x / size;
  let outward = 0;
  if (reference) {
    // At a corner, use the reference edge aligned with the actual stitch trace.
    let area = 0;
    let nearestAligned = Infinity;
    let alignment = 0;
    for (let i = 0; i < reference.length; i++) {
      const a = reference[i]!,
        b = reference[(i + 1) % reference.length]!;
      area += a.x * b.y - a.y * b.x;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) continue;
      const parallel = (along.x * dx + along.y * dy) / (size * length);
      if (Math.abs(parallel) < 0.6) continue;
      const t = Math.max(
        0,
        Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (length * length)),
      );
      const gap = Math.hypot(at.x - a.x - t * dx, at.y - a.y - t * dy);
      if (gap < nearestAligned) {
        nearestAligned = gap;
        alignment = parallel;
      }
    }
    outward = -Math.sign(area * alignment);
  }
  let best: { at: ShirtPoint; distance: number } | undefined;
  for (let i = 0; i < outline.length - (closed ? 0 : 1); i++) {
    const a = outline[i]!,
      b = outline[(i + 1) % outline.length]!;
    const ux = b.x - a.x,
      uy = b.y - a.y;
    const determinant = nx * uy - ny * ux;
    if (Math.abs(determinant) < 1e-8) continue;
    const dx = a.x - at.x,
      dy = a.y - at.y;
    const t = (dx * uy - dy * ux) / determinant;
    const onEdge = (dx * ny - dy * nx) / determinant;
    const distance = Math.abs(t);
    if (
      onEdge >= -1e-6 &&
      onEdge <= 1 + 1e-6 &&
      t * outward >= -0.02 &&
      (!best || distance < best.distance)
    )
      best = { at: { x: at.x + nx * t, y: at.y + ny * t }, distance };
  }
  return best;
}

function placketRun(
  fixture: ShirtFixture,
  pieceId: string,
  fasteners: AssemblyInspection['fasteners'],
  cut: readonly ShirtPoint[],
): Run | undefined {
  const panel = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  const sewingContour = shirtStitchingContour(fixture, pieceId);
  if (!panel || !sewingContour) return;
  const marks = fasteners.flatMap(({ a, b }) =>
    [a, b].filter((side) => side.pieceId === pieceId).map((side) => fastenerPoint(fixture, side)),
  );
  if (marks.length < 2) return;
  const first = marks[0]!,
    last = marks.at(-1)!;
  const dx = last.x - first.x,
    dy = last.y - first.y;
  const length = Math.hypot(dx, dy);
  if (length < 15) return;
  const tangent = { x: dx / length, y: dy / length };
  const n = { x: tangent.y, y: -tangent.x };
  const mid = marks[Math.floor(marks.length / 2)]!;
  const sign = Math.sign(
    (mid.x - panel.sourceCenterMm.x) * n.x + (mid.y - panel.sourceCenterMm.y) * n.y,
  );
  if (!sign) return;
  const normal = { x: n.x * sign, y: n.y * sign };
  const map = (p: ShirtPoint) => ({
    x: p.x * normal.x + p.y * normal.y,
    y: p.x * tangent.x + p.y * tangent.y,
  });
  const point = (x: number, y: number): ShirtPoint => ({
    x: x * normal.x + y * tangent.x,
    y: x * normal.y + y * tangent.y,
  });
  const cutChart = cut.map(map),
    sewChart = sewingContour.map(map);
  const stations = marks.map(map).sort((a, b) => a.y - b.y);
  const sewing: ShirtPoint[] = [],
    raw: ShirtPoint[] = [];
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]!,
      b = stations[i]!;
    const steps = Math.max(1, Math.ceil((b.y - a.y) / 8));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      const along = a.y + (b.y - a.y) * t;
      const row = a.x + (b.x - a.x) * t;
      const fold = placketBorderAt(sewChart, along, 1);
      const edge = placketBorderAt(cutChart, along, 1);
      if (
        fold === undefined ||
        edge === undefined ||
        fold < row ||
        fold - row > 35 ||
        edge < fold ||
        edge - fold > maxAllowanceMm
      )
        continue;
      sewing.push(point(fold, along));
      raw.push(point(edge, along));
    }
  }
  return sewing.length >= 2 ? { pieceId, sewing, cut: raw } : undefined;
}

function inspectionRuns(
  target: AssemblyInspection,
  fixture: ShirtFixture,
  cuttingOutlines: ReadonlyMap<string, readonly ShirtPoint[]>,
  omitSeams: ReadonlySet<string>,
) {
  const cut = (id: string) =>
    cuttingOutlines.get(id) ??
    fixture.pieces
      .find(({ pieceId }) => pieceId === id)
      ?.contours[0].vertices.map(({ pointMm }) => pointMm) ??
    [];
  if (!target.seams.length)
    return target.layers.flatMap(({ pieceId }) => {
      const run = placketRun(fixture, pieceId, target.fasteners, cut(pieceId));
      return run ? [run] : [];
    });
  return target.seams
    .filter(({ id }) => !omitSeams.has(id))
    .flatMap((seam) =>
      seamChains(seam)
        .flat()
        .flatMap((side): Run[] => {
          const explicitCut = seam.stitchOn === 'cut';
          const sewingContour = shirtStitchingContour(fixture, side.pieceId);
          if (!explicitCut && !sewingContour) return [];
          const machinePath = previewShirtStitchingSide(
            fixture,
            side,
            explicitCut ? 'cut' : 'sewing',
            seam.proportional,
          );
          if (!machinePath) return [];
          const editedCut = cuttingOutlines.has(side.pieceId);
          return [
            {
              pieceId: side.pieceId,
              sewing: machinePath.samples,
              cut: editedCut ? cut(side.pieceId) : side.samples,
              cutClosed: editedCut || undefined,
              atCut: explicitCut || undefined,
              reference: editedCut ? sewingContour : undefined,
            },
          ];
        }),
    );
}

function fittedBoundary(
  frame: ShirtClothFrame,
  locate: ReturnType<typeof indexPomSurface>,
  pieceId: string,
  at: ShirtPoint,
  toward: ShirtPoint,
) {
  // A cut point can land just outside the fitted tessellation after DXF rounding.
  const length = Math.hypot(toward.x - at.x, toward.y - at.y);
  for (const shift of [0, 0.04, 0.15, 0.4]) {
    const t = length > 0 ? Math.min(1, shift / length) : 0;
    const hit = locate({
      pieceId,
      at: { x: at.x + (toward.x - at.x) * t, y: at.y + (toward.y - at.y) * t },
    });
    if (hit) return worldShirtSurfacePoint(frame, hit);
  }
}

type InspectionLine = { pieceId: string; a: Vec3; b: Vec3; color: number; allowance?: true };
type MaterialCorner = { pieceId: string; at: ShirtPoint };

const positionKey = ([x, y, z]: Vec3) => x + '/' + y + '/' + z;

// The solver's stations are on the physical mesh. The visible mesh may
// already have been welded, subdivided and lifted away from the avatar.
// Locate the station only on its own piece, even on a multi-part seam.
function visibleStation(frame: ShirtClothFrame, ids: ReadonlySet<string>, at: Vec3) {
  const point = new Vector3(...at);
  const nearest = new Vector3();
  const face = new Triangle();
  let best: { pieceId: string; sewing: Vec3 } | undefined;
  let gap = Infinity;
  for (const { sourcePiece, patternPieceId, triangleOffset, triangleCount } of frame.ranges) {
    const pieceId = sourcePiece?.pieceId ?? patternPieceId;
    if (!pieceId || !ids.has(pieceId)) continue;
    for (let i = triangleOffset * 9; i < (triangleOffset + triangleCount) * 9; i += 9) {
      face.a.fromArray(frame.positionsM, i);
      face.b.fromArray(frame.positionsM, i + 3);
      face.c.fromArray(frame.positionsM, i + 6);
      face.closestPointToPoint(point, nearest);
      const distance = nearest.distanceToSquared(point);
      if (distance < gap) {
        best = { pieceId, sewing: nearest.toArray() };
        gap = distance;
        if (!gap) return best;
      }
    }
  }
  return best;
}

function actualSeamLines(
  target: AssemblyInspection,
  fixture: ShirtFixture,
  frame: ShirtClothFrame,
  cutOutlines: ReadonlyMap<string, readonly ShirtPoint[]> | undefined,
  locate: ReturnType<typeof indexPomSurface> | undefined,
) {
  const traces = target.seams.flatMap((seam) => {
    const points = frame.seamPairsForOperation(seam.operationNumber);
    if (!points.length || points.length % 6 || !points.every(Number.isFinite)) return [];
    return [{ seam, points }];
  });
  const handled = new Set(traces.map(({ seam }) => seam.id));
  const anchors: Vec3[] = [];
  const lines: InspectionLine[] = [];
  const widths = new Map<string, [number, number]>();
  const corners = new Map<string, MaterialCorner[]>();
  const chart = frame.patternPositionsMm;
  const hasChart = locate && chart && chart.length / 2 === frame.positionsM.length / 3;
  const pieceIds = new Set(target.layers.map(({ pieceId }) => pieceId));
  if (hasChart && chart) {
    for (const { points } of traces)
      for (let i = 0; i < points.length; i += 3)
        corners.set(positionKey([points[i]!, points[i + 1]!, points[i + 2]!]), []);
    for (const { sourcePiece, patternPieceId, triangleOffset, triangleCount } of frame.ranges) {
      const pieceId = sourcePiece?.pieceId ?? patternPieceId;
      if (!pieceId || !pieceIds.has(pieceId)) continue;
      for (let i = triangleOffset * 3; i < (triangleOffset + triangleCount) * 3; i++) {
        const at = { x: chart[i * 2]!, y: chart[i * 2 + 1]! };
        const position = [
          frame.positionsM[i * 3]!,
          frame.positionsM[i * 3 + 1]!,
          frame.positionsM[i * 3 + 2]!,
        ] as const;
        const matching = corners.get(positionKey(position));
        if (
          matching &&
          Number.isFinite(at.x) &&
          Number.isFinite(at.y) &&
          !matching.some(
            (corner) => corner.pieceId === pieceId && corner.at.x === at.x && corner.at.y === at.y,
          )
        )
          matching.push({ pieceId, at });
      }
    }
  }
  const contours =
    cutOutlines &&
    new Map(
      target.layers.map(({ pieceId }) => {
        const original = fixture.pieces
          .find((piece) => piece.pieceId === pieceId)
          ?.contours[0].vertices.map(({ pointMm }) => pointMm);
        return [
          pieceId,
          {
            cut: cutOutlines.get(pieceId) ?? original,
            sewing: shirtStitchingContour(fixture, pieceId) ?? original,
          },
        ];
      }),
    );
  for (const { seam, points } of traces) {
    for (const [side, spans] of seamChains(seam).entries()) {
      const ids = new Set(spans.map(({ pieceId }) => pieceId));
      const stations = Array.from({ length: points.length / 6 }, (_, index) => {
        const i = index * 6;
        const first = i + side * 3;
        const sewing: Vec3 = [points[first]!, points[first + 1]!, points[first + 2]!];
        if (side === 0)
          anchors.push([
            (points[i]! + points[i + 3]!) / 2,
            (points[i + 1]! + points[i + 4]!) / 2,
            (points[i + 2]! + points[i + 5]!) / 2,
          ]);
        const candidates =
          corners.get(positionKey(sewing))?.filter(({ pieceId }) => ids.has(pieceId)) ?? [];
        // When sewn vertices occupy the same position, the material-side span
        // distinguishes the two original points on the same pattern.
        const ranked =
          candidates.length < 2
            ? candidates
            : candidates
                .map((corner) => ({
                  ...corner,
                  gap: Math.min(
                    ...spans
                      .filter(({ pieceId }) => pieceId === corner.pieceId)
                      .map(
                        (span) =>
                          nearest(corner.at, span.fitSewingSamples ?? span.samples)?.distance ??
                          Infinity,
                      ),
                  ),
                }))
                .sort((a, b) => a.gap - b.gap);
        const corner = ranked[0];
        if (!cutOutlines && !corner) {
          const hit = visibleStation(frame, ids, sewing);
          return { corner, pieceId: hit?.pieceId, sewing: hit?.sewing ?? sewing };
        }
        const pieceId = corner?.pieceId ?? (ids.size === 1 ? spans[0]?.pieceId : undefined);
        return { corner, pieceId, sewing };
      });
      let previous: { pieceId: string; sewing: Vec3; edge?: Vec3 } | undefined;
      for (const [index, { corner, pieceId, sewing }] of stations.entries()) {
        if (!pieceId) {
          previous = undefined;
          continue;
        }
        const before = stations[index - 1],
          after = stations[index + 1];
        const from = before?.pieceId === pieceId ? before.corner?.at : corner?.at;
        const to = after?.pieceId === pieceId ? after.corner?.at : corner?.at;
        const contour = contours?.get(pieceId);
        const measured =
          contour &&
          corner &&
          (seam.stitchOn === 'cut'
            ? { at: corner.at, distance: 0 }
            : contour?.cut &&
              from &&
              to &&
              transverseCut(
                corner.at,
                { x: to.x - from.x, y: to.y - from.y },
                contour.cut,
                true,
                contour.sewing,
              ));
        let edge: Vec3 | undefined;
        if (locate && corner && measured && measured.distance <= maxAllowanceMm) {
          edge =
            measured.distance <= 0.02
              ? sewing
              : fittedBoundary(frame, locate, pieceId, measured.at, corner.at);
          if (edge) {
            const width = measured.distance <= 0.02 ? 0 : measured.distance;
            const old = widths.get(pieceId);
            widths.set(pieceId, [
              Math.min(old?.[0] ?? Infinity, width),
              Math.max(old?.[1] ?? 0, width),
            ]);
            if (index % 4 === 0 && width > 0.3)
              lines.push({ pieceId, a: sewing, b: edge, color: nearColor, allowance: true });
          }
        }
        if (previous?.pieceId === pieceId) {
          lines.push({ pieceId, a: previous.sewing, b: sewing, color: seamColor });
          if (previous.edge && edge)
            lines.push({ pieceId, a: previous.edge, b: edge, color: nearColor, allowance: true });
        }
        previous = { pieceId, sewing, edge };
      }
    }
  }
  return { handled, anchors, lines, widths };
}

function insideDirection(frame: ShirtClothFrame, target: AssemblyInspection, at: Vector3) {
  const shell = target.declaredOutsideFirst?.[0] ?? target.layers[0]?.pieceId;
  const points = frame.positionsM;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    midpoint = new Vector3();
  const normals: { distance: number; area: Vector3 }[] = [];
  for (const { sourcePiece, patternPieceId, triangleOffset, triangleCount } of frame.ranges) {
    if ((sourcePiece?.pieceId ?? patternPieceId) !== shell) continue;
    for (let i = triangleOffset * 9; i < (triangleOffset + triangleCount) * 9; i += 9) {
      a.fromArray(points, i);
      b.fromArray(points, i + 3);
      c.fromArray(points, i + 6);
      midpoint.copy(a).add(b).add(c).divideScalar(3);
      const area = b.sub(a).cross(c.sub(a)).clone();
      if (area.lengthSq() > 1e-14) normals.push({ distance: midpoint.distanceTo(at), area });
    }
  }
  normals.sort((a2, b2) => a2.distance - b2.distance);
  const mean = normals
    .slice(0, 60)
    .reduce(
      (sum, { area, distance }) => sum.addScaledVector(area, 1 / (0.008 + distance)),
      new Vector3(),
    );
  return mean.lengthSq() > 1e-12
    ? mean.normalize().negate()
    : new Vector3(...(target.insideHint ?? [-at.x, 0.07, -at.z])).normalize();
}

function layerDepths(
  frame: ShirtClothFrame,
  layers: AssemblyInspection['layers'],
  center: Vector3,
  direction: Vector3,
  radius: number,
  preferred: readonly string[],
) {
  const needed = new Set(layers.map(({ pieceId }) => pieceId));
  const across = new Vector3(0, 1, 0).cross(direction).normalize();
  if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
  const up = direction.clone().cross(across).normalize();
  const ray = new Ray(new Vector3(), direction.clone().negate());
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  let best: { ids: string[]; coincident: boolean; score: number; point: Vec3 } | undefined;
  for (const x of [0, -0.008, 0.008, -0.02, 0.02, -0.035, 0.035])
    for (const y of [0, -0.008, 0.008, -0.02, 0.02, -0.035, 0.035]) {
      ray.origin
        .copy(center)
        .addScaledVector(direction, radius)
        .addScaledVector(across, x)
        .addScaledVector(up, y);
      const hits = new Map<string, number>();
      for (const { sourcePiece, patternPieceId, triangleOffset, triangleCount } of frame.ranges) {
        const id = sourcePiece?.pieceId ?? patternPieceId;
        if (!id || !needed.has(id)) continue;
        for (let i = triangleOffset * 9; i < (triangleOffset + triangleCount) * 9; i += 9) {
          const at = ray.intersectTriangle(
            a.fromArray(frame.positionsM, i),
            b.fromArray(frame.positionsM, i + 3),
            c.fromArray(frame.positionsM, i + 6),
            false,
            hit,
          );
          if (!at) continue;
          const distance = at.distanceTo(ray.origin);
          if (distance > radius * 2 || distance >= (hits.get(id) ?? Infinity)) continue;
          hits.set(id, distance);
        }
      }
      const sorted = [...hits].sort((a2, b2) => a2[1] - b2[1]);
      const coincident = sorted.some((entry, i) => i > 0 && entry[1] - sorted[i - 1]![1] < 0.0007);
      const ids = sorted.map(([id]) => id);
      if (preferred.length && !preferred.every((id) => ids.includes(id))) continue;
      const score = sorted.length - (coincident ? 0.2 : 0) - 2 * (Math.abs(x) + Math.abs(y));
      if (sorted.length && (!best || score > best.score))
        best = { ids, coincident, score, point: ray.at(sorted[0]![1], new Vector3()).toArray() };
    }
  return best && best.ids.length >= 2 ? best : undefined;
}

export function inspectAssembly(
  target: AssemblyInspection,
  fixture: ShirtFixture,
  frame: ShirtClothFrame,
  // Only an explicit pattern measurement has a cut outline. The 3D
  // fitting ends at the stitching and must not construct fabric past it.
  cuttingOutlines: ReadonlyMap<string, readonly ShirtPoint[]> | undefined,
  locate: ReturnType<typeof indexPomSurface> | undefined,
) {
  const positions = frame.positionsM;
  if (
    !frame.isCurrent() ||
    !positions.length ||
    positions.length % 9 ||
    !positions.every(Number.isFinite) ||
    frame.ranges.some(
      ({ triangleOffset, triangleCount }) =>
        !Number.isInteger(triangleOffset) ||
        triangleOffset < 0 ||
        !Number.isInteger(triangleCount) ||
        triangleCount < 1 ||
        (triangleOffset + triangleCount) * 9 > positions.length,
    )
  )
    return;
  const pieceIds = new Set(target.layers.map(({ pieceId }) => pieceId));
  const available = frame.ranges.some(({ sourcePiece, patternPieceId }) =>
    pieceIds.has(sourcePiece?.pieceId ?? patternPieceId ?? ''),
  );
  if (!available) return;
  const { handled, anchors, lines, widths } = actualSeamLines(
    target,
    fixture,
    frame,
    cuttingOutlines,
    locate,
  );
  if (locate && !cuttingOutlines) {
    // When the solver did not record a seam trace, locate the sewing
    // path on the fitted surface without visiting the allowance.
    for (const seam of target.seams) {
      if (handled.has(seam.id)) continue;
      for (const side of seamChains(seam).flat()) {
        const path = previewShirtStitchingSide(fixture, side, 'sewing', seam.proportional);
        if (!path) continue;
        let previous: Vec3 | undefined;
        for (const at of path.samples) {
          const hit = locate({ pieceId: side.pieceId, at });
          const stitch = hit && worldShirtSurfacePoint(frame, hit);
          if (stitch) {
            anchors.push(stitch);
            if (previous)
              lines.push({ pieceId: side.pieceId, a: previous, b: stitch, color: seamColor });
          }
          previous = stitch;
        }
      }
    }
  }
  if (locate && cuttingOutlines) {
    for (const run of inspectionRuns(target, fixture, cuttingOutlines, handled)) {
      const chart = pathOf(run.sewing, false);
      if (!chart || chart.total < 1) continue;
      const count = Math.max(3, Math.min(72, Math.ceil(chart.total / 4)));
      let previous: { stitch: Vec3; edge: Vec3 } | undefined;
      for (let i = 0; i <= count; i++) {
        const probe = pointAt(chart, (chart.total * (i + 0.5)) / (count + 1));
        const toward = pointAt(
          chart,
          Math.min(chart.total, (chart.total * (i + 0.8)) / (count + 1)),
        );
        const cut = run.atCut
          ? { at: probe, distance: 0 }
          : transverseCut(
              probe,
              { x: toward.x - probe.x, y: toward.y - probe.y },
              run.cut,
              run.cutClosed ?? false,
              run.reference,
            );
        if (!cut || cut.distance > maxAllowanceMm) {
          previous = undefined;
          continue;
        }
        const stitch = fittedBoundary(frame, locate, run.pieceId, probe, toward);
        const edge = fittedBoundary(frame, locate, run.pieceId, cut.at, probe);
        if (!stitch || !edge) {
          previous = undefined;
          continue;
        }
        const old = widths.get(run.pieceId);
        widths.set(run.pieceId, [
          Math.min(old?.[0] ?? Infinity, cut.distance),
          Math.max(old?.[1] ?? 0, cut.distance),
        ]);
        if (previous) {
          lines.push({ pieceId: run.pieceId, a: previous.stitch, b: stitch, color: seamColor });
          if (cut.distance > 0.02)
            lines.push({
              pieceId: run.pieceId,
              a: previous.edge,
              b: edge,
              color: nearColor,
              allowance: true,
            });
        }
        if (i % 5 === 0 && cut.distance >= 0.3)
          lines.push({
            pieceId: run.pieceId,
            a: stitch,
            b: edge,
            color: nearColor,
            allowance: true,
          });
        previous = { stitch, edge };
        if (i % 4 === 0) anchors.push(stitch);
      }
    }
  }
  let fastenerCenter: Vector3 | undefined;
  if (target.fasteners.length && locate) {
    const focus =
      target.fasteners.find(({ id }) => id === target.focusFastener) ??
      target.fasteners[Math.floor(target.fasteners.length / 2)];
    for (const pair of target.fasteners) {
      const pin = [pair.a, pair.b].flatMap((side) => {
        const hit = locate({ pieceId: side.pieceId, at: fastenerPoint(fixture, side) });
        const at = hit && worldShirtSurfacePoint(frame, hit);
        return at ? [at] : [];
      });
      anchors.push(...pin);
      if (pair === focus && pin.length)
        fastenerCenter = pin
          .reduce((sum, point) => sum.add(new Vector3(...point)), new Vector3())
          .divideScalar(pin.length);
    }
  }
  if (!anchors.length) {
    for (const { sourcePiece, patternPieceId, triangleOffset, triangleCount } of frame.ranges) {
      if (!pieceIds.has(sourcePiece?.pieceId ?? patternPieceId ?? '')) continue;
      for (let i = triangleOffset * 9; i < (triangleOffset + triangleCount) * 9; i += 27)
        anchors.push([frame.positionsM[i]!, frame.positionsM[i + 1]!, frame.positionsM[i + 2]!]);
    }
  }
  if (!anchors.length) return;
  const average = anchors
    .reduce((sum, p) => sum.add(new Vector3(...p)), new Vector3())
    .divideScalar(anchors.length);
  const center =
    fastenerCenter ??
    new Vector3(
      ...anchors.reduce((best, point) =>
        average.distanceToSquared(new Vector3(...point)) <
        average.distanceToSquared(new Vector3(...best))
          ? point
          : best,
      ),
    );
  const direction = insideDirection(frame, target, center);
  const longest = anchors.reduce(
    (max, point) => Math.max(max, center.distanceTo(new Vector3(...point))),
    0,
  );
  const radiusM = Math.max(0.078, Math.min(0.34, longest * 1.12));
  const depths = layerDepths(
    frame,
    target.layers,
    center,
    direction,
    radiusM,
    target.declaredOutsideFirst ?? [],
  );
  const camera: AssemblyInspectionCamera = {
    centerM: center.toArray(),
    direction: direction.toArray(),
    radiusM,
  };
  return { camera, lines, widths, depths };
}
