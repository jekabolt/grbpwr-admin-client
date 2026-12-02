import type { ChainSet, PtMm, Sheet, SizeRun, PieceFamily } from '../../types';
import { segNearest } from '../geom';
import { cross, dist, sub } from '../grade/vec';
import { samples, shapeFaults, type Fault, type Mark } from './geometry';

import { readPdfLayers, type GuardPage } from './pdf-ink';

export type GuardVerdict = {
  status: 'ready' | 'held' | 'not-judged';
  issues: Fault[];
  ownShare?: number;
};

export function prepareGuard(
  sheet: Pick<Sheet, 'poses' | 'styles'>,
  set: Pick<ChainSet, 'classes' | 'chains'>,
  run: Pick<SizeRun, 'sizes'>,
  pdfInk?: ReadonlyMap<string, PtMm[][] | PtMm[]>,
) {
  const judgedSizes = new Set<string>();
  const byId = new Map(set.chains.map((c) => [c.id, c]));
  const labels = new Map(run.sizes.map((s) => [s.classId, s.label]));
  const grid = new Map<number, Map<number, Mark[]>>();
  const seen = new Map<string, Mark>();
  function addMark(p: PtMm, size: string, stroke?: PtMm[]) {
    const key = size + '|' + Math.round(p.x * 10) + '|' + Math.round(p.y * 10);
    const existing = seen.get(key);
    if (existing) {
      if (existing.stroke !== stroke) delete existing.stroke;
      return;
    }
    const mark: Mark = stroke ? { ...p, size, stroke } : { ...p, size };
    seen.set(key, mark);
    const x = Math.floor(p.x / 3),
      y = Math.floor(p.y / 3);
    let col = grid.get(x);
    if (!col) {
      col = new Map();
      grid.set(x, col);
    }
    let bucket = col.get(y);
    if (!bucket) {
      bucket = [];
      col.set(y, bucket);
    }
    bucket.push(mark);
  }
  for (const cls of set.classes) {
    const size = labels.get(cls.id) ?? cls.sizeLabel;
    if (cls.role !== 'size' || !size) continue;
    const native = pdfInk?.get(size);
    if (native) {
      if (native.some((s) => !Array.isArray(s) || s.length > 0)) judgedSizes.add(size);
      for (const sample of native) {
        if (!Array.isArray(sample)) {
          addMark(sample, size);
          continue;
        }
        for (const p of sample) addMark(p, size, sample.length >= 3 ? sample : undefined);
      }
      continue;
    }
    const sample = cls.evidence.find((e) => e.kind === 'legend-sample');
    const chain = sample?.kind === 'legend-sample' && byId.get(sample.chain);
    if (
      !pdfInk &&
      (cls.evidence.some((e) => e.kind === 'declared-dash' && e.dash.some((v) => v > 0)) ||
        (chain && sheet.styles[chain.style]?.dash?.some((v) => v > 0)))
    )
      judgedSizes.add(size);
    for (const id of cls.chains) {
      const c = byId.get(id);
      if (!c) continue;
      for (const p of samples(c.pts, 1, c.closed)) {
        addMark(p, size);
      }
    }
  }
  const near = (p: PtMm, r: number) => {
    const marks: Mark[] = [];
    for (let x = Math.floor((p.x - r) / 3); x <= Math.floor((p.x + r) / 3); x++) {
      const col = grid.get(x);
      if (!col) continue;
      for (let y = Math.floor((p.y - r) / 3); y <= Math.floor((p.y + r) / 3); y++)
        for (const m of col.get(y) ?? [])
          if ((m.x - p.x) ** 2 + (m.y - p.y) ** 2 <= r * r) marks.push(m);
    }
    return marks;
  };
  const covered = (p: PtMm) =>
    sheet.poses.some(({ toSheet: t, widthMm, heightMm }) => {
      const dx = p.x - t.e,
        dy = p.y - t.f,
        det = t.a * t.d - t.b * t.c;
      const x = (t.d * dx - t.c * dy) / det,
        y = (t.a * dy - t.b * dx) / det;
      return x > 3 && y > 3 && x < widthMm - 3 && y < heightMm - 3;
    });
  const shared = (p: PtMm, marks: Mark[]) =>
    new Set(marks.filter((m) => dist(m, p) < 0.7).map((m) => m.size)).size >= 3;
  return (ring: readonly PtMm[], size: string): GuardVerdict => {
    const unknown: GuardVerdict = { status: 'not-judged', issues: [] };
    if (!judgedSizes.has(size) || ring.length < 3) return unknown;
    const pts = samples(ring, 1, true),
      issues: Fault[] = [];
    let judged = 0,
      own = 0,
      outside = 0,
      firstBare: PtMm | undefined;
    let jump: { at: PtMm; mm: number; far: number } | undefined;
    function finishJump() {
      if (jump && jump.mm >= 3 && jump.far < 6)
        issues.push({ kind: 'jump', at: jump.at, mm: jump.mm });
      jump = undefined;
    }
    for (const p of pts) {
      if (!covered(p)) {
        outside++;
        finishJump();
        continue;
      }
      const marks = near(p, 4);
      if (shared(p, marks)) {
        finishJump();
        continue;
      }
      judged++;
      let distance = 9,
        other = 9;
      for (const m of marks) {
        if (m.size === size) distance = Math.min(distance, dist(p, m));
        else other = Math.min(other, dist(p, m));
      }
      if (distance > 1.6) {
        const far = near(p, 14).filter((m) => m.size === size);
        const a = far.reduce<Mark | undefined>(
          (best, m) => (!best || dist(p, m) < dist(p, best) ? m : best),
          undefined,
        );
        if (a)
          for (const b of far) {
            const l = dist(a, b);
            if (l <= 1 || l >= 14) continue;
            distance = Math.min(distance, segNearest(p, a, b).d);
            const lateral = Math.abs(cross(sub(b, a), sub(p, a))) / l;
            if (lateral < 0.5 && dist(p, a) <= 12) distance = Math.min(distance, lateral);
          }
      }
      if (distance <= 1.6) own++;
      else firstBare ??= p;
      if (distance > 1.6 && other < 0.8) {
        jump ??= { at: p, mm: 0, far: 0 };
        jump.mm++;
        jump.far = Math.max(jump.far, distance);
      } else finishJump();
    }
    if (judged < 30 || outside > 0.2 * pts.length) return unknown;
    finishJump();
    const ownShare = Number((own / judged).toFixed(4));
    if (ownShare < 0.9 && firstBare) issues.push({ kind: 'own', at: firstBare });
    // Shared ink cannot establish size ownership, but still supports a shape check.
    for (const fault of shapeFaults(ring, near, size)) {
      if (covered(fault.at)) issues.push(fault);
    }
    return { status: issues.length ? 'held' : 'ready', issues, ownShare };
  };
}

export function judgePdfFamilies(
  families: PieceFamily[],
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  checkCancel: () => void,
): PieceFamily[] {
  const labelsByClass = new Map(run.sizes.map((s) => [s.classId, s.label]));
  const ink = set.printedInk
    ? new Map(
        set.printedInk.flatMap((layer) => {
          const size = labelsByClass.get(layer.classId);
          return size ? [[size, layer.lines] as const] : [];
        }),
      )
    : readPdfLayers(pages, sheet, set, run);
  const judge = ink.size
    ? prepareGuard(sheet, set, run, ink)
    : () => ({ status: 'not-judged', issues: [] }) as GuardVerdict;
  const labels = new Map(run.sizes.map((s) => [s.rank, s.label]));
  return families.map((f) => {
    checkCancel();
    return {
      ...f,
      candidates: f.candidates.map((c) =>
        c.outcome === 'closed' ? { ...c, guard: judge(c.outer, labels.get(c.rank) ?? '') } : c,
      ),
    };
  });
}
