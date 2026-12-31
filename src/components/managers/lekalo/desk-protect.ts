import type { ContourPlan } from './contour-review';
import { contourDependencies } from './contour-dependencies';
import { shirtConstructionFeatures } from './sewing';
import { ringAt } from './desk-measures';
import { planSeamWalk } from './seam-walk';
import { dist } from 'lib/grade-map/geom';

export const protections = {
  free: 'No extra limits',
  width: 'Piece widths',
  height: 'Piece heights',
  measures: 'Control measurements',
  notches: 'Notch positions',
  ease: 'Planned ease',
  start: 'Seam starts',
  end: 'Seam ends',
};
export type Protection = keyof typeof protections;
const limit = 0.01;
const delta = (value: number) => ' would change by ' + Number(Math.abs(value).toFixed(2)) + ' mm';

// Extra guards apply only to this fitting. The persistent rules still run
// for every trial, including indirect changes to mirrored pieces.
export function protectCorrection(before: ContourPlan, after: ContourPlan, goal: Protection) {
  if (goal === 'free') return;
  const a = before.candidate,
    b = after.candidate;
  if (goal === 'measures') {
    if (!before.poms?.length) throw Error('Add control measurements first.');
    for (const item of contourDependencies(a, b, before.poms)) {
      if (item.blocked) throw Error(item.label);
      const v = item.measurement;
      if (v && Math.abs(v.before - v.after) > limit)
        throw Error(v.name + delta(v.before - v.after));
    }
    return;
  }
  for (const p of a.pieces) {
    const id = p.pieceId,
      name = a.pieceDisplayNames.get(id) ?? id;
    if (goal === 'width' || goal === 'height') {
      const dimension = (f: typeof a) => {
        const ring = ringAt(f, id, true) ?? ringAt(f, id, false);
        if (!ring?.length) throw Error('Check the outline of ' + name);
        const values = ring.map((v) => (goal === 'width' ? v.pointMm.x : v.pointMm.y));
        return Math.max(...values) - Math.min(...values);
      };
      const d = dimension(b) - dimension(a);
      if (Math.abs(d) > limit) throw Error(name + ' ' + goal + delta(d));
    }
    if (goal === 'notches') {
      const left = shirtConstructionFeatures(a, id)?.notches ?? [],
        right = shirtConstructionFeatures(b, id)?.notches ?? [];
      if (
        left.length !== right.length ||
        left.some((n, i) => n.seg.some((p, k) => dist(p, right[i]!.seg[k]!) > limit))
      )
        throw Error(name + ' · a notch would move');
    }
  }
  if (goal !== 'ease' && goal !== 'start' && goal !== 'end') return;
  for (const seam of a.seams) {
    if (goal === 'ease' && seam.plannedRatio === undefined && !seam.sectionEase?.length) continue;
    const next = b.seams.find((v) => v.id === seam.id);
    if (!next) throw Error(seam.name + ' · seam removed');
    const left = planSeamWalk(a, seam),
      right = planSeamWalk(b, next);
    if (
      left.status === 'blocked' ||
      right.status === 'blocked' ||
      left.staleEase ||
      right.staleEase
    ) {
      if (
        left.status === 'blocked' &&
        right.status === 'blocked' &&
        left.message === right.message &&
        [seam.sideA, seam.sideB, ...(seam.sideATail ?? []), ...(seam.sideBTail ?? [])].every(
          ({ pieceId: id }) =>
            JSON.stringify(ringAt(a, id, true) ?? ringAt(a, id, false)) ===
            JSON.stringify(ringAt(b, id, true) ?? ringAt(b, id, false)),
        )
      )
        continue;
      throw Error(seam.name + ' · verify stitch lines and notch pairs');
    }
    if (goal === 'ease') {
      if (
        left.sections.length !== right.sections.length ||
        left.sections.some((s, i) => {
          const v = right.sections[i]!;
          return (
            s.key !== v.key ||
            Math.abs(
              (s.easeMm ?? s.aMm * (left.ratio - 1)) - (v.easeMm ?? v.aMm * (right.ratio - 1)),
            ) > limit
          );
        })
      )
        throw Error(seam.name + ' · planned ease would change');
    } else {
      const i = goal === 'start' ? 0 : -1;
      for (const side of ['a', 'b'] as const) {
        const x = left.sections.at(i)?.[side].at(i)?.stations.at(i);
        const y = right.sections.at(i)?.[side].at(i)?.stations.at(i);
        if (!x || !y || x.pieceId !== y.pieceId || dist(x.pointMm, y.pointMm) > limit)
          throw Error(seam.name + ' · ' + goal + ' would move');
      }
    }
  }
}
