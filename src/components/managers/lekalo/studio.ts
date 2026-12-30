import { solveTargets } from './studio-solve';
import { v4 as uuid } from 'uuid';
import { dist, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import { material, trial } from './desk-fit';
import { stageDesk, type DeskState, type FitStep } from './contour-session';
import { contourMove, type Station } from './contour-geometry';
import { openSlashes, type Slash } from './fullness';
import { minus, plus, scale, dot, direction } from './hand-geometry';
import { shirtConstructionFeatures } from './sewing';

export const operations = {
  spread: 'Slash & spread',
  insert: 'Parallel spread',
  pivot: 'Pivot',
  length: 'Lengthen / shorten',
  parallel: 'Parallel offset',
  taper: 'Expand / taper',
  mirror: 'Mirror section',
  dart: 'Transfer dart',
};
export type Operation = keyof typeof operations;
const perp = (p: Point) => ({ x: -p.y, y: p.x });
export function section(ring: readonly Station[], keys: string[], reverse: boolean) {
  const at = keys.map((key) => ring.findIndex((v) => v.vertexId === key));
  if (at.length !== 2 || at.includes(-1) || at[0] === at[1])
    throw Error('Choose two different contour points.');
  const [i, j] = at as [number, number],
    n = ring.length;
  let forward = 0,
    total = 0;
  for (let k = 0; k < n; k++) {
    const len = dist(ring[(i + k) % n]!.pointMm, ring[(i + k + 1) % n]!.pointMm);
    total += len;
    if (k < (j - i + n) % n) forward += len;
  }
  const step = reverse !== forward > total / 2 + 1e-6 ? -1 : 1;
  return Array.from(
    { length: 1 + (((j - i) * step + n) % n) },
    (_, k) => ring[(i + step * k + n) % n]!,
  );
}
export function shapeOffsets(
  ring: readonly Station[],
  keys: string[],
  mode: Exclude<Operation, 'spread' | 'insert' | 'dart'>,
  amount: number,
  reverse: boolean,
) {
  const run = section(ring, keys, reverse);
  const a = run[0]!.pointMm,
    b = run.at(-1)!.pointMm;
  const axis = direction(minus(b, a)),
    normal = perp(axis);
  const n = ring.length;
  const radial = (amount * Math.PI) / 180;
  const winding =
    Math.sign(signedArea(ring.map((v) => v.pointMm))) *
    (ring[(ring.indexOf(run[0]!) + 1) % n] === run[1] ? 1 : -1);
  const targets = new Map<string, Point>();
  const push = (v: Station, p: Point) => {
    if (dist(v.pointMm, p) > 1e-6) targets.set(v.vertexId, p);
  };
  if (mode === 'length') {
    const side = reverse ? -1 : 1;
    const distances = ring.map((v) => side * dot(minus(v.pointMm, a), normal));
    if (Math.min(...distances) > -0.001 || Math.max(...distances) < 0.001)
      throw Error('Choose opposite edges across the panel.');
    const signs = distances.filter((d) => Math.abs(d) > 0.001);
    if (signs.filter((d, i) => d * signs[(i + 1) % signs.length]! < 0).length !== 2)
      throw Error('Cut across one part of the panel at a time.');
    ring.forEach((v, i) => {
      if (distances[i]! > 0.001) push(v, plus(v.pointMm, scale(normal, side * amount)));
    });
  } else {
    const arc = [0];
    for (let i = 1; i < run.length; i++)
      arc.push(arc[i - 1]! + dist(run[i - 1]!.pointMm, run[i]!.pointMm));
    if (mode === 'mirror' && run.length < 3)
      throw Error('Pick an arc with at least one middle point.');
    run.forEach((v, i) => {
      const p = v.pointMm;
      if (mode === 'pivot') {
        const t = minus(p, a);
        push(v, plus(a, plus(scale(t, Math.cos(radial)), scale(perp(t), Math.sin(radial)))));
      } else if (mode === 'mirror') push(v, plus(p, scale(normal, -2 * dot(minus(p, a), normal))));
      else {
        const prev = run[i - 1]?.pointMm,
          next = run[i + 1]?.pointMm;
        const u = direction(prev ? minus(p, prev) : minus(next!, p)),
          w = direction(next ? minus(next, p) : u);
        const cosine = 1 + dot(u, w);
        if (cosine < 0.125) throw Error('Sharp corner. Choose a shorter section.');
        const d = amount * (mode === 'parallel' ? 1 : arc[i]! / arc.at(-1)!);
        push(v, plus(p, scale(perp(plus(u, w)), (-winding * d) / cosine)));
      }
    });
  }
  if (!targets.size) throw Error('Choose a different section or change.');
  return targets;
}
function motion(id: string, ring: readonly Station[], targets: Map<string, Point>): FitStep {
  const offsets = ring.flatMap((v) => {
    const q = targets.get(v.vertexId);
    return q ? [{ vertexId: v.vertexId, dx: q.x - v.pointMm.x, dy: q.y - v.pointMm.y }] : [];
  });
  return { pieceId: id, proposal: { move: contourMove(offsets) } };
}
export function buildConstruction(
  state: DeskState,
  id: string,
  keys: string[],
  mode: Operation,
  amount: number,
  reverse: boolean,
  dart?: string,
) {
  const f = state.plan.candidate;
  const { ring, sewing } = material(f, id);
  const unit = mode === 'pivot' ? '°' : mode === 'dart' ? '%' : ' mm';
  if (
    mode !== 'mirror' &&
    (!Number.isFinite(amount) ||
      Math.abs(amount) < 0.01 ||
      Math.abs(amount) > (mode === 'pivot' ? 175 : mode === 'dart' ? 100 : 500))
  )
    throw Error('Enter a smaller nonzero change in ' + unit.trim() + '.');
  const title = operations[mode] + (mode === 'mirror' ? '' : ' ' + amount + unit);
  if (mode === 'dart') {
    const at = ring.find((v) => v.vertexId === keys[0])?.pointMm;
    if (!at || !dart || amount <= 0) throw Error('Select an edge dart, a new opening and 1–100%.');
    return stageDesk(state, [
      {
        pieceId: id,
        operation: {
          kind: 'dart',
          dartId: dart,
          at,
          seed: uuid(),
          fixed: reverse ? 'after' : 'before',
          fraction: amount / 100,
        },
      },
    ]);
  }
  if (mode !== 'spread' && mode !== 'insert') {
    const targets = solveTargets(
      ring,
      shapeOffsets(ring, keys, mode, amount, reverse),
      state.plan.rules ?? [],
      id,
      sewing,
    );
    return trial(state, [motion(id, ring, targets)], title);
  }

  const { insertions, targets } = spreadPlan(
    ring,
    keys,
    amount,
    mode === 'insert',
    reverse,
    shirtConstructionFeatures(f, id)?.fold ?? undefined,
  );
  const steps: FitStep[] = [];
  let after = state,
    updated = ring;
  const openings: { key: string; inserted: string }[] = [];
  for (const item of insertions) {
    const split: FitStep = {
      pieceId: id,
      operation: { kind: 'split', start: item.start, ratio: 0.5, sewing, seed: uuid() },
    };
    const existing = new Set(updated.map((v) => v.vertexId));
    after = trial(after, [split], title);
    updated = material(after.plan.candidate, id).ring;
    const added = updated.filter((v) => !existing.has(v.vertexId));
    if (added.length !== 1) throw Error('Choose a straight section at the opening.');
    targets.set(added[0]!.vertexId, item.target);
    openings.push({ key: item.key, inserted: added[0]!.vertexId });
    steps.push(split);
  }
  const move = motion(id, updated, targets);
  const next = trial(
    state,
    [...steps, move],
    title + (keys.length > 2 ? ' × ' + keys.length / 2 : ''),
  );
  const result = material(next.plan.candidate, id).ring;
  for (const { key, inserted } of openings) {
    const first = result.find((v) => v.vertexId === key),
      last = result.find((v) => v.vertexId === inserted);
    if (!first || !last || Math.abs(dist(first.pointMm, last.pointMm) - amount) > 0.03)
      throw Error('Opening was constrained. Check the pins.');
  }
  return next;
}

// A fan has one new station at the mouth, a parallel insert has two.
// Resolve which side moves in material order, even after earlier slashes
// have transformed both endpoints of a later slash.
export function spreadPlan(
  ring: readonly Station[],
  keys: string[],
  amount: number,
  parallel: boolean,
  reverse: boolean,
  fold?: { a: Point; b: Point },
) {
  if (keys.length < 2 || keys.length > 6 || keys.length % 2 || new Set(keys).size !== keys.length)
    throw Error('Pick two separate ends for each slash.');
  const paths = Array.from({ length: keys.length / 2 }, (_, i) =>
    section(ring, keys.slice(i * 2, i * 2 + 2), reverse),
  );
  const slashes: Slash[] = paths.map((path) => [path[0]!.pointMm, path.at(-1)!.pointMm]);
  const stationary = scale(plus(paths[0]![0]!.pointMm, paths[0]![1]!.pointMm), 0.5);
  const spread = openSlashes(
    ring.map((v) => v.pointMm),
    slashes,
    amount,
    parallel ? 'parallel' : 'fan',
    undefined,
    { stationary, fold: fold ? [fold.a, fold.b] : undefined },
  );
  const targets = new Map<string, Point>();
  for (const v of ring) {
    const q = spread.map(v.pointMm);
    if (dist(v.pointMm, q) > 1e-6) targets.set(v.vertexId, q);
  }
  const insertions = spread.additions.flatMap((item, i) => {
    const ends = parallel ? [0, 1] : [1];
    return ends.map((n) => {
      const v = n ? paths[i]!.at(-1)! : paths[i]![0]!;
      const at = ring.indexOf(v),
        target = n ? item.returnTo : item.returnFrom;
      const next = ring[(at + 1) % ring.length]!,
        prev = ring[(at + ring.length - 1) % ring.length]!;
      const moves = (toward: Station) =>
        dist(spread.mapBoundaryEndpoint(v.pointMm, toward.pointMm), target) < 0.001;
      const forward = moves(next);
      if (moves(prev) === forward) throw Error('Choose another slash opening.');
      return { start: forward ? v.vertexId : prev.vertexId, key: v.vertexId, target, forward };
    });
  });
  // If two moving ends share one edge, split the far end first.
  insertions.sort((a, b) => Number(a.forward) - Number(b.forward));
  return { insertions, targets, outline: spread.outline };
}
