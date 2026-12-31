import { Clipper, FillRule } from 'clipper2-js';
import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { inside, staysInside } from './grading/containment';
import { lineHits } from 'lib/pattern-import/semantics/geom';
import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { ringSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import type { InternalFeature } from 'lib/pattern-import/types';
import { signedArea } from 'lib/pattern-import/write/geom';
import { clipperEdgePath, projectEdgeTreatments } from './edge-treatment-geometry';
import type { ShirtFixture, ShirtPoint } from './fixture';

export const edgeFinishKind = z.enum([
  'allowance',
  'single-hem',
  'double-hem',
  'blind-hem',
  'rolled-hem',
  'coverstitched-hem',
  'narrow-hem',
  'baby-hem',
  'curved-hem',
  'denim-hem',
  'wide-coverstitch',
  'coat-blind-hem',
  'turn-up',
  'raw',
  'pinked',
  'overlock-three',
  'overlock-four',
  'zigzag',
  'turned',
  'overlock-two',
  'laser',
  'bias-single',
  'bias-double',
  'fold-over-elastic',
  'elastic-casing',
  'drawcord-casing',
  'elastic-drawcord',
  'knit-waistband-fold',
  'faced-edge',
  'piped-edge',
  'lettuce-edge',
]);
export const edgeFinishSchema = z
  .object({
    article: finishMaterialSchema.optional(),
    from: z.string().min(1),
    to: z.string().min(1),
    kind: edgeFinishKind,
    widthMm: z.number().min(0).max(130),
    waistbandId: z.string().min(1).optional(),
    foldIn3d: z.literal(true).optional(),
  })
  .refine(
    ({ from, to, kind, widthMm, waistbandId }) =>
      from !== to &&
      (!edgeFinishCatalog[kind].turns || widthMm > 0) &&
      (kind === 'knit-waistband-fold'
        ? Boolean(waistbandId)
        : waistbandId
          ? kind === 'elastic-casing'
          : widthMm <= 100),
  );
export type ShirtEdgeFinish = z.infer<typeof edgeFinishSchema>;
export type ShirtHemStrip = Readonly<{
  sewing: readonly [ShirtPoint, ShirtPoint];
  cut: readonly [ShirtPoint, ShirtPoint];
  turns: 1 | 2;
  waistbandId?: string;
  turnUpMm?: number;
}>;
type EdgePreset = Readonly<{
  label: string;
  width: number;
  turns: 0 | 1 | 2;
  group: 'Hems' | 'Edge finishes' | 'Bindings and casings' | 'Pattern';
  stitch?: true;
}>;
export const edgeFinishCatalog: Readonly<Record<ShirtEdgeFinish['kind'], EdgePreset>> = {
  allowance: { label: 'Edge allowance', width: 10, turns: 0, group: 'Pattern' },
  'single-hem': { label: 'Single-turn hem', width: 20, turns: 1, group: 'Hems', stitch: true },
  'double-hem': { label: 'Double-turn hem', width: 10, turns: 2, group: 'Hems', stitch: true },
  'blind-hem': { label: 'Blind hem', width: 40, turns: 1, group: 'Hems' },
  'rolled-hem': { label: 'Rolled hem', width: 2.5, turns: 2, group: 'Hems', stitch: true },
  'coverstitched-hem': {
    label: 'Coverstitched hem',
    width: 20,
    turns: 1,
    group: 'Hems',
    stitch: true,
  },
  'narrow-hem': { label: 'Narrow hem', width: 4, turns: 2, group: 'Hems', stitch: true },
  'baby-hem': { label: 'Baby hem', width: 3, turns: 2, group: 'Hems', stitch: true },
  'curved-hem': { label: 'Curved hem', width: 6, turns: 2, group: 'Hems', stitch: true },
  'denim-hem': { label: 'Denim chainstitch hem', width: 12, turns: 2, group: 'Hems', stitch: true },
  'wide-coverstitch': {
    label: 'Coverstitch hem, wide',
    width: 28,
    turns: 1,
    group: 'Hems',
    stitch: true,
  },
  'turn-up': { label: 'Turn-up', width: 40, turns: 1, group: 'Hems' },
  'coat-blind-hem': { label: 'Coat blind hem', width: 45, turns: 1, group: 'Hems' },
  raw: { label: 'Left raw', width: 0, turns: 0, group: 'Edge finishes' },
  pinked: { label: 'Pinked', width: 0, turns: 0, group: 'Edge finishes' },
  'overlock-three': {
    label: 'Overlocked (3 threads)',
    width: 0,
    turns: 0,
    group: 'Edge finishes',
    stitch: true,
  },
  'overlock-four': {
    label: 'Overlocked (4 threads)',
    width: 0,
    turns: 0,
    group: 'Edge finishes',
    stitch: true,
  },
  zigzag: { label: 'Zigzagged', width: 0, turns: 0, group: 'Edge finishes', stitch: true },
  turned: {
    label: 'Turned and stitched',
    width: 7,
    turns: 1,
    group: 'Edge finishes',
    stitch: true,
  },
  'overlock-two': {
    label: 'Overlocked (2 threads)',
    width: 0,
    turns: 0,
    group: 'Edge finishes',
    stitch: true,
  },
  laser: { label: 'Laser cut', width: 0, turns: 0, group: 'Edge finishes' },
  'bias-single': {
    label: 'Bias binding, single fold',
    width: 8,
    turns: 1,
    group: 'Bindings and casings',
    stitch: true,
  },
  'bias-double': {
    label: 'Bias binding, double fold',
    width: 6,
    turns: 2,
    group: 'Bindings and casings',
    stitch: true,
  },
  'fold-over-elastic': {
    label: 'Fold-over elastic',
    width: 10,
    turns: 1,
    group: 'Bindings and casings',
    stitch: true,
  },
  'elastic-casing': {
    label: 'Elastic casing',
    width: 30,
    turns: 1,
    group: 'Bindings and casings',
    stitch: true,
  },
  'drawcord-casing': {
    label: 'Drawcord casing',
    width: 25,
    turns: 1,
    group: 'Bindings and casings',
    stitch: true,
  },
  'elastic-drawcord': {
    label: 'Elastic and drawcord',
    width: 35,
    turns: 1,
    group: 'Bindings and casings',
    stitch: true,
  },
  'faced-edge': {
    label: 'Faced edge',
    width: 10,
    turns: 0,
    group: 'Bindings and casings',
    stitch: true,
  },
  'piped-edge': {
    label: 'Piped edge',
    width: 10,
    turns: 0,
    group: 'Bindings and casings',
    stitch: true,
  },
  'lettuce-edge': {
    label: 'Lettuce edge',
    width: 0,
    turns: 0,
    group: 'Edge finishes',
    stitch: true,
  },
  'knit-waistband-fold': {
    label: 'Folded knit waistband',
    width: 85,
    turns: 1,
    group: 'Pattern',
    stitch: true,
  },
};
export const edgeFinishLabels = Object.fromEntries(
  Object.entries(edgeFinishCatalog).map(([id, value]) => [id, value.label]),
) as Record<ShirtEdgeFinish['kind'], string>;

type Vertex = Pick<
  ShirtFixture['pieces'][number]['contours'][number]['vertices'][number],
  'vertexId' | 'pointMm'
>;
type Vector = ShirtPoint;
type OffsetEdge = {
  id: string;
  a: Vector;
  unit: Vector;
  width: number;
  offset: Vector;
  end: Vector;
};
export type AllowanceJoin = {
  a: Vector;
  previous: OffsetEdge;
  current: OffsetEdge;
  hand: number;
  mitre: Vector;
  turn: number;
};
const minus = (a: Vector, b: Vector) => ({ x: a.x - b.x, y: a.y - b.y });
const advance = (a: Vector, v: Vector, by: number) => ({ x: a.x + v.x * by, y: a.y + v.y * by });
const cross = (a: Vector, b: Vector) => a.x * b.y - a.y * b.x;

/** Straight within this, as a fold asks of its own line. */
const straightMm = 0.1;

/**
 * The lines the turn-ups of a piece fold along: each as high above its finished edge as the turn-up is, from one side of
 * the piece to the other. A hem in several parts folds along one line. `side` is where the hem lies of the line.
 */
export function turnUpFolds(
  hems: readonly Pick<ShirtHemStrip, 'sewing' | 'turnUpMm'>[],
  ring: readonly ShirtPoint[],
) {
  const folds: {
    path: readonly [ShirtPoint, ShirtPoint];
    side: 1 | -1;
    hem: ShirtPoint;
    unit: Vector;
    heightMm: number;
  }[] = [];
  const long = ({ sewing: [a, b] }: (typeof hems)[number]) => Math.hypot(b.x - a.x, b.y - a.y);
  for (const {
    sewing: [a, b],
    turnUpMm,
  } of [...hems].sort((p, q) => long(q) - long(p))) {
    if (!turnUpMm || long({ sewing: [a, b] }) < 0.0001) continue;
    const unit = minus(b, a),
      size = Math.hypot(unit.x, unit.y);
    unit.x /= size;
    unit.y /= size;
    const middle = advance(a, unit, size / 2),
      across = { x: -unit.y, y: unit.x };
    const same = folds.some(
      (fold) =>
        fold.heightMm === turnUpMm &&
        [a, b].every((point) => Math.abs(cross(minus(point, fold.hem), fold.unit)) < straightMm) &&
        fold.path
          .map((end) => (end.x - middle.x) * fold.unit.x + (end.y - middle.y) * fold.unit.y)
          .reduce((from, to) => from * to) < 0,
    );
    if (same) continue;
    const inside = pointInRing(advance(middle, across, straightMm), ring) ? 1 : -1;
    const foot = advance(middle, across, inside * turnUpMm);
    const hits = lineHits(foot, unit, ring);
    const spans = hits
      .slice(1)
      .map((to, i) => [hits[i]!, to] as const)
      .filter(
        ([from, to]) =>
          to - from > straightMm && pointInRing(advance(foot, unit, (from + to) / 2), ring),
      );
    const away = ([from, to]: readonly [number, number]) => Math.max(0, from, -to);
    const span = spans.sort((p, q) => away(p) - away(q))[0];
    if (span)
      folds.push({
        path: [advance(foot, unit, span[0]), advance(foot, unit, span[1])],
        side: inside === 1 ? -1 : 1,
        hem: a,
        unit,
        heightMm: turnUpMm,
      });
  }
  return folds;
}

export function projectEdgeFinishes(
  vertices: readonly Vertex[],
  uniformMm: number,
  finishes: readonly ShirtEdgeFinish[],
  previousSewing?: readonly ShirtPoint[],
  allowance?: {
    widths: readonly number[];
    join: (join: AllowanceJoin) => readonly ShirtPoint[];
  },
) {
  const sewing = vertices.map(({ pointMm }) => pointMm);
  const handedness = Math.sign(signedArea(sewing));
  const pending = new Map(finishes.map((finish) => [finish.from, finish]));
  if (pending.size !== finishes.length) throw new Error('Use one finish per edge.');
  const edges = vertices.flatMap(({ vertexId, pointMm: a }, index) => {
    const next = vertices[(index + 1) % vertices.length]!;
    const b = next.pointMm;
    const finish = pending.get(vertexId);
    if (finish && finish.to !== next.vertexId)
      throw new Error('Remove the finish before changing its edge.');
    pending.delete(vertexId);
    const delta = minus(b, a);
    const length = Math.hypot(delta.x, delta.y);
    if (length < 0.0001) {
      if (finish) throw new Error('Choose a longer section of the edge.');
      return [];
    }
    const unit = { x: delta.x / length, y: delta.y / length };
    const normal = { x: unit.y * handedness, y: -unit.x * handedness };
    const turns = finish ? edgeFinishCatalog[finish.kind].turns : 0;
    const previousWidth =
      previousSewing && finish && !finish.waistbandId && turns
        ? distanceToPolyline(advance(a, delta, 0.5), previousSewing, true)
        : 0;
    const beside = allowance?.widths[index] ?? uniformMm;
    const width = finish
      ? Math.max(0, finish.widthMm * (turns || 1) - previousWidth) + (allowance ? beside : 0)
      : beside;
    return [
      {
        id: vertexId,
        a,
        b,
        finish,
        unit,
        width,
        offset: advance(a, normal, width),
        end: advance(b, normal, width),
      },
    ];
  });
  if (pending.size) throw new Error('The finish refers to a removed edge.');

  const joins = edges.map((current, i) => {
    const { a, unit, width, offset } = current;
    const previous = edges[(i - 1 + edges.length) % edges.length]!;
    const determinant = cross(previous.unit, unit);
    if (Math.abs(determinant) < 1e-8) return [previous.end, offset];
    // On the integer cutting grid a split straight edge can have slightly
    // different sampled widths on its two halves. Intersecting their nearly
    // parallel extensions amplifies that rounding into a long spike.
    if (
      !allowance &&
      (width > 0 || previous.width > 0) &&
      previous.unit.x * unit.x + previous.unit.y * unit.y > 0
    ) {
      const gap = minus(offset, previous.end);
      if (Math.hypot(gap.x, gap.y) < 1 / OFFSET_SCALE) return [previous.end, offset];
    }
    const t = cross(minus(offset, previous.offset), unit) / determinant;
    const join = advance(previous.offset, previous.unit, t);
    if (allowance)
      return allowance.join({
        a,
        previous,
        current,
        hand: handedness,
        mitre: join,
        turn: determinant * handedness,
      });
    if (Math.hypot(join.x - a.x, join.y - a.y) > 5 * Math.max(1, width, previous.width))
      throw new Error('The allowance makes a sharp corner too long. Use a smaller width.');
    return [join];
  });
  const poly = joins.flat().filter((point, index, array) => {
    const prior = array[(index - 1 + array.length) % array.length]!;
    return Math.hypot(point.x - prior.x, point.y - prior.y) > 0.0001;
  });
  let cut = sewing;
  if (edges.some(({ width }) => width > 0.0001)) {
    // Drop sub-millimetre slivers from nearly coincident imported vertices.
    const normalized = Clipper.Union(
      [clipperEdgePath(sewing), clipperEdgePath(poly)],
      [],
      FillRule.NonZero,
    );
    const rings = normalized
      .map((ring) => Clipper.simplifyPath(ring, (allowance ? 0.001 : 0.015) * OFFSET_SCALE))
      .map((ring) =>
        ring.map(({ x, y }) => ({ x: Number(x) / OFFSET_SCALE, y: Number(y) / OFFSET_SCALE })),
      )
      .filter((ring) => Math.abs(signedArea(ring)) > 0.01);
    if (!handedness || rings.length !== 1 || rings[0]!.length < 3 || ringSelfIntersects(rings[0]!))
      throw new Error('The edge widths must form one cut outline around the whole piece.');
    cut = Math.sign(signedArea(rings[0]!)) === handedness ? rings[0]! : rings[0]!.reverse();
    // Nearly coincident long edges can make the integer union delete a
    // corner far away from the hem. Only accept the unsnapped joins if
    // they form a simple boundary containing the entire net pattern.
    const containsStitch = (ring: ShirtPoint[]) =>
      sewing.every((p, i) => inside(p, ring, 0.02) &&
        staysInside(p, sewing[(i + 1) % sewing.length]!, ring, 0.02));
    if (!containsStitch(cut)) {
      if (Math.sign(signedArea(poly)) !== handedness || ringSelfIntersects(poly) || !containsStitch(poly))
        throw new Error('The finish crosses the stitching line. Check its width and corners.');
      cut = poly;
    }
  }

  /** Where the corner beside a hem crosses a line running at this depth. */
  function cornerAt(index: number, end: boolean, depth: number): ShirtPoint {
    const { a, b, unit } = edges[index]!;
    const corner = end ? b : a;
    const outward = { x: unit.y * handedness, y: -unit.x * handedness };
    const join = end ? joins[(index + 1) % joins.length]! : [...joins[index]!].reverse();
    const deep = (point: ShirtPoint) => (point.x - a.x) * outward.x + (point.y - a.y) * outward.y;
    const path = [...join, corner];
    for (const [i, from] of path.entries()) {
      const to = path[i + 1];
      if (!to) break;
      const high = deep(from),
        low = deep(to);
      if (high < depth - 1e-9 || low > depth + 1e-9 || high - low < 1e-9) continue;
      return advance(
        from,
        minus(to, from),
        Math.max(0, Math.min(1, (high - depth) / (high - low))),
      );
    }
    return advance(corner, outward, depth);
  }

  const folds = edges.flatMap(
    ({ a, b, finish, width, unit, offset, end }, index): InternalFeature[] => {
      if (!finish || !edgeFinishCatalog[finish.kind].turns) return [];
      const turns = edgeFinishCatalog[finish.kind].turns;
      const outward = { x: unit.y * handedness, y: -unit.x * handedness };
      const inset = Math.max(0, finish.widthMm * turns - width);
      const joinStart = width > 0 ? joins[index]!.at(-1)! : offset;
      const joinEnd = width > 0 ? joins[(index + 1) % joins.length]![0]! : end;
      const marks: [ShirtPoint, ShirtPoint][] = allowance
        ? [0, ...(width > finish.widthMm + 1e-6 ? [finish.widthMm] : [])].map((depth) => [
            cornerAt(index, false, depth),
            cornerAt(index, true, depth),
          ])
        : [[advance(a, outward, -inset), advance(b, outward, -inset)]];
      if (turns === 2 && !allowance) {
        const [first, last] = marks[0]!;
        marks.push([
          advance(first, minus(joinStart, first), 0.5),
          advance(last, minus(joinEnd, last), 0.5),
        ]);
      }
      return marks.map((pts) => ({
        kind: 'internal',
        label: finish.waistbandId ? 'Waistband fold' : 'Hem fold',
        pts,
        closed: false,
        origin: 'operator',
        ranges: [],
        confidence: 1,
      }));
    },
  );
  const turnUps = edges.flatMap(({ a, b, finish, width, unit }, index) => {
    if (finish?.kind !== 'turn-up') return [];
    const inset = Math.max(0, finish.widthMm - width),
      outward = { x: unit.y * handedness, y: -unit.x * handedness };
    return [
      {
        index,
        sewing: [advance(a, outward, -inset), advance(b, outward, -inset)] as const,
        turnUpMm: finish.widthMm,
      },
    ];
  });
  const turnedHems: (typeof turnUps)[] = [];
  for (const part of turnUps) {
    const hem = turnedHems.at(-1),
      last = hem?.at(-1);
    if (last?.index === part.index - 1 && last.turnUpMm === part.turnUpMm) hem!.push(part);
    else turnedHems.push([part]);
  }
  const ends = [turnedHems[0]?.[0], turnedHems.at(-1)?.at(-1)];
  // One hem may cross the first point of the outline.
  if (
    turnedHems.length > 1 &&
    ends[0]!.index === 0 &&
    ends[1]!.index === edges.length - 1 &&
    ends[0]!.turnUpMm === ends[1]!.turnUpMm
  )
    turnedHems[0]!.unshift(...turnedHems.pop()!);
  for (const hem of turnedHems) {
    const lines = turnUpFolds(hem, sewing).length;
    if (!lines) throw new Error('Use a lower turn-up.');
    if (lines > 1) throw new Error('A turn-up needs a straight hem.');
  }
  folds.push(
    ...turnUpFolds(turnUps, sewing).map(
      ({ path }): InternalFeature => ({
        kind: 'internal',
        label: 'Turn-up fold',
        pts: [...path],
        closed: false,
        origin: 'operator',
        ranges: [],
        confidence: 1,
      }),
    ),
  );
  const insetStrips: ShirtPoint[][] = [];
  const hems = edges.flatMap(({ a, b, finish, width, unit }, index): ShirtHemStrip[] => {
    const turns = finish && edgeFinishCatalog[finish.kind].turns;
    if (!finish?.foldIn3d || !turns) return [];
    const inset =
      finish.kind === 'double-hem' || finish.kind === 'turn-up'
        ? Math.max(0, finish.widthMm * turns - width)
        : 0;
    if (width < 0.1 && inset < 0.1) return [];
    const outward = { x: unit.y * handedness, y: -unit.x * handedness };
    const rootAt = (corner: ShirtPoint, neighbor: ShirtPoint) => {
      const root = advance(corner, outward, -inset);
      const determinant = cross(unit, neighbor);
      if (inset === 0 || Math.abs(determinant) < 1e-8) return root;
      const along = cross(minus(corner, root), neighbor) / determinant;
      if (Math.abs(along) > 5 * inset)
        throw new Error('The double-turn hem meets a sharp corner. Try a smaller finished width.');
      return advance(root, unit, along);
    };
    const rootA = rootAt(a, edges[(index + edges.length - 1) % edges.length]!.unit);
    const rootB = rootAt(b, edges[(index + 1) % edges.length]!.unit);
    if (inset > 0) insetStrips.push([a, b, rootB, rootA]);
    const raw: [ShirtPoint, ShirtPoint] = allowance
      ? [
          cornerAt(index, false, finish.widthMm * turns),
          cornerAt(index, true, finish.widthMm * turns),
        ]
      : width > 1e-8
        ? [joins[index]!.at(-1)!, joins[(index + 1) % joins.length]![0]!]
        : [a, b];
    return [
      {
        sewing: [rootA, rootB],
        cut: raw,
        turns,
        waistbandId: finish.waistbandId,
        ...(finish.kind === 'turn-up' && { turnUpMm: finish.widthMm }),
      },
    ];
  });
  let shellWithoutHems = sewing;
  if (insetStrips.length) {
    const rings = Clipper.Difference(
      [clipperEdgePath(sewing)],
      insetStrips.map(clipperEdgePath),
      FillRule.NonZero,
    );
    if (rings.length !== 1 || rings[0]!.length < 3)
      throw new Error(
        'The double-turn hem must leave one connected piece. Try a smaller finished width.',
      );
    const ring = rings[0]!.map(({ x, y }) => ({
      x: Number(x) / OFFSET_SCALE,
      y: Number(y) / OFFSET_SCALE,
    }));
    shellWithoutHems = Math.sign(signedArea(ring)) === handedness ? ring : ring.reverse();
    // The clipping grid may round the root by a fraction of a station.
    for (const { sewing: root } of hems) {
      if (root.some((point) => distanceToPolyline(point, shellWithoutHems, true) > 0.002))
        throw new Error(
          'The double-turn hem does not follow this corner. Choose a straight free edge.',
        );
    }
  }
  const treatment = projectEdgeTreatments(
    edges,
    cut,
    handedness,
    hems.length ? shellWithoutHems : undefined,
  );
  const hemShell = treatment.hemShell ?? (insetStrips.length ? shellWithoutHems : undefined);
  return { ...treatment, sewing, folds, hems, hemShell };
}
