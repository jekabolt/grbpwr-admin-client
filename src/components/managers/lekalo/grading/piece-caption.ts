import { bboxOf, pointInRing } from 'lib/grade-map/geom';
import type { GradeArtwork, ShirtPoint } from '../fixture';

type Path = readonly ShirtPoint[];
type Axis = { a: ShirtPoint; b: ShirtPoint };

// Reserve a horizontal strip in local coordinates. Intersections with the
// whole strip (not just its centre line) also catch concave and sloping edges.
export function pieceCaption(
  cut: Path,
  art: GradeArtwork | undefined,
  grain: Axis | undefined,
  unit: number,
  title: string,
  size: string,
) {
  const box = bboxOf(cut);
  const mid = (box.minX + box.maxX) / 2;
  const height = box.maxY - box.minY;
  const f = art?.features;
  const full = title + ' · ' + size;
  for (const lines of [[full], [title, size]]) {
    const halfWidth = (Math.max(...lines.map((s) => Array.from(s).length)) * 4 + 6) * unit;
    const halfHeight = (lines.length * 7 + 5) * unit;
    if (halfWidth * 2 > box.maxX - box.minX || halfHeight * 2 > height) continue;
    for (const fraction of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
      const y = box.minY + height * fraction;
      const low = y - halfHeight,
        high = y + halfHeight;
      if (low < box.minY || high > box.maxY) continue;
      const blocked: [number, number][] = [];
      function block(points: Path, closed = false) {
        for (let i = closed ? 0 : 1; i < points.length; i++) {
          const a = points[i ? i - 1 : points.length - 1],
            b = points[i];
          if (Math.min(a.y, b.y) > high || Math.max(a.y, b.y) < low) continue;
          const at = (v: number) =>
            a.x + (b.x - a.x) * Math.max(0, Math.min(1, (v - a.y) / (b.y - a.y)));
          const x = a.y === b.y ? a.x : at(low),
            z = a.y === b.y ? b.x : at(high);
          blocked.push([Math.min(x, z), Math.max(x, z)]);
        }
      }
      block(cut, true);
      if (art?.sewing) block(art.sewing, true);
      if (grain) block([grain.a, grain.b]);
      if (f?.fold) block([f.fold.a, f.fold.b]);
      for (const line of f?.internal ?? []) block(line.pts, line.closed);
      for (const mark of f?.notches ?? []) block(mark.seg);
      for (const glyph of art?.hardware ?? []) {
        const { at, radius, pts } = glyph;
        if (Math.abs(y - at.y) <= halfHeight + radius) blocked.push([at.x - radius, at.x + radius]);
        block(pts);
      }
      blocked.sort((a, b) => a[0] - b[0]);
      let left = box.minX;
      let best: number | undefined;
      for (const [right, next] of blocked) {
        if (right - left >= 2 * halfWidth) {
          const x = Math.min(right - halfWidth, Math.max(left + halfWidth, mid));
          if (
            (best === undefined || Math.abs(x - mid) < Math.abs(best - mid)) &&
            pointInRing({ x, y }, cut) &&
            (!art?.sewing || pointInRing({ x, y }, art.sewing))
          )
            best = x;
        }
        left = Math.max(left, next);
      }
      if (best !== undefined) return { x: best, y, lines };
    }
  }
  // At overview scale even two lines may cover the entire piece.
  return { x: mid, y: box.minY - 18 * unit, lines: [full] };
}
