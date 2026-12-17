import { Clipper, FillRule, Path64, Point64 } from 'clipper2-js';
import { pathOf, pointAt, pointInRing } from 'lib/grade-map/geom';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtEdgeFinish } from './edge-finishing';
import type { ShirtPoint } from './fixture';

type ThreadFinish = 'zigzag' | 'overlock-two' | 'overlock-three' | 'overlock-four' | 'lettuce-edge';
type Treatment = ThreadFinish | 'pinked';
type TreatmentEdge = Readonly<{
  a: ShirtPoint;
  b: ShirtPoint;
  unit: ShirtPoint;
  finish?: ShirtEdgeFinish;
}>;

export type EdgeFinishStroke = Readonly<{
  kind: ThreadFinish;
  points: ShirtPoint[];
  needle: boolean;
}>;

export const EDGE_FINISH_STITCH_COLOR = '#28815e';
export const EDGE_FINISH_STITCH_PREFIX = 'Edge stitch: ';
const threadCount: Readonly<Record<ThreadFinish, number>> = {
  zigzag: 1,
  'overlock-two': 2,
  'overlock-three': 3,
  'overlock-four': 4,
  'lettuce-edge': 3,
};

export function isThreadedEdge(kind: ShirtEdgeFinish['kind']): kind is ThreadFinish {
  return Object.hasOwn(threadCount, kind);
}

function treatmentOf(edge: TreatmentEdge): Treatment | undefined {
  const kind = edge.finish?.kind;
  return kind && (kind === 'pinked' || isThreadedEdge(kind)) ? kind : undefined;
}

function treatmentRuns(edges: readonly TreatmentEdge[]) {
  // Start at a discontinuity so a span passing vertex zero keeps a single stitch pitch.
  const breaks = (i: number) => {
    const current = edges[i]!;
    const previous = edges[(i + edges.length - 1) % edges.length]!;
    return treatmentOf(previous) !== treatmentOf(current) ||
      previous.unit.x * current.unit.x + previous.unit.y * current.unit.y < 0.5;
  };
  const origin = Math.max(0, edges.findIndex((_, i) => breaks(i)));
  const runs: { kind: Treatment; points: ShirtPoint[] }[] = [];
  for (let offset = 0; offset < edges.length; offset++) {
    const i = (origin + offset) % edges.length;
    const edge = edges[i]!;
    const kind = treatmentOf(edge);
    if (!kind) continue;
    if (offset === 0 || breaks(i)) runs.push({ kind, points: [edge.a] });
    runs.at(-1)!.points.push(edge.b);
  }
  return runs;
}

function placedPoint(path: NonNullable<ReturnType<typeof pathOf>>, arc: number, inset: number, winding: number) {
  const p = pointAt(path, arc);
  const a = pointAt(path, arc - 0.15);
  const b = pointAt(path, arc + 0.15);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  return distance > 1e-8
    ? { x: p.x - winding * inset * dy / distance, y: p.y + winding * inset * dx / distance }
    : p;
}

export function clipperEdgePath(points: readonly ShirtPoint[]) {
  const path = new Path64();
  const ordered = signedArea(points) < 0 ? [...points].reverse() : points;
  for (const { x, y } of ordered) {
    path.push(new Point64(Math.round(x * OFFSET_SCALE), Math.round(y * OFFSET_SCALE)));
  }
  return path;
}

export function projectEdgeTreatments(
  edges: readonly TreatmentEdge[],
  initialCut: ShirtPoint[],
  winding: number,
  shellWithoutHems?: ShirtPoint[],
) {
  const teeth: Path64[] = [];
  const strokes: EdgeFinishStroke[] = [];
  for (const { kind, points } of treatmentRuns(edges)) {
    const path = pathOf(points, false);
    if (!path || path.total < 2) continue;
    const at = (arc: number, inset: number) => placedPoint(path, arc, inset, winding);
    if (kind === 'pinked') {
      const margin = Math.min(2, path.total / 6);
      const length = path.total - 2 * margin;
      const count = Math.max(1, Math.round(length / 4));
      const pitch = length / count;
      for (let i = 0; i < count; i++) {
        const center = margin + (i + 0.5) * pitch;
        const tip = at(center, Math.min(1.5, pitch * 0.39));
        if (!pointInRing(tip, initialCut)) continue;
        teeth.push(clipperEdgePath([at(center - 0.46 * pitch, -0.5), tip, at(center + 0.46 * pitch, -0.5)]));
      }
      continue;
    }

    const margin = Math.min(3, path.total / 5);
    const length = path.total - 2 * margin;
    const count = Math.max(1, Math.round(length / 3.2));
    const pitch = length / count;
    const thread = (insets: readonly number[], needle = false) => {
      const samples = Array.from({ length: count * insets.length + 1 }, (_, i) =>
        at(margin + (i * pitch) / insets.length, insets[i % insets.length]!),
      );
      // Concave corners or very narrow pieces can put a needle outside the cut.
      let points: ShirtPoint[] = [];
      for (const [i, p] of samples.entries()) {
        const previous = samples[i - 1];
        const midpoint = previous && { x: (previous.x + p.x) / 2, y: (previous.y + p.y) / 2 };
        if (previous && midpoint && pointInRing(previous, initialCut) &&
          pointInRing(midpoint, initialCut) && pointInRing(p, initialCut)) {
          if (!points.length) points.push(previous);
          points.push(p);
        } else if (points.length) {
          strokes.push({ kind, points, needle });
          points = [];
        }
      }
      if (points.length) strokes.push({ kind, points, needle });
    };
    if (kind === 'zigzag') {
      thread([1.5, 3.5]);
    } else if (kind === 'lettuce-edge') {
      // The stretch is added by differential feed when sewn, so the cutting outline stays flat.
      thread([0.6, 1.8]);
      thread([1.55], true);
      thread([1.2, 0.6, 1.65]);
    } else {
      thread([0.85, 2.8]);
      thread([2.35], true);
      if (threadCount[kind] >= 3) thread([1.85, 0.75, 2.5]);
      if (threadCount[kind] === 4) thread([3.8], true);
    }
  }

  if (!teeth.length) return { cut: initialCut, strokes, hemShell: undefined };
  const pinkedContour = (base: ShirtPoint[]) => {
    const rings = Clipper.Difference([clipperEdgePath(base)], teeth, FillRule.NonZero);
    if (rings.length !== 1 || rings[0]!.length < 3)
      throw new Error('Pinking needs a single cut outline. Choose a wider section of the piece.');
    const cut = rings[0]!.map(({ x, y }) => ({ x: Number(x) / OFFSET_SCALE, y: Number(y) / OFFSET_SCALE }));
    if (Math.sign(signedArea(cut)) !== winding) cut.reverse();
    return cut;
  };
  return {
    cut: pinkedContour(initialCut),
    strokes,
    hemShell: shellWithoutHems && pinkedContour(shellWithoutHems),
  };
}
