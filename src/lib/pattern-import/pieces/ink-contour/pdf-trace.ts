import { apply, invert } from '../../adapters/raster/affine';
import type { IRPath, PtMm, Sheet } from '../../types';
import { bboxOf, segNearest } from '../geom';
import { dist } from '../grade/vec';

export type PdfPick = {
  at: PtMm;
  radius: number;
  free?: true;
  printedPage?: { file: string; page: number };
};
type Hit = { point: PtMm; edge: number; path: IRPath };
const bounds = new WeakMap<IRPath, ReturnType<typeof bboxOf>>();

/** Pick in sheet coordinates on the original drawing, without inferring which size owns a pen. */
function pickStroke(
  sheet: Sheet,
  file: string | null | undefined,
  { at, radius, printedPage }: PdfPick,
): Hit | undefined {
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !(radius > 0) || !Number.isFinite(radius))
    return;
  let best: Hit | undefined,
    limit = radius;
  for (const path of sheet.paths) {
    if (
      path.background ||
      path.unknownPaint ||
      path.pts.length < 2 ||
      (file != null && path.src.file !== file) ||
      (printedPage && path.src.file !== printedPage.file)
    )
      continue;
    let box = bounds.get(path);
    if (!box) {
      box = bboxOf(path.pts);
      bounds.set(path, box);
    }
    if (
      at.x < box.minX - limit ||
      at.x > box.maxX + limit ||
      at.y < box.minY - limit ||
      at.y > box.maxY + limit
    )
      continue;
    const pts = path.pts;
    for (let i = 0; i < pts.length - (path.closed ? 0 : 1); i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        hit = segNearest(at, a, b);
      if (hit.d > limit || (best && hit.d === limit)) continue;
      if (
        Array.isArray(path.visibleEdges) &&
        !path.visibleEdges.some(([lo, hi]) => lo <= i + hit.u && i + hit.u <= hi)
      )
        continue;
      limit = hit.d;
      // At a turn land on the actual PDF vertex; an interior click stays on the segment.
      const visible = (u: number) =>
        !Array.isArray(path.visibleEdges) ||
        path.visibleEdges.some(([lo, hi]) => lo <= i + u && i + u <= hi);
      const point =
        visible(0) && dist(at, a) <= radius && dist(at, a) <= dist(at, b)
          ? a
          : visible(1) && dist(at, b) <= radius
            ? b
            : hit.q;
      best = { point, edge: i, path };
    }
  }
  return best;
}

function length(points: PtMm[]) {
  return points.slice(1).reduce((sum, p, i) => sum + dist(p, points[i]), 0);
}

/** Follow the original vertices between picks on one stroke. Across separate printed marks the
 * blue preview shows the straight section explicitly indicated by the operator's two clicks. */
export function tracePdf(sheet: Sheet, file: string | null | undefined, picks: readonly PdfPick[]) {
  const handles: PtMm[] = [],
    path: PtMm[] = [];
  let previous: Hit | undefined;
  for (const pick of picks) {
    if (pick.free) {
      if (!Number.isFinite(pick.at.x) || !Number.isFinite(pick.at.y))
        return { handles, path, error: 'Place the point on the drawing again.' };
      handles.push(pick.at);
      path.push(pick.at);
      previous = undefined;
      continue;
    }
    const hit = pickStroke(sheet, file, pick);
    if (!hit && pick.printedPage && (!file || pick.printedPage.file === file)) {
      const pose = sheet.poses.find(
        (p) => p.file === pick.printedPage?.file && p.page === pick.printedPage.page,
      );
      if (pose) {
        const p = apply(invert(pose.toSheet), pick.at.x, pick.at.y);
        if (p.x >= 0 && p.y >= 0 && p.x <= pose.widthMm && p.y <= pose.heightMm) {
          handles.push(pick.at);
          path.push(pick.at);
          previous = undefined;
          continue;
        }
      }
    }
    if (!hit)
      return {
        handles,
        path,
        error: 'No PDF stroke at this point. Click on the printed line.',
      };
    handles.push(hit.point);
    if (
      previous &&
      previous.path === hit.path &&
      previous.edge !== hit.edge &&
      !Array.isArray(hit.path.visibleEdges)
    ) {
      const first = previous.edge < hit.edge ? previous : hit,
        last = first === hit ? previous : hit;
      let between = hit.path.pts.slice(first.edge + 1, last.edge + 1);
      if (hit.path.closed) {
        const across = [
          ...hit.path.pts.slice(last.edge + 1),
          ...hit.path.pts.slice(0, first.edge + 1),
        ].reverse();
        if (
          length([first.point, ...across, last.point]) <
          length([first.point, ...between, last.point])
        )
          between = across;
      }
      path.push(...(first === previous ? between : between.reverse()));
    }
    path.push(hit.point);
    previous = hit;
  }
  return { handles, path };
}
