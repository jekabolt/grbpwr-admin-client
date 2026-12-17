/**
 * A fold line set before sewing (collar fall line): the cloth's bend terms in a band along the line
 * get a rest angle, as a collar is pressed before it is sewn. Probe: wt/cloth-gpu 8aa4dacc4
 * (tools/cloth-gpu/test/collar-fold), report gpu-step.md, «Отлёт воротника».
 *
 * Each hinge (bend term, kind 1: edge 0-1, wings 2 and 3) takes the share of the angle its two wings
 * straddle across the band, so the whole band turns by `angle`; the side is read from the flat
 * pattern, not from the pose. The line's strength multiplies its hinges' bend weight (1 = the fabric's own);
 * a pressed or stronger line lifts the bend weight cap;
 * `taper` lets the angle die out toward the ends of the line.
 */

import { foldProfile, turnPoint } from './pre-fold-start';
import { panelBands, type Band } from './stack-bands';
export { foldProfile };

export type FoldVec2 = readonly [number, number];

/** A fold line as the fit body carries it (`foldLines`), in metres of the panels' flat chart. */
export type SceneFoldLine = Readonly<{
  id: string;
  /** The panel the line is drawn on, then the same-shape plies that fold with it (upper + under collar). */
  panels: readonly string[];
  /** The line in the flat chart of `panels[0]`, metres. */
  path: readonly FoldVec2[];
  /** The side of the path that turns: +1 left of its direction, -1 right. */
  side: 1 | -1;
  toward: 'inside' | 'outside';
  /** The turn out of the flat pattern, degrees: 0 flat, 180 folded right over (see FOLD_TURN_LIMIT_DEG). */
  angle: number;
  pressed: boolean;
  /** The angle dies out toward the path's ends as 1 - u^taper (u = 0 mid-path, 1 at the ends). */
  taper?: number;
  /** What the taper leaves at the ends, 0..1 (absent: 0, the angle dies out). */
  taperFloor?: number;
  /** The angle is whole at the path's start and dies out toward its end only (u = 0 start, 1 end):
   * a pleat folded right over at its seam and opening out below. */
  taperFromStart?: boolean;
  /** One of a pleat's creases (laid into a seam), not a collar's fall line. */
  /** With `taperFromStart`: the fraction of the path the angle dies out over (default the whole). */
  taperSpan?: number;
  /** A pleat's: the fraction of the path it is laid folded over at the start (default `taperSpan`). */
  laidSpan?: number;
  pleat?: boolean;
  preFold?: boolean;
  /** Translation from the selected first guide to the second, metres. */
  innerOffset?: FoldVec2;
  /** Strength: the band's bend weight as a multiple of the fabric's own (absent: 1). */
  pressWeight?: number;
}>;

type Pack = {
  n: number;
  terms: ArrayBuffer;
  termCount: number;
  uv: Float32Array;
};
type Panel = Readonly<{ id: string; vertexStart: number; vertexCount: number }>;

/** The most a fold line turns its band, degrees. A numerical bound, not a property of the garment: at a full
 * 180° the two plies of the band would lie in one plane and the hinge angle flips sign. The data may say 180
 * (the owner's «folded right over»); the solver stops here. It is the bound the fold data had before. */
export const FOLD_TURN_LIMIT_DEG = 175;
/** A fold line's turn as the solver applies it, from its data (0 flat .. 180 folded). */
export const foldTurnDegrees = (angle: number) => Math.min(FOLD_TURN_LIMIT_DEG, Math.max(0, angle));
const TERM = 20;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Dihedral angle of a hinge (edge x0-x1, wings x2, x3), as the probe measures it. */
export function hingeAngle(x: readonly [V3, V3, V3, V3]) {
  const e = sub(x[1], x[0]);
  const a = unit(cross(e, sub(x[2], x[0])));
  const b = unit(cross(sub(x[3], x[0]), e));
  return Math.atan2(dot(cross(a, b), unit(e)), dot(a, b));
}

/** Signed distance (m) to a polyline: positive on its `side`. */
export function sideDistance(p: FoldVec2, path: readonly FoldVec2[], side: 1 | -1) {
  let best = Infinity,
    sign = 1;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = path[i]!,
      [bx, by] = path[i + 1]!;
    const dx = bx - ax,
      dy = by - ay;
    const t = Math.max(
      0,
      Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)),
    );
    const d = Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy);
    if (d < best) {
      best = d;
      sign = dx * (p[1] - ay) - dy * (p[0] - ax) >= 0 ? 1 : -1;
    }
  }
  return best * sign * side;
}

/** Where along a polyline (0..1 of its length) a point projects. */
export function pathFraction(p: FoldVec2, path: readonly FoldVec2[]) {
  let best = Infinity,
    at = 0,
    run = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = path[i]!,
      [bx, by] = path[i + 1]!;
    const dx = bx - ax,
      dy = by - ay,
      length = Math.hypot(dx, dy);
    const t = Math.max(
      0,
      Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)),
    );
    const d = Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy);
    if (d < best) {
      best = d;
      at = run + t * length;
    }
    run += length;
  }
  return run > 0 ? at / run : 0;
}

/** Unit normal (2D) of a polyline at its point nearest `p`, toward its `side`. */
function pathNormal(p: FoldVec2, path: readonly FoldVec2[], side: 1 | -1): FoldVec2 {
  let best = Infinity,
    n: FoldVec2 = [0, side];
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = path[i]!,
      [bx, by] = path[i + 1]!;
    const dx = bx - ax,
      dy = by - ay,
      l = Math.hypot(dx, dy) || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (l * l)));
    const d = Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy);
    if (d < best) {
      best = d;
      n = [(-dy / l) * side, (dx / l) * side];
    }
  }
  return n;
}

/** The neutral surfaces follow concentric arcs. A negative offset is the
 * outer face, farther from the axis. Use the same profile at setup and at rest. */
export function plyProfile(
  d: number,
  width: number,
  angle: number,
  offset: number,
): [number, number] {
  const [across, lift] = foldProfile(d, width, angle);
  if (!offset) return [across, lift];
  const phi = angle * Math.max(0, Math.min(1, d / width + 0.5));
  return [across - offset * Math.sin(phi), lift + offset * Math.cos(phi)];
}

function bboxMin(uv: Float32Array, panel: Panel) {
  let x = Infinity,
    y = Infinity,
    X = -Infinity,
    Y = -Infinity;
  for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) {
    x = Math.min(x, uv[2 * v]!);
    y = Math.min(y, uv[2 * v + 1]!);
    X = Math.max(X, uv[2 * v]!);
    Y = Math.max(Y, uv[2 * v + 1]!);
  }
  return { x, y, w: X - x, h: Y - y };
}

export function foldPathForPanel(
  line: SceneFoldLine,
  panel: Panel,
  panels: readonly Panel[],
  uv: Float32Array,
) {
  if (panel.id === line.panels[0]) return line.path;
  const ref = panels.find((p) => p.id === line.panels[0]);
  if (!ref) throw Error('missing fold layer');
  const home = bboxMin(uv, ref),
    box = bboxMin(uv, panel);
  const delta = guideOffset(line, [box.x - home.x, box.y - home.y]);
  return delta
    ? line.path.map(([x, y]): FoldVec2 => [x + delta[0], y + delta[1]])
    : line.path.map(([x, y]): FoldVec2 => [x - home.x + box.x, y - home.y + box.y]);
}

// Snap only within the guide matching precision of 0.1 mm.
export function guideOffset(line: SceneFoldLine, contourDelta: FoldVec2) {
  const d = line.innerOffset;
  if (d && Math.hypot(d[0] - contourDelta[0], d[1] - contourDelta[1]) >= 0.0001) return d;
}

export type FoldTermsResult = Readonly<{
  /** Term indices of the hinges that got a share of the angle. */
  hinges: readonly number[];
  /** Hinges whose weight cap is lifted once the solver has set it (`uncapFoldHinges`). */
  uncap: readonly number[];
  /** Per line: panels it folds and hinges set; a ply of another shape is skipped. */
  lines: readonly Readonly<{
    id: string;
    panels: readonly string[];
    hinges: number;
    /** Vertices of the folding plies within 10 mm of the outer edge, and within 2 mm of the neck side
     * (the probe's measure, gpu-step.md «Отлёт воротника»). */
    edge: readonly number[];
    neck: readonly number[];
    /** Where along the line each edge / neck vertex sits: 0 mid-line, 1 at the ends. */
    edgeU: readonly number[];
    neckU: readonly number[];
    /** Width of the band the turn is spread over (`foldBandWidth`), mm. */
    widthMm: number;
  }>[];
}>;

/** The fabric a fold bends: its thickness and the gap kept between two layers of it, metres. */
export type FoldFabric = Readonly<{ thicknessM: number; gapM: number }>;

/**
 * Width of the band a fold's turn is spread over: the arc the fold's plies take bent onto themselves (each ply
 * one thickness plus the layer gap thick, the middle of the stack on a radius of half of that), but not narrower
 * than the mesh across the line, or the hinges would have no room to turn.
 */
export function foldBandWidth(fabric: FoldFabric, plies: number, turn: number, meshAcross: number) {
  const radius = (plies * (fabric.thicknessM + fabric.gapM)) / 2;
  return Math.max(radius * turn, meshAcross);
}

/**
 * Sets the rest angle (and, when pressed, a heavier weight) of the bend terms in each line's band. Call before
 * the solver is created; then `uncapFoldHinges` after it (the solver sets the cap when it starts).
 */
export function applyFoldLines(
  pack: Pack,
  panels: readonly Panel[],
  lines: readonly SceneFoldLine[],
  fabric: FoldFabric,
): FoldTermsResult {
  const words = new Uint32Array(pack.terms),
    reals = new Float32Array(pack.terms),
    uv = pack.uv;
  const byId = new Map(panels.map((panel) => [panel.id, panel]));
  // A return is one continuous surface. A hinge that spans both
  // creases must see that surface once, especially at a shared tip.
  const returns = new Map<number, V3>();
  const applied = new Set<number>();
  const stacked = new Map<SceneFoldLine, Band>();
  for (const panel of panels) {
    const bends = lines.filter(
      (l) =>
        l.preFold &&
        l.panels.length === 1 &&
        l.panels[0] === panel.id &&
        l.angle > 0 &&
        !l.taper &&
        l.pressWeight !== 0,
    );
    const pair =
      bends.length === 2 &&
      bends[0]!.toward !== bends[1]!.toward &&
      bends[0]!.angle === bends[1]!.angle;
    if (!pair && bends.length < 3) continue;
    const profile = bends.map((l) => ({
      ...l,
      widthM: foldBandWidth(fabric, 1, (l.angle * Math.PI) / 180, 0),
    }));
    const bands = panelBands(profile, uv, panel);
    if (!pair && !bands) continue;
    bands?.forEach((band, i) => stacked.set(bends[i]!, band));
    for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) {
      const q = turnPoint([uv[2 * v]!, uv[2 * v + 1]!], profile, 0, undefined, bands ?? []);
      returns.set(v, [q.x, q.y, q.z]);
    }
  }
  const owner = new Int32Array(pack.n).fill(-1);
  const plyPath: (readonly FoldVec2[] | undefined)[] = [];
  const pathUv = (v: number, k: 0 | 1) => uv[2 * v + k]!;
  const hinges = new Set<number>(),
    uncap = new Set<number>();
  const report: {
    id: string;
    panels: string[];
    hinges: number;
    edge: number[];
    neck: number[];
    edgeU: number[];
    neckU: number[];
    widthMm: number;
  }[] = [];
  lines.forEach((line, li) => {
    const first = byId.get(line.panels[0] ?? '');
    const done = {
      id: line.id,
      panels: [] as string[],
      hinges: 0,
      edge: [] as number[],
      neck: [] as number[],
      edgeU: [] as number[],
      neckU: [] as number[],
      widthMm: 0,
    };
    report.push(done);
    if (!first || line.path.length < 2) return;
    const home = bboxMin(uv, first);
    // distance (m, + on the turning side) of each vertex of the folding plies
    const dist = new Float64Array(pack.n).fill(NaN);
    for (const id of line.panels) {
      const panel = byId.get(id);
      if (!panel) continue;
      const box = bboxMin(uv, panel);
      if (!line.innerOffset && (Math.abs(box.w - home.w) > 1e-3 || Math.abs(box.h - home.h) > 1e-3))
        continue;
      const path = foldPathForPanel(line, panel, panels, uv);
      for (let v = panel.vertexStart; v < panel.vertexStart + panel.vertexCount; v++) {
        owner[v] = li;
        plyPath[v] = path;
        dist[v] = sideDistance([uv[2 * v]!, uv[2 * v + 1]!], path, line.side);
      }
      done.panels.push(id);
    }
    const mine = [...dist.keys()].filter((v) => !Number.isNaN(dist[v]!));
    const far = Math.max(...mine.map((v) => dist[v]!)),
      near = Math.min(...mine.map((v) => dist[v]!));
    done.edge = mine.filter((v) => dist[v]! >= far - 0.01);
    done.neck = mine.filter((v) => dist[v]! <= near + 0.002);
    const along = (v: number) =>
      Math.abs(2 * pathFraction([uv[2 * v]!, uv[2 * v + 1]!], plyPath[v]!) - 1);
    done.edgeU = done.edge.map(along);
    done.neckU = done.neck.map(along);
    const angle = ((line.preFold ? line.angle : foldTurnDegrees(line.angle)) * Math.PI) / 180;
    // the mesh across the line: the widest reach across it of a bend edge that the line cuts
    let meshAcross = 0;
    for (let t = 0; t < pack.termCount; t++) {
      const o = TERM * t;
      if (words[o + 4] !== 1) continue;
      const a = words[o]!,
        b = words[o + 1]!;
      if (a >= pack.n || b >= pack.n || owner[a] !== li || owner[b] !== li) continue;
      const da = dist[a]!,
        db = dist[b]!;
      if (Number.isNaN(da) || Number.isNaN(db) || Math.min(da, db) > 0 || Math.max(da, db) < 0)
        continue;
      // past a line's end (one that stops inside the piece) the sign flips with no line there
      const along = pathFraction(
        [(uv[2 * a]! + uv[2 * b]!) / 2, (uv[2 * a + 1]! + uv[2 * b + 1]!) / 2],
        plyPath[a]!,
      );
      if (along <= 1e-3 || along >= 1 - 1e-3) continue;
      meshAcross = Math.max(meshAcross, Math.abs(da - db));
    }
    // An isolated coarse seam edge must not widen an entire crease. The authored line
    // uses the physical radius, and the hinge profile samples it at actual mesh points.
    const width = foldBandWidth(fabric, done.panels.length, angle, line.preFold ? 0 : meshAcross);
    done.widthMm = 1000 * width;
    const strength = line.pressWeight ?? 1;
    if (strength === 0) return;
    const toward = line.toward === 'outside' ? -1 : 1;
    for (let t = 0; t < pack.termCount; t++) {
      const o = TERM * t;
      if (words[o + 4] !== 1) continue;
      const ids = [0, 1, 2, 3].map((k) => words[o + k]!);
      if (!ids.every((v) => v < pack.n && owner[v] === li && !Number.isNaN(dist[v]!))) continue;
      // The rest angle is the hinge's own dihedral with the band laid onto the fold's profile: flat up to the band,
      // an arc of the line's turn across it, flat again past it (at the line's normal here). On a mesh with diagonals
      // an exact fold leaves each cell's two triangles in one plane, so the hinges along the line carry the turn and
      // the diagonals none; a share by the triangles' centres gave the diagonals a third, a shape no mesh can take.
      const mid: FoldVec2 = [
        (pathUv(ids[0]!, 0) + pathUv(ids[1]!, 0)) / 2,
        (pathUv(ids[0]!, 1) + pathUv(ids[1]!, 1)) / 2,
      ];
      let turn = angle;
      if (line.taper) {
        const along = pathFraction(mid, plyPath[ids[0]!]!);
        const u = line.taperFromStart
          ? Math.min(1, along / (line.taperSpan ?? 1))
          : Math.abs(2 * along - 1);
        const floor = line.taperFloor ?? 0;
        turn *= floor + (1 - floor) * (1 - u ** line.taper);
      }
      const ds = ids.map((v) => dist[v]!);
      const stack = stacked.get(line);
      const half = (stack?.widthM ?? width) / 2;
      const center = stack?.shiftM ?? 0;
      if (turn < 1e-6 || Math.max(...ds) < center - half || Math.min(...ds) > center + half)
        continue;
      const normal = pathNormal(mid, plyPath[ids[0]!]!, line.side);
      const flat = ids.map((v): V3 => [uv[2 * v]!, uv[2 * v + 1]!, 0]) as [V3, V3, V3, V3];
      const offset =
        line.preFold && line.panels.length === 2
          ? (fabric.thicknessM + fabric.gapM) *
            (ids[0]! >= first.vertexStart && ids[0]! < first.vertexStart + first.vertexCount
              ? -0.5
              : 0.5)
          : 0;
      const shared = line.preFold && line.panels.length === 1 && returns.has(ids[0]!);
      if (shared && applied.has(t)) {
        done.hinges++;
        continue;
      }
      if (shared) applied.add(t);
      const laid = flat.map((p, k) => {
        if (shared) return returns.get(ids[k]!)!;
        const [across, lift] = plyProfile(ds[k]!, width, turn, offset);
        return [
          p[0] + normal[0] * (across - ds[k]!),
          p[1] + normal[1] * (across - ds[k]!),
          lift,
        ] as V3;
      }) as [V3, V3, V3, V3];
      const rest = hingeAngle(laid) - hingeAngle(flat);
      reals[o + 9] = reals[o + 9]! + (shared ? rest : toward * rest);
      // the band's bend weight is the fabric's own times the line's strength; a pressed band or a stronger
      // one goes without the solver's weight cap, which would clip it back
      reals[o + 8] = reals[o + 8]! * strength;
      if (line.pressed || strength > 1) uncap.add(t);
      hinges.add(t);
      done.hinges++;
    }
  });
  return { hinges: [...hinges], uncap: [...uncap], lines: report };
}

/** Lifts the weight cap of pressed fold hinges (the solver computed it when it started). */
export function uncapFoldHinges(terms: ArrayBuffer, uncap: readonly number[]) {
  const reals = new Float32Array(terms);
  for (const t of uncap) reals[TERM * t + 10] = 0;
}

/** How far (m) the outer edge sits above the neck side, per line: + stands, - lies down; overall,
 * at the back (the middle third of the line) and at the ends (its outer sixths). */
export function foldRise(world: Float64Array, result: FoldTermsResult, up = 1) {
  const mean = (ids: readonly number[], us: readonly number[], keep: (u: number) => boolean) => {
    const picked = ids.filter((_, i) => keep(us[i]!));
    return picked.reduce((sum, v) => sum + world[3 * v + up]!, 0) / Math.max(1, picked.length);
  };
  const rise = (line: FoldTermsResult['lines'][number], keep: (u: number) => boolean) =>
    mean(line.edge, line.edgeU, keep) - mean(line.neck, line.neckU, keep);
  return result.lines.map((line) => ({
    id: line.id,
    rise: rise(line, () => true),
    back: rise(line, (u) => u < 1 / 3),
    ends: rise(line, (u) => u > 2 / 3),
  }));
}
