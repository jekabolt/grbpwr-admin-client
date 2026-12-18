import { markCarriers } from './mark-carriers';
import { dist, PtGrid } from '../../chains/geom';
import type { RowSwatch } from '../../sizes/row-swatches';
import type { GuardPage } from './pdf-ink';
import type { IRPath, PtMm } from '../../types';

export type RangeEvidence = { src: IRPath['src']; size: string; from: number; to: number };

function alternating(row: RowSwatch) {
  return row.outlines.every((line) => {
    const ys = line.map((p) => p.y),
      hi = Math.max(...ys),
      lo = Math.min(...ys);
    const tabs: { x: number; high: boolean }[] = [];
    for (const [i, p] of line.entries()) {
      const q = line[(i + 1) % line.length];
      if (Math.min(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) > row.width) return false;
      if (Math.abs(q.y - p.y) > row.width || Math.abs(q.x - p.x) <= row.width) continue;
      if (Math.abs(p.y - hi) <= row.width || Math.abs(p.y - lo) <= row.width)
        tabs.push({ x: (p.x + q.x) / 2, high: Math.abs(p.y - hi) <= row.width });
    }
    tabs.sort((a, b) => a.x - b.x);
    return tabs.length >= 3 && tabs.every((t, i) => !i || t.high !== tabs[i - 1].high);
  });
}
function pattern(row: RowSwatch) {
  if (!row.outlines.every((l) => l.length === 4)) return;
  const lengths = row.outlines.map(
    (l) => Math.max(...l.map((p) => p.x)) - Math.min(...l.map((p) => p.x)),
  );
  const hi = Math.max(...lengths),
    lo = Math.min(...lengths);
  if (hi - lo <= 2 * row.width) return;
  if (lengths.some((l) => Math.min(Math.abs(l - hi), Math.abs(l - lo)) > 2 * row.width)) return;
  const flags = lengths.map((l) => Math.abs(l - hi) <= 2 * row.width);
  const n = flags.findIndex(
    (_, i) => i > 0 && flags.length >= 2 * i && flags.slice(i).every((f, j) => flags[j] === f),
  );
  if (n < 2 || flags.slice(0, n).filter(Boolean).length !== 1) return;
  return { n, ratio: hi / lo, size: row.size };
}
/** Physical witnesses only. Directly touching sizes can share ink while their axes remain distinct. */
export function tableRanges(page: GuardPage, rows: RowSwatch[]): RangeEvidence[] {
  const segments = page.strokes.flatMap((s, stroke) => {
    const style = page.styles[s.style],
      clip = s.clip;
    if (
      !clip ||
      s.background ||
      s.closed ||
      s.pts.length !== 2 ||
      s.curves?.length ||
      s.masks?.length ||
      !style?.strokeRgb ||
      style.fill ||
      style.dash?.length ||
      !style.widthMm ||
      s.pts.some((p) => p.x < clip.minX || p.x > clip.maxX || p.y < clip.minY || p.y > clip.maxY)
    )
      return [];
    const [a, b] = s.pts,
      d = dist(a, b);
    if (d <= 0) return [];
    return [
      {
        a,
        b,
        d,
        stroke,
        src: s.src,
        rad: style.widthMm / 2,
        u: { x: (b.x - a.x) / d, y: (b.y - a.y) / d },
        m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      },
    ];
  });
  const ends = new PtGrid(5),
    centres = new PtGrid(5);
  segments.forEach((s, i) => {
    ends.add(i, s.a);
    ends.add(i, s.b);
    centres.add(i, s.m);
  });
  const found = new Map<number, Set<string>>(),
    groups = new Map<string, number[]>(),
    uncertain = new Set<number>();
  const record = (i: number, size: string) => {
    const s = found.get(i) ?? new Set<string>();
    s.add(size);
    found.set(i, s);
  };
  const tabs = rows.filter(alternating),
    rhythms = rows.flatMap((r) => pattern(r) ?? []);
  const ownersOf = markCarriers(page);
  for (const [i, s] of segments.entries()) {
    if (tabs.length === 1) {
      const witness = [s.a, s.m, s.b].map((at) => {
        const hits = new Map<number, number>();
        ends.near(at, s.rad, (j) => {
          const t = segments[j],
            atA = dist(at, t.a) < dist(at, t.b);
          if (t.d >= s.d || dist(at, atA ? t.a : t.b) > s.rad) return;
          // The projection of the transverse mark onto the carrier fits inside its pen.
          if (Math.abs(s.u.x * t.u.x + s.u.y * t.u.y) * t.d > s.rad) return;
          hits.set(j, Math.sign((s.u.x * t.u.y - s.u.y * t.u.x) * (atA ? 1 : -1)));
        });
        return [...hits];
      });
      if (witness.every((h) => h.length === 1)) {
        const [a, m, b] = witness.map((h) => h[0]);
        if (a[1] === b[1] && a[1] === -m[1] && new Set([a[0], m[0], b[0]]).size === 3) {
          const markIds = [a[0], m[0], b[0]].map((j) => segments[j].stroke);
          const owners = markIds.map(ownersOf);
          const distinguished =
            owners.every((list) => list.includes(s.stroke)) &&
            owners.some((list) => list.length === 1);
          if (distinguished) {
            const key = [a[0], m[0], b[0]].sort((a, b) => a - b).join('/');
            const ids = groups.get(key) ?? [];
            ids.push(i);
            groups.set(key, ids);
            record(i, tabs[0].size);
          }
        }
      }
    }
    for (const pat of rhythms)
      for (const direction of [1, -1]) {
        const p = direction === 1 ? s.a : s.b,
          short = s.d / pat.ratio;
        const at = (d: number): PtMm => ({
          x: p.x + d * s.u.x * direction,
          y: p.y + d * s.u.y * direction,
        });
        const candidates = (start: number, len: number, slack: number) => {
          const ids: number[] = [];
          centres.near(at(start + len / 2), slack, (j) => {
            const t = segments[j];
            if (Math.abs(t.d - len) > 2 * s.rad) return;
            const forward = direction * (s.u.x * t.u.x + s.u.y * t.u.y) > 0;
            if (
              dist(forward ? t.a : t.b, at(start)) <= slack &&
              dist(forward ? t.b : t.a, at(start + len)) <= slack
            )
              ids.push(j);
          });
          return ids;
        };
        for (const j of candidates(s.d * 1.5, short, s.d / 2 + s.rad)) {
          const t = segments[j],
            gap = ((t.m.x - p.x) * s.u.x + (t.m.y - p.y) * s.u.y) * direction - t.d / 2 - s.d;
          if (gap <= 0 || gap > s.d) continue;
          let start = 0;
          const sequence: number[] = [];
          for (let k = 0; k < 2 * pat.n; k++) {
            const len = k % pat.n === 0 ? s.d : short,
              ids = candidates(start, len, s.rad);
            if (ids.length !== 1) break;
            sequence.push(ids[0]);
            start += len + gap;
          }
          if (sequence[0] === i && sequence.length === 2 * pat.n)
            sequence.forEach((id) => record(id, pat.size));
        }
      }
  }
  for (const ids of groups.values()) if (ids.length > 1) ids.forEach((i) => uncertain.add(i));
  return [...found].flatMap(([i, sizes]) =>
    sizes.size !== 1 || uncertain.has(i)
      ? []
      : [{ src: segments[i].src, size: [...sizes][0], from: 0, to: 1 }],
  );
}
