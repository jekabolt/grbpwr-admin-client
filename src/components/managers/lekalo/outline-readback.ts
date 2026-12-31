import { ProductionError } from './production-issue';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { PieceSizeSpec, NotchFeature, WriteJob } from 'lib/pattern-import/types';
import { dist, lerp, project, pathOf, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
function dimensions(points: readonly Point[]) {
  const pts = [...points];
  if (pts.length > 1 && dist(pts[0]!, pts.at(-1)!) < 0.001) pts.pop();
  return { pts, area: Math.abs(signedArea(pts)), length: pathOf(pts, true)?.total ?? 0 };
}

// Equal perimeter and area alone cannot detect a mirrored asymmetric piece.
// Compare in the written sheet frame. A DXF reader may reverse winding,
// start at a different vertex or densify a straight section.
export function sameCut(a: Point[], b: Point[]) {
  const x = dimensions(a),
    y = dimensions(b);
  if (
    !x.length ||
    !y.length ||
    Math.abs(x.area - y.area) >= Math.max(0.5, x.length * 0.02) ||
    Math.abs(x.length - y.length) >= 0.1
  )
    return false;
  const near = (p: Point, q: Point) => dist(p, q) <= 0.025;
  if (x.pts.length === y.pts.length) {
    const j = y.pts.findIndex((v) => near(v, x.pts[0]!));
    if (
      j >= 0 &&
      [1, -1].some((step) =>
        x.pts.every((p, i) => near(p, y.pts[(j + step * i + y.pts.length) % y.pts.length]!)),
      )
    )
      return true;
  }
  function follows(source: Point[], dest: Point[]) {
    const path = pathOf(dest, true);
    return (
      !!path &&
      source.every(
        (v, i) =>
          project(path, v).d <= 0.025 &&
          project(path, lerp(v, source[(i + 1) % source.length]!, 0.5)).d <= 0.025,
      )
    );
  }
  return follows(x.pts, y.pts) && follows(y.pts, x.pts);
}

// Some CLO POINT notches start at the inner tip and end on the seam.
// The writer puts these on the cut. Only recognise this convention when
// the stroke actually terminates on the seam and the cut maps back to it.
export function expectedNotchAnchor(n: NotchFeature, size: Pick<PieceSizeSpec, 'cut' | 'seam'>) {
  const { cut, seam } = size;
  if (!seam || n.origin !== 'detected' || n.authoredGroup) return n.at;
  const tip = n.seg[1];
  if (dist(tip, closestOnPolyline(tip, seam, true).q) > 0.01) return n.at;
  const edge = closestOnPolyline(n.at, cut, true).q;
  if (dist(n.at, edge) <= n.depthMm || dist(closestOnPolyline(edge, seam, true).q, tip) > 0.15)
    return n.at;
  const dot = (edge.x - n.at.x) * (tip.x - n.at.x) + (edge.y - n.at.y) * (tip.y - n.at.y);
  return dot >= 0.999 * dist(n.at, edge) * dist(n.at, tip) && dist(n.at, tip) > 0 ? edge : n.at;
}

export function verifyWrittenSize(original: WriteJob, reopened: WriteJob, token: string) {
  const remaining = new Map(reopened.pieces.map((p) => [p.identity, p]));
  for (const piece of original.pieces) {
    const given = piece.ungraded ? piece.sizes[0] : piece.sizes.find((s) => s.sizeToken === token);
    if (!given) continue;
    const label = [piece.displayName || piece.identity, token].join(' · ');
    const problem = (detail: string, paths?: Point[][]) =>
      new ProductionError({
        code: 'readback',
        size: token,
        pieceId: piece.sourceIdentity ?? piece.identity,
        detail,
        ...(paths?.length ? { paths } : {}),
      });
    const recovered = remaining.get(piece.identity);
    const actual = recovered?.sizes[0];
    if (!actual) throw problem(label + ' · Missing piece after DXF readback.');
    remaining.delete(piece.identity);
    const delta = (axis: 'x' | 'y') =>
      Math.min(...given.cut.map((p) => p[axis])) - Math.min(...actual.cut.map((p) => p[axis]));
    const dx = delta('x'),
      dy = delta('y');
    const align = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
    if (piece.halfFold) {
      const expected = given.fold,
        found = actual.fold;
      if (
        !recovered?.halfFold ||
        recovered.piecesPerGarment !== piece.piecesPerGarment ||
        !expected ||
        !found ||
        ![
          [found.a, found.b],
          [found.b, found.a],
        ].some(([a, b]) => dist(expected.a, align(a!)) < 0.15 && dist(expected.b, align(b!)) < 0.15)
      )
        throw problem(
          label + ' · Fold axis or cut quantity changed after DXF readback.',
          expected ? [[expected.a, expected.b]] : undefined,
        );
    }
    if (given.grain?.recenteredNative) {
      const before = given.grain,
        after = actual.grain;
      const angle = (arrow: typeof before) =>
        Math.atan2(arrow.b.y - arrow.a.y, arrow.b.x - arrow.a.x);
      if (!after || Math.abs(Math.sin(angle(before) - angle(after))) > 0.001)
        throw problem(label + ' · Grain axis changed after DXF readback.', [[before.a, before.b]]);
    }
    for (const layer of ['cut', 'seam'] as const) {
      const expected = given[layer],
        found = actual[layer];
      const read = found?.map(align);
      if (!!expected !== !!found || (expected && read && !sameCut(expected, read))) {
        const path = expected ?? read ?? [];
        const diverged =
          expected?.length && read?.length
            ? expected.find((p) => closestOnPolyline(p, read, true).d > 0.025)
            : undefined;
        throw problem(
          label + ' · ' + layer + ' outline changed after DXF readback.',
          diverged ? [[diverged]] : path.length ? [[...path, path[0]!]] : undefined,
        );
      }
    }
    for (const layer of ['notches', 'drills'] as const) {
      const points = actual[layer].map(({ at }) => align(at));
      if (given[layer].length !== points.length)
        throw problem(
          label +
            ' · ' +
            layer +
            ' changed after DXF readback (' +
            given[layer].length +
            ' → ' +
            points.length +
            ').',
          given[layer].length > points.length
            ? given[layer].map((v) => [v.at])
            : points.map((p) => [p]),
        );
      for (const mark of given[layer]) {
        const at = mark.kind === 'notch' ? expectedNotchAnchor(mark, given) : mark.at;
        const i = points.findIndex((p) => dist(p, at) < 0.1);
        if (i < 0) {
          const delta = Math.min(...points.map((p) => dist(p, at)));
          throw problem(
            label +
              ' · ' +
              layer +
              ' moved by at least ' +
              delta.toFixed(2) +
              ' mm after DXF readback. Review the mark on the cut edge.',
            [
              [at],
              ...points
                .filter((p) => dist(p, at) === delta)
                .slice(0, 1)
                .map((p) => [at, p]),
            ],
          );
        }
        points.splice(i, 1);
      }
    }
  }
  if (remaining.size) throw Error(token + ' · Extra pieces after DXF readback.');
}
