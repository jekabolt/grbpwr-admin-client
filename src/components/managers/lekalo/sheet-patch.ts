import { dist, pathOf, pointAt, type Path } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';

export function translatedPath(line: Path, mate: Path, reversed: boolean, exactMm?: number) {
  if (!sameRunLen(line.total, mate.total)) return false;
  if (exactMm !== undefined && Math.abs(line.total - mate.total) > exactMm) return false;
  const origin = mate.pts[reversed ? mate.pts.length - 1 : 0]!;
  const dx = line.pts[0]!.x - origin.x,
    dy = line.pts[0]!.y - origin.y;
  const samples = [
    ...line.cum.map((s) => s / line.total),
    ...mate.cum.map((s) => (reversed ? 1 - s / mate.total : s / mate.total)),
  ];
  return samples.every((t) => {
    const a = pointAt(line, t * line.total);
    const b = pointAt(mate, (reversed ? 1 - t : t) * mate.total);
    const error = Math.hypot(a.x - b.x - dx, a.y - b.y - dy);
    return exactMm === undefined ? sameRunLen(error, 0) : error <= exactMm;
  });
}

// A patch outline in the base pattern may be closed even though only
// part of it is sewn. Register the actual sewn edges by translation.
// Test at every corner on both paths, including rounded or bevelled
// ends. A length alone cannot identify the opening.
export function patchSewingLine(mark: Path, parts: readonly Path[], direction: string) {
  if (!parts.length || mark.pts.length < 4 || dist(mark.pts[0]!, mark.pts.at(-1)!) > 1e-4) return;
  if (parts.some((part, i) => i && dist(parts[i - 1]!.pts.at(-1)!, part.pts[0]!) > 1e-4)) return;
  const mate = pathOf(
    parts.flatMap((part) => part.pts),
    false,
  );
  if (!mate || sameRunLen(dist(mate.pts[0]!, mate.pts.at(-1)!), mate.total)) return;
  const ring = mark.pts.slice(0, -1);
  const hits: { line: Path; reversed: boolean }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const chain = [ring[i]!];
    let length = 0;
    for (let j = 1; j < ring.length; j++) {
      const p = ring[(i + j) % ring.length]!;
      length += dist(chain.at(-1)!, p);
      chain.push(p);
      if (!sameRunLen(length, mate.total)) {
        if (length > mate.total) break;
        continue;
      }
      const line = pathOf(chain, false)!;
      for (const reversed of [false, true]) {
        if (direction !== 'unknown' && direction !== (reversed ? 'reversed' : 'same')) continue;
        if (translatedPath(line, mate, reversed)) hits.push({ line, reversed });
        if (hits.length > 1) return;
      }
    }
  }
  return hits[0];
}
