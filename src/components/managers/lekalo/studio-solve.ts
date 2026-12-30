import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import type { Station } from './contour-geometry';
import type { Rule } from './desk-rule-schema';
import { direction, minus, plus, scale } from './hand-geometry';
import { material, balance, rankCorrections, trial, type Choice, type Trial } from './desk-fit';
import { reviewContour } from './contour-review';
import { needsLinkedFix, seamWithinTolerance, type Tolerance } from './contour-seams';
import type { DeskState, FitStep } from './contour-session';

// Only move free endpoints on the chosen material. The full assembly is
// checked again by stageDesk, including POM, path lengths and sewing ease.
export function solveTargets(
  ring: readonly Station[],
  targets: Map<string, Point>,
  rules: readonly Rule[],
  id: string,
  sewing: boolean,
) {
  const active = rules.filter((r) => r.pieceId === id);
  if (!active.length) return targets;
  const proposed = new Map(ring.map((v) => [v.vertexId, targets.get(v.vertexId) ?? v.pointMm]));
  const fixed = new Set<string>();
  for (const { spec, values } of active)
    if (spec.kind === 'point' && spec.sewing === sewing && proposed.has(spec.at)) {
      fixed.add(spec.at);
      proposed.set(spec.at, { x: values[0]!, y: values[1]! });
    }
  const get = (k: string) => {
    const p = proposed.get(k);
    if (!p) throw Error('A construction reference is missing.');
    return p;
  };
  const bearing = (a: string, b: string) => {
    const d = minus(get(b), get(a));
    return Math.atan2(d.y, d.x);
  };
  for (let pass = 0; pass < 32; pass++) {
    let worst = 0;
    function constrain(a: string, b: string, vector: Point) {
      const start = get(a),
        end = get(b),
        delta = minus(minus(end, start), vector);
      const error = Math.hypot(delta.x, delta.y);
      worst = Math.max(worst, error);
      if (error < 1e-6) return;
      if (fixed.has(a) && fixed.has(b)) throw Error('Both ends are fixed. Choose another section.');
      const share = fixed.has(a)
        ? 0
        : fixed.has(b)
          ? 1
          : targets.has(a) === targets.has(b)
            ? 0.5
            : targets.has(a)
              ? 0
              : 1;
      proposed.set(a, plus(start, scale(delta, share)));
      proposed.set(b, minus(end, scale(delta, 1 - share)));
    }
    function turn(a: string, b: string, angle: number) {
      constrain(a, b, scale({ x: Math.cos(angle), y: Math.sin(angle) }, dist(get(a), get(b))));
    }
    for (const { spec: s, values } of active) {
      if (s.kind === 'direction' && s.line.pieceId === id && s.line.sewing === sewing) {
        if (s.relative && (s.relative.pieceId !== id || s.relative.sewing !== sewing)) continue;
        turn(
          s.line.at,
          s.line.end,
          (values[0]! * Math.PI) / 180 + (s.relative ? bearing(s.relative.at, s.relative.end) : 0),
        );
      } else if (s.kind === 'length' && !s.watch.pom && s.watch.parts.length === 1) {
        const p = s.watch.parts[0]!;
        if (p.pieceId !== id || p.sewing !== sewing || p.a.from !== p.a.to || p.b.from !== p.b.to)
          continue;
        const a = p.a.from,
          b = p.b.from,
          d = minus(get(b), get(a)),
          size = values[0]!;
        if (p.mode === 'along') {
          const start = p.reverse ? b : a,
            end = p.reverse ? a : b;
          const i = ring.findIndex((v) => v.vertexId === start);
          const j = ring.findIndex((v) => v.vertexId === end);
          if (i === j || i < 0 || j < 0) throw Error('Missing edge endpoints.');
          const run = Array.from(
            { length: 1 + ((j - i + ring.length) % ring.length) },
            (_, k) => ring[(i + k) % ring.length]!.vertexId,
          );
          const deltas = run.slice(1).map((id, k) => minus(get(id), get(run[k]!)));
          const error = deltas.reduce((sum, v) => sum + Math.hypot(v.x, v.y), 0) - size;
          worst = Math.max(worst, Math.abs(error));
          if (Math.abs(error) < 1e-6) continue;
          // Project the arc-length gradient first onto unselected stations.
          // Preserve locks even when both ends are fixed on a curved edge.
          const vectors = deltas.map((v) => direction(v));
          const zero = { x: 0, y: 0 };
          const free = run.flatMap((id, k) => {
            if (fixed.has(id)) return [];
            const gradient = minus(vectors[k - 1] ?? zero, vectors[k] ?? zero);
            const norm = gradient.x ** 2 + gradient.y ** 2;
            return norm > 1e-10 ? [{ id, gradient, norm }] : [];
          });
          const neighbours = free.filter((v) => !targets.has(v.id));
          const stations = neighbours.length ? neighbours : free;
          const total = stations.reduce((sum, v) => sum + v.norm, 0);
          if (total < 1e-8) throw Error('Edge length is locked. Choose another section.');
          for (const { id, gradient } of stations)
            proposed.set(id, minus(get(id), scale(gradient, error / total)));
        }
        if (p.mode === 'distance') constrain(a, b, scale(direction(d), size));
        if (p.mode === 'horizontal') constrain(a, b, { ...d, x: (Math.sign(d.x) || 1) * size });
        if (p.mode === 'depth') constrain(a, b, { ...d, y: (Math.sign(d.y) || 1) * size });
      } else if ((s.kind === 'corner' || s.kind === 'tangent') && s.sewing === sewing) {
        const i = ring.findIndex((v) => v.vertexId === s.at);
        if (i < 0) continue;
        const left = ring[(i + ring.length - 1) % ring.length]!.vertexId,
          right = ring[(i + 1) % ring.length]!.vertexId;
        if (s.kind === 'tangent') turn(left, s.at, (values[0]! * Math.PI) / 180);
        turn(
          s.at,
          right,
          s.kind === 'corner'
            ? bearing(left, s.at) + (values[0]! * Math.PI) / 180
            : (values[1]! * Math.PI) / 180,
        );
      }
    }
    if (worst < 0.0005) break;
    if (pass === 31) throw Error('Locks conflict. Reduce the change or release one lock.');
  }
  const result = new Map<string, Point>();
  for (const v of ring) {
    const p = get(v.vertexId);
    if (!Number.isFinite(p.x + p.y))
      throw Error('Unstable construction. Check the reference points.');
    if (dist(v.pointMm, p) > 1e-6) result.set(v.vertexId, p);
  }
  if (!result.size) throw Error('The selected section is fixed.');
  return result;
}

export function cascade(
  parent: DeskState,
  preview: DeskState,
  id: string,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
  first?: string,
) {
  const seed = preview.past.at(-1);
  if (!seed || !('fitting' in seed) || preview.past.length !== parent.past.length + 1)
    throw Error('Preview one operation first.');
  // Linked adjustments must not undo the requested operation or change the
  // already displayed join. Include both sides and indirect symmetry edits.
  const primary = preview.plan.candidate.seams.find((v) => v.id === first);
  const fixed = new Set(seed.steps.map((step) => step.pieceId));
  if (primary) {
    fixed.add(primary.sideA.pieceId);
    fixed.add(primary.sideB.pieceId);
  }
  function signature(s: DeskState) {
    const f = s.plan.candidate;
    return JSON.stringify(
      [...fixed].map((pieceId) => [
        material(f, pieceId).ring,
        f.allowanceProfiles?.get(pieceId),
        f.authoredPatternMarks?.filter((m) => m.pieceId === pieceId),
      ]),
    );
  }
  const locked = signature(preview);
  const done = new Set<string>(first ? [first] : []);
  let current = preview;
  const steps: FitStep[] = [...seed.steps],
    changes: string[] = [];
  for (let round = 0; round <= 5; round++) {
    const impact = reviewContour(
      parent.plan.candidate,
      current.plan.candidate,
      id,
      skipped,
      tolerance,
      undefined,
      undefined,
      done,
    );
    if (impact.notices.some((n) => n.status === 'Removed' || n.status === 'Not measured'))
      throw Error('Unverified seam. Review the join manually.');
    const pending = impact.seams.filter((s) => needsLinkedFix(s, tolerance));
    if (impact.seams.some((s) => done.has(s.id) && !seamWithinTolerance(s, tolerance)))
      throw Error('A correction reopens a previous join. Adjust the pieces together.');
    const seam = pending[0];
    if (!seam) {
      if (!changes.length) throw Error('No linked seam needs correction.');
      const next = trial(
        parent,
        steps,
        'Linked seams · ' + changes.length + ' · ' + seed.fitting.slice(0, 110),
      );
      if (signature(next) !== locked) throw Error('The adjustment would change the original edit.');
      return { next, changes };
    }
    if (round === 5 || steps.length >= 16)
      throw Error('Too many linked corrections. Review the joins in smaller groups.');
    const options: Partial<Record<Choice, Trial>> = {};
    for (const choice of ['first', 'second', 'both'] as const) {
      try {
        const option = balance(current, id, seam.id, choice, skipped, tolerance);
        if (!option.correction?.risk && signature(option.next) === locked) options[choice] = option;
      } catch {
        continue;
      }
    }
    const best = rankCorrections(options)[0];
    if (!best) throw Error(seam.name + ' · no safe adjustment. Check this seam manually.');
    current = options[best.choice]!.next;
    const command = current.past.at(-1)!;
    if (!('fitting' in command) || steps.length + command.steps.length > 16)
      throw Error('Review these joins separately.');
    steps.push(...command.steps);
    changes.push(seam.name);
    done.add(seam.id);
  }
  throw Error('Review linked seams separately.');
}
