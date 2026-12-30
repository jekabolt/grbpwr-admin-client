import type { DeskState } from './contour-session';
import type { ShirtFixture } from './fixture';
import { type Landmark, resolveLandmark, tasks, waistAnchor } from './desk-landmarks';
import { ringAt } from './desk-measures';

const sameKey = (a: Landmark, b: Landmark) => a.pieceId === b.pieceId && a.task === b.task;
const same = (a: Landmark, b: Landmark) =>
  sameKey(a, b) &&
  a.from === b.from &&
  a.to === b.to &&
  a.sewing === b.sewing &&
  a.fraction === b.fraction;

export function gradeReferences(state: DeskState, changed: ReadonlySet<string>) {
  const prior = state.root.geometry?.fitLandmarks ?? [];
  const saved = state.plan.geometry?.fitLandmarks ?? [];
  return [
    ...saved
      .filter((a) => changed.has(a.pieceId) || !prior.some((b) => same(a, b)))
      .map((anchor) => ({
        anchor,
        before: prior.find((b) => sameKey(anchor, b)),
        remove: false,
      })),
    ...prior
      .filter((a) => !saved.some((b) => sameKey(a, b)))
      .map((anchor) => ({
        anchor,
        before: anchor,
        remove: true,
      })),
  ];
}

export function projectReferences(
  entries: ReturnType<typeof gradeReferences>,
  source: ShirtFixture,
  target: ShirtFixture,
  stored: readonly Landmark[] = [],
  label?: (id: string) => string,
) {
  let result = stored;
  const notes: { pieceId: string; label: string }[] = [];
  for (const { anchor, before, remove } of entries) {
    const name =
      (label?.(anchor.pieceId) ?? source.pieceDisplayNames.get(anchor.pieceId) ?? anchor.pieceId) +
      ' · ' +
      tasks[anchor.task];
    const existing = result.filter((other) => sameKey(anchor, other));
    if (
      existing.length > 1 ||
      existing.some((other) => !same(anchor, other) && !(before && same(before, other)))
    )
      throw Error(name + ' · independent reference. Review this size separately.');
    if (remove) {
      if (existing.length) {
        result = result.filter((other) => !sameKey(anchor, other));
        notes.push({ pieceId: anchor.pieceId, label: name + ' · reference removed' });
      }
      continue;
    }
    const a = resolveLandmark(source, anchor);
    const b = resolveLandmark(target, anchor);
    if (!a || !b) throw Error(name + ' · choose matching points again.');
    if (b.level !== undefined) {
      const match = waistAnchor(target, anchor.pieceId, b.level);
      if (match.from !== anchor.from || match.to !== anchor.to)
        throw Error(name + ' · waist level crosses a different edge.');
    }
    if (!existing.some((other) => same(other, anchor)))
      result = [...result.filter((other) => !sameKey(anchor, other)), anchor];
    notes.push({ pieceId: anchor.pieceId, label: name + ' · reference matched' });
  }
  return { result, notes };
}

export function referenceLines(fixture: ShirtFixture, landmarks: readonly Landmark[], id: string) {
  return landmarks.flatMap((a) => {
    if (a.pieceId !== id) return [];
    const hit = resolveLandmark(fixture, a);
    const ring = ringAt(fixture, id, a.sewing);
    if (!hit || !ring) return [];
    if (hit.level !== undefined) {
      const y = hit.level;
      const ends = ring.flatMap(({ pointMm: p }, i) => {
        const q = ring[(i + 1) % ring.length]!.pointMm;
        if (p.y > y === q.y > y) return [];
        return [{ x: p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y), y }];
      });
      return ends.length === 2 ? [ends] : [];
    }
    return [[hit.from, hit.to].map((key) => ring.find((v) => v.vertexId === key)!.pointMm)];
  });
}
