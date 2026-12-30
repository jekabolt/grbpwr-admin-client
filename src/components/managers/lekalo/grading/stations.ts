import type { ShirtPoint } from '../fixture';
import { dist, signedArea, lerp as interpolate } from 'lib/grade-map/geom';
import {
  gradeRow,
  gradeSheetSchema,
  saveGradeOutlines,
  type GradeLink,
  type GradeSheet,
} from './document';
import type { PieceGrading } from './operations';

type Vertex = { pointMm: ShirtPoint; vertexId: string };
type Station = NonNullable<GradeSheet['stations']>[number];

// Walk by arclength, not chord length. Report the physical edge in its
// original order even if the walk and the DXF winding disagree.
export function pointAlongCut(
  model: PieceGrading,
  size: string,
  anchor: string,
  side: 'before' | 'after',
  mm: number,
) {
  const ring = model.rings.get(size);
  const base = model.rings.get(model.sheet.base)!;
  const vertex = ring?.bindings.get(anchor);
  const start = vertex && ring ? ring.vertices.indexOf(vertex) : -1;
  if (!ring || start < 0 || model.stale.has(size) || model.stale.has(model.sheet.base))
    throw new Error('Choose a matched starting point.');
  if (!Number.isFinite(mm) || mm <= 0) throw new Error('Enter a positive distance.');
  const { outline, vertices } = ring;
  const reversed = signedArea(outline) * signedArea(base.outline) < 0;
  const forward = (side === 'after') !== reversed;
  const points = [outline[start]];
  let i = start,
    left = mm;
  for (let k = 0; k < outline.length; k++) {
    const j = (i + (forward ? 1 : -1) + outline.length) % outline.length;
    const length = dist(outline[i], outline[j]);
    if (length > 0 && left <= length + 1e-8) {
      const snap = Math.abs(left - length) < 1e-8;
      if (j === start && snap) break;
      const t = snap ? 1 : left / length;
      const at = interpolate(outline[i], outline[j], t);
      points.push(at);
      const existing = snap
        ? [...ring.bindings].find(([, v]) => v === vertices[j])?.[0]
        : undefined;
      // Only a base contour or an explicit vertex lineage may create a grade point.
      // A similarly numbered edge in an imported size proves no correspondence.
      const copied =
        size === model.sheet.base || !!model.sheet.rows.find((r) => r.size === size)?.lineage;
      const a = copied ? base.vertices.indexOf(vertices[i]) : -1;
      const b = copied ? base.vertices.indexOf(vertices[j]) : -1;
      const same = (a + 1) % base.vertices.length === b;
      const opposite = (b + 1) % base.vertices.length === a;
      const segment =
        a >= 0 && b >= 0 && (same || opposite) && !snap
          ? { index: same ? a : b, t: same ? t : 1 - t }
          : undefined;
      return { at, points, existing, vertex: snap && b >= 0 ? b : undefined, segment };
    }
    points.push(outline[j]);
    left -= length;
    i = j;
  }
  throw new Error('Distance must be less than the full cut length.');
}
export function vertexChoices(
  outline: readonly ShirtPoint[],
  at: ShirtPoint,
  unit: number,
  touch: boolean,
) {
  const near = outline
    .map((p, index) => ({ index, d: Math.hypot(p.x - at.x, p.y - at.y) / unit }))
    .filter((p) => p.d <= 22)
    .sort((a, b) => a.d - b.d);
  return near.filter((p) => p.d - near[0].d <= (touch ? 4 : 1.5)).map((p) => p.index);
}
export function expandedBase(vertices: readonly Vertex[], stations?: readonly Station[]) {
  if (!stations?.length) return vertices;
  const result = vertices.slice();
  for (const { start, end, id, t } of stations) {
    const i = result.findIndex((v) => v.vertexId === start);
    const b = result[(i + 1) % result.length];
    if (i < 0 || b.vertexId !== end || result.some((v) => v.vertexId === id))
      throw new Error('Review the base segment of an inserted point.');
    result.splice(i + 1, 0, {
      vertexId: id,
      pointMm: interpolate(result[i].pointMm, b.pointMm, t),
    });
  }
  return result;
}

export type SegmentPick = { index: number; t: number; at: ShirtPoint; distance: number };
export function closestSegment(outline: readonly ShirtPoint[], point: ShirtPoint) {
  let nearest: SegmentPick | undefined;
  for (const [index, a] of outline.entries()) {
    const b = outline[(index + 1) % outline.length];
    const x = b.x - a.x,
      y = b.y - a.y;
    const squared = x * x + y * y;
    if (squared <= 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * x + (point.y - a.y) * y) / squared));
    const at = interpolate(a, b, t);
    const distance = Math.hypot(point.x - at.x, point.y - at.y);
    if (!nearest || distance < nearest.distance) nearest = { index, t, at, distance };
  }
  return nearest;
}

function split<T extends ShirtPoint>(outline: readonly T[], i: number, t: number) {
  const next: ShirtPoint[] = outline.slice();
  const a = outline[i],
    b = outline[(i + 1) % outline.length];
  if (!a || !b || !(t > 0 && t < 1) || Math.hypot(b.x - a.x, b.y - a.y) * Math.min(t, 1 - t) < 0.01)
    throw new Error('Choose a position between vertices.');
  next.splice(i + 1, 0, interpolate(a, b, t));
  return next;
}

// Only copied contours have explicit endpoint lineage. Measured sizes need
// their own pick, even if a segment happens to share a vertex number.
export type MeasuredStation = {
  size: string;
  index: number;
  t: number;
  base: { index: number; t: number };
};
export function insertStation(
  model: PieceGrading,
  id: string,
  index: number,
  t: number,
  measured?: MeasuredStation,
) {
  let { sheet } = model;
  const base = model.rings.get(sheet.base)!;
  if (model.stale.size) throw new Error('Resolve stale point bindings first.');
  if (!Number.isInteger(index) || sheet.anchors.some((a) => a.id === id))
    throw new Error('Choose a new point.');
  const at = split(base.outline, index, t)[index + 1];
  const start = base.vertices[index],
    end = base.vertices[(index + 1) % base.vertices.length];
  const vertexId = 'grade:' + crypto.randomUUID();
  const links: GradeLink[] = [
    { size: sheet.base, source: 'confirmed', vertexId, index: index + 1, at },
  ];
  const changes = new Map<string, readonly ShirtPoint[]>();
  const shifted = new Map([[sheet.base, index]]);
  let stations = sheet.stations;
  if (sheet.projectSize) {
    const row = sheet.rows.find((r) => r.size === sheet.base);
    const lineage = row?.lineage?.slice();
    lineage?.splice(index + 1, 0, vertexId);
    changes.set(sheet.base, split(base.outline, index, t));
    if (!lineage) links[0].vertexId = undefined;
    sheet = gradeRow(sheet, sheet.base, {
      lineage,
      original: split(row?.original ?? base.outline, index, t),
      splits: [...(row?.splits ?? []), { id: vertexId, index, t }],
    });
    const desk = model.rings.get(sheet.projectSize!)!;
    const i = desk.vertices.indexOf(start),
      j = desk.vertices.indexOf(end);
    if (
      lineage &&
      !sheet.locked.includes(sheet.projectSize!) &&
      i >= 0 &&
      j === (i + 1) % desk.vertices.length
    ) {
      stations = [...(stations ?? []), { id: vertexId, start, end, t }];
      links.push({
        size: sheet.projectSize!,
        source: 'created',
        vertexId,
        index: i + 1,
        at: split(desk.outline, i, t)[i + 1],
      });
      shifted.set(sheet.projectSize!, i);
    }
  } else stations = [...(stations ?? []), { id: vertexId, start, end, t }];
  for (const row of sheet.rows) {
    if (row.size === sheet.base || !row.lineage || sheet.locked.includes(row.size)) continue;
    const ring = model.rings.get(row.size);
    if (!ring) continue;
    const i = row.lineage.indexOf(start),
      j = row.lineage.indexOf(end);
    if (i < 0 || j < 0) continue;
    const forward = (i + 1) % row.lineage.length === j;
    if (!forward && (j + 1) % row.lineage.length !== i) continue;
    const k = forward ? i : j,
      fraction = forward ? t : 1 - t;
    const points = split(ring.outline, k, fraction);
    const lineage = row.lineage.slice();
    lineage.splice(k + 1, 0, vertexId);
    changes.set(row.size, points);
    shifted.set(row.size, k);
    links.push({ size: row.size, index: k + 1, vertexId, at: points[k + 1], source: 'created' });
    sheet = gradeRow(sheet, row.size, {
      lineage,
      original: row.original ? split(row.original, k, fraction) : undefined,
    });
  }
  // Only an independently checked edge can extend the insertion to an
  // imported size. On a rebased series the project ring stays virtual.
  if (measured) {
    const { size, index: i, t: fraction } = measured;
    const ring = model.rings.get(size);
    if (
      !ring ||
      size === sheet.base ||
      sheet.locked.includes(size) ||
      measured.base.index !== index ||
      Math.abs(measured.base.t - t) > 1e-8
    )
      throw Error('Review the matched cut before inserting a point.');
    const points = split(ring.outline, i, fraction);
    const known = links.find((l) => l.size === size);
    const row = sheet.rows.find((r) => r.size === size);
    if (known) {
      if (known.index !== i + 1 || dist(known.at, points[i + 1]) > 1e-6)
        throw Error('Review the copied cut.');
    } else {
      if (row?.lineage) throw Error('Review the copied cut.');
      const desk = size === sheet.projectSize;
      if (desk) {
        stations = [
          ...(stations ?? []),
          {
            id: vertexId,
            start: ring.vertices[i],
            end: ring.vertices[(i + 1) % ring.vertices.length],
            t: fraction,
          },
        ];
      } else {
        changes.set(size, points);
        sheet = gradeRow(sheet, size, {
          original: split(row?.original ?? ring.outline, i, fraction),
          splits: [...(row?.splits ?? []), { id: vertexId, index: i, t: fraction }],
        });
      }
      links.push({
        size,
        index: i + 1,
        source: 'confirmed',
        at: points[i + 1],
        ...(desk ? { vertexId } : {}),
      });
      shifted.set(size, i);
    }
  }
  const anchors = sheet.anchors.map((a) => ({
    ...a,
    links: a.links.map((link) => {
      const i = shifted.get(link.size);
      return i !== undefined && link.index > i ? { ...link, index: link.index + 1 } : link;
    }),
  }));
  return saveGradeOutlines(
    model.workspace,
    {
      ...sheet,
      stations,
      anchors: [...anchors, { id, links }],
    },
    changes,
    !!sheet.projectSize,
  );
}

// Removing a rule binding must not undo the geometry of a prior edit.
export function releaseGradePoint(model: PieceGrading, id: string, size?: string) {
  const { sheet } = model;
  const anchor = sheet.anchors.find((a) => a.id === id);
  if (!anchor || size === sheet.base)
    throw new Error('Choose an existing point or a non-base match.');
  const removed = anchor.links.filter((l) => !size || l.size === size);
  if (
    model.workspace.grading?.dependencies?.some((d) =>
      [d.lead, d.follow].some(
        (s) =>
          s.pieceId === sheet.pieceId &&
          s.point === id &&
          (!size || s.size === size || size === (sheet.projectSize ?? sheet.base)),
      ),
    )
  )
    throw new Error('Unlink the dependent point in Layers → Pieces first.');
  const graphic = sheet.prints?.find(
    (p) =>
      p.anchor === id && (!size || p.size === size || size === (sheet.projectSize ?? sheet.base)),
  );
  if (graphic)
    throw new Error('Review the graphic on ' + graphic.size + ' before releasing ' + id + '.');
  const used = sheet.marks?.find(
    ({ placement: p, size: s }) =>
      (!size ||
        s === size ||
        (p.mode === 'guides' && size === (sheet.projectSize ?? sheet.base))) &&
      p.mode !== 'xy' &&
      (p.start === id ||
        (p.mode === 'path' && p.end === id) ||
        (p.mode === 'guides' && (p.end === id || p.shoulder === id))),
  );
  if (used)
    throw new Error('Review ' + used.kind + ' on ' + used.size + ' before releasing ' + id + '.');
  if (!removed.length || removed.some((l) => sheet.locked.includes(l.size)))
    throw new Error('Unlock affected sizes before removing this binding.');
  const anchors = sheet.anchors.flatMap((a) =>
    a !== anchor ? [a] : size ? [{ ...a, links: a.links.filter((l) => l.size !== size) }] : [],
  );
  return gradeSheetSchema.parse({ ...sheet, anchors });
}
