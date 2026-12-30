import { dist, pointInRing } from 'lib/grade-map/geom';
import { completeNotchGroup } from './notch-group';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import { allowanceCutPoint } from '../seam-allowance';
import type { MarkRule } from './document';
import { staysInside } from './internal';
import { closestSegment } from './stations';

type Ref = MarkRule['from'];
type Notches = NonNullable<GradeArtwork['features']>['notches'];

export function firstStroke(notches: Notches, index: number) {
  const g = notches[index]?.authoredGroup;
  if (!g) return index;
  const first = index - g.index;
  return notches[first]?.authoredGroup?.groupId === g.groupId ? first : index;
}

export function notchRef(notches: Notches, index: number): Ref {
  const m = notches[index],
    g = m.authoredGroup;
  if (!g)
    return { index, at: m.at, segment: m.seg, markId: m.markId, seamSourceAt: m.seamSourceAt };
  const group = completeNotchGroup(notches, index);
  if (!group) throw new Error('Review the complete notch group.');
  const { at, members } = group;
  const strokes = members.map((n, i) => ({
    index: index + i,
    segment: n.seg,
    seamSourceAt: n.seamSourceAt,
    markId: n.markId,
  }));
  return { index, at, notchGroup: { id: g.groupId, shape: g.shape, strokes } };
}
const samePoint = (a?: ShirtPoint, b?: ShirtPoint) => (a && b ? dist(a, b) < 1e-6 : !a && !b);
export function sameNotch(a: Ref, b: Ref) {
  const g = a.notchGroup,
    h = b.notchGroup;
  return (
    samePoint(a.seamSourceAt, b.seamSourceAt) &&
    (!g || !h
      ? !g && !h
      : g.id === h.id &&
        g.shape === h.shape &&
        g.strokes.length === h.strokes.length &&
        g.strokes.every((s, i) => {
          const t = h.strokes[i];
          return (
            s.index === t.index &&
            s.markId === t.markId &&
            samePoint(s.seamSourceAt, t.seamSourceAt) &&
            s.segment.every((p, j) => samePoint(p, t.segment[j]))
          );
        }))
  );
}

export function notchGeometry(
  rule: MarkRule,
  cut: readonly ShirtPoint[],
  at: ShirtPoint,
  turn: number,
  sewing?: readonly ShirtPoint[],
) {
  const { from, replace } = rule,
    group = from.notchGroup;
  if (replace && group?.shape !== replace.notchGroup?.shape)
    throw new Error('Match the same notch shape.');
  const rotate = (q: ShirtPoint) => {
    const dx = q.x - from.at.x,
      dy = q.y - from.at.y;
    return {
      x: at.x + dx * Math.cos(turn) - dy * Math.sin(turn),
      y: at.y + dy * Math.cos(turn) + dx * Math.sin(turn),
    };
  };
  const strokes = group?.strokes ?? [
    { index: from.index, segment: from.segment, seamSourceAt: from.seamSourceAt },
  ];
  return strokes.map(({ index, segment, seamSourceAt }, i) => {
    if (!segment) throw new Error('Missing notch stroke.');
    const seg: [ShirtPoint, ShirtPoint] = [rotate(segment[0]), rotate(segment[1])];
    const start = group ? seg[0] : at;
    if (
      group &&
      ((closestSegment(cut, start)?.distance ?? Infinity) > 0.001 ||
        !pointInRing(seg[1], cut) ||
        !staysInside(start, seg[1], cut))
    )
      throw new Error('Keep all notch strokes on the same cut edge.');
    const target = replace?.notchGroup?.strokes[i] ?? replace;
    const net = seamSourceAt || target?.seamSourceAt;
    const seam = net && sewing && sewing.length >= 3 ? closestSegment(sewing, start) : undefined;
    if (net) {
      if (!seam || !sewing) throw new Error('Match the sewing line for this allowance.');
      const reverse = allowanceCutPoint({ seg: seam.index, q: seam.at }, sewing, cut);
      if (!reverse || dist(reverse, start) > 0.05 || !staysInside(start, seam.at, cut))
        throw new Error('Check the notch against the sewing line.');
    }
    return { index, target: target?.index, at: start, seg, seamSourceAt: seam?.at };
  });
}

export function placeNotch(
  rule: MarkRule,
  geometry: ReturnType<typeof notchGeometry>,
  source: Notches,
  target: Notches,
  physical: string,
) {
  const group = rule.from.notchGroup;
  const id = rule.replace?.notchGroup?.id ?? group?.id;
  if (group && !rule.replace && target.some((n) => n.authoredGroup?.groupId === id))
    throw new Error('Match the existing notch group.');
  const notches = target.slice();
  for (const stroke of geometry) {
    const { index, target: slot, at, seg, seamSourceAt } = stroke;
    const m = source[index];
    const authoredGroup = m.authoredGroup && id ? { ...m.authoredGroup, groupId: id } : undefined;
    const placed = {
      ...m,
      at,
      seg,
      seamSourceAt,
      authoredGroup,
      graded: { from: [physical], answered: true },
    };
    notches[slot ?? notches.length] = placed;
  }
  return notches;
}
