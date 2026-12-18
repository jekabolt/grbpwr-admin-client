import type { IRText, PtMm, Sheet } from '../../types';
import { bboxOf, dist, pointInPoly, segNearest } from '../geom';

type FoldGuide = {
  centre: PtMm;
  tangent: PtMm;
  halfWidth: number;
  halfHeight: number;
};

export type FoldConstraint = {
  skip: SkipEdge;
  inside: (ring: PtMm[]) => boolean;
};

export type SkipEdge = (a: PtMm, b: PtMm) => boolean;

function printedGuide(sheet: Sheet, text: IRText, snap: number): FoldGuide | undefined {
  const centre = {
    x: (text.bbox.minX + text.bbox.maxX) / 2,
    y: (text.bbox.minY + text.bbox.maxY) / 2,
  };
  const theta = (text.rotationDeg * Math.PI) / 180;
  const tangent = { x: Math.cos(theta), y: Math.sin(theta) };
  const halfWidth =
    (Math.abs(tangent.x) * (text.bbox.maxX - text.bbox.minX) +
      Math.abs(tangent.y) * (text.bbox.maxY - text.bbox.minY)) /
    2;
  const em = text.fontSizeMm;
  if (!(em > 0 && halfWidth > 0)) return;
  let axis: PtMm | undefined;
  const styles = new Map(sheet.styles.map((style) => [style.id, style]));
  for (const p of sheet.paths) {
    if (p.background || p.closed || p.pts.length !== 2 || p.src.file !== text.src.file) continue;
    const style = styles.get(p.style);
    if (!style?.strokeRgb || style.fill || p.unknownPaint) continue;
    const [a, b] = p.pts;
    const hit = segNearest(centre, a, b);
    if (hit.d > em || Math.min(dist(hit.q, a), dist(hit.q, b)) <= halfWidth) continue;
    const length = dist(a, b);
    if ((Math.abs((b.x - a.x) * tangent.y - (b.y - a.y) * tangent.x) * halfWidth) / length > snap)
      continue;
    if (axis && dist(axis, hit.q) > snap) return;
    axis ??= hit.q;
  }
  return axis && { centre: axis, tangent, halfWidth, halfHeight: em / 2 };
}

export function printedFoldGuides(sheet: Sheet, snap: number) {
  return sheet.texts.flatMap((t) => {
    if (t.background || !/^fold\s+line$/i.test(t.text.trim())) return [];
    const guide = printedGuide(sheet, t, snap);
    return guide ? [guide] : [];
  });
}

/** A guide at the cut edge stays available. Require a clear interior around its
 * inscription in this size and a different filled perimeter in the same family. */
export function interiorFoldEdges(
  guides: FoldGuide[],
  inputs: { size: string; outer: PtMm[] }[],
  snap: number,
) {
  const skips = new Map<string, FoldConstraint>();
  for (const { centre, tangent, halfWidth, halfHeight } of guides) {
    const radius = Math.hypot(halfWidth, halfHeight);
    const encloses = (outer: PtMm[]) =>
      pointInPoly(centre, outer) &&
      outer.every((a, i) => segNearest(centre, a, outer[(i + 1) % outer.length]).d > radius);
    const inside = inputs.filter(({ outer }) => encloses(outer));
    if (inside.length < 2) continue;
    // Distinct extents remain distinct after re-sampling or rotating a ring's starting vertex.
    const first = bboxOf(inside[0].outer);
    if (
      !inside.some(({ outer }) => {
        const b = bboxOf(outer);
        return (
          Math.max(
            Math.abs(b.minX - first.minX),
            Math.abs(b.maxX - first.maxX),
            Math.abs(b.minY - first.minY),
            Math.abs(b.maxY - first.maxY),
          ) > snap
        );
      })
    )
      continue;
    const along = (p: PtMm) => (p.x - centre.x) * tangent.x + (p.y - centre.y) * tangent.y;
    const across = (p: PtMm) => (p.y - centre.y) * tangent.x - (p.x - centre.x) * tangent.y;
    const skip: SkipEdge = (a, b) => {
      const v = across(a),
        w = across(b);
      if (Math.max(Math.abs(v), Math.abs(w)) >= halfHeight) return false;
      const s = along(a),
        t = along(b);
      return (
        Math.min(s, t) <= halfWidth &&
        Math.max(s, t) >= -halfWidth &&
        Math.abs(t - s) > Math.abs(w - v)
      );
    };
    for (const { size } of inside) {
      const previous = skips.get(size);
      skips.set(
        size,
        previous
          ? {
              skip: (a, b) => previous.skip(a, b) || skip(a, b),
              inside: (ring) => previous.inside(ring) && encloses(ring),
            }
          : { skip, inside: encloses },
      );
    }
  }
  return skips;
}
