import type { ShirtPoint } from '../fixture';
import { adjacentGradeArcs, gradeAnchors, type BoundOutline } from './contour';
import { signedArea } from 'lib/grade-map/geom';
import type { PieceGrading, previewGradeEdit } from './operations';
import type { GradeSeries } from './rules';
import { gradeRun, seriesOf } from './height-grid';
import { gradeDrag, gradeFrame, stackPoint, type GradeStack } from './stack';
import { closestSegment } from './stations';

export type GradePreset = 'all' | 'base + active' | 'near' | 'ends' | 'solo';
export type GradePreview = ReturnType<typeof previewGradeEdit>;
export type GradeVisibility = { active: string; visible: readonly string[] };
export type GradeStyle = { color?: string; opacity?: number };
// Before the first explicit choice the desk is clean and Grading previews
// all sizes. From the first choice onwards the two views share one filter.
export type GradeSelection = readonly string[] | null | undefined;

// Some RUL files assign a rule to every sampled vertex of a smooth curve.
// Keep every hit target, but paint a full marker only where it has room.
export function denseGradePoints(anchors: ReadonlyMap<string, ShirtPoint>, unit: number) {
  const crowded = new Set<string>();
  const cell = 12 * unit;
  if (anchors.size <= 16 || !Number.isFinite(cell) || cell <= 0) return crowded;
  const bins = new Map<number, Map<number, { id: string; at: ShirtPoint }[]>>();
  for (const [id, at] of anchors) {
    const x = Math.floor(at.x / cell),
      y = Math.floor(at.y / cell);
    let column = bins.get(x);
    if (!column) {
      column = new Map();
      bins.set(x, column);
    }
    const bin = column.get(y);
    if (bin) bin.push({ id, at });
    else column.set(y, [{ id, at }]);
  }
  // Only one neighbour is needed. A dense curve can place hundreds of
  // vertices in the very same cell when the whole table is in view.
  const offsets = [0, -1, 1];
  point: for (const [id, at] of anchors) {
    const x = Math.floor(at.x / cell),
      y = Math.floor(at.y / cell);
    for (const dx of offsets) {
      const column = bins.get(x + dx);
      if (!column) continue;
      for (const dy of offsets) {
        const bin = column.get(y + dy);
        if (!bin) continue;
        for (const other of bin) {
          if (other.id !== id && Math.hypot(at.x - other.at.x, at.y - other.at.y) < cell) {
            crowded.add(id);
            continue point;
          }
        }
      }
    }
  }
  return crowded;
}

export function orderedGradePoints({ vertices, bindings }: BoundOutline) {
  const byVertex = new Map<string, string>();
  for (const [id, vertex] of bindings) byVertex.set(vertex, id);
  const ids: string[] = [];
  for (const vertex of vertices) {
    const id = byVertex.get(vertex);
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

export function deskGrades(sizes: readonly string[], selection: GradeSelection) {
  return sizes.filter((s) => selection === null || selection?.includes(s));
}
export function studioGrades(sizes: readonly string[], active: string, selection: GradeSelection) {
  return sizes.filter((s) => s === active || !selection || selection.includes(s));
}

export function gradePreset(series: GradeSeries, active: string, preset: GradePreset) {
  const { base } = series;
  const sizes = gradeRun(series, active).keys;
  if (preset === 'base + active' && !sizes.includes(base)) return [base, active];
  const i = sizes.indexOf(active);
  return sizes.filter((s, j) => {
    if (!s) return false;
    if (s === active) return true;
    switch (preset) {
      case 'all':
        return true;
      case 'base + active':
        return s === base;
      case 'near':
        return Math.abs(i - j) <= 1;
      case 'ends':
        return j === 0 || j === sizes.length - 1;
      case 'solo':
        return false;
    }
  });
}

export function changeVisible(view: GradeVisibility, size: string, show: boolean) {
  if (!show && view.active === size) throw new Error('Choose a different active size first.');
  return show ? [...new Set([...view.visible, size])] : view.visible.filter((s) => s !== size);
}

export function gradeScene(model: PieceGrading, stack?: GradeStack, preview?: GradePreview) {
  const { rings, sheet } = model;
  const base = rings.get(sheet.base)!;
  const changes = preview?.model === model ? preview.changes : undefined;
  const rows = new Map(
    [...rings].map(([size, source]) => {
      const outline = changes?.get(size);
      const ring = outline
        ? { ...source, outline, anchors: gradeAnchors({ ...source, outline }) }
        : source;
      // Keep the frame still for the duration of a drag, even when the
      // extreme point of a bounding box is the point being moved.
      const frame = gradeFrame(stack, base, source);
      return [size, { ring, frame, source }] as const;
    }),
  );
  return {
    rows,
    points: orderedGradePoints(base),
    base,
    sheet,
    series: seriesOf(model),
    fixture: model.fixture,
    dependencies: preview?.dependencies?.rules ?? model.workspace.grading?.dependencies,
    facing: model.workspace.pieces.find((p) => p.id === sheet.pieceId)?.facing,
    facings: model.workspace.grading?.sheets.flatMap((s) =>
      s.rows.flatMap((r) => (r.facing && r.facing.state !== 'detached' ? [r.facing] : [])),
    ),
  };
}
export type GradeScene = ReturnType<typeof gradeScene>;

// Use the last committed point on this cut. The base can be several steps away.
export function pointMovement(from?: ShirtPoint, to?: ShirtPoint) {
  if (!from || !to) return;
  const x = to.x - from.x,
    y = to.y - from.y;
  const mm = Math.hypot(x, y);
  if (mm < 1e-7) return;
  const direction =
    Math.abs(x) < 1e-7
      ? y > 0
        ? 'UP'
        : 'DOWN'
      : Math.abs(y) < 1e-7
        ? x > 0
          ? 'RIGHT'
          : 'LEFT'
        : 'MOVE';
  return { direction, mm };
}

// Missing, hidden or unaligned sizes break a trace. A straight line across
// a missing step would imply correspondence that the document does not have.
export function pointTrace(
  scene: GradeScene,
  visible: readonly string[],
  id: string,
  active = scene.sheet.base,
) {
  let prior: ShirtPoint | undefined;
  return gradeRun(scene.series, active).keys.flatMap((size) => {
    const row = scene.rows.get(size);
    const point = row?.ring.anchors.get(id);
    if (!point || !row?.frame || !visible.includes(size)) {
      prior = undefined;
      return [];
    }
    const at = stackPoint(row.frame, point);
    const from = prior;
    prior = at;
    return [{ size, at, from }];
  });
}

export function overlappingSizes(
  scene: GradeScene,
  visible: readonly string[],
  active: string,
  at: ShirtPoint,
  radius: number,
) {
  const hits = visible.flatMap((size) => {
    const row = scene.rows.get(size);
    if (!row?.frame) return [];
    const { frame } = row;
    const local = gradeDrag(frame, { x: at.x - frame.x, y: at.y - frame.y });
    const hit = closestSegment(row.ring.outline, local);
    return hit && hit.distance <= radius ? [{ size, d: hit.distance }] : [];
  });
  return hits
    .sort((a, b) => (a.size === active ? -1 : b.size === active ? 1 : a.d - b.d))
    .map((h) => h.size);
}

export function gradeReadings(scene: GradeScene, id: string) {
  const origin = scene.base.anchors.get(id);
  const values = new Map<string, ShirtPoint>();
  const lengths = new Map<string, ReturnType<typeof adjacentGradeArcs>>();
  for (const [size, { ring }] of scene.rows) {
    const at = ring.anchors.get(id);
    if (!origin || !at) continue;
    values.set(size, { x: at.x - origin.x, y: at.y - origin.y });
    if (ring.bindings.size >= 2) {
      const local = adjacentGradeArcs(ring, id);
      const reversed = signedArea(ring.outline) * signedArea(scene.base.outline) < 0;
      lengths.set(
        size,
        reversed ? { start: local.start, before: local.after, after: local.before } : local,
      );
    }
  }
  return { values, lengths };
}

export type GradeSpan = { size: string; side: 'before' | 'after' };

export function gradeSpan(
  scene: GradeScene,
  readings: ReturnType<typeof gradeReadings>,
  span: GradeSpan,
) {
  const { size, side } = span;
  const ring = scene.rows.get(size)?.ring;
  const local = readings.lengths.get(size);
  if (!ring || !local) return;
  const arc = local[side];
  const end = ring.anchors.get(arc.id);
  if (!end) return;
  const base = readings.lengths.get(scene.sheet.base)?.[side];
  return {
    points: [ring.outline[local.start], ...arc.stations.map((s) => ring.outline[s.index]), end],
    mm: arc.mm,
    delta: base?.id === arc.id ? arc.mm - base.mm : undefined,
    id: arc.id,
  };
}

export function nextPointId(scene: GradeScene) {
  const used = new Set(scene.sheet.anchors.map((a) => a.id));
  for (let i = 1; ; i++) if (!used.has('P' + i)) return 'P' + i;
}

export function adjacentPoint(points: readonly string[], id: string, step: 1 | -1) {
  const i = points.indexOf(id);
  if (i < 0) return step === 1 ? points[0] : points[points.length - 1];
  return points[(i + step + points.length) % points.length];
}
