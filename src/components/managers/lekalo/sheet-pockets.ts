import { placementT } from 'components/managers/tech-card/components/step-seams/step-pose';
import type { PieceGeom } from 'lib/assembly-skeleton/types';
import { apply } from 'lib/assembly-skeleton/union/affine';
import { dist, pathOf, pointAt, type Path } from 'lib/grade-map/geom';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { frameOf, toUV } from 'lib/seams/frame';
import { sameRunLen } from 'lib/seams/resolve';
import { SEAMS } from 'lib/seams/types';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { layerGuidePath } from './layer-guides';
import type { LayerCard } from './sheet-layers';
import { translatedPath } from './sheet-patch';
import { resolveSheetRuns, sewingRun, type SewingPanel } from './sheet-runs';

type Placement = NonNullable<LayerCard['seams'][number]['side_a'][number]['placement']>;

function walk(part: ShirtSide) {
  const shape = part.fitSewingSamples;
  return shape && pathOf(part.walkBackward ? [...shape].reverse() : shape, false);
}

// A placement and a stitch from the same sewing operation give two
// independent readings. Test all corners of both lines in the host's
// drawing frame, using the same tolerance as the anchor resolver.
export function posedDirection(
  movingLine: Path,
  base: Path,
  part: PieceGeom,
  host: PieceGeom,
  pose: Placement,
) {
  if (!sameRunLen(movingLine.total, base.total)) return;
  return alignedDirection(movingLine, base, part, host, pose);
}

function alignedDirection(
  movingLine: Path,
  base: Path,
  part: PieceGeom,
  host: PieceGeom,
  pose: Placement,
) {
  const transform = placementT(host, part, {
    xMm: pose.x_mm,
    yMm: pose.y_mm,
    rotDeg: pose.rot_deg,
    flip: pose.flip,
  });
  const frame = frameOf(host);
  const fractions = (line: Path) => line.cum.map((s) => s / line.total);
  function fits(reverse: boolean) {
    const progress = (t: number) => (reverse ? 1 - t : t);
    return [...fractions(movingLine), ...fractions(base).map(progress)].every((t) => {
      const p = pointAt(movingLine, t * movingLine.total);
      const q = pointAt(base, progress(t) * base.total);
      const [x, y] = toUV(frame, apply(transform, [p.x, p.y]));
      const [u, v] = toUV(frame, [q.x, q.y]);
      return Math.hypot(x - u, y - v) <= SEAMS.fitMax;
    });
  }
  const along = fits(false),
    back = fits(true);
  if (along !== back) return along ? 'same' : 'reversed';
}

export type PocketMount = {
  part: string;
  host: string;
  offset: { x: number; y: number };
  angle: number;
  flip: boolean;
};

// Use the actual placement from the sewing step when the stitch
// matches it. This is only an initial pose. There is no contact or
// spring holding the panel in this frame after Play.
function pocketMount(
  child: ShirtSide,
  base: ShirtSide,
  part: PieceGeom,
  host: PieceGeom,
  at: Placement,
  pieces: ReadonlyMap<string, ShirtFixture['pieces'][number]>,
): PocketMount {
  const local = pieces.get(child.pieceId)!.sourceCenterMm;
  const centre = pieces.get(base.pieceId)!.sourceCenterMm;
  const move = placementT(host, part, {
    xMm: at.x_mm,
    yMm: at.y_mm,
    rotDeg: at.rot_deg,
    flip: at.flip,
  });
  const [x, y] = apply(move, [local.x, local.y]);
  return {
    part: child.pieceId,
    host: base.pieceId,
    offset: { x: x - centre.x, y: y - centre.y },
    angle: (-at.rot_deg * Math.PI) / 180,
    flip: at.flip,
  };
}

function matchingMount(
  pieces: ReadonlyMap<string, ShirtFixture['pieces'][number]>,
  host: ShirtSide,
  child: ShirtSide,
  reverse: boolean,
  requireCurve: boolean,
): PocketMount | undefined {
  const local = (side: ShirtSide) => {
    const c = pieces.get(side.pieceId)!.sourceCenterMm;
    const run = walk(side);
    return (
      run &&
      pathOf(
        run.pts.map((p) => ({ x: p.x - c.x, y: p.y - c.y })),
        false,
      )
    );
  };
  const line = local(host),
    mate = local(child);
  if (
    !line ||
    !mate ||
    (requireCurve && sameRunLen(dist(line.pts[0]!, line.pts.at(-1)!), line.total))
  )
    return;
  const mirrored = pathOf(
    mate.pts.map(({ x, y }) => ({ x: -x, y })),
    false,
  )!;
  const flip = translatedPath(line, mirrored, reverse);
  if (flip === translatedPath(line, mate, reverse)) return;
  const p = line.pts[0]!,
    q = (flip ? mirrored : mate).pts.at(reverse ? -1 : 0)!;
  return {
    part: child.pieceId,
    host: host.pieceId,
    offset: { x: p.x - q.x, y: p.y - q.y },
    angle: 0,
    flip,
  };
}

// The opposite wall of a pocket can be cut face up or face down.
// The entire curved sewing line must coincide, with only one valid
// face, before moving an unplaced panel next to its registered mate.
export function pairPocketMounts(
  fixture: ShirtFixture,
  seams: readonly ShirtSeam[],
  starts: readonly PocketMount[],
) {
  const has = (id: string) => starts.filter((s) => s.part === id).length === 1;
  const added: PocketMount[] = [];
  const pieces = new Map(fixture.pieces.map((p) => [p.pieceId, p]));
  for (const seam of seams) {
    if (
      seam.sideATail ||
      seam.sideBTail ||
      ![seam.sideA, seam.sideB].every(
        (side) => fixture.patternSlots?.get(side.pieceId) === PURPOSE.pocketing,
      )
    )
      continue;
    const [host, child] = has(seam.sideA.pieceId)
      ? [seam.sideA, seam.sideB]
      : [seam.sideB, seam.sideA];
    if (!has(host.pieceId) || starts.some((s) => s.part === child.pieceId)) continue;
    const mount = matchingMount(pieces, host, child, seam.direction === 'reversed', true);
    if (mount) added.push(mount);
  }
  const unique = (m: PocketMount, _: number, list: readonly PocketMount[]) =>
    list.filter((x) => x.part === m.part).length === 1;
  return [...starts.filter(unique), ...added.filter(unique)];
}

// A pocket wall can cross two panels on the side of the garment.
// A placement on one of them fixes the position along that join,
// even when the cloth was laid beside it. Check every station on
// the common axis. Never use a lateral offset to resize a seam.
export function registeredEnd(
  moving: Path,
  base: Path,
  remainder: number,
  reverse: boolean,
  part: PieceGeom,
  host: PieceGeom,
  pose: Placement,
) {
  const full = base.total + remainder;
  if (!(remainder > 0) || !sameRunLen(moving.total, full)) return;
  const transform = placementT(host, part, {
    xMm: pose.x_mm,
    yMm: pose.y_mm,
    rotDeg: pose.rot_deg,
    flip: pose.flip,
  });
  const a = base.pts[0]!,
    b = base.pts.at(-1)!;
  const chord = dist(a, b);
  if (!chord || !sameRunLen(chord, base.total)) return;
  const along = (x: number, y: number) =>
    ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / chord;
  function fits(start: number) {
    const ticks = moving.cum
      .map((s) => full * (reverse ? 1 - s / moving.total : s / moving.total) - start)
      .filter((s) => s > 0 && s < base.total);
    return [...base.cum, ...ticks].every((s) => {
      const t = (s + start) / full;
      const p = pointAt(moving, (reverse ? 1 - t : t) * moving.total);
      const q = pointAt(base, s);
      const [x, y] = apply(transform, [p.x, p.y]);
      return sameRunLen(Math.abs(along(x, y) - along(q.x, q.y)), 0);
    });
  }
  const first = fits(0),
    last = fits(remainder);
  if (first !== last) return first ? 'first' : 'last';
}

export type GradePanel = (key: string, size: string) => SewingPanel | undefined;
type CardSeam = LayerCard['seams'][number];

// A placement is in millimetres from the host outline, not scaled
// coordinates. Identify its source size by the two recorded perimeters
// (outlineAnchor rounds them to 0.1 mm).
export function poseSize(fixture: ShirtFixture, row: CardSeam, pose: CardSeam, read: GradePanel) {
  if (row.stale || pose.stale || row.status !== 'confirmed' || pose.status !== 'confirmed') return;
  const outlines = [...pose.side_a, ...pose.side_b];
  if (outlines.length !== 2 || outlines.some((p) => p.edge_hint !== 'outline' || !p.len_mm)) return;
  const fits = fixture.sizeOptions.filter((size) =>
    outlines.every((p) => {
      const points = read(p.piece_line_key, size)?.contour;
      const ring = points && pathOf(points, true);
      return ring && Math.round(ring.total * 10) === Math.round(p.len_mm * 10);
    }),
  );
  const size = fits[0];
  if (
    !size ||
    fits.length !== 1 ||
    size === fixture.projection.sizeToken ||
    (row.anchored_size && row.anchored_size !== size) ||
    (pose.anchored_size && pose.anchored_size !== size)
  )
    return;
  return size;
}

// Resolve the original stitch there too. Transfer only order or
// direction, never its sewing points.
function pocketReference(fixture: ShirtFixture, row: CardSeam, pose: CardSeam, read?: GradePanel) {
  const card = fixture.sheetLayers?.card;
  if (!card || !read) return;
  const size = poseSize(fixture, row, pose, read);
  if (!size) return;
  const keys = new Set([...row.side_a, ...row.side_b].map((p) => p.piece_line_key));
  if (keys.size !== row.side_a.length + row.side_b.length) return;
  const panels = [...keys].map((key) => read(key, size));
  if (!panels.every((p) => p !== undefined)) return;
  const source = resolveSheetRuns({ ...card, seams: [row] }, panels, size);
  const hits = source.applied[0];
  if (!hits) return;
  return (key: string) => {
    const panel = source.byKey.get(key);
    const hit = [...hits.a, ...hits.b].find((p) => p.anchor.piece === key);
    if (!panel || !hit || hit.frame !== 'asis') return;
    const line = sewingRun(panel, hit, row.kind === 'edge');
    const path = line && pathOf(line, false);
    return path ? { panel, path } : undefined;
  };
}

// Match the midpoints of the graded edges with the recorded angle.
// Accept a shifted placement only when every station still fits.
function gradedPlacement(
  moving: Path,
  base: Path,
  part: PieceGeom,
  host: PieceGeom,
  at: Placement,
  direction: 'same' | 'reversed',
) {
  const move = placementT(host, part, {
    xMm: at.x_mm,
    yMm: at.y_mm,
    rotDeg: at.rot_deg,
    flip: at.flip,
  });
  const a = pointAt(moving, moving.total / 2),
    b = pointAt(base, base.total / 2);
  const [x, y] = apply(move, [a.x, a.y]);
  const pose = { ...at, x_mm: at.x_mm + b.x - x, y_mm: at.y_mm - b.y + y };
  return alignedDirection(moving, base, part, host, pose) === direction ? pose : undefined;
}

// The setup drawing can swap the ends of an opening. Trace the other
// route to the same corner through the short seam, the surface stitch
// and the curved join between the two pocket walls.
function openingDirection(
  fixture: ShirtFixture,
  seams: readonly ShirtSeam[],
  rows: ReadonlyMap<string, CardSeam>,
  bag: ShirtSide,
  shell: ShirtSide,
) {
  const guides = fixture.sheetLayers?.guides?.filter((g) => {
    const row = rows.get(g.id.replace(/-\d+$/, ''));
    return row?.kind === 'surface' && !row.review;
  });
  if (!guides?.length) return;
  const same = (a: ShirtPoint, b: ShirtPoint) => sameRunLen(dist(a, b), 0);
  const corners = (side: ShirtSide) =>
    seams.flatMap((s) => {
      const row = rows.get(s.id);
      if (row?.kind !== 'partial' || row.review || s.sideATail || s.sideBTail) return [];
      const [near, far] =
        s.sideA.pieceId === side.pieceId ? [s.sideA, s.sideB] : [s.sideB, s.sideA];
      if (near.pieceId !== side.pieceId || row.direction !== s.direction) return [];
      const a = walk(near),
        b = walk(far);
      if (!a || !b || !sameRunLen(a.total, b.total)) return [];
      if (
        side === bag &&
        (fixture.patternSlots?.get(far.pieceId) !== PURPOSE.pocketing ||
          sameRunLen(dist(a.pts[0]!, a.pts.at(-1)!), a.total))
      )
        return [];
      return [0, -1].map((i) => ({
        here: a.pts.at(i)!,
        id: far.pieceId,
        there: b.pts.at(s.direction === 'reversed' ? -1 - i : i)!,
      }));
    });
  const ends = corners(shell),
    walls = corners(bag);
  const a = walk(bag)!,
    b = walk(shell)!;
  const matches = (i: number, j: number) =>
    ends.some(
      (e) =>
        same(e.here, b.pts.at(j)!) &&
        walls.some(
          (w) =>
            same(w.here, a.pts.at(i)!) &&
            guides.some((g) => {
              if (g.a.pieceId !== e.id || g.b.pieceId !== w.id) return false;
              const left = layerGuidePath(fixture, g.a),
                right = layerGuidePath(fixture, g.b);
              const part = pathOf(left, false),
                mark = pathOf(right, false);
              if (
                !part ||
                !mark ||
                !translatedPath(part, mark, false) ||
                translatedPath(part, mark, true)
              )
                return false;
              return [0, -1].some((k) => same(e.there, left.at(k)!) && same(w.there, right.at(k)!));
            }),
        ),
    );
  const along = matches(0, 0) || matches(-1, -1);
  const back = matches(0, -1) || matches(-1, 0);
  if (along !== back) return back ? 'reversed' : 'same';
}

export function pocketEdges(
  fixture: ShirtFixture,
  seams: readonly ShirtSeam[],
  byKey: ReadonlyMap<string, PieceGeom>,
  starts: PocketMount[],
  gradePanel?: GradePanel,
): readonly ShirtSeam[] {
  const { card, lineByPiece } = fixture.sheetLayers!;
  if (!card) return seams;
  const pieces = new Map(fixture.pieces.map((p) => [p.pieceId, p]));
  const rows = new Map(
    card.seams.filter((r) => !r.stale && r.status === 'confirmed').map((r) => [r.seam_key, r]),
  );
  const isBag = (side: ShirtSide) => fixture.patternSlots?.get(side.pieceId) === PURPOSE.pocketing;
  return seams.map((seam) => {
    const { sideA, sideB } = seam;
    const steps = card.operations.filter((op) => op.seamKeys?.includes(seam.id));
    if (steps.length !== 1) return seam;
    if (seam.sideATail || seam.sideBTail) {
      if (seam.sideATail && seam.sideBTail) return seam;
      const onA = !seam.sideATail;
      const wall = onA ? sideA : sideB;
      const other = onA ? sideB : sideA;
      const tail = seam.sideATail ?? seam.sideBTail!;
      if (tail.length !== 1 || !isBag(wall) || other.pieceId === tail[0]!.pieceId) return seam;
      const pair = [other, tail[0]!];
      const key = lineByPiece.get(wall.pieceId);
      const poses = steps[0]!
        .seamKeys!.map((k) => rows.get(k))
        .filter(
          (p) =>
            p?.kind === 'pose' &&
            p.side_a.length === 1 &&
            p.side_b.length === 1 &&
            p.side_a[0]!.piece_line_key === key &&
            pair.some((s) => lineByPiece.get(s.pieceId) === p.side_b[0]!.piece_line_key),
        );
      const row = poses[0];
      if (!key || !row || poses.length !== 1) return seam;
      const at = row.side_a[0]!.placement,
        hostKey = row.side_b[0]!.piece_line_key;
      const part = byKey.get(key),
        host = byKey.get(hostKey);
      const index = lineByPiece.get(other.pieceId) === hostKey ? 0 : 1;
      const line = walk(wall),
        base = walk(pair[index]!),
        rest = walk(pair[1 - index]!);
      if (!at || !part || !host || !line || !base || !rest) return seam;
      let end = registeredEnd(
        line,
        base,
        rest.total,
        seam.direction === 'reversed',
        part,
        host,
        at,
      );
      const source = rows.get(seam.id);
      const otherKey = lineByPiece.get(pair[1 - index]!.pieceId);
      if (!end && source && otherKey) {
        const get = pocketReference(fixture, source, row, gradePanel);
        const a = get?.(key),
          b = get?.(hostKey),
          c = get?.(otherKey);
        if (a && b && c)
          end = registeredEnd(
            a.path,
            b.path,
            c.path.total,
            seam.direction === 'reversed',
            a.panel,
            b.panel,
            at,
          );
      }
      if (!end || (end === 'first') === (index === 0)) return seam;
      return onA
        ? { ...seam, sideB: tail[0]!, sideBTail: [other] }
        : { ...seam, sideA: tail[0]!, sideATail: [other] };
    }
    if (!isBag(sideA) && !isBag(sideB)) return seam;
    const aa = lineByPiece.get(sideA.pieceId),
      bb = lineByPiece.get(sideB.pieceId);
    if (!aa || !bb || aa === bb) return seam;
    const a = walk(sideA),
      b = walk(sideB);
    if (!a || !b) return seam;
    const poses = steps[0]!
      .seamKeys!.map((k) => rows.get(k))
      .filter(
        (p) =>
          p?.kind === 'pose' &&
          p.side_a.length === 1 &&
          p.side_b.length === 1 &&
          [aa, bb].every(
            (k) => k === p.side_a[0]!.piece_line_key || k === p.side_b[0]!.piece_line_key,
          ),
      );
    if (poses.length === 1) {
      const moving = poses[0]!.side_a[0]!,
        at = moving.placement;
      const part = byKey.get(moving.piece_line_key),
        host = byKey.get(poses[0]!.side_b[0]!.piece_line_key);
      if (!part || !host || !at) return seam;
      const first = moving.piece_line_key === aa;
      const movingLine = first ? a : b,
        baseLine = first ? b : a;
      let direction: ShirtSeam['direction'] | undefined = posedDirection(
        movingLine,
        baseLine,
        part,
        host,
        at,
      );
      let pose = at;
      const child = first ? sideA : sideB,
        base = first ? sideB : sideA;
      const source = rows.get(seam.id);
      if (!direction && source && isBag(child) && !isBag(base)) {
        const get = pocketReference(fixture, source, poses[0]!, gradePanel);
        const x = get?.(first ? aa : bb),
          y = get?.(first ? bb : aa);
        const known = x && y && posedDirection(x.path, y.path, x.panel, y.panel, at);
        const placed = known && gradedPlacement(movingLine, baseLine, part, host, at, known);
        if (placed) {
          direction = known;
          pose = placed;
        }
      }
      if (direction && isBag(child) && !isBag(base)) {
        if (
          direction !== seam.direction &&
          source?.kind === 'edge' &&
          !source.review &&
          source.direction === seam.direction &&
          openingDirection(fixture, seams, rows, child, base) === seam.direction
        ) {
          const matched = matchingMount(pieces, base, child, seam.direction === 'reversed', false);
          if (matched) {
            starts.push(matched);
            return seam;
          }
        }
        starts.push(pocketMount(child, base, part, host, pose, pieces));
      }
      return direction && direction !== seam.direction ? { ...seam, direction } : seam;
    }
    // A pair of pocket bags can have exactly the same curved sewing
    // path. Translation must register every turn, not just its length.
    if (
      poses.length ||
      !isBag(sideA) ||
      !isBag(sideB) ||
      !sameRunLen(a.total, b.total) ||
      sameRunLen(dist(a.pts[0]!, a.pts.at(-1)!), a.total)
    )
      return seam;
    return translatedPath(a, b, false) && !translatedPath(a, b, true)
      ? { ...seam, direction: 'same' as const }
      : seam;
  });
}
