/**
 * Which piece lies over which, read from the garment's own data. No piece is named here: the same code
 * orders any pattern.
 *
 * Simulation reads explicit levels from the project and any joint fold.
 * The display-only path still identifies facing outlines for seam drawing.
 *
 * - Sewn layers: two pieces sewn to each other edge to edge, one stacked on the other (the seams carry one
 *   chart onto the other and it lands inside it). The one that is also sewn to the rest of the garment is
 *   outside; the one sewn to it alone is its facing, under it (a yoke over its facing, a collar over its
 *   facing at the neck seam). A fold that turns the pair over (a collar's fall) swaps them past the fold.
 * - Closures: the piece with the buttonholes lies over the piece with the buttons.
 * - `layer`, an integer set on a piece (as Layer in CLO: 0 when not set, a higher one lies over a lower
 *   one), overrides what is derived.
 *
 * What cannot be derived comes back as a refusal that names the missing data instead of a guess.
 */
export type LayerVec = readonly [number, number];
export type LayerPiece = Readonly<{
  id: string;
  /** The piece's outline on its flat chart, as segments (any order, any number of loops). */
  outline: readonly (readonly [LayerVec, LayerVec])[];
}>;
/** One seam between two pieces: each couple is a point on `a`'s chart and the point of `b` sewn to it. */
export type LayerJoin = Readonly<{
  a: string;
  b: string;
  couples: readonly (readonly [LayerVec, LayerVec])[];
}>;
export type LayerClosure = Readonly<{ button: string; hole: string }>;
/** A fold line and the pieces that fold with it; `angle` in degrees. */
export type LayerFold = Readonly<{ id: string; pieces: readonly string[]; angle: number }>;
export type LayerInput = Readonly<{
  pieces: readonly LayerPiece[];
  joins: readonly LayerJoin[];
  closures?: readonly LayerClosure[];
  folds?: readonly LayerFold[];
}>;

export type LayerSource = 'derived' | 'set';
export type LayerRelation = Readonly<{
  over: string;
  under: string;
  by: 'sewn-layers' | 'closure';
  source: LayerSource;
  /** Sewn layers: the layer sewn to the other alone. */
  facing?: string;
  /** Sewn layers turned over by a fold: the order past the fold line. */
  turned?: Readonly<{ over: string; under: string; fold: string }>;
  /** Sewn layers whose sewn share lies near the threshold: derived, but not surely. */
  uncertain?: Readonly<{ share: number }>;
}>;
export type LayerRefusal = Readonly<{
  pieces: readonly [string, string];
  by: 'sewn-layers' | 'closure';
  /** The data that would settle it. */
  missing: 'layer';
  why: string;
  uncertain?: Readonly<{ share: number }>;
}>;
/** Two pieces that pass for sewn layers in every way but one: they are sewn along a share of their
 * outlines just under the threshold. Not ordered, shown so that a garment where this matters is seen. */
export type LayerDoubt = Readonly<{
  pieces: readonly [string, string];
  by: 'sewn-layers';
  share: number;
}>;
export type LayerValue = Readonly<{ value: number; source: LayerSource }>;
export type LayerOrder = Readonly<{
  relations: readonly LayerRelation[];
  /** Every piece's layer: the one set on it, else the derived one (0 at the bottom of its stack). */
  layers: ReadonlyMap<string, LayerValue>;
  refusals: readonly LayerRefusal[];
  doubtful: readonly LayerDoubt[];
}>;

/** A share of a piece's size within which a sewn point counts as on its outline. */
const ON_OUTLINE = 0.005;
/** The share of a join's points that must lie on both outlines for the pieces to be sewn edge to edge. */
const EDGE_TO_EDGE = 0.9;
/** Minimum shared outline used only to join display surfaces. */
const AROUND = 0.4;
/** Within this of AROUND a sewn share is uncertain: the call is flagged, not made silently. */
const NEAR_AROUND = 0.1;
/** A fold of at least this many degrees turns a pair over. */
const TURNS_OVER = 90;

// A stack can share one flat coordinate system without stretching
// either piece past the allowed 2% at a seam. The two singular values
// are the largest and smallest stretch of the fitted chart transform.
// This rejects joins that only fit by flattening a chart onto a line.
function sameScale(couples: readonly (readonly [LayerVec, LayerVec])[]) {
  const map = affine(couples);
  if (!map) return false;
  const [x, y] = map([0, 0]);
  const [s, t] = map([1, 0]);
  const [u, v] = map([0, 1]);
  const a = s - x,
    b = u - x,
    c = t - y,
    d = v - y;
  const sum = Math.hypot(a + d, b - c);
  const difference = Math.hypot(a - d, b + c);
  const longest = (sum + difference) / 2;
  const shortest = Math.abs(sum - difference) / 2;
  const stretchLimit = 1.02;
  return longest <= stretchLimit && shortest * stretchLimit >= 1;
}

export function layerOrder(
  input: LayerInput,
  set: ReadonlyMap<string, number> = new Map(),
  purpose: 'outline' | 'simulation' = 'outline',
): LayerOrder {
  const pieces = new Map(input.pieces.map((piece) => [piece.id, piece]));
  const partners = new Map<string, Set<string>>();
  const couples = new Map<string, [LayerVec, LayerVec][]>();
  const lines = new Map<string, [LayerVec[], LayerVec[]][]>();
  const key = (a: string, b: string) => JSON.stringify([a, b].sort());
  for (const { a, b, couples: points } of input.joins) {
    if (a === b || !pieces.has(a) || !pieces.has(b)) continue;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!partners.has(x)) partners.set(x, new Set());
      partners.get(x)!.add(y);
    }
    const [first] = [a, b].sort();
    const list = couples.get(key(a, b)) ?? [];
    const oriented = points.map(([p, q]): [LayerVec, LayerVec] => (first === a ? [p, q] : [q, p]));
    list.push(...oriented);
    couples.set(key(a, b), list);
    lines.set(key(a, b), [
      ...(lines.get(key(a, b)) ?? []),
      [oriented.map(([p]) => p), oriented.map(([, q]) => q)],
    ]);
  }

  type Found = {
    pieces: [string, string];
    by: LayerRelation['by'];
    over?: string;
    facing?: string;
    why?: string;
    share?: number;
  };
  const found: Found[] = [];
  const doubtful: LayerDoubt[] = [];
  for (const [k, list] of couples) {
    const [a, b] = JSON.parse(k) as [string, string];
    const [A, B] = [pieces.get(a)!, pieces.get(b)!];
    if (purpose === 'simulation') {
      // Only pair sheets the operator has put in order or selected
      // together in one operation. An ordinary adjoining seam neither
      // orders two pieces nor turns them into a stacked contact.
      const turn = input.folds?.find(
        (f) => f.angle !== 0 && f.pieces.includes(a) && f.pieces.includes(b),
      );
      if (!turn && (!sameScale(list) || !stacked(A, B, list))) continue;
      found.push({
        pieces: [a, b],
        ...(turn ? { over: turn.pieces[0] } : { why: 'set the order of the two layers' }),
        by: 'sewn-layers',
      });
      continue;
    }
    const seams = lines.get(k)!;
    // both pieces must be sewn around: the smaller share decides
    const share = Math.min(
      ...[A, B].map((piece, side) =>
        sewnShare(
          piece,
          seams.map((line) => line[side]!),
        ),
      ),
    );
    if (share < AROUND - NEAR_AROUND || !sewnEdgeToEdge(A, B, list) || !stacked(A, B, list))
      continue;
    if (share < AROUND) {
      doubtful.push({ pieces: [a, b], by: 'sewn-layers', share });
      continue;
    }
    const near = share < AROUND + NEAR_AROUND ? { share } : {};
    const alone = [a, b].filter((id) => partners.get(id)!.size === 1);
    if (alone.length === 1) {
      const facing = alone[0]!;
      found.push({
        pieces: [a, b],
        by: 'sewn-layers',
        over: facing === a ? b : a,
        facing,
        ...near,
      });
    } else
      found.push({
        pieces: [a, b],
        by: 'sewn-layers',
        why: alone.length
          ? 'the two layers are sewn to each other alone'
          : 'both layers are sewn into the garment',
        ...near,
      });
  }

  const closures = new Map<string, { holes: Set<string>; pieces: [string, string] }>();
  for (const { button, hole } of input.closures ?? []) {
    if (button === hole || !pieces.has(button) || !pieces.has(hole)) continue;
    const k = key(button, hole);
    const entry = closures.get(k) ?? {
      holes: new Set(),
      pieces: JSON.parse(k) as [string, string],
    };
    entry.holes.add(hole);
    closures.set(k, entry);
  }
  for (const { holes, pieces: pair } of closures.values())
    found.push(
      holes.size === 1
        ? { pieces: pair, by: 'closure', over: [...holes][0] }
        : { pieces: pair, by: 'closure', why: 'both pieces carry buttonholes' },
    );

  // derived layers: each piece one over the highest piece it lies on
  const derived = new Map(input.pieces.map(({ id }) => [id, 0]));
  const edges = found.flatMap(({ pieces: [a, b], over }) =>
    over ? [[over, over === a ? b : a] as const] : [],
  );
  const cyclic = new Set<string>();
  for (let round = 0; round <= input.pieces.length; round++) {
    let changed = false;
    for (const [over, under] of edges)
      if (derived.get(over)! <= derived.get(under)!) {
        derived.set(over, derived.get(under)! + 1);
        changed = true;
        if (round === input.pieces.length) cyclic.add(JSON.stringify([over, under]));
      }
    if (!changed) break;
  }

  const layers = new Map<string, LayerValue>(
    input.pieces.map(({ id }) =>
      set.has(id)
        ? [id, { value: set.get(id)!, source: 'set' }]
        : [id, { value: purpose === 'simulation' ? 0 : derived.get(id)!, source: 'derived' }],
    ),
  );
  const relations: LayerRelation[] = [];
  const refusals: LayerRefusal[] = [];
  for (const { pieces: pair, by, over: derivedOver, facing, why, share } of found) {
    // a layer set on either piece decides the pair: nothing derived is left to doubt
    const uncertain =
      share === undefined || set.has(pair[0]) || set.has(pair[1]) ? {} : { uncertain: { share } };
    const [a, b] = pair;
    let over = derivedOver,
      source: LayerSource = 'derived',
      reason = why;
    if (set.has(a) || set.has(b)) {
      const [la, lb] = [layers.get(a)!.value, layers.get(b)!.value];
      if (la !== lb) {
        over = la > lb ? a : b;
        source = 'set';
        reason = undefined;
      } else {
        over = undefined;
        reason = 'the same layer is set on both';
      }
    } else if (over && cyclic.has(JSON.stringify([over, over === a ? b : a]))) {
      over = undefined;
      reason = 'the derived order runs in a circle';
    }
    if (!over) {
      refusals.push({ pieces: pair, by, missing: 'layer', why: reason ?? '', ...uncertain });
      continue;
    }
    const under = over === a ? b : a;
    const fold =
      by === 'sewn-layers'
        ? (input.folds ?? []).find(
            ({ pieces: folding, angle }) =>
              Math.abs(angle) >= TURNS_OVER && pair.some((id) => folding.includes(id)),
          )
        : undefined;
    relations.push({
      over,
      under,
      by,
      source,
      ...(facing ? { facing } : {}),
      ...(fold ? { turned: { over: under, under: over, fold: fold.id } } : {}),
      ...uncertain,
    });
  }
  return { relations, layers, refusals, doubtful };
}

function size(piece: LayerPiece) {
  const points = piece.outline.flat();
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function distanceToSegment([px, py]: LayerVec, [ax, ay]: LayerVec, [bx, by]: LayerVec) {
  const dx = bx - ax,
    dy = by - ay,
    length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function distanceToOutline(piece: LayerPiece, point: LayerVec) {
  return Math.min(...piece.outline.map(([a, b]) => distanceToSegment(point, a, b)));
}

/** The share of the outline's length that runs along the seams' lines on this piece. */
function sewnShare(piece: LayerPiece, seams: readonly (readonly LayerVec[])[]) {
  const reach = (ON_OUTLINE * size(piece)) / 4;
  let sewn = 0,
    total = 0;
  for (const [a, b] of piece.outline) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const middle: LayerVec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    total += length;
    if (
      seams.some((line) =>
        line.slice(1).some((q, i) => distanceToSegment(middle, line[i]!, q) <= reach),
      )
    )
      sewn += length;
  }
  return total > 0 ? sewn / total : 0;
}

/** Most sewn points lie on both outlines (a patch pocket's lie inside the piece under it). */
function sewnEdgeToEdge(
  a: LayerPiece,
  b: LayerPiece,
  list: readonly (readonly [LayerVec, LayerVec])[],
) {
  const [ta, tb] = [ON_OUTLINE * size(a), ON_OUTLINE * size(b)];
  const on = list.filter(
    ([p, q]) => distanceToOutline(a, p) <= ta && distanceToOutline(b, q) <= tb,
  ).length;
  return list.length >= 3 && on >= EDGE_TO_EDGE * list.length;
}

/** The seams carry the smaller piece onto the other, and it lands inside it (a ruffle or an extension sewn
 * along one edge lands outside; points along one straight line carry nothing). */
function stacked(a: LayerPiece, b: LayerPiece, list: readonly (readonly [LayerVec, LayerVec])[]) {
  const [from, onto, couples] =
    size(a) <= size(b) ? [a, b, list] : [b, a, list.map(([p, q]) => [q, p] as const)];
  const map = affine(couples);
  if (!map) return false;
  let weight = 0,
    cx = 0,
    cy = 0;
  for (const [[ax, ay], [bx, by]] of from.outline) {
    const length = Math.hypot(bx - ax, by - ay);
    weight += length;
    cx += (length * (ax + bx)) / 2;
    cy += (length * (ay + by)) / 2;
  }
  return weight > 0 && inside(onto, map([cx / weight, cy / weight]));
}

function inside(piece: LayerPiece, [px, py]: LayerVec) {
  let crossings = 0;
  for (const [[ax, ay], [bx, by]] of piece.outline)
    if (ay > py !== by > py && px < ax + ((py - ay) * (bx - ax)) / (by - ay)) crossings++;
  return crossings % 2 === 1;
}

/** Least-squares affine map of 2D points from [from, to] couples; undefined when they lie on one line. */
function affine(couples: readonly (readonly [LayerVec, LayerVec])[]) {
  if (couples.length < 3) return undefined;
  const n = couples.length;
  const mean = couples.reduce(
    (m, [[x, y], [u, v]]) => [m[0]! + x / n, m[1]! + y / n, m[2]! + u / n, m[3]! + v / n],
    [0, 0, 0, 0],
  );
  let sxx = 0,
    sxy = 0,
    syy = 0,
    sxu = 0,
    syu = 0,
    sxv = 0,
    syv = 0;
  for (const [[x0, y0], [u0, v0]] of couples) {
    const [x, y, u, v] = [x0 - mean[0]!, y0 - mean[1]!, u0 - mean[2]!, v0 - mean[3]!];
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
    sxu += x * u;
    syu += y * u;
    sxv += x * v;
    syv += y * v;
  }
  const det = sxx * syy - sxy * sxy;
  if (det <= 1e-9 * (sxx + syy) ** 2) return undefined;
  const [a, b] = [(sxu * syy - syu * sxy) / det, (syu * sxx - sxu * sxy) / det];
  const [c, d] = [(sxv * syy - syv * sxy) / det, (syv * sxx - sxv * sxy) / det];
  return ([x, y]: LayerVec): LayerVec => [
    mean[2]! + a * (x - mean[0]!) + b * (y - mean[1]!),
    mean[3]! + c * (x - mean[0]!) + d * (y - mean[1]!),
  ];
}

/** The fit's scene: panels with their vertex runs on the flat chart, seams as vertex pairs, closures whose
 * end `a` is the button and `b` the buttonhole (fasteners.ts), fold lines set before sewing. */
export type LayerScene = Readonly<{
  vertices: readonly Readonly<{ flat: readonly number[] }>[];
  triangles: readonly (readonly number[])[];
  panels: readonly Readonly<{ id: string; vertexStart: number; vertexCount: number }>[];
  seams: readonly Readonly<{ pairs: readonly (readonly number[])[] }>[];
  closures?: readonly Readonly<{
    a: { vertices: readonly number[] };
    b: { vertices: readonly number[] };
  }>[];
  foldLines?: readonly Readonly<{ id: string; panels: readonly string[]; angle: number }>[];
}>;

export function layerInputFromScene(scene: LayerScene): LayerInput {
  const panelOf = (v: number) =>
    scene.panels.find(
      ({ vertexStart, vertexCount }) => v >= vertexStart && v < vertexStart + vertexCount,
    )?.id;
  const flat = (v: number): LayerVec => [scene.vertices[v]!.flat[0]!, scene.vertices[v]!.flat[1]!];
  const uses = new Map<string, number>();
  for (const triangle of scene.triangles)
    for (let i = 0; i < 3; i++) {
      const [a, b] = [triangle[i]!, triangle[(i + 1) % 3]!];
      const k = a < b ? `${a} ${b}` : `${b} ${a}`;
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  const outlines = new Map<string, [LayerVec, LayerVec][]>(scene.panels.map(({ id }) => [id, []]));
  for (const [k, count] of uses) {
    if (count !== 1) continue;
    const [a, b] = k.split(' ').map(Number) as [number, number];
    outlines.get(panelOf(a)!)?.push([flat(a), flat(b)]);
  }
  const joins: { a: string; b: string; couples: [LayerVec, LayerVec][] }[] = [];
  for (const { pairs } of scene.seams) {
    const own = new Map<string, { a: string; b: string; couples: [LayerVec, LayerVec][] }>();
    for (const [p, q] of pairs) {
      const [a, b] = [panelOf(p!), panelOf(q!)];
      if (!a || !b) continue;
      const k = `${a}\n${b}`;
      if (!own.has(k)) own.set(k, { a, b, couples: [] });
      own.get(k)!.couples.push([flat(p!), flat(q!)]);
    }
    joins.push(...own.values());
  }
  return {
    pieces: scene.panels.map(({ id }) => ({ id, outline: outlines.get(id)! })),
    joins,
    closures: (scene.closures ?? []).flatMap(({ a, b }) => {
      const [button, hole] = [panelOf(a.vertices[0]!), panelOf(b.vertices[0]!)];
      return button && hole ? [{ button, hole }] : [];
    }),
    folds: (scene.foldLines ?? []).map(({ id, panels, angle }) => ({ id, pieces: panels, angle })),
  };
}
