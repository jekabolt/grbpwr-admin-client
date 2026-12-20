import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamSpacingMm } from './folded-seam';
import { seamChains } from './seam-chain';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, type PatternMark } from './pattern-marks';

const id = z.string().min(1).max(200);
export const elasticSchema = z
  .array(
    z.object({
      id,
      pieceId: id,
      kind: z.enum(['elastic', 'shirring']),
      target: z.discriminatedUnion('type', [
        z.object({ type: z.literal('edge'), from: id, to: id }),
        z.object({
          type: z.literal('seam'),
          seamKey: id,
          trimStartMm: z.number().nonnegative(),
          trimEndMm: z.number().nonnegative(),
        }),
        z.object({
          type: z.literal('line'),
          markId: id,
          inward: z.union([z.literal(-1), z.literal(1)]),
        }),
      ]),
      ratio: z.number().min(1).max(4),
      rows: z.number().int().min(1).max(20),
      spacingMm: z.number().min(6).max(25),
      widthMm: z.number().min(2).max(50),
    }),
  )
  .max(128)
  .refine((value) => value.length === new Set(value.map(({ id }) => id)).size);
export type Elastic = z.infer<typeof elasticSchema>[number];
export type ElasticPaths = {
  operation: Elastic;
  rows: readonly (readonly ShirtPoint[])[];
  cutLengthMm: number;
};

export function elasticKey(workspace: string) {
  return 'lekalo:elastic:1:' + workspace;
}
export function readElastic(workspace: string, fixture?: ShirtFixture): Elastic[] {
  try {
    const saved = wsLocal.getItem(elasticKey(workspace));
    if (saved === null && fixture) return sheetElastic(fixture);
    return elasticSchema.parse(JSON.parse(saved ?? '[]'));
  } catch {
    return [];
  }
}

// Reuse the material points of the existing seam. Drawing a second
// sampling of the same edge doubles its stitches on a refined mesh.
function sewnPath(
  fixture: ShirtFixture,
  pieceId: string,
  target: Extract<Elastic['target'], { type: 'seam' }>,
) {
  const seam = fixture.seams.find((s) => s.id === target.seamKey);
  if (!seam || seam.stitchOn !== 'sewing' || !seam.proportional || seam.zipper) return;
  const [a, b] = seamChains(seam);
  const sides = [...a, ...b].filter((s) => s.pieceId === pieceId);
  if (sides.length !== 1 || !sides[0]!.fitSewingSamples) return;
  const side = sides[0]!;
  const path = pathOf(side.fitSewingSamples!, false);
  if (!path) return;
  const start = target.trimStartMm,
    end = path.total - target.trimEndMm;
  if (!(end > start)) return;
  const plan = pairShirtPatternSeam(fixture, seam, seamSpacingMm, 'sewing', false);
  if (plan.status !== 'matched') return;
  const key = a.includes(side) ? 'a' : 'b';
  const backward = !!side.walkBackward !== (key === 'b' && seam.direction === 'reversed');
  const pts = [pointAt(path, start)];
  for (const pair of backward ? [...plan.pairs].reverse() : plan.pairs) {
    const station = pair[key];
    if (station.pieceId !== pieceId) continue;
    const at = backward ? path.total - station.spanArcMm : station.spanArcMm;
    if (at <= start || at >= end) continue;
    if (dist(pointAt(path, at), station.pointMm) > 0.001) return;
    if (dist(pts.at(-1)!, station.pointMm) > 0.001) pts.push(station.pointMm);
  }
  const last = pointAt(path, end);
  if (pts.length > 1 && dist(pts.at(-1)!, last) <= 0.001) pts.pop();
  pts.push(last);
  const sampled = pathOf(pts, false);
  if (!sampled) return;
  return { pts, length: end - start, sampled: sampled.total };
}

export function sheetElastic(fixture: ShirtFixture): Elastic[] {
  const sheets = fixture.sheetLayers;
  if (!sheets?.card) return [];
  const operations: Elastic[] = [];
  for (const op of sheets.card.operations) {
    const { operationNumber, elastic } = op;
    if (!elastic) continue;
    const { pieceLineKey, seamKey, trimStartMm, trimEndMm, widthMm, takeUpMm } = elastic;
    const joins = sheets.card.seams.filter((r) => r.seam_key === seamKey);
    if (
      joins.length !== 1 ||
      joins[0]!.status !== 'confirmed' ||
      joins[0]!.review ||
      joins[0]!.stale
    )
      continue;
    const source = sheets.card.operations.filter(
      (step) =>
        step.seamKeys?.includes(seamKey) &&
        step.pieceLineKeys?.includes(pieceLineKey) &&
        (step === op ||
          (step.operationNumber < operationNumber &&
            step.outputUnitKey &&
            op.inputKeys?.includes(step.outputUnitKey))),
    );
    if (source.length !== 1) continue;
    const panels = fixture.pieces.filter((p) => sheets.lineByPiece.get(p.pieceId) === pieceLineKey);
    if (panels.length !== 1) continue;
    const pieceId = panels[0]!.pieceId;
    const target = { type: 'seam' as const, seamKey, trimStartMm, trimEndMm };
    const path = sewnPath(fixture, pieceId, target);
    if (!path || path.length <= takeUpMm) continue;
    // Measure the requested reduction on the true path, but tension
    // the segments the mesh will use between the existing stitches.
    const ratio = takeUpMm ? path.sampled / (path.length - takeUpMm) : 1;
    const value = elasticSchema.safeParse([
      {
        id: 'sheet-elastic-' + operationNumber,
        pieceId,
        target,
        kind: 'elastic',
        widthMm,
        ratio,
        rows: 1,
        spacingMm: 15,
      },
    ]);
    if (value.success && value.data[0]) operations.push(value.data[0]);
  }
  const result = elasticSchema.safeParse(operations);
  return result.success ? result.data : [];
}
const measure = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function onBoundary(points: readonly ShirtPoint[], p: ShirtPoint) {
  return points.some((a, i) => {
    const b = points[(i + 1) % points.length]!;
    return Math.abs(measure(a, p) + measure(p, b) - measure(a, b)) < 1e-5;
  });
}
function offset(points: readonly ShirtPoint[], shift: number) {
  return points.map((point, i) => {
    const a = i ? points[i - 1]! : point;
    const b = points[i + 1] ?? point;
    const length = measure(a, b);
    if (length <= 1e-6) return point;
    return {
      x: point.x - (shift * (b.y - a.y)) / length,
      y: point.y + (shift * (b.x - a.x)) / length,
    };
  });
}
function rowFits(
  row: readonly ShirtPoint[],
  ring: readonly ShirtPoint[],
  holes: readonly (readonly ShirtPoint[])[],
) {
  return row.every((point, i) => {
    const a = row[i - 1] ?? point;
    const count = Math.max(1, Math.ceil(measure(a, point) / 4));
    return Array.from({ length: count + 1 }, (_, step) => {
      const t = step / count;
      return { x: a.x + (point.x - a.x) * t, y: a.y + (point.y - a.y) * t };
    }).every(
      (p) =>
        (inside(p, ring) || onBoundary(ring, p)) &&
        holes.every((hole) => !inside(p, hole) && !onBoundary(hole, p)),
    );
  });
}

export function projectElastic(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  operation: Elastic,
): ElasticPaths {
  const piece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === operation.pieceId);
  if (!piece) throw new Error('Choose a pattern piece.');
  const { target } = operation;
  const contour = piece.contours[0].vertices;
  const ring = contour.map(({ pointMm }) => pointMm);
  const holes = piece.contours
    .filter(({ role }) => role === 'hole')
    .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
  let base: readonly ShirtPoint[];
  let inward: number;
  if (target.type === 'seam') {
    const path = sewnPath(fixture, operation.pieceId, target);
    if (!path || operation.kind !== 'elastic') throw new Error('The saved seam has changed.');
    base = path.pts;
    inward = 0;
  } else if (target.type === 'edge') {
    const from = contour.findIndex(({ vertexId }) => vertexId === target.from);
    const to = contour.findIndex(({ vertexId }) => vertexId === target.to);
    if (from < 0 || to < 0 || from === to) throw new Error('The saved edge has changed.');
    base = Array.from(
      { length: ((to - from + contour.length) % contour.length) + 1 },
      (_, index) => contour[(from + index) % contour.length]!.pointMm,
    );
    const area = ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      return sum + p.x * q.y - q.x * p.y;
    }, 0);
    inward = Math.sign(area);
  } else {
    const mark = marks.find(({ id, pieceId }) => id === target.markId && pieceId === piece.pieceId);
    if (!mark) throw new Error('The saved internal line has changed.');
    base = markPath(fixture, mark);
    inward = target.inward;
  }
  if (base.length < 2) throw new Error('Choose a longer path.');
  if (target.type === 'edge' && operation.kind === 'elastic' && operation.ratio > 1.67)
    throw new Error('An edge casing supports a gather ratio of up to 1.67.');
  const rows = [base];
  for (let i = 1; i < (operation.kind === 'shirring' ? operation.rows : 1); i++) {
    const row = offset(base, i * operation.spacingMm * inward);
    if (!rowFits(row, ring, holes)) break;
    rows.push(row);
  }
  if (!rowFits(base, ring, holes)) throw new Error('Keep the elastic path on the fabric.');
  const length = rows.reduce(
    (total, row) =>
      total + row.slice(1).reduce((sum, point, index) => sum + measure(row[index]!, point), 0),
    0,
  );
  return { operation, rows, cutLengthMm: length / operation.ratio };
}

export function applyShirtElastic(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  operations: readonly Elastic[],
): ShirtFixture {
  if (!operations.length) return fixture;
  const pieceFeatures = new Map(fixture.pieceFeatures);
  const applied: ElasticPaths[] = [];
  for (const operation of operations) {
    try {
      const projected = projectElastic(fixture, marks, operation);
      const piece = fixture.pieces.find(({ pieceId }) => pieceId === operation.pieceId)!;
      const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
      const features = pieceFeatures.get(key);
      if (!features) continue;
      applied.push(projected);
      const origin = { origin: 'operator' as const, ranges: [], confidence: 1 };
      pieceFeatures.set(key, {
        ...features,
        internal: [
          ...features.internal,
          ...projected.rows.map((pts) => ({
            ...origin,
            kind: 'internal' as const,
            pts: [...pts],
            closed: false,
            label: operation.kind,
          })),
        ],
      });
    } catch {
      /* Geometry can change after a saved operation was authored. */
    }
  }
  return { ...fixture, pieceFeatures, authoredElastic: applied };
}
