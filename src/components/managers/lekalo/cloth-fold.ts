import { turnUpFolds } from './edge-finishing';
import { shirtStitchingContour } from './sewing';
import { z } from 'zod';
import { distanceToPolyline, pointInRing, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { markPath, type PatternMark } from './pattern-marks';
import {
  collarFallGeometry,
  collarFallMarkOffset,
  collarFallPath,
  isCollarFall,
} from './collar-fall';

export const clothFoldSchema = z
  .object({
    side: z.union([z.literal(-1), z.literal(1)]),
    toward: z.enum(['inside', 'outside']),
    /** Stored as the turn out of the flat pattern, degrees: 0 flat, 180 folded right over. The screen shows
     * the owner's scale, 180 - angle (180 flat, 0 folded); the solver caps the turn (FOLD_TURN_LIMIT_DEG). */
    angle: z.number().min(0).max(360),
    /** Set before sewing (a collar's fall line): the cloth keeps the angle over a band along the line,
     * the line may curve, and `side` is the side left (+1) or right (-1) of the line's direction. */
    beforeSewing: z.boolean().optional(),
    preFold: z.boolean().optional(),
    /** Explicit second ply on the inside of this turn, with its own guide in pattern space. */
    innerLayer: z
      .object({
        pieceId: z.string().min(1),
        points: z
          .array(z.object({ x: z.number(), y: z.number() }))
          .min(2)
          .max(256),
      })
      .optional(),
    /** Pressed: the band's bend terms go without the solver's weight cap. */
    pressed: z.boolean().optional(),
    /** Tacks holding the fold closed (a pleat's crown), as pattern points in mm. */
    tacks: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
    /** Before sewing: the angle dies out toward the line's ends as 1 - u^taper (u = 0 mid-line, 1 at
     * the ends). Absent: the angle is the same all along. */
    taper: z.number().min(1).max(16).optional(),
    /** What the taper leaves at the ends, 0..1 (absent: 0). */
    taperFloor: z.number().min(0).max(1).optional(),
    /** Strength: the band's bend weight as a multiple of the fabric's own bending stiffness (absent: 1). */
    pressWeight: z.number().min(0).max(100).optional(),
  })
  .refine((fold) =>
    fold.preFold ? fold.beforeSewing : fold.angle <= 180 && (fold.pressWeight ?? 1) >= 1,
  );
export type ClothFold = z.infer<typeof clothFoldSchema>;
export type FoldPoint = readonly [number, number, number];
export type ClothFoldLine = Readonly<{
  id: string;
  pieceId: string;
  path: readonly ShirtPoint[];
  fold: ClothFold;
}>;

/** A new fold is folded right over; the owner opens it from there. */
export const initialClothFold: ClothFold = { side: 1, toward: 'inside', angle: 180 };
/** The owner's scale for a stored turn: 180 flat, 0 folded right over (and back). */
export const foldAngleShown = (turn: number) => 180 - turn;
export const foldTurnStored = (shown: number) => 180 - shown;
const length = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const mix = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

type FoldSide = ClothFold['side'];
type FoldAxis = Readonly<{
  path: readonly [ShirtPoint, ShirtPoint];
  flaps: Readonly<Record<FoldSide, readonly ShirtPoint[]>>;
  smallerSide: FoldSide;
  singleSpan: boolean;
}>;

export function usableFoldLine(path: readonly ShirtPoint[]) {
  if (path.length < 2 || !path.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))
    return false;
  const a = path[0]!;
  const b = path.at(-1)!;
  const size = length(a, b);
  return (
    size >= 2 &&
    path.every(
      ({ x, y }) => Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / size < 0.1,
    )
  );
}

/** Extend the selected straight guide to the two cut edges of its connected span. */
export function resolveFoldAxis(
  path: readonly ShirtPoint[],
  cut: readonly ShirtPoint[],
): FoldAxis | undefined {
  if (!usableFoldLine(path) || cut.length < 3) return;
  const a = path[0]!;
  const b = path.at(-1)!;
  const size = length(a, b);
  const x = (b.x - a.x) / size;
  const y = (b.y - a.y) / size;
  const across = (p: ShirtPoint) => (p.y - a.y) * x - (p.x - a.x) * y;
  const along = (p: ShirtPoint) => (p.x - a.x) * x + (p.y - a.y) * y;
  const at = (t: number): ShirtPoint => ({ x: a.x + x * t, y: a.y + y * t });
  const tolerance = 1e-6;
  const hits = cut
    .flatMap((u, edge) => {
      const v = cut[(edge + 1) % cut.length]!;
      const start = across(u);
      const end = across(v);
      if (start >= -tolerance === end >= -tolerance) return [];
      const point = mix(u, v, start / (start - end));
      return [{ point, t: along(point), edge }];
    })
    .sort((u, v) => u.t - v.t);
  for (let i = 0; i + 1 < hits.length; i++) {
    const start = hits[i]!;
    const end = hits[i + 1]!;
    // DXF guides and the simplified fitting boundary can differ by a fraction of a mm.
    if (start.t > 0.25 || end.t < size - 0.25 || end.t - start.t < 2) continue;
    const middle = at((start.t + end.t) / 2);
    if (!pointInRing(middle, cut)) continue;
    const walk = (from: typeof start, to: typeof end) => {
      const polygon = [from.point];
      for (let edge = from.edge; edge !== to.edge; ) {
        edge = (edge + 1) % cut.length;
        polygon.push(cut[edge]!);
      }
      polygon.push(to.point);
      return polygon;
    };
    const forward = walk(start, end);
    const reverse = walk(end, start);
    const forwardArea = Math.abs(signedArea(forward));
    const reverseArea = Math.abs(signedArea(reverse));
    if (Math.min(forwardArea, reverseArea) < 1) continue;
    const orientation = Math.sign(signedArea(cut));
    const forwardSide = orientation > 0 ? -1 : 1;
    return {
      path: [start.point, end.point],
      flaps: forwardSide === 1 ? { 1: forward, [-1]: reverse } : { 1: reverse, [-1]: forward },
      smallerSide: forwardArea <= reverseArea ? forwardSide : forwardSide === 1 ? -1 : 1,
      singleSpan: hits.length === 2,
    };
  }
}

export function sampleFoldLine(path: readonly ShirtPoint[], distanceMm = 18) {
  return path
    .slice(1)
    .flatMap((b, i) => {
      const a = path[i]!;
      const count = Math.max(1, Math.ceil(length(a, b) / distanceMm));
      return Array.from({ length: count }, (_, n) => mix(a, b, n / count));
    })
    .concat(path.at(-1)!);
}

/** The turn-ups of the garment as folds: the hem turned right over to the outside. */
export function turnUpClothFolds(fixture: ShirtFixture): ClothFoldLine[] {
  return [...(fixture.authoredHems ?? [])].flatMap(([pieceId, hems]) => {
    const piece =
      hems.some(({ turnUpMm }) => turnUpMm) &&
      fixture.pieces.find((item) => item.pieceId === pieceId);
    if (!piece) return [];
    const ring =
      shirtStitchingContour(fixture, pieceId) ??
      piece.contours[0].vertices.map(({ pointMm }) => pointMm);
    return turnUpFolds(hems, ring).map(
      ({ path, side }, i): ClothFoldLine => ({
        id: 'turn-up:' + pieceId + ':' + i,
        pieceId,
        path,
        fold: { side, toward: 'outside', angle: 180 },
      }),
    );
  });
}

/** Every fold set by hand, and the turn-ups; given marks, the folds of those alone. */
export function savedClothFolds(fixture: ShirtFixture, given?: readonly PatternMark[]) {
  const collar = collarFallGeometry(fixture);
  const marks = given ?? fixture.authoredPatternMarks ?? [];
  return [
    ...marks.flatMap((mark): ClothFoldLine[] => {
      const fold = clothFoldSchema.safeParse(mark.clothFold);
      if (!fold.success) return [];
      // the collar fall is the pattern's roll stitch (moved by the tool's offset), read anew from the pattern
      const onStitch =
        collar &&
        isCollarFall(mark) &&
        mark.pieceId === collar.pieceId &&
        mark.offsetMm !== undefined
          ? collarFallPath(collar, collarFallMarkOffset(collar, mark)!)
          : undefined;
      const path = onStitch && onStitch.length > 1 ? onStitch : markPath(fixture, mark);
      return [{ id: mark.id, pieceId: mark.pieceId, path, fold: fold.data }];
    }),
    ...(given ? [] : turnUpClothFolds(fixture)),
  ];
}

/** A pleat's turn: the folded cloth lies flat but for a hair, so its layers do not start in each other. */
const PLEAT_ANGLE = 175;
const PLEAT_LINES: Record<string, number> = {
  'knife-right': 3,
  'knife-left': 3,
  box: 5,
  inverted: 5,
};

/** Pleats laid by the fullness tool (internal lines labelled `pleat:<style>`, from fold to return,
 * three to a knife pleat and five to a box or inverted one) as folds in the same form as a saved fold.
 * Knife right and left: the visible fold faces +x or -x on the pattern; the pleat goes under. The 2D view
 * draws no direction for these pleats (only the labelled lines), so that reading is this file's own. */
export function pleatClothFolds(
  pieceId: string,
  internal: readonly Readonly<{
    label?: string | null;
    pts: readonly ShirtPoint[];
    closed?: boolean;
  }>[],
): ClothFoldLine[] {
  const groups = new Map<string, (readonly ShirtPoint[])[]>();
  for (const { label, pts, closed } of internal) {
    const style = label?.startsWith('pleat:') ? label.slice(6) : undefined;
    if (!style || !PLEAT_LINES[style] || closed || !usableFoldLine(pts)) continue;
    groups.set(style, [...(groups.get(style) ?? []), pts]);
  }
  return [...groups].flatMap(([style, lines]) => {
    const size = PLEAT_LINES[style]!;
    return Array.from({ length: Math.floor(lines.length / size) }, (_, n) => {
      const pleat = lines.slice(n * size, n * size + size);
      const middle = (line: readonly ShirtPoint[]) => mix(line[0]!, line.at(-1)!, 0.5);
      // the side of a crease toward the pleat's last line: one step along first-to-last from its middle
      const first = middle(pleat[0]!),
        last = middle(pleat.at(-1)!);
      const far = (line: readonly ShirtPoint[]): ClothFold['side'] => {
        const [a, b] = [line[0]!, line.at(-1)!];
        const m = middle(line);
        const p = { x: m.x + last.x - first.x, y: m.y + last.y - first.y };
        return (p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y) > 0 ? 1 : -1;
      };
      const crease = (
        index: number,
        toward: ClothFold['toward'],
        moves: 'far' | 'near',
        flip = false,
      ) => {
        const line = pleat[index]!;
        const side = far(line);
        return {
          id: `${pieceId}:pleat:${style}:${n}:${index}`,
          pieceId,
          path: line,
          fold: {
            side: moves === 'far' ? side : (-side as ClothFold['side']),
            toward: flip ? (toward === 'inside' ? 'outside' : 'inside') : toward,
            angle: PLEAT_ANGLE,
          } satisfies ClothFold,
        };
      };
      if (size === 3) {
        const rightward = middle(pleat[2]!).x > middle(pleat[0]!).x;
        // the near line folds under and faces the far side, or the far line faces the near side
        return (style === 'knife-right') === rightward
          ? [crease(0, 'inside', 'far'), crease(1, 'outside', 'far')]
          : [crease(2, 'inside', 'near'), crease(1, 'outside', 'near')];
      }
      // inverted: two knife pleats facing each other; a box is the same seen from the back
      const flip = style === 'box';
      return [
        crease(0, 'inside', 'far', flip),
        crease(1, 'outside', 'far', flip),
        crease(4, 'inside', 'near', flip),
        crease(3, 'outside', 'near', flip),
      ];
    }).flat();
  });
}

/** Coordinates stay on the original cloth chart. Each turn rotates the live
 * position around the already turned axis, while choosing the flap in material space. */
export function foldCloth(lines: readonly ClothFoldLine[], cut: readonly ShirtPoint[]) {
  const turns: {
    axis: FoldAxis;
    fold: ClothFold;
    segments: readonly { start: number; end: number; from: FoldPoint; to: FoldPoint }[];
  }[] = [];
  function around(point: FoldPoint, a: FoldPoint, b: FoldPoint, angle: number): FoldPoint {
    const scale = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (scale < 1e-8) return point;
    const x = (b[0] - a[0]) / scale,
      y = (b[1] - a[1]) / scale,
      z = (b[2] - a[2]) / scale;
    const u = point[0] - a[0],
      v = point[1] - a[1],
      w = point[2] - a[2];
    const c = Math.cos(angle),
      s = Math.sin(angle),
      d = (x * u + y * v + z * w) * (1 - c);
    return [
      a[0] + u * c + (y * w - z * v) * s + x * d,
      a[1] + v * c + (z * u - x * w) * s + y * d,
      a[2] + w * c + (x * v - y * u) * s + z * d,
    ];
  }
  function position(point: ShirtPoint, initial: FoldPoint = [point.x, point.y, 0]) {
    let output = initial;
    for (const { axis, fold, segments } of turns) {
      const [a, b] = axis.path;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const across = (point.y - a.y) * dx - (point.x - a.x) * dy;
      if (Math.abs(across) < 1e-5) continue;
      const flap = axis.flaps[fold.side];
      const moving = axis.singleSpan
        ? across * fold.side > 0
        : pointInRing(point, flap) || distanceToPolyline(point, flap, true) < 1e-5;
      if (!moving) continue;
      const lengthSquared = dx * dx + dy * dy;
      const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
      const polarity = fold.toward === 'outside' ? 1 : -1;
      const angle = ((fold.angle * Math.PI) / 180) * fold.side * polarity;
      const rotate = (segment: (typeof segments)[number]) =>
        around(output, segment.from, segment.to, angle);
      const found = segments.findIndex(({ end }) => t <= end);
      const index = found < 0 ? segments.length - 1 : found;
      const current = segments[index]!;
      let next = rotate(current);
      // A crease crossing an earlier turn has a kink in 3D. Use the local
      // hinge on each side and blend away from the crease to keep cloth joined.
      for (const neighborIndex of [index - 1, index + 1]) {
        const neighbor = segments[neighborIndex];
        if (!neighbor) continue;
        const joint = neighborIndex < index ? current.start : current.end;
        const blend = Math.min(
          (current.end - current.start) / 4,
          (neighbor.end - neighbor.start) / 4,
          Math.abs(across) / lengthSquared,
        );
        const q = Math.abs(t - joint) / blend;
        if (q >= 1) continue;
        const weight = (1 - q * q * (3 - 2 * q)) / 2;
        const alternate = rotate(neighbor);
        next = [
          next[0] + (alternate[0] - next[0]) * weight,
          next[1] + (alternate[1] - next[1]) * weight,
          next[2] + (alternate[2] - next[2]) * weight,
        ];
      }
      output = next;
    }
    return output;
  }
  for (const { path, fold } of lines) {
    const axis = resolveFoldAxis(path, cut);
    if (!axis) continue;
    const [a, b] = axis.path;
    const stops = [
      0,
      ...turns.flatMap((turn) => {
        const hit = foldAxisCrossing(axis.path, turn.axis.path);
        return hit ? [hit.t] : [];
      }),
      1,
    ]
      .sort((u, v) => u - v)
      .filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-6);
    const points = stops.map((t) => position(mix(a, b, t)));
    const segments = stops.slice(1).map((end, i) => ({
      start: stops[i]!,
      end,
      from: points[i]!,
      to: points[i + 1]!,
    }));
    turns.push({ axis, fold, segments });
  }
  return position;
}

type Vertex = [number, number];
type Edge = [number, number];
const edgeKey = ([a, b]: Edge) => (a < b ? a + ':' + b : b + ':' + a);
function segmentHit(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    vx = d[0] - c[0],
    vy = d[1] - c[1];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-8) return;
  const x = c[0] - a[0],
    y = c[1] - a[1];
  const t = (x * vy - y * vx) / det;
  const u = (x * uy - y * ux) / det;
  if (t >= -1e-8 && t <= 1 + 1e-8 && u >= -1e-8 && u <= 1 + 1e-8)
    return { point: [a[0] + t * ux, a[1] + t * uy] as Vertex, t, u };
}

function foldAxisCrossing(a: FoldAxis['path'], b: FoldAxis['path']) {
  const local = ({ x, y }: ShirtPoint): Vertex => [x, y];
  const hit = segmentHit(local(a[0]), local(a[1]), local(b[0]), local(b[1]));
  return hit && hit.t > 1e-6 && hit.t < 1 - 1e-6 && hit.u > 1e-6 && hit.u < 1 - 1e-6
    ? hit
    : undefined;
}

export function crossingFoldAxes(a: FoldAxis['path'], b: FoldAxis['path']) {
  return Boolean(foldAxisCrossing(a, b));
}

/** Recover the edges on an authored segment after other constraints subdivide it. */
export function splitClothEdge(flat: readonly Vertex[], [start, end]: Edge): Edge[] {
  const [ax, ay] = flat[start]!;
  const [bx, by] = flat[end]!;
  const x = bx - ax;
  const y = by - ay;
  const size = Math.hypot(x, y);
  if (size < 1e-6) return [];
  const nodes = flat
    .flatMap(([u, v], i) => {
      const t = ((u - ax) * x + (v - ay) * y) / (size * size);
      return t > 1e-8 && t < 1 - 1e-8 && Math.abs((v - ay) * x - (u - ax) * y) / size < 1e-6
        ? [{ i, t }]
        : [];
    })
    .sort((l, r) => l.t - r.t)
    .map(({ i }) => i);
  const chain = [start, ...nodes, end];
  return chain.slice(1).map((right, i) => [chain[i]!, right]);
}

/**
 * A fold node this close (mm) to a mesh node takes that node. A fold drawn from a pattern
 * corner often ends a few microns beside it; a node of its own there leaves an edge a thousand
 * times shorter than the mesh step, and the cloth solver cannot move it: the piece hangs in the air.
 */
export const FOLD_NODE_WELD_MM = 0.5;

/** Recover a constrained mesh with a vertex at every crossing. Existing vertex ids stay stable. */
export function insertClothCreases(
  flat: Vertex[],
  edges: Edge[],
  lines: readonly ClothFoldLine[],
  origin: ShirtPoint,
) {
  if (!lines.length) return [];
  const local = ({ x, y }: ShirtPoint): Vertex => [x - origin.x, y - origin.y];
  const nodeAt = (point: Vertex, weld = 1e-6) => {
    let nearest = -1;
    let reach = weld;
    flat.forEach(([x, y], i) => {
      const gap = Math.hypot(x - point[0], y - point[1]);
      if (gap < reach) [nearest, reach] = [i, gap];
    });
    return nearest < 0 ? flat.push(point) - 1 : nearest;
  };
  const runs = lines.map(({ path }) => {
    const ids = sampleFoldLine(path)
      .map((point) => nodeAt(local(point), FOLD_NODE_WELD_MM))
      .filter((id, index, all) => index === 0 || id !== all[index - 1]);
    return ids.slice(1).map((end, index): Edge => [ids[index]!, end]);
  });
  const spans = runs.flat();
  const constrained = [...edges];
  for (const [a, b] of spans) {
    for (const [c, d] of constrained) {
      const hit = segmentHit(flat[a]!, flat[b]!, flat[c]!, flat[d]!);
      if (hit && hit.u > 1e-8 && hit.u < 1 - 1e-8) nodeAt(hit.point);
    }
    constrained.push([a, b]);
  }
  const split = (source: Edge[]) => [
    ...new Map(
      source.flatMap((edge) => splitClothEdge(flat, edge)).map((edge) => [edgeKey(edge), edge]),
    ).values(),
  ];
  edges.splice(0, edges.length, ...split(constrained));
  return runs.map(split);
}
