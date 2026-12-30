import { dist, pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import type { gradeFrontLabels } from './front-landmarks';
import { stackPoint, type GradeFrame } from './stack';

export type InternalRuler = {
  index: number;
  feature?: import('lib/pattern-import/types').InternalFeature;
  name: string;
  path: Path;
  sides: [string, string];
};
export type LinePick = { index: number; start?: number };

function internalName(label?: string) {
  const title = label?.trim();
  if (title === 'draft-cad:fish-eye') return 'Double-ended dart perimeter';
  if (title === 'draft-cad:dart') return 'Both dart legs';
  if (title === 'draft-cad:guideline') return 'Guideline';
  if (title === 'draft-cad:french-curve') return 'French curve';
  if (title && !title.startsWith('draft-cad:') && !title.startsWith('pleat:')) return title;
}

// Only name a constant offset from a verified straight front edge. Imported
// unlabeled lines may be folds, construction lines or placket references.
function fromFront(path: Path, edge?: Path) {
  if (!edge || path.closed) return;
  const a = edge.pts[0],
    b = edge.pts.at(-1)!;
  if (edge.total - dist(a, b) > 1e-5) return;
  const chord = pathOf([a, b], false);
  if (!chord || edge.pts.some((v) => project(chord, v).d > 0.001)) return;
  const offset = project(chord, path.pts[0]).d;
  if (
    offset < 0.01 ||
    path.pts.some((p, i) => {
      const mid = i && pointAt(path, (path.cum[i] + path.cum[i - 1]) / 2);
      return (
        Math.abs(project(chord, p).d - offset) > 0.001 ||
        (mid && Math.abs(project(chord, mid).d - offset) > 0.001)
      );
    })
  )
    return;
  return Number(offset.toFixed(2)) + ' mm from front edge';
}

export function internalRulers(
  art: GradeArtwork | undefined,
  frame: GradeFrame,
  labels?: ReturnType<typeof gradeFrontLabels>,
) {
  const front = labels && [...labels.names].find(([, name]) => name === 'Front edge')?.[0];
  const edge = front && pathOf(front, false);
  const results: InternalRuler[] = [];
  for (const [index, m] of (art?.features?.internal ?? []).entries()) {
    if (
      art?.fastenerMarks?.has(m) ||
      !m.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    )
      continue;
    let path = pathOf(m.pts, !!m.closed);
    if (!path) continue;
    const name =
      internalName(m.label) ??
      fromFront(path, edge ?? undefined) ??
      (path.closed ? 'Loop' : 'Line') + ' · ' + Number(path.total.toFixed(2)) + ' mm';
    let sides: InternalRuler['sides'] = ['Clockwise', 'Counterclockwise'];
    if (!path.closed) {
      const a = stackPoint(frame, path.pts[0]),
        b = stackPoint(frame, path.pts.at(-1)!);
      const vertical = Math.abs(a.y - b.y) > Math.abs(a.x - b.x);
      const reverse = vertical ? a.y < b.y : a.x > b.x;
      sides =
        dist(a, b) < 0.001
          ? ['Forward', 'Reverse']
          : vertical
            ? ['From top', 'From bottom']
            : ['From left', 'From right'];
      if (reverse) path = pathOf(path.pts.reverse(), false)!;
    }
    results.push({ index, name, sides, path, feature: m });
  }
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of results) {
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  return results.map((r) =>
    duplicates.has(r.name) ? { ...r, name: r.name + ' · ' + (r.index + 1) } : r,
  );
}

// A closed pocket has no privileged origin. Start exactly at the picked
// point, including a pick in the middle of the closing segment.
export function internalRoute({ path }: InternalRuler, side: 'before' | 'after', start = 0) {
  if (!path.closed) return side === 'before' ? path.pts : path.pts.slice().reverse();
  const at = pointAt(path, start);
  const i = path.pts.findIndex((_, j) => path.cum[j] > start);
  const ring = i < 0 ? path.pts : path.pts.slice(i).concat(path.pts.slice(0, i));
  const points = [at, ...ring.filter((p) => dist(p, at) > 1e-6), at];
  return side === 'before' ? points.reverse() : points;
}

export function pickInternal(
  lines: InternalRuler[],
  at: ShirtPoint,
  current?: number,
): LinePick | undefined {
  let chosen: LinePick | undefined;
  let best = Infinity;
  for (const { path, index } of lines) {
    const { s, d } = project(path, at);
    if (d < best - 1e-6 || (Math.abs(d - best) < 1e-6 && index === current)) {
      chosen = { index, start: path.closed ? s : undefined };
      best = d;
    }
  }
  return chosen;
}
