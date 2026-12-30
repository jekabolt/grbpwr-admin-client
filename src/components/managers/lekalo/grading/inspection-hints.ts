import { closestOnPolyline, dist } from 'lib/pattern-import/write/geom';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { correspondingRuns, hintRuns, outlineRuns } from './hint-runs';
import { completeNotchGroup, type NotchMark } from './notch-group';
import { notchLabel } from './notch-glyphs';
import type { HintLine } from './line-hints';
import type { ShirtPoint } from '../fixture';

type Path = readonly ShirtPoint[];
type Part = { points: Path; mm: number };
type Drawing = { cut: Path; sewing?: Path; features?: { notches: readonly NotchMark[] } };
type HintSet = { boundaries: HintLine[]; measured: HintLine[] };

export { correspondingRuns };

// A shallow slope on a sleeve cap does not make one endpoint the obvious
// upper corner. In that case use the left corner in the flat pattern.
function notchReadings(path: Path, drawing: Drawing, compact = false) {
  const a = path[0],
    b = path[path.length - 1];
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const upper = Math.abs(dy) > Math.abs(dx) * 0.1;
  const direction = upper ? -dy : dx;
  if (Math.abs(direction) < 0.05) return;
  const run = direction > 0 ? path : [...path].reverse();
  const marks = drawing.features?.notches ?? [];
  const found = marks
    .map((mark, index) => ({ mark, index, ...closestOnPolyline(mark.at, run, false) }))
    .filter(({ d }) => d <= 0.001);
  const from = upper ? 'Upper corner to ' : 'Left corner to ';
  const interior = (q: ShirtPoint) => dist(q, a) >= 0.05 && dist(q, b) >= 0.05;
  const lines: HintLine[] = [];
  let single = false;
  for (const hit of found) {
    const { mark, index } = hit;
    if (!interior(hit.q)) continue;
    let position = hit;
    let label = from + 'notch';
    let members = [mark];
    if (mark.authoredGroup) {
      if (mark.authoredGroup.index !== 0) continue;
      const group = completeNotchGroup(marks, index);
      if (!group || !group.members.every((m) => found.some((h) => h.mark === m && interior(h.q))))
        continue;
      position = { ...hit, ...closestOnPolyline(group.at, run, false) };
      if (position.d > 0.001 || !interior(position.q)) continue;
      members = group.members;
      label =
        from +
        (group.shape === 'v' ? 'V-notch' : notchLabel(group.shape).toLowerCase()) +
        ' centre';
    }
    const points = [...run.slice(0, position.seg + 1), position.q];
    if (compact)
      label =
        (upper ? 'Upper corner' : 'Left corner') +
        (members.length > 1 ? ' to centre' : ' to notch');
    for (const member of members) lines.push({ label, points, target: member.seg, priority: 2 });
    single = found.length === members.length;
  }
  return { lines, direction, single, groupId: found[0]?.mark.authoredGroup?.groupId };
}

// The hit area is the displayed stroke, which can be enlarged on the table.
// Both measurements use the actual geometry, including the original V feet.
export function notchStrokeHints(
  cut: Path | undefined,
  notches: readonly NotchMark[],
  glyphs: readonly { label: string; points: Path; lengthMm: number }[],
  previous = false,
): HintLine[] {
  const readings = new Map<Path, HintLine | null>();
  if (cut && notches.length) {
    const drawing = { cut, features: { notches } };
    for (const run of outlineRuns(cut)) {
      for (const line of notchReadings(run.points, drawing, true)?.lines ?? []) {
        // A mark on more than one edge has no unambiguous measuring origin.
        if (line.target) readings.set(line.target, readings.has(line.target) ? null : line);
      }
    }
  }
  return glyphs.map(({ points, label, lengthMm }, i) => {
    const reading = readings.get(notches[i].seg);
    const stroke = { label: previous ? 'Previous ' + label.toLowerCase() : label, lengthMm };
    const priority = previous ? 1 : 2;
    return reading
      ? { ...reading, stroke, target: points, priority }
      : { ...stroke, points, priority };
  });
}

// Multiple notches on the same curve can still be measured independently.
// Neither list order nor proximity establishes which marks should be matched.
function notchHints(first: Path, second: Path, a: Drawing, b: Drawing, chosen?: [number, number]) {
  const left = notchReadings(first, a),
    right = notchReadings(second, b);
  if (chosen) {
    const l = left?.lines.find((s) => s.target === a.features?.notches[chosen[0]]?.seg);
    const r = right?.lines.find((s) => s.target === b.features?.notches[chosen[1]]?.seg);
    // Registration alone is not a seam match. Compare arcs only on
    // corresponding runs, measured from the same end of the run.
    if (l || r) {
      if (l && r && left && right && left.direction * right.direction > 0 && l.label === r.label) {
        const lp = { points: l.points, mm: polylineLength(l.points) };
        const rp = { points: r.points, mm: polylineLength(r.points) };
        for (const line of left.lines) if (line.points === l.points) line.peer = rp;
        for (const line of right.lines) if (line.points === r.points) line.peer = lp;
      }
      return [left?.lines ?? [], right?.lines ?? []];
    }
  }
  if (
    left?.single &&
    right?.single &&
    left.groupId === right.groupId &&
    left.lines[0].label === right.lines[0].label &&
    left.direction * right.direction > 0
  ) {
    const l = left.lines[0],
      r = right.lines[0];
    const lp = { points: l.points, mm: polylineLength(l.points) };
    const rp = { points: r.points, mm: polylineLength(r.points) };
    for (const line of left.lines) line.peer = rp;
    for (const line of right.lines) line.peer = lp;
  }
  return [left?.lines ?? [], right?.lines ?? []];
}

export function inspectionHints(
  drawings: (Drawing | undefined)[],
  groups: (readonly Part[])[],
  label: string,
  chosen?: [number, number],
): HintSet[] {
  const result = drawings.map(
    (_, i): HintSet => ({
      boundaries: [],
      measured: groups[i].map(({ points, mm }) => ({ points, lengthMm: mm, label, priority: 3 })),
    }),
  );
  const [a, b] = drawings;
  for (const key of ['cut', 'sewing'] as const) {
    const left = a?.[key],
      right = b?.[key];
    const label = key === 'cut' ? 'Cut' : 'Stitching';
    const runs = left && right && correspondingRuns(left, right);
    if (!runs || !a || !b) {
      if (key === 'cut') {
        for (const [i, drawing] of drawings.entries()) {
          if (!drawing) continue;
          for (const run of hintRuns(drawing.cut))
            result[i].boundaries.push(...(notchReadings(run.points, drawing)?.lines ?? []));
        }
      }
      if (left) result[0].boundaries.push({ label, points: left, ring: true });
      if (right) result[1].boundaries.push({ label, points: right, ring: true });
      continue;
    }
    for (const [first, second] of runs) {
      if (key === 'cut') {
        const [l, r] = notchHints(first, second, a, b, chosen);
        result[0].boundaries.push(...l);
        result[1].boundaries.push(...r);
      }
      result[0].boundaries.push({
        label,
        points: first,
        peer: { points: second, mm: polylineLength(second) },
      });
      result[1].boundaries.push({
        label,
        points: second,
        peer: { points: first, mm: polylineLength(first) },
      });
    }
  }
  // Multiple contributions on one piece can be different parts of a compound
  // measurement. Their order alone does not establish a correspondence.
  if (groups[0].length === 1 && groups[1].length === 1) {
    result[0].measured[0].peer = groups[1][0];
    result[1].measured[0].peer = groups[0][0];
  }
  return result;
}
