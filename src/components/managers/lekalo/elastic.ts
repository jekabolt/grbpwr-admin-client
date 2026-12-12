import { z } from 'zod';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, type PatternMark } from './pattern-marks';

const id = z.string().min(1).max(200);
export const elasticSchema = z.array(z.object({
  id,
  pieceId: id,
  kind: z.enum(['elastic', 'shirring']),
  target: z.discriminatedUnion('type', [
    z.object({ type: z.literal('edge'), from: id, to: id }),
    z.object({ type: z.literal('line'), markId: id, inward: z.union([z.literal(-1), z.literal(1)]) }),
  ]),
  ratio: z.number().min(1).max(4),
  rows: z.number().int().min(1).max(20),
  spacingMm: z.number().min(6).max(25),
  widthMm: z.number().min(2).max(50),
})).max(128).refine((value) => value.length === new Set(value.map(({ id }) => id)).size);
export type Elastic = z.infer<typeof elasticSchema>[number];
export type ElasticPaths = { operation: Elastic; rows: readonly (readonly ShirtPoint[])[]; cutLengthMm: number };

export function elasticKey(workspace: string) { return 'lekalo:elastic:1:' + workspace; }
export function readElastic(workspace: string): Elastic[] {
  try { return elasticSchema.parse(JSON.parse(localStorage.getItem(elasticKey(workspace)) ?? '[]')); }
  catch { return []; }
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
    return { x: point.x - shift * (b.y - a.y) / length, y: point.y + shift * (b.x - a.x) / length };
  });
}
function rowFits(row: readonly ShirtPoint[], ring: readonly ShirtPoint[], holes: readonly (readonly ShirtPoint[])[]) {
  return row.every((point, i) => {
    const a = row[i - 1] ?? point;
    const count = Math.max(1, Math.ceil(measure(a, point) / 4));
    return Array.from({ length: count + 1 }, (_, step) => {
      const t = step / count;
      return { x: a.x + (point.x - a.x) * t, y: a.y + (point.y - a.y) * t };
    }).every((p) => (inside(p, ring) || onBoundary(ring, p)) &&
      holes.every((hole) => !inside(p, hole) && !onBoundary(hole, p)));
  });
}

export function projectElastic(fixture: ShirtFixture, marks: readonly PatternMark[], operation: Elastic): ElasticPaths {
  const piece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === operation.pieceId);
  if (!piece) throw new Error('Choose a pattern piece.');
  const { target } = operation;
  const contour = piece.contours[0].vertices;
  const ring = contour.map(({ pointMm }) => pointMm);
  const holes = piece.contours.filter(({ role }) => role === 'hole').map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
  let base: readonly ShirtPoint[];
  let inward: number;
  if (target.type === 'edge') {
    const from = contour.findIndex(({ vertexId }) => vertexId === target.from);
    const to = contour.findIndex(({ vertexId }) => vertexId === target.to);
    if (from < 0 || to < 0 || from === to) throw new Error('The saved edge has changed.');
    base = Array.from({ length: (to - from + contour.length) % contour.length + 1 }, (_, index) =>
      contour[(from + index) % contour.length]!.pointMm);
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
  const length = rows.reduce((total, row) =>
    total + row.slice(1).reduce((sum, point, index) => sum + measure(row[index]!, point), 0), 0);
  return { operation, rows, cutLengthMm: length / operation.ratio };
}

export function applyShirtElastic(
  fixture: ShirtFixture, marks: readonly PatternMark[], operations: readonly Elastic[],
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
        internal: [...features.internal, ...projected.rows.map((pts) => ({
          ...origin, kind: 'internal' as const, pts: [...pts], closed: false, label: operation.kind,
        }))],
      });
    } catch { /* Geometry can change after a saved operation was authored. */ }
  }
  return { ...fixture, pieceFeatures, authoredElastic: applied };
}
