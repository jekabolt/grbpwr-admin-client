// Scratch (6f C+D, 9 Dec): every place where a closed size's shown outline leaves its own print
// onto another stroke. Per place: why the own stroke ended, the gap along the own line, the foreign
// stroke and its class, the own stroke type, what could have told them apart. Also the jump count
// at run length >= 1 / 2 / 3 mm (the guard reports >= 3). One JSON line per file, appended.
// Usage: vite-node .leave-own.ts <snap.gz> <out.jsonl> <set-name>
import { appendFileSync, readFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { readSnapshot } from './pieces-bench-lib';
import { Session } from 'lib/pattern-import/worker/session';
import { shapeWitness } from 'lib/pattern-import/pieces/ink-contour/auto-mend';
import { ownBlankMm } from 'lib/pattern-import/pieces/stretch';
import { samples } from 'lib/pattern-import/pieces/guard/geometry';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import type { ChainSet, PtMm, Sheet, SizeRun, Style } from 'lib/pattern-import/types';

const [snapPath, outPath, setName] = process.argv.slice(2);
const t0 = Date.now();
const s = readSnapshot(readFileSync(snapPath));
const session = Object.create(Session.prototype) as Session;
Object.assign(session, deserialize(serialize(s.fields)));
const own = session as unknown as Record<string, unknown>;
for (const k of ['textSeeds', 'codeHeld', 'measureHeld', 'sizeFaces', 'faces', 'pieceSession', 'pieceKey'])
  own[k] = k === 'pieceKey' ? '' : null;
let out;
try {
  out = await session.runStage('pieces', s.input, { progress: () => {}, checkCancel: () => {} });
} catch (e) {
  appendFileSync(outPath, JSON.stringify({ set: setName, file: s.id, error: String(e).slice(0, 300) }) + '\n');
  process.exit(0);
}
const tReplay = Math.round((Date.now() - t0) / 1000);
const set = own.wallSet as ChainSet,
  run = own.run as SizeRun,
  sheet = own.sheet as Sheet | undefined;
const styles = new Map<number, Style>((sheet?.styles ?? []).map((st) => [st.id as unknown as number, st]));
const byId = new Map(set.chains.map((c) => [c.id, c]));
const labelOfClass = new Map(run.sizes.map((z) => [z.classId, z.label]));
const lab = (r: number) => run.sizes.find((z) => z.rank === r)?.label ?? '?';

// marks: 1 mm samples of every non-ignore class (size marks carry the size label), plus printed ink
type M = PtMm & { who: string; role: string; chain?: string };
const G = 3,
  grid = new Map<string, M[]>();
const add = (m: M) => {
  const k = Math.floor(m.x / G) + ',' + Math.floor(m.y / G);
  (grid.get(k) ?? grid.set(k, []).get(k)!).push(m);
};
const inkSizes = new Set<string>();
for (const l of set.printedInk ?? []) {
  const who = labelOfClass.get(l.classId);
  if (!who) continue;
  inkSizes.add(who);
  for (const line of l.lines) for (const p of line.length > 1 ? samples(line, 1, false) : line) add({ ...p, who, role: 'size' });
}
for (const cls of set.classes) {
  if (cls.role === 'ignore') continue;
  const who = cls.role === 'size' ? (labelOfClass.get(cls.id) ?? cls.sizeLabel ?? '?') : cls.role;
  if (cls.role === 'size' && inkSizes.has(who)) continue;
  for (const id of cls.chains) {
    const c = byId.get(id);
    if (!c) continue;
    for (const p of samples(c.pts, 1, c.closed)) add({ ...p, who, role: cls.role, chain: id as unknown as string });
  }
}
const near = (p: PtMm, r: number) => {
  const res: M[] = [];
  for (let x = Math.floor((p.x - r) / G); x <= Math.floor((p.x + r) / G); x++)
    for (let y = Math.floor((p.y - r) / G); y <= Math.floor((p.y + r) / G); y++)
      for (const m of grid.get(x + ',' + y) ?? []) if ((m.x - p.x) ** 2 + (m.y - p.y) ** 2 <= r * r) res.push(m);
  return res;
};
const d = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);

// own stroke type per size
const strokeType = (rank: number) => {
  const z = run.sizes.find((q) => q.rank === rank);
  const cls = z && set.classes.find((c) => c.id === z.classId);
  if (!cls) return 'no class';
  const ev = cls.evidence ?? [];
  const keyed = ev.some((e) => e.kind === 'legend-sample' || e.kind === 'ocg' || e.kind === 'layer' || e.kind === 'file');
  const declared = ev.find((e) => e.kind === 'declared-dash');
  const motif = ev.find((e) => e.kind === 'recovered-motif');
  const chains = cls.chains.map((id) => byId.get(id)).filter((c) => !!c);
  const dashedStyle = chains.some((c) => styles.get(c.style as unknown as number)?.dash?.some((v) => v > 0));
  const m = (motif && 'motif' in motif ? motif.motif : declared && 'dash' in declared ? declared.dash : null) as number[] | null;
  const dots = m ? Math.max(...m.filter((_, i) => i % 2 === 0)) <= 0.6 : false;
  const shortMany = chains.length > 0 && chains.reduce((a, c) => a + c.lengthMm, 0) / chains.length < 8;
  let type: string;
  if (set.printedInk?.some((l) => l.classId === cls.id)) type = 'pdf ink';
  else if (m) type = dots ? 'dots' : 'dash with motif';
  else if (dashedStyle || shortMany) type = 'motif not read';
  else type = 'solid';
  return (keyed ? '' : 'key not read · ') + type;
};

type Place = Record<string, unknown>;
const places: Place[] = [];
const jumps = { r1: 0, r2: 0, r3: 0, r3guard: 0 };
const types = new Map<string, number>();
for (const f of out.families)
  for (const c of f.candidates) {
    if (c.outcome !== 'closed') continue;
    const size = lab(c.rank);
    const base = c.cornerBase?.outer?.length ? 'assembly' : 'fill';
    const ring = (c.cornerBase?.outer?.length ? c.cornerBase.outer : c.outer) as PtMm[];
    if (!ring || ring.length < 3) continue;
    const st = strokeType(c.rank);
    types.set(st, (types.get(st) ?? 0) + 1);
    const pts = samples(ring, 1, true);
    const n = pts.length;
    const info = pts.map((p) => {
      const ms = near(p, 4);
      const sharedN = new Set(ms.filter((m) => d(m, p) < 0.7 && m.role === 'size').map((m) => m.who)).size;
      let dOwn = 9,
        dOther = 9,
        other: M | undefined;
      for (const m of ms) {
        const x = d(p, m);
        if (m.role === 'size' && m.who === size) dOwn = Math.min(dOwn, x);
        else if (x < dOther) (dOther = x), (other = m);
      }
      return { dOwn, dOther, other, shared: sharedN >= 3 || (other?.role === 'common' && dOther < 0.7) };
    });
    const off = info.map((q) => q.dOwn > 1.6 && q.dOther < 0.8 && !q.shared);
    if (off.every(Boolean) || !off.some(Boolean)) continue;
    const start = off.findIndex((v) => !v);
    let w0: PtMm[] | null | undefined;
    const wit = () => (w0 === undefined ? (w0 = shapeWitness(f, c) ?? null) : w0);
    const blank = ownBlankMm(set, run, c.rank, true);
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      if (!off[i] || off[(i - 1 + n) % n]) continue;
      let len = 0;
      while (off[(i + len) % n] && len < n) len++;
      // the own print on both sides: walk out until within 1.6 of own marks (max 60 mm each side)
      let back = 0,
        fwd = 0;
      while (back < 60 && info[(i - 1 - back + 2 * n) % n].dOwn > 1.6) back++;
      while (fwd < 60 && info[(i + len + fwd) % n].dOwn > 1.6) fwd++;
      const gap = len + back + fwd; // mm along the outline between the last and next own print
      const a = pts[(i - 1 - back + 2 * n) % n],
        b = pts[(i + len + fwd) % n];
      const mid = pts[(i + Math.floor(len / 2)) % n];
      const ownNear = near(mid, 14).filter((m) => m.role === 'size' && m.who === size).length;
      const fo = info[(i + Math.floor(len / 2)) % n].other;
      const edgeShared = info[(i - 1 - back + 2 * n) % n].shared || info[(i + len + fwd) % n].shared;
      const reason = !ownNear
        ? 'no own print'
        : edgeShared
          ? 'merge with common'
          : gap <= blank
            ? 'dash blank'
            : 'break longer than blank';
      const far = Math.max(...Array.from({ length: len }, (_, q) => info[(i + q) % n].dOwn));
      if (len >= 1) jumps.r1++;
      if (len >= 2) jumps.r2++;
      if (len >= 3) jumps.r3++;
      if (len >= 3 && far < 6) jumps.r3guard++;
      // real / false: against the neighbours' shape where one is built
      let verdict = 'unknown';
      const witness = wit();
      if (witness) {
        let m = Infinity;
        for (let q = 1; q < witness.length; q++) m = Math.min(m, segNearest(mid, witness[q - 1], witness[q]).d);
        verdict = m > 0.5 ? 'real' : 'false';
      }
      // what could tell them apart
      const ownChain = near(mid, 14)
        .filter((m) => m.role === 'size' && m.who === size && m.chain)
        .sort((x, y) => d(x, mid) - d(y, mid))[0];
      const sa = ownChain && styles.get(byId.get(ownChain.chain as never)?.style as unknown as number);
      const sb = fo?.chain && styles.get(byId.get(fo.chain as never)?.style as unknown as number);
      const pen: string[] = [];
      if (sa && sb) {
        if (sa.strokeRgb && sb.strokeRgb && sa.strokeRgb.some((v, q) => Math.abs(v - sb.strokeRgb![q]) > 30)) pen.push('colour');
        if (Math.abs(sa.widthMm - sb.widthMm) > 0.05) pen.push('width');
        if (sa.layer !== sb.layer) pen.push('layer');
        if (JSON.stringify(sa.dash ?? []) !== JSON.stringify(sb.dash ?? [])) pen.push('declared dash');
      }
      const z = run.sizes.find((q) => q.rank === c.rank);
      const cls = z && set.classes.find((q) => q.id === z.classId);
      const ev = cls?.evidence ?? [];
      const rhythm = ev.some((e) => e.kind === 'recovered-motif' || e.kind === 'declared-dash');
      const keyed = ev.some((e) => e.kind === 'legend-sample' || e.kind === 'ocg' || e.kind === 'layer' || e.kind === 'file');
      const by = {
        pen: pen.length ? pen.join('+') : null,
        inherit: rhythm && ownNear && reason !== 'no own print' ? gap : null,
        motifMiss: !rhythm && /motif not read/.test(st) ? 'p>4 or dev>0.3 (not split)' : null,
        nesting: !keyed && ev.some((e) => e.kind === 'nesting-order') ? true : null,
        shape: witness ? true : null,
      };
      const nothing = !by.pen && by.inherit == null && !by.motifMiss && !by.nesting && !by.shape;
      places.push({
        seed: f.seed,
        size,
        base,
        guard: (c.cornerBase?.guard ?? c.guard)?.status ?? '-',
        at: [+mid.x.toFixed(1), +mid.y.toFixed(1)],
        runMm: len,
        farMm: +far.toFixed(1),
        reason,
        gapMm: gap,
        chordMm: +d(a, b).toFixed(1),
        blankMm: +blank.toFixed(2),
        foreign: fo ? { who: fo.who, role: fo.role, mm: +info[(i + Math.floor(len / 2)) % n].dOther.toFixed(2) } : null,
        stroke: st,
        verdict,
        by: { ...by, nothing: nothing ? (reason === 'no own print' ? 'no own print' : edgeShared ? 'merge' : 'edge/other') : null },
      });
      k += len - 1;
    }
  }
appendFileSync(
  outPath,
  JSON.stringify({
    set: setName,
    file: s.id,
    sec: Math.round((Date.now() - t0) / 1000),
    replaySec: tReplay,
    strokeTypes: Object.fromEntries(types),
    ink: !!set.printedInk?.length,
    jumps,
    places,
  }) + '\n',
);
console.log('DONE', s.id, Math.round((Date.now() - t0) / 1000) + 's', JSON.stringify(jumps), 'places', places.length);
