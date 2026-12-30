import { dist, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { anchorIndices, assertGradeOutline, type BoundOutline } from './contour';
import { gradeRow, saveGradeOutlines, type GradeLink } from './document';
import { addGradeCopies, type PieceGrading } from './operations';
import { heightSizes } from './height-grid';

export type SeriesMethod = 'copy' | 'between' | 'extend' | 'gap';
type Interval = { size: string; left: string; right: string; fraction: number };

export function seriesIntervals(
  order: readonly string[],
  known: readonly string[],
  method: SeriesMethod,
) {
  if (
    order.some((s) => !s) ||
    new Set(order).size !== order.length ||
    known.some((s) => !order.includes(s))
  )
    throw new Error('Keep each existing size exactly once.');
  if (method === 'copy' || method === 'gap') return [];
  const existing = order.filter((s) => known.includes(s));
  if (existing.some((s, i) => known[i] !== s))
    throw new Error('Set the size order before calculating new sizes.');
  const indices = existing.map((s) => order.indexOf(s));
  const result: Interval[] = [];
  for (const [i, size] of order.entries()) {
    if (known.includes(size)) continue;
    const inside = i > indices[0] && i < indices[indices.length - 1];
    if (indices.length < 2) throw new Error('Choose at least two measured sizes.');
    if (inside !== (method === 'between'))
      throw new Error(
        inside ? 'Use Between to insert ' + size + '.' : 'Use Extend beyond the end of the series.',
      );
    const after = indices.findIndex((n) => n > i);
    const j = after < 0 ? indices.length - 1 : Math.max(1, after);
    const a = indices[j - 1],
      b = indices[j];
    result.push({ size, left: order[a], right: order[b], fraction: (i - a) / (b - a) });
  }
  if (!result.length) throw new Error('Enter a new size in the series.');
  return result;
}

const mix = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
function section(outline: readonly ShirtPoint[], start: number, end: number, dir: number) {
  const points = [outline[start]],
    stations = [0];
  let mm = 0;
  for (let i = start; i !== end; ) {
    const next = (i + dir + outline.length) % outline.length;
    mm += dist(outline[i], outline[next]);
    points.push(outline[next]);
    stations.push(mm);
    i = next;
  }
  if (!(mm > 0)) throw new Error('The interval has no length.');
  const fractions = stations.map((n) => n / mm);
  let cursor = 1;
  return {
    fractions,
    sample: (t: number) => {
      while (cursor < fractions.length - 1 && fractions[cursor] < t) cursor++;
      return mix(
        points[cursor - 1],
        points[cursor],
        (t - fractions[cursor - 1]) / (fractions[cursor] - fractions[cursor - 1]),
      );
    },
  };
}

// On unrelated imported rings, only confirmed anchor intervals correspond.
// Include knots from both paths so corners survive unequal vertex counts.
export function blendMeasured(a: BoundOutline, b: BoundOutline, t: number) {
  const first = anchorIndices(a),
    second = anchorIndices(b);
  const ids = [...first.keys()].sort((x, y) => first.get(x)! - first.get(y)!);
  if (ids.length < 2 || ids.length !== second.size || ids.some((id) => !second.has(id)))
    throw new Error('Match all grade points on both sizes first.');
  const direction = signedArea(a.outline) * signedArea(b.outline) > 0 ? 1 : -1;
  const order = [...second.keys()].sort((x, y) => direction * (second.get(x)! - second.get(y)!));
  const offset = order.indexOf(ids[0]);
  if (ids.some((id, i) => order[(offset + i) % order.length] !== id))
    throw new Error('Review the order of the matched grade points.');
  const points: ShirtPoint[] = [];
  const indices = new Map<string, number>();
  for (const [i, id] of ids.entries()) {
    const end = ids[(i + 1) % ids.length];
    const p = section(a.outline, first.get(id)!, first.get(end)!, 1);
    const q = section(b.outline, second.get(id)!, second.get(end)!, direction);
    indices.set(id, points.length);
    const knots = [...p.fractions, ...q.fractions].sort((x, y) => x - y);
    let last = -1;
    for (const u of knots) {
      if (u - last < 1e-9 || 1 - u < 1e-9) continue;
      last = u;
      points.push(mix(p.sample(u), q.sample(u), t));
    }
  }
  assertGradeOutline(points, a.outline);
  return { points, indices, lineage: undefined };
}

function blend(model: PieceGrading, interval: Interval) {
  const { left, right, fraction } = interval;
  const a = model.rings.get(left),
    b = model.rings.get(right);
  if (!a || !b || model.stale.has(left) || model.stale.has(right))
    throw new Error('Check the outlines of ' + left + ' and ' + right + '.');
  const { sheet } = model;
  if (sheet.anchors.some((p) => !a.bindings.has(p.id) || !b.bindings.has(p.id)))
    throw new Error('Match all grade points on ' + left + ' and ' + right + '.');
  const traced = (s: string) =>
    s === (sheet.projectSize ?? sheet.base) || !!sheet.rows.find((r) => r.size === s)?.lineage;
  if (traced(left) && traced(right)) {
    const index = new Map(b.vertices.map((id, i) => [id, i]));
    if (
      a.vertices.length === b.vertices.length &&
      a.vertices.every((id) => index.has(id)) &&
      [...a.bindings].every(([id, v]) => b.bindings.get(id) === v)
    ) {
      const points = a.outline.map((p, i) =>
        mix(p, b.outline[index.get(a.vertices[i])!], fraction),
      );
      assertGradeOutline(points, a.outline);
      return { points, lineage: [...a.vertices], indices: anchorIndices(a) };
    }
  }
  return blendMeasured(a, b, fraction);
}

export function buildSeries(
  model: PieceGrading,
  order: string[],
  method: SeriesMethod,
  fill?: string,
): ReturnType<typeof saveGradeOutlines> {
  const { workspace, sheet } = model;
  if (fill) {
    if (
      method === 'gap' ||
      model.rings.has(fill) ||
      sheet.locked.includes(fill) ||
      !sheet.sizes.includes(fill) ||
      sheet.rows.some((row) => row.size === fill) ||
      sheet.anchors.some((a) => a.links.some((l) => l.size === fill)) ||
      order.length !== sheet.sizes.length ||
      order.some((s, i) => s !== sheet.sizes[i])
    )
      throw new Error('Review the missing size before filling it.');
    return buildSeries(
      { ...model, sheet: { ...sheet, sizes: sheet.sizes.filter((s) => s !== fill) } },
      order,
      method,
    );
  }
  // Additional heights are independent cuts, never interpolation anchors for new sizes.
  const known = heightSizes(sheet);
  const primary = heightSizes({ ...sheet, sizes: order });
  if (sheet.heightGrid) seriesIntervals(order, sheet.sizes, 'copy');
  const intervals = seriesIntervals(primary, known, method);
  if (model.stale.has(sheet.base)) throw new Error('Review base point bindings first.');
  const partner = workspace.symmetryLinks?.find(
    (p) => p.a === sheet.pieceId || p.b === sheet.pieceId,
  );
  const partnerId = partner && (partner.a === sheet.pieceId ? partner.b : partner.a);
  for (const size of order) {
    if (sheet.sizes.includes(size)) continue;
    if (sheet.omitted?.includes(size))
      throw new Error('That name belongs to an original size. Choose a new name.');
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(size) || size === '__proto__')
      throw new Error('Use 1–16 letters, numbers, underscores or hyphens.');
    if (partnerId && model.fixture.gradeContours.get(partnerId)?.has(size))
      throw new Error('Check the existing size ' + size + ' on ' + partnerId + '.');
  }
  if (method === 'copy') return addGradeCopies(workspace, model, order);
  const changes = new Map<string, readonly ShirtPoint[]>();
  let updated = { ...sheet, sizes: [...order] };
  for (const interval of intervals) {
    const { size } = interval;
    const { points, lineage, indices } = blend(model, interval);
    changes.set(size, points);
    updated = gradeRow(updated, size, {
      lineage,
      derived: { from: interval.left, to: interval.right, fraction: interval.fraction },
    });
    updated = {
      ...updated,
      anchors: updated.anchors.map((anchor) => {
        const index = indices.get(anchor.id)!;
        const link: GradeLink = {
          size,
          index,
          at: points[index],
          vertexId: lineage?.[index],
          source: 'derived',
        };
        return { ...anchor, links: [...anchor.links, link] };
      }),
    };
  }
  return saveGradeOutlines(workspace, updated, changes);
}
