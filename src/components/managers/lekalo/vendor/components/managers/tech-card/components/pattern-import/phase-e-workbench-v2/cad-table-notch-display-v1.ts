import type { NotchFeature, PtMm } from 'lib/pattern-import/types';
import type { CadTableSavedSeamAllowanceV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-saved-seam-allowances-v1';

export type CadTableNotch = NotchFeature & { markId?: string; seamSourceAt?: PtMm; reviewedStation?: true };
type NotchSegment = readonly [PtMm, PtMm];

export function cadTableNotchGroupAnchors(notches: readonly CadTableNotch[]) {
  const groups = new Map<string, { x: number; y: number; count: number; strokeLength: number }>();
  for (const { authoredGroup, seg } of notches) {
    if (!authoredGroup) continue;
    const key = authoredGroup.groupId;
    const sum = groups.get(key) ?? { x: 0, y: 0, count: 0, strokeLength: 0 };
    sum.x += seg[0].x;
    sum.y += seg[0].y;
    sum.count += 1;
    sum.strokeLength = Math.max(sum.strokeLength, Math.hypot(seg[1].x - seg[0].x, seg[1].y - seg[0].y));
    groups.set(key, sum);
  }
  return new Map([...groups].map(([key, { x, y, count, strokeLength }]) => [
    key, { anchor: { x: x / count, y: y / count }, strokeLength },
  ]));
}

function nearestOnRing(point: PtMm, ring: readonly PtMm[]) {
  let nearest = point;
  let gap = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq
      ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq))
      : 0;
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance < gap) {
      nearest = { x, y };
      gap = distance;
    }
  }
  return { point: nearest, gap };
}

export function cadTableNotchSegments(
  segment: NotchSegment,
  allowance: CadTableSavedSeamAllowanceV1 | undefined,
  showAllowance: boolean,
  anchor = segment[0],
  mark?: CadTableNotch,
): readonly { segment: NotchSegment; edge: 'outline' | 'cut' | 'sewing' }[] {
  if (!allowance) return [{ segment, edge: 'outline' }];
  const [a, b] = segment;
  const cut = nearestOnRing(anchor, allowance.cut);
  const sewing = nearestOnRing(anchor, allowance.sewing);
  // Preserve source marks away from the perimeter, such as notches on internal lines.
  if (Math.min(cut.gap, sewing.gap) > 0.75) return [{ segment, edge: 'outline' }];
  const onCut = cut.gap <= sewing.gap;
  // An approved normal on a concave run can land away from the nearest chord.
  // Ignore stale references and keep the shared anchor of grouped marks.
  const station = mark?.reviewedStation && !mark.authoredGroup ? mark.seamSourceAt : undefined;
  const sewingAnchor = station && onCut && cut.gap <= 1e-6 &&
    nearestOnRing(station, allowance.sewing).gap <= 1e-6 ? station : sewing.point;
  const translated = (at: PtMm): NotchSegment => {
    const x = at.x - anchor.x;
    const y = at.y - anchor.y;
    return [
      { x: a.x + x, y: a.y + y },
      { x: b.x + x, y: b.y + y },
    ];
  };
  const result = [
    {
      segment: onCut ? translated(sewingAnchor) : segment,
      edge: 'sewing' as const,
    },
  ];
  if (
    !showAllowance ||
    Math.hypot(cut.point.x - sewing.point.x, cut.point.y - sewing.point.y) < 0.5
  )
    return result;
  return [...result, { segment: onCut ? segment : translated(cut.point), edge: 'cut' }];
}

export function scaleCadTableNotch(
  [a, b]: NotchSegment,
  scale: number,
  anchor: PtMm = a,
): NotchSegment {
  if (scale === 1) return [a, b];
  const scalePoint = (point: PtMm): PtMm => ({
    x: anchor.x + (point.x - anchor.x) * scale,
    y: anchor.y + (point.y - anchor.y) * scale,
  });
  return [scalePoint(a), scalePoint(b)];
}
