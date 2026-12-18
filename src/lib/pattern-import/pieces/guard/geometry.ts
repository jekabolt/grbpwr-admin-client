import type { PtMm } from '../../types';
import { segNearest } from '../geom';
import { cross, dist, dot, len, sub } from '../grade/vec';

export type Mark = PtMm & { size: string; stroke?: PtMm[] };
export type Near = (p: PtMm, radius: number) => Mark[];
export type Fault = {
  kind: 'corner_miss' | 'corner_over' | 'corner_blind' | 'spur' | 'jog' | 'jump' | 'own';
  at: PtMm;
  mm?: number;
};

/** A fault in the operator's few words (the review list and a refused section say the same). */
export const faultWords: Record<Fault['kind'], string> = {
  corner_miss: 'missed corner',
  corner_over: 'corner overshoot',
  corner_blind: 'verify size at corner',
  jump: 'on another size',
  own: 'verify stroke ownership',
  spur: 'sharp turns',
  jog: 'sideways step',
};
export const describeFault = (f: Fault) =>
  `${faultWords[f.kind]}${f.mm != null ? ` ${f.mm.toFixed(2)} mm` : ''} at (${f.at.x.toFixed(1)}, ${f.at.y.toFixed(1)})`;

// Keep every source vertex. The frozen measure divides each segment independently.
export function samples(line: readonly PtMm[], step: number, closed: boolean) {
  const out: PtMm[] = [];
  for (let i = 0; i < line.length - (closed ? 0 : 1); i++) {
    const a = line[i],
      b = line[(i + 1) % line.length],
      n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let j = 0; j < n; j++)
      out.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
  }
  if (!closed && line.length) out.push(line[line.length - 1]);
  return out;
}

export function fitLine(points: PtMm[]) {
  const n = points.length;
  const o = points.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n }), { x: 0, y: 0 });
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const p of points) {
    const d = sub(p, o);
    xx += d.x * d.x;
    xy += d.x * d.y;
    yy += d.y * d.y;
  }
  const theta = Math.atan2(2 * xy, xx - yy) / 2;
  return { o, d: { x: Math.cos(theta), y: Math.sin(theta) } };
}

function spansSide(points: PtMm[]) {
  return (
    points.length >= 3 && points.some((p, i) => points.some((q, j) => j > i && dist(p, q) >= 4))
  );
}

// A short part of a crossing can fall inside the fit band. Only discount it
// when a separate straight printed stroke establishes the side's axis.
function excludeCrossingStrokes(points: Mark[], origin: PtMm, direction: PtMm): Mark[] {
  const groups = new Map<PtMm[], Mark[]>();
  for (const point of points) {
    if (!point.stroke) continue;
    const group = groups.get(point.stroke);
    if (group) group.push(point);
    else groups.set(point.stroke, [point]);
  }
  const axes = [...groups].flatMap(([stroke, inside]) =>
    spansSide(inside) && stroke.every((p) => Math.abs(cross(direction, sub(p, origin))) <= 0.3)
      ? [fitLine(inside)]
      : [],
  );
  if (!axes.length) return points;
  const rejected = new Set<PtMm[]>();
  for (const [stroke, inside] of groups) {
    if (spansSide(inside) || stroke.some((p) => dist(p, inside[0]) > 15)) continue;
    // The local stroke has to extend beyond both edges of every corroborated
    // side's band. Preserve short dots, ambiguous overlaps and long paths.
    if (
      axes.every((axis) => {
        const offset = (p: PtMm) => cross(axis.d, sub(p, axis.o));
        return stroke.some((p) => offset(p) < -0.8) && stroke.some((p) => offset(p) > 0.8);
      })
    )
      rejected.add(stroke);
  }
  return points.filter((p) => !p.stroke || !rejected.has(p.stroke));
}

/** The corner check's side: own marks from 1.5 to CORNER_ARM_MM along it from the vertex, within
 *  CORNER_BAND_MM of its axis, fitted into the side's line. */
export const CORNER_ARM_MM = 15;
export const CORNER_BAND_MM = 0.8;

/** A cut corner further than this from the vertex its own sides meet at is an overshoot: the
 *  owner's cut tolerance (7 Dec, `CUT_TOLERANCE_MM`; it was 1 mm). Leah FAC_L_B 00: the fill ran
 *  0.87 mm past a vertex printed as a tick and the guard said «ready». */
export const CORNER_OVER_MM = 0.5;

type RingAt = (i: number) => PtMm;
function corner(at: RingAt, i: number, near: Near, size: string): Fault | undefined {
  const c = at(i),
    ink = near(c, 16);
  const legs = [];
  for (const sign of [-1, 1]) {
    const leg = Array.from({ length: 24 }, (_, j) => at(i + sign * (5 + j)));
    const { o, d } = fitLine(leg);
    if (dot(sub(leg[23], c), d) < 0) {
      d.x *= -1;
      d.y *= -1;
    }
    const band = (m: Mark, width: number) => {
      const along = dot(sub(m, c), d);
      return along > 1.5 && along < CORNER_ARM_MM && Math.abs(cross(d, sub(m, o))) < width;
    };
    let pts = ink.filter((m) => m.size === size && band(m, CORNER_BAND_MM));
    if (!spansSide(pts)) {
      pts = ink.filter((m) => band(m, 0.5));
      if (pts.length < 8 || new Set(pts.map((m) => m.size)).size < 3 || !spansSide(pts))
        return { kind: 'corner_blind', at: c };
    } else pts = excludeCrossingStrokes(pts, o, d);
    legs.push(fitLine(pts));
  }
  const [a, b] = legs,
    den = cross(a.d, b.d);
  if (Math.abs(den) < Math.sin(Math.PI / 9)) return;
  const t = cross(sub(b.o, a.o), b.d) / den;
  const v = { x: a.o.x + t * a.d.x, y: a.o.y + t * a.d.y };
  if (dist(v, c) > 8) return;
  let miss = Infinity,
    over = 0;
  for (let j = -30; j < 30; j++) miss = Math.min(miss, segNearest(v, at(i + j), at(i + j + 1)).d);
  let far = c;
  for (let j = -8; j <= 8; j++) {
    const o = dist(v, at(i + j)) - Math.abs(j) * 0.5;
    if (o > over) [over, far] = [o, at(i + j)];
  }
  if (Number(miss.toFixed(2)) >= 0.3) return { kind: 'corner_miss', at: v, mm: miss };
  // The cut point furthest past the fitted vertex lies on its own print: the cut is on the drawn
  // corner and the fit is off (Georgina 00 0/11: a short bar across a sharp printed vertex tilts a
  // side's fit 0.68 mm away from it). Leah FAC_L_B 00: the overshoot point is off the print.
  if (Number(over.toFixed(2)) >= CORNER_OVER_MM && !onOwnStroke(far, ink, size))
    return { kind: 'corner_over', at: v, mm: over };
}

function onOwnStroke(p: PtMm, ink: readonly Mark[], size: string) {
  const seen = new Set<PtMm[]>();
  for (const m of ink) {
    if (m.size !== size) continue;
    if (dist(m, p) <= 0.25) return true;
    const s = m.stroke;
    if (!s || seen.has(s)) continue;
    seen.add(s);
    for (let k = 1; k < s.length; k++) if (segNearest(p, s[k - 1], s[k]).d <= 0.25) return true;
  }
  return false;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

// Keep the actual tested corner on the specific ring. The extrapolated fault
// position may be nearer a different branch of the outline.
export const cornerOrigins = new WeakMap<Fault, { ring: readonly PtMm[]; index: number }>();

export function shapeFaults(ring: readonly PtMm[], near: Near, size: string) {
  const pts = samples(ring, 0.5, true),
    n = pts.length;
  const at = (i: number) => pts[wrap(i, n)];
  const turn = (i: number, k: number) => {
    const a = sub(at(i), at(i - k)),
      b = sub(at(i + k), at(i));
    const delta = Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x);
    return Math.atan2(Math.sin(delta), Math.cos(delta));
  };
  const faults: Fault[] = [];
  if (n >= 80) {
    const turns = pts
      .map((_, i) => ({ i, angle: Math.abs(turn(i, 6)) }))
      .filter((t) => t.angle >= Math.PI / 6)
      .sort((a, b) => b.angle - a.angle);
    const used = new Uint8Array(n);
    for (const { i } of turns) {
      if (used[i]) continue;
      for (let j = -16; j <= 16; j++) used[wrap(i + j, n)] = 1;
      const issue = corner(at, i, near, size);
      if (issue) {
        if (issue.kind === 'corner_miss' || issue.kind === 'corner_over')
          cornerOrigins.set(issue, { ring, index: i });
        faults.push(issue);
      }
    }
  }
  const turns = pts.map((_, i) => turn(i, 2));
  const peaks = turns
    .map((_, i) => i)
    .filter(
      (i) =>
        Math.abs(turns[i]) > Math.PI / 6 &&
        [-2, -1, 1, 2].every((j) => Math.abs(turns[i]) >= Math.abs(turns[wrap(i + j, n)])),
    );
  let last = -99;
  for (let a = 0; a < peaks.length; a++) {
    const group = peaks.slice(a, a + 6).filter((q) => q - peaks[a] <= 16);
    if (
      group.length >= 3 &&
      peaks[a] - last > 16 &&
      group.some((q) => turns[q] * turns[group[0]] < 0)
    ) {
      faults.push({ kind: 'spur', at: at(group[1]) });
      last = group[group.length - 1];
    }
  }
  return faults.concat(jogs(ring));
}

function jogs(ring: readonly PtMm[]): Fault[] {
  const pts = samples(ring, 0.25, true),
    n = pts.length;
  if (n < 96) return [];
  const at = (i: number) => pts[wrap(i, n)];
  const offsets: { i: number; mm: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = at(i - 24),
      b = at(i - 8),
      c = at(i + 8),
      d = at(i + 24);
    const ab = sub(b, a),
      cd = sub(d, c),
      la = len(ab),
      lb = len(cd);
    if (Math.min(la, lb) < 3.6 || dot(ab, cd) / (la * lb) < Math.cos((8 * Math.PI) / 180)) continue;
    const mid = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
    const mm = Math.abs(cross(ab, sub(mid, a))) / la;
    if (mm < 1) continue;
    let straight = true;
    for (let k = 8; k <= 24 && straight; k += 2)
      straight = segNearest(at(i - k), a, b).d <= 0.15 && segNearest(at(i + k), c, d).d <= 0.15;
    if (straight) offsets.push({ i, mm });
  }
  const kept: typeof offsets = [];
  for (const o of offsets.sort((a, b) => b.mm - a.mm || b.i - a.i)) {
    if (kept.every((k) => Math.min(Math.abs(k.i - o.i), n - Math.abs(k.i - o.i)) > 32))
      kept.push(o);
  }
  return kept.map(({ i, mm }) => ({ kind: 'jog', at: at(i), mm }));
}

/** The reach of `acrossOwnMarks`: how far apart two marks of one size still span one printed line. */
export const OWN_SPAN = { reachMm: 14, minMm: 1, lateralMm: 0.5, alongMm: 12, turnMm: 2 } as const;

/**
 * A point off the size's marks, measured across them: the nearest mark `a` and every other mark
 * `b` of the size within reach span one printed line — the blank of a dash near a corner, the
 * stretch between two glyphs. The point's distance is to the segment a–b, or — within
 * `lateralMm` of the line through them and `alongMm` of `a` — to that line (a corner built past
 * the last mark) — only where the print ends at `a`: a mark of the size off that line within
 * `turnMm` beyond `a` means the print turns there (a corner drawn as a tick), and a cut carried on
 * past it is off the print (Leah FAC_L_B 00, 0.87 mm). `far` are the size's marks within
 * `reachMm` of `p`. The Pieces guard and the
 * written file's G4 / G22 read a cut across a blank by this one measure. undefined = no span.
 */
export function acrossOwnMarks(
  p: PtMm,
  far: readonly PtMm[],
): { d: number; span: [PtMm, PtMm] } | undefined {
  let a: PtMm | undefined;
  for (const m of far) if (!a || dist(p, m) < dist(p, a)) a = m;
  if (!a) return undefined;
  let best: { d: number; span: [PtMm, PtMm] } | undefined;
  for (const b of far) {
    const l = dist(a, b);
    if (l <= OWN_SPAN.minMm || l >= OWN_SPAN.reachMm) continue;
    const d = segNearest(p, a, b).d;
    if (!best || d < best.d) best = { d, span: [a, b] };
    const lateral = Math.abs(cross(sub(b, a), sub(p, a))) / l;
    if (lateral < OWN_SPAN.lateralMm && dist(p, a) <= OWN_SPAN.alongMm && lateral < best.d) {
      // the foot of p on the line through a and b: the span runs from a to it
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l);
      if (t < 0 && turnsAt(a, b, far)) continue;
      best = {
        d: lateral,
        span: [a, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }],
      };
    }
  }
  return best;
}

/** The print turns at `a` going away from `b` (a corner drawn as a tick): a mark `m` beyond `a`
 *  (within `turnMm`) off the line through `b` and `a`, and a further mark on the ray from `a`
 *  through `m` — the other side starts at `a` itself. Where each side ends in its own mark and
 *  the vertex is not printed, the other side's line misses `a`, and the side is still carried on. */
function turnsAt(a: PtMm, b: PtMm, marks: readonly PtMm[]) {
  const l = dist(a, b),
    out = { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
  return marks.some((m) => {
    const r = sub(m, a),
      rl = len(r);
    if (rl > OWN_SPAN.turnMm || dot(r, out) <= 0.1 || Math.abs(cross(out, r)) < OWN_SPAN.lateralMm)
      return false;
    const u = { x: r.x / rl, y: r.y / rl };
    return marks.some((n) => {
      const q = sub(n, a);
      return dot(q, u) > rl + OWN_SPAN.minMm && Math.abs(cross(u, q)) < OWN_SPAN.lateralMm;
    });
  });
}
