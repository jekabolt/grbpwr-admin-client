import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { allowanceCornerSketch, allowanceLayout, type AllowanceProfile } from '../seam-allowance';
import { allowanceVertices, gradedSewing, type AllowanceRule } from './allowance-rule';
import { sameGradeOutline } from './document';
import type { PieceGrading } from './operations';

type Ring = readonly ShirtPoint[];
type Sketch = NonNullable<ReturnType<typeof allowanceCornerSketch>>;
export type CornerChoice = {
  anchor: string;
  old: ShirtPoint;
  sketch: Sketch;
  ends: [ShirtPoint, ShirtPoint];
};
export class AllowanceMatchRequired extends Error {
  constructor(
    readonly size: string,
    readonly corners: CornerChoice[],
    readonly cut: Ring,
    readonly source: PieceGrading,
  ) {
    super(
      'Each anchor needs one verified sewing corner. ' + corners.map((c) => c.anchor).join(', '),
    );
  }
}
export type AllowanceConfirmation = {
  review: AllowanceMatchRequired;
  picks: ReadonlyMap<string, ShirtPoint>;
};
const failure = 'Review matched cut points. Each anchor needs one verified sewing corner.';

// Identify the two ends of the actual join. Rounded corners can contain many
// intermediate tessellation samples, none of which is a stable grading point.
function joinEnds(
  layout: ReturnType<typeof allowanceLayout>,
  profile: AllowanceProfile,
  points: Ring,
  rebuilt = true,
) {
  const result = new Map<string, { sketch: Sketch; indices: number[] }>();
  const occupied = new Set<number>();
  const kinds = new Map(profile.corners.map((c) => [c.at, c.kind]));
  for (const corner of layout.corners) {
    const sketch = allowanceCornerSketch(layout, corner, profile, kinds.get(corner.at));
    if (!sketch || sketch.cut.length < 3) continue;
    // projectEdgeFinishes snaps the join to Clipper's integer grid. Compare
    // exact grid witnesses only for rebuilt cuts, never round the original.
    const join = sketch.cut.slice(1, -1).map((p) =>
      rebuilt
        ? {
            x: Math.round(p.x * OFFSET_SCALE) / OFFSET_SCALE,
            y: Math.round(p.y * OFFSET_SCALE) / OFFSET_SCALE,
          }
        : p,
    );
    const ends = join.length === 1 ? join : [join[0], join.at(-1)!];
    const indices = ends.map((end) => {
      const [index, duplicate] = points.flatMap((p, i) => (dist(p, end) <= 1e-6 ? [i] : []));
      if (duplicate !== undefined) throw Error(failure);
      return index;
    });
    if (indices.some((i) => i === undefined)) continue;
    // Both endpoints must belong to the same uninterrupted corner on the
    // rebuilt boundary, even when the path wraps or the offset reversed it.
    if (
      join.length > points.length ||
      (join.length > 1 &&
        ![1, -1].some((step) =>
          join.every(
            (p, i) =>
              dist(p, points[(indices[0] + step * i + points.length) % points.length]) <= 1e-6,
          ),
        ))
    )
      continue;
    for (const i of indices) {
      if (occupied.has(i)) throw Error(failure);
      occupied.add(i);
    }
    result.set(corner.at, { sketch, indices });
  }
  return result;
}

export function remapCorners(
  model: PieceGrading,
  size: string,
  rule: AllowanceRule,
  cut: Ring,
  confirmation?: AllowanceConfirmation,
) {
  const { sheet } = model;
  const ring = model.rings.get(size)!;
  const previous = sheet.rows.find((r) => r.size === size)?.allowance;
  if (
    rule.master !== 'sewing' ||
    !previous ||
    previous.master === 'independent' ||
    rule.profile.foldEdges?.length
  )
    throw Error(failure);
  const before =
    previous.master === 'cut'
      ? { defaultMm: previous.mm, edges: [], corners: [] }
      : previous.profile;
  if (
    before.foldEdges?.length ||
    !sameGradeOutline(gradedSewing(previous, ring.outline), rule.sewing)
  )
    throw Error(failure);
  const layout = allowanceLayout(allowanceVertices(rule.sewing));
  const old = joinEnds(layout, before, ring.outline, previous.master === 'sewing');
  const next = joinEnds(layout, rule.profile, cut);
  const stations = new Map<number, string>();
  for (const [key, join] of old) for (const i of join.indices) stations.set(i, key);
  const questions: CornerChoice[] = [];
  const resolved = new Map<string, { index: number; confirmed: boolean }>();
  const taken = new Set<number>();
  const stale = 'The cut changed. Review the corner again.';
  if (
    confirmation &&
    (confirmation.review.source !== model ||
      confirmation.review.size !== size ||
      !sameGradeOutline(confirmation.review.cut, cut))
  )
    throw Error(stale);
  for (const [anchor, vertex] of ring.bindings) {
    const from = ring.vertices.indexOf(vertex);
    const key = stations.get(from);
    const target = key === undefined ? undefined : next.get(key);
    if (!target) throw Error(failure + ' ' + anchor);
    const origin = ring.outline[from];
    let index = target.indices[0];
    let confirmed = false;
    if (target.indices.length > 1) {
      const witness = old.get(key!)!;
      const unchanged =
        witness.indices.length === target.indices.length &&
        witness.indices.every((i, j) => dist(ring.outline[i], cut[target.indices[j]]) <= 1e-6);
      if (unchanged) {
        index = target.indices.find((i) => dist(cut[i], origin) <= 1e-6)!;
        confirmed =
          sheet.anchors
            .find((a) => a.id === anchor)
            ?.links.some((l) => l.size === size && l.source === 'confirmed') ?? false;
      } else {
        const ends: [ShirtPoint, ShirtPoint] = [cut[index], cut[target.indices[1]]];
        questions.push({ anchor, old: origin, sketch: target.sketch, ends });
        const point = confirmation?.picks.get(anchor);
        if (!point) continue;
        const chosen = target.indices.find((i) => dist(cut[i], point) <= 1e-6);
        if (chosen === undefined) throw Error(stale);
        index = chosen;
        confirmed = true;
      }
    }
    if (taken.has(index))
      throw Error('Two grading points would share one corner. Keep separate ends.');
    taken.add(index);
    resolved.set(anchor, { index, confirmed });
  }
  if (questions.length && resolved.size !== ring.bindings.size)
    throw new AllowanceMatchRequired(size, questions, cut, model);
  if (confirmation && confirmation.picks.size !== questions.length) throw Error(stale);
  return {
    ...sheet,
    anchors: sheet.anchors.map((a) => ({
      ...a,
      links: a.links.map((link) => {
        if (link.size !== size) return link;
        const { index, confirmed } = resolved.get(a.id)!;
        return {
          ...link,
          index,
          at: cut[index],
          vertexId: undefined,
          source: confirmed ? ('confirmed' as const) : ('derived' as const),
          exception: link.ruleId ? true : link.exception,
        };
      }),
    })),
  };
}
