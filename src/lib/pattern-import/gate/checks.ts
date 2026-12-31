// G1–G13 + G15 (08-CONTRACT §5; G15 = F14b, Codex C1) + G16–G18 (A8 safety net). Each check is a pure function of the gate
// context and returns one (rarely two) GateCheck naming the blocks it failed.

import type { PieceDTO } from 'lib/nesting/types';
import type {
  ChromeLine,
  ConversionManifest,
  DerivedEdge,
  DerivedEdgeAudit,
  DerivedEdgeKind,
  GateCheck,
  GateCheckId,
  GatePlace,
  GateExpectation,
  GrainFeature,
  IdentityGeometry,
  ManifestBlock,
  PieceSizeSpec,
  PieceSpec,
  PtMm,
  ReadManifestFn,
  RoundTrip,
} from '../types';
import { GRAIN_OUTSIDE, PATIMPORT, placeWords } from '../types';
import { SPIKE_GATE_TURN_DEG, SPIKE_GATE_WIDTH_MM, findSpikes } from '../spikes';
import {
  SegmentIndex,
  applyAffine,
  areaOf,
  bboxOf,
  closestOnPolyline,
  dist,
  hullRatio,
  polylineLength,
  quantile,
  reflection,
  sampleAlong,
} from '../write/geom';
import { num } from '../write/format';
import { LAYERS, continuityOfBlock } from '../write/manifest-build';
import { FACING_BRIDGE_MM } from '../pieces/bridges';
import {
  GRAIN_BARB_BACK_MM,
  GRAIN_BARB_SIDE_MM,
  GRAIN_SHAFT_MM,
  UNI_TOKEN,
  blockNameOf,
} from '../write/plan';
import { identityProblem } from '../manifest/identity';
import { cutPrint } from './confirm';
import { OWN_SPAN, acrossOwnMarks } from '../pieces/guard/geometry';
import { ringSelfHits } from './simple-ring';
import { f0Off } from '../pieces/identity';
import { sameDxfRankOutline, SIZE_RUN, sizeRunProblems } from '../pieces/gfit/silent';
import { GFIT_REPAIR } from '../pieces/gfit/repair';
import { foldShapeIssue } from '../semantics/fold';
import {
  GRAIN_INSIDE_TOL_MM,
  GRAIN_PROPOSAL_MIN_MM,
  grainOutsideMm,
  pointOnRings,
} from '../semantics/grain-inside';
import { drillMarkKey, drillMarkKeyOf, drillMarkOf } from './drill-mark';
import { MITER_LIMIT, hullPocketBlocks, hullPocketsOn, parallelMeasure } from '../semantics/offset';
import { glyphCellKey, undashed } from '../semantics/glyphs';
import { samePrintedCurve } from '../pieces/printed-cut-curves';
import { supportedPassage, type ChromeSupport } from './chrome-support';
import { CHROME_GATE, ChromeIndex, hairpins, onChrome } from './chrome';
import type { RawDxf, RawEntity } from './reader';
import { contourMm } from './roundtrip';
import type { CardBlockRules } from './rules';

export type BlockInfo = {
  block: string;
  mb: ManifestBlock;
  spec: PieceSpec | null;
  size: PieceSizeSpec | null;
};

export type GateCtx = {
  text: string;
  expect: GateExpectation;
  rules: CardBlockRules;
  read: ReadManifestFn;
  rt: RoundTrip | null;
  rtError: string | null;
  raw: RawDxf | null;
  rawError: string | null;
  m: ConversionManifest;
  sizeBare: Set<string>;
  isSize: (t: string) => boolean;
  specById: Map<string, PieceSpec>;
  blocks: BlockInfo[];
  /** Card-parser contours per block (mm, absolute) by layer. */
  contours: Map<string, Map<string, PtMm[]>>;
  rtByBlock: Map<string, PieceDTO[]>;
};

const ci = (s: string) => s.trim().toLowerCase();
const fmt = (v: number, d = 3) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);

function check(
  id: GateCheckId,
  failed: string[],
  severity: GateCheck['severity'],
  note: string,
  value: GateCheck['value'] = null,
  threshold: GateCheck['threshold'] = null,
): GateCheck {
  return {
    id,
    ok: failed.length === 0,
    severity,
    value,
    threshold,
    blocks: [...new Set(failed)].sort(),
    note,
  };
}

/** The worst point of a block's failure, placed in the box of its written line. */
/**
 * The stretches of a closed ring's samples over `limit` (−1 = not measured, a break), each by
 * the index of its worst sample, worst first. A stretch across the ring's seam is one.
 */
export function overRuns(dev: readonly number[], limit: number): number[] {
  const n = dev.length;
  const isOver = (i: number) => dev[i] > limit;
  if (!n || !dev.some((_, i) => isOver(i))) return [];
  // start just after a sample not over the limit, so no stretch is cut at the seam
  const start = dev.every((_, i) => isOver(i)) ? 0 : (dev.findIndex((_, i) => !isOver(i)) + 1) % n;
  const worst: number[] = [];
  let cur = -1;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (isOver(i)) {
      if (cur < 0 || dev[i] > dev[cur]) cur = i;
    } else if (cur >= 0) {
      worst.push(cur);
      cur = -1;
    }
  }
  if (cur >= 0) worst.push(cur);
  return worst.sort((a, b) => dev[b] - dev[a]);
}

export function placeOf(
  block: string,
  ring: readonly PtMm[] | undefined,
  p: PtMm,
  mm: number | null,
  what: string,
): GatePlace {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  let rel: [number, number] = [0.5, 0.5];
  if (ring?.length) {
    const xs = ring.map((q) => q.x);
    const ys = ring.map((q) => q.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    rel = [r2(x1 > x0 ? (p.x - x0) / (x1 - x0) : 0.5), r2(y1 > y0 ? (p.y - y0) / (y1 - y0) : 0.5)];
  }
  return {
    block,
    at: [r1(p.x), r1(p.y)],
    rel,
    mm: mm != null && Number.isFinite(mm) ? r1(mm) : null,
    what,
  };
}

export function buildCtx(
  base: Omit<
    GateCtx,
    'sizeBare' | 'isSize' | 'specById' | 'blocks' | 'contours' | 'rtByBlock' | 'm'
  >,
): GateCtx {
  const { expect, rules, rt } = base;
  const sizeBare = new Set([...expect.sizeTokens].map((t) => rules.bareToken(t)));
  const isSize = (t: string) => sizeBare.has(rules.bareToken(t));
  const specById = new Map(expect.pieces.map((p) => [p.identity, p]));
  const m = expect.manifest;
  const blocks: BlockInfo[] = m.blocks.map((mb) => {
    const spec = specById.get(mb.identity) ?? null;
    let size: PieceSizeSpec | null = null;
    if (spec) {
      const sizes = spec.ungraded
        ? [...spec.sizes].sort((a, b) => a.rank - b.rank).slice(0, 1)
        : spec.sizes;
      size = sizes.find((s) => blockNameOf(spec, s) === mb.block) ?? null;
    }
    return { block: mb.block, mb, spec, size };
  });
  const contours = new Map<string, Map<string, PtMm[]>>();
  const rtByBlock = new Map<string, PieceDTO[]>();
  for (const p of rt?.pieces ?? []) {
    const b = p.blockName ?? '';
    const list = rtByBlock.get(b) ?? [];
    list.push(p);
    rtByBlock.set(b, list);
    const byLayer = contours.get(b) ?? new Map<string, PtMm[]>();
    if (p.layer && !byLayer.has(p.layer)) byLayer.set(p.layer, contourMm(p));
    contours.set(b, byLayer);
  }
  return { ...base, m, sizeBare, isSize, specById, blocks, contours, rtByBlock };
}

const rawOf = (ctx: GateCtx, block: string): RawEntity[] => ctx.raw?.blocks.get(block) ?? [];

/** STAGE 5: the fingerprint of a block's written cut (raw layer-1 rings); null = no cut there. */
export function writtenCutPrint(ctx: GateCtx, block: string): string | null {
  const rings = onLayer(rawOf(ctx, block), LAYERS.cut)
    .filter((e) => (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed)
    .map((e) => e.pts);
  return rings.length ? cutPrint(rings) : null;
}
/**
 * Stage 2 item 4: the fingerprint of a block's written cut AND seam — a G6 confirmation is of the
 * pair, so a changed cut or a changed seam asks again.
 */
export function writtenPairPrint(ctx: GateCtx, block: string): string | null {
  const cut = writtenCutPrint(ctx, block);
  if (!cut) return null;
  const seam = onLayer(rawOf(ctx, block), LAYERS.seam)
    .filter((e) => (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed)
    .map((e) => e.pts);
  return seam.length ? `${cut}+${cutPrint(seam)}` : cut;
}
const onLayer = (ents: RawEntity[], layer: string) => ents.filter((e) => e.layer === layer);
const rawCut = (ctx: GateCtx, block: string): PtMm[] | null =>
  onLayer(rawOf(ctx, block), LAYERS.cut).find(
    (e) => (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed,
  )?.pts ?? null;
/** A drill square or a button circle (gate/drill-mark.ts) — anything else on layer 8 is a line. */
const isDrill = (e: RawEntity) => drillMarkOf(e) !== null;
const isPoly = (e: RawEntity) => e.type === 'LWPOLYLINE' || e.type === 'POLYLINE';
/**
 * A source DXF's own grain arrow (its layer, its author) is a fixed-length marker laid through the
 * piece's box, not fitted to its outline: on a crescent (CLO's collar stand, neckband) the box's
 * middle is in the bay, and the 180 mm shaft crosses the piece at its ends only. Such an arrow is
 * on its piece when its middle is, or when at least this much of the shaft runs on the piece — the
 * length below which a line is no grainline to lay a piece by. An arrow clicked beside the piece
 * (nothing of it on the piece) still fails.
 */
const GRAIN_THROUGH_MIN_MM = GRAIN_PROPOSAL_MIN_MM;
const drawnGrain = (g: GrainFeature | null | undefined): boolean =>
  !!g && g.origin !== 'operator' && (g.evidence ?? []).includes('dxf-layer');
/** The arrow a→b lies on the ring: its middle is on it, or (a drawn arrow) enough of it runs on it. */
const grainOnRing = (a: PtMm, b: PtMm, ring: readonly PtMm[], drawn: boolean) => {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (pointOnRings(mid, [ring])) return { ok: true, throughMm: NaN };
  const throughMm = dist(a, b) - grainOutsideMm(a, b, [ring]);
  return { ok: drawn && throughMm >= GRAIN_THROUGH_MIN_MM, throughMm };
};

// ── G1 ─────────────────────────────────────────────────────────────────────────────────────

export function g1(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  if (!ctx.rt) {
    return check(
      'G1-roundtrip',
      ['*'],
      'block',
      `card parser threw: ${ctx.rtError}`,
      null,
      'exact',
    );
  }
  if (ctx.rt.failedFiles) notes.push(`failedFiles ${ctx.rt.failedFiles}`);
  if (ctx.rt.skippedBlocks) notes.push(`skippedBlocks ${ctx.rt.skippedBlocks}`);
  if (ctx.rt.failedFiles || ctx.rt.skippedBlocks) failed.push('*');
  const want = new Set(ctx.m.blocks.map((b) => ci(b.block)));
  const got = new Set(ctx.rt.blockNames.map(ci));
  const missing = ctx.m.blocks.filter((b) => !got.has(ci(b.block))).map((b) => b.block);
  const extra = ctx.rt.blockNames.filter((b) => !want.has(ci(b)));
  if (missing.length) notes.push(`not in file: ${missing.join(', ')}`);
  if (extra.length) notes.push(`not in manifest: ${extra.join(', ')}`);
  failed.push(...missing, ...extra);
  const ppgOf = new Map(ctx.m.pieces.map((p) => [ci(p.identity), p.piecesPerGarment]));
  for (const { block, mb } of ctx.blocks) {
    const layers = ctx.contours.get(block);
    if (!layers?.has(LAYERS.cut)) {
      failed.push(block);
      notes.push(`${block}: no closed contour on layer 1`);
    }
    // W1: the card counts a piece by its cut-layer contours (one per instance). One INSERT per block
    // + the AAMA `QUANTITY:` label must read back as exactly × per garment — not 1, not N×N.
    const ppg = Math.max(1, Math.floor(ppgOf.get(ci(mb.identity)) ?? 1));
    const read = (ctx.rtByBlock.get(block) ?? []).filter((p) => p.layer === LAYERS.cut).length;
    if (layers?.has(LAYERS.cut) && read !== ppg) {
      failed.push(block);
      notes.push(`${block}: the card reads ×${read}, the piece is cut ×${ppg} per garment`);
    }
    // K1 obligation 13: layers 14 and 1 always as a pair (no seam = the card adds allowance again).
    if (!mb.hasSeam) {
      failed.push(block);
      notes.push(`${block}: manifest has no seam line (layers 1+14 must be a pair)`);
    } else if (!layers?.has(LAYERS.seam)) {
      failed.push(block);
      notes.push(`${block}: no closed contour on layer 14`);
    }
  }
  if (ctx.rt.warnings.length) notes.push(`parser: ${ctx.rt.warnings.join(' | ')}`);
  return check(
    'G1-roundtrip',
    failed,
    'block',
    notes.join('; ') || 'parser reads every block with layers 1 and 14',
    ctx.rt.pieces.length,
    'exact',
  );
}

// ── G2 (unit probe, computed once per process by index.ts) ─────────────────────────────────

export function g2From(errMm: number | null, note: string): GateCheck {
  const ok = errMm != null && errMm <= PATIMPORT.squareTolMm;
  return {
    id: 'G2-square',
    ok,
    severity: 'block',
    value: errMm == null ? null : fmt(errMm, 4),
    threshold: PATIMPORT.squareTolMm,
    blocks: ok ? [] : ['SQ_UNI'],
    note,
  };
}

// ── G3 / G4 ────────────────────────────────────────────────────────────────────────────────

/** Which written line the walls describe: the drawn line (seam meaning → layer 14). */
function linesFor(ctx: GateCtx, b: BlockInfo): { line: PtMm[] | null; layer: string } {
  const layer = b.spec?.allowance.meaning === 'seam' ? LAYERS.seam : LAYERS.cut;
  return { line: ctx.contours.get(b.block)?.get(layer) ?? null, layer };
}

/**
 * G3/G4 measure the written line against SOURCE geometry only (F14b, Codex C1): `wallsByBlock`
 * holds drawn chains, never a bridge or band cut. `derivedOk` = the derived edges G15 passed, per
 * block: where the written line runs on one, G4 also measures against the tick THAT edge runs
 * along (`along`, IR — only a band cut G15 found carried keeps it), and what is still off every
 * drawn line there — the part G15 bounded — is left out of G4's distances and named in the note.
 * Nothing else is excused; G3 is untouched.
 */
/**
 * The size's own print for a block, as G4 and G22 measure by it: its ink layer with the blanks of
 * its dash (`ownPrintByBlock`), and the spans between two of its marks the written line runs
 * across — the Pieces guard's own measure (`acrossOwnMarks`), so a cut the guard read as lying on
 * its print is not read off it here. A span counts where the line is within G4's max of it.
 * PATIMPORT_OWN_PRINT=off | ink switches the print or the spans off (measurement runs only).
 */
export function ownPrintOfBlock(ctx: GateCtx, block: string, line: readonly PtMm[]): PtMm[][] {
  const mode = typeof process !== 'undefined' ? process.env?.PATIMPORT_OWN_PRINT : undefined;
  const print = mode === 'off' ? [] : ctx.expect.ownPrintByBlock?.[block] ?? [];
  if (!print.length || mode === 'ink' || line.length < 3) return print;
  return [...print, ...ownSpans(line, print)];
}

/** The spans between the print's marks that `line` crosses off the print (see `acrossOwnMarks`). */
export function ownSpans(line: readonly PtMm[], print: readonly PtMm[][]): PtMm[][] {
  const max = PATIMPORT.hausdorffMaxMm;
  const cell = OWN_SPAN.reachMm;
  const grid = new Map<string, PtMm[]>();
  for (const l of print)
    for (const p of l) {
      const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
      const bucket = grid.get(k);
      if (bucket) bucket.push(p);
      else grid.set(k, [p]);
    }
  const idx = new SegmentIndex(
    print.map((w) => ({ pts: w, closed: false })),
    5,
  );
  const out = new Map<string, PtMm[]>();
  for (const p of sampleAlong(line, true, 0.5)) {
    if (idx.nearest(p, max) <= max) continue;
    const cx = Math.floor(p.x / cell);
    const cy = Math.floor(p.y / cell);
    const far: PtMm[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const m of grid.get(`${cx + dx},${cy + dy}`) ?? [])
          if (Math.hypot(m.x - p.x, m.y - p.y) <= cell) far.push(m);
    const hit = acrossOwnMarks(p, far);
    if (!hit || hit.d > max) continue;
    const [a, b] = hit.span;
    out.set(`${a.x.toFixed(2)},${a.y.toFixed(2)},${b.x.toFixed(2)},${b.y.toFixed(2)}`, [a, b]);
  }
  return [...out.values()];
}

export function g3g4(
  ctx: GateCtx,
  derivedOk: ReadonlyMap<string, readonly DerivedEdge[]> = new Map(),
): GateCheck[] {
  const snap = PATIMPORT.snapMm;
  const p95Max = ctx.expect.hausdorffP95Mm;
  // (iii) G4-shared rows: the samples a declared shared line explained, per block
  const sharedPlaces: GatePlace[] = [];
  const sharedBlocks: string[] = [];
  const hard: string[] = [];
  const soft: string[] = [];
  const unverified: string[] = [];
  /** Of `unverified`: the cut is an outline that replaced the fill — its walls are not its own. */
  const byOperator: string[] = [];
  const byGrade: string[] = [];
  const hd: string[] = [];
  let worstCov = 1;
  let worstP95 = 0;
  let worstMax = 0;
  const notes3: string[] = [];
  const notes4: string[] = [];
  let excusedMm = 0;
  let excusedBlocks = 0;
  let spiked = 0;
  const places3: GatePlace[] = [];
  const places4: GatePlace[] = [];
  const bareNotes: string[] = [];
  const noPrint4: GatePlace[] = [];
  /** Blocks failing for a geometric fact (no written line, a spike): never confirmable. */
  const facts: string[] = [];
  for (const b of ctx.blocks) {
    // a written ring that folds back on itself (a zero-width out-and-back spike) is a needle on
    // the line, whatever the walls say — checked on both written lines, walls or not
    // the RAW written rings (the card parser drops a collinear needle tip, the file keeps it)
    for (const lay of [LAYERS.cut, LAYERS.seam]) {
      const rings = onLayer(rawOf(ctx, b.block), lay)
        .filter((e) => (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.closed)
        .map((e) => e.pts);
      const parsed = ctx.contours.get(b.block)?.get(lay);
      if (parsed) rings.push(parsed);
      const sp = rings.flatMap((r) => findSpikes(r));
      if (!sp.length) continue;
      spiked++;
      if (!hd.includes(b.block)) hd.push(b.block);
      if (!facts.includes(b.block)) facts.push(b.block);
      const s0 = sp[0];
      notes4.push(
        `${b.block}: ${sp.length} zero-width spike(s) on layer ${lay} (at ${s0.at.x.toFixed(1)}, ${s0.at.y.toFixed(1)}: turns ${s0.turnDeg.toFixed(1)}°, ${s0.widthMm.toFixed(3)} mm wide)`,
      );
    }
    const walls = ctx.expect.wallsByBlock[b.block];
    const used = ctx.expect.coverageWallsByBlock?.[b.block] ?? walls;
    const { line, layer } = linesFor(ctx, b);
    if (!walls?.length) {
      unverified.push(b.block);
      const by = b.size?.unconfirmed?.by;
      if (by === 'operator') byOperator.push(b.block);
      else if (by === 'grade') byGrade.push(b.block);
      continue;
    }
    if (!line) {
      hard.push(b.block);
      if (!hd.includes(b.block)) hd.push(b.block);
      if (!facts.includes(b.block)) facts.push(b.block);
      notes3.push(`${b.block}: no written line on layer ${layer}`);
      continue;
    }
    const lineIdx = new SegmentIndex([{ pts: line, closed: true }], 5);
    // GRADE P1: a notch drawn as the outline is crossed by its chord — the bump's walls are the
    // notch (layer 4), not the line: G3 does not count them, G4 does not hold the chord to them
    const nch = ctx.expect.notchChordsByBlock?.[b.block] ?? [];
    const bumpIdx = nch.length
      ? new SegmentIndex(
          nch.map((c) => ({ pts: c.bump, closed: false })),
          5,
        )
      : null;
    const chordIdx = nch.length
      ? new SegmentIndex(
          nch.map((c) => ({ pts: [...c.chord], closed: false })),
          5,
        )
      : null;
    let total = 0;
    let near = 0;
    // Longest contiguous stretch of wall off the written line (M7): a skipped corner or bump is
    // one run, and on a long piece its share alone may stay above the threshold.
    let gapMm = 0;
    /** The longest run's first and last sample off the line. */
    let gapFrom: PtMm | null = null;
    let gapTo: PtMm | null = null;
    for (const w of used) {
      const s = sampleAlong(w, false, 0.5);
      let off: PtMm | null = null;
      let offLen = 0;
      let runFrom: PtMm | null = null;
      let prev: PtMm | null = null;
      for (const p of s) {
        const on0 = lineIdx.nearest(p, snap) <= snap;
        if (!on0 && bumpIdx && bumpIdx.nearest(p, snap) <= snap) {
          off = null;
          prev = p;
          continue;
        }
        total++;
        const on = on0;
        if (on) near++;
        if (!on) {
          if (off && prev) offLen += Math.hypot(p.x - prev.x, p.y - prev.y);
          else {
            offLen = 0;
            runFrom = p;
          }
          off = p;
          if (offLen >= gapMm) {
            gapMm = offLen;
            gapFrom = runFrom;
            gapTo = p;
          }
        } else off = null;
        prev = p;
      }
    }
    const cov = total ? near / total : 0;
    worstCov = Math.min(worstCov, cov);
    const gap = gapMm >= PATIMPORT.coverageGapMm;
    if (cov < PATIMPORT.coverageBlock || gap) hard.push(b.block);
    else if (cov < PATIMPORT.coverageWarn) soft.push(b.block);
    if (cov < PATIMPORT.coverageWarn || gap) {
      // the middle of the longest run of wall off the written line
      const pl =
        gapFrom && gapTo
          ? placeOf(
              b.block,
              line,
              { x: (gapFrom.x + gapTo.x) / 2, y: (gapFrom.y + gapTo.y) / 2 },
              gapMm,
              'longest run of wall off the line',
            )
          : null;
      if (pl) places3.push(pl);
      notes3.push(
        `${b.block}: ${(cov * 100).toFixed(1)} %${gap ? `, ${gapMm.toFixed(1)} mm of wall in one run off the line` : ''}${pl ? ` (${placeWords(pl)})` : ''}`,
      );
    }

    // a wall's end is free when no wall continues it (within G4's max): past it there is no print
    const wallIdx = new SegmentIndex(
      walls.map((w, i) => ({ pts: w, closed: false, free: freeEnds(walls, i) })),
      5,
    );
    // (iii) a line the operator declared shared by this piece's sizes (`shared-line`) explains,
    // never measures: every sample is measured against the own walls exactly as without the answer;
    // a sample that would be over G4's max (or without print) AND lies on the declared line within
    // that same max leaves G4 for the G4-shared row. The answer can neither add a place nor excuse
    // a departure off the line.
    const declared = ctx.expect.sharedWallsByBlock?.[b.block] ?? [];
    const declaredIdx = declared.length
      ? new SegmentIndex(
          declared.map((w) => ({ pts: w, closed: false })),
          5,
        )
      : null;
    const onDeclared = (p: PtMm) =>
      !!declaredIdx && declaredIdx.nearest(p, PATIMPORT.hausdorffMaxMm) <= PATIMPORT.hausdorffMaxMm;
    // the size's own print (its ink layer with the blanks of its own dash): what the outline was
    // built on. A sample within G4's max of it has print under it and is measured against it — the
    // class chains alone left a cut on its own dots or across its own blank «off the print».
    const ownPrint = ownPrintOfBlock(ctx, b.block, line);
    const ownIdx = ownPrint.length
      ? new SegmentIndex(
          ownPrint.map((w) => ({ pts: w, closed: false })),
          5,
        )
      : null;
    // on a derived edge G15 passed, the written line is measured against the walls AND the drawn
    // tick THAT edge runs along (a carried band cut; IR both) — per edge, never another edge's;
    // what is still off them there is the bounded invention
    const ok = (derivedOk.get(b.block) ?? []).map((e) => ({
      on: new SegmentIndex([{ pts: e.pts, closed: false }], 5),
      tick: e.along?.length
        ? new SegmentIndex(
            e.along.map((w) => ({ pts: w, closed: false })),
            5,
          )
        : null,
    }));
    const d: number[] = [];
    let excused = 0;
    let far: { p: PtMm; d: number } | null = null;
    /**
     * Per sample: no print under the cut there — the nearest wall is one's free end (the written
     * point lies past where the drawn line stops) or no wall within 20 mm. Not a deviation: not
     * in p95/max; its length is named in the note and is G3's matter.
     */
    const bare: boolean[] = [];
    // per sample, its measured distance; −1 where it is not measured (excused, no print)
    const dev: number[] = [];
    const samples = sampleAlong(line, true, 0.5);
    const reachMm = 20;
    const explained: boolean[] = [];
    for (const p of samples) {
      bare.push(false);
      dev.push(-1);
      explained.push(false);
      const foot = wallIdx.nearestFoot(p, reachMm);
      let dw = foot.d;
      if (dw > snap && chordIdx && chordIdx.nearest(p, snap) <= snap) {
        excused++;
        continue;
      }
      if (dw > snap) {
        const here = ok.filter((e) => e.on.nearest(p, snap) <= snap);
        if (here.length) {
          for (const e of here) if (e.tick) dw = Math.min(dw, e.tick.nearest(p, 20));
          if (dw > snap) {
            excused++;
            continue;
          }
        }
      }
      if (dw > snap && ownIdx) {
        const own = ownIdx.nearest(p, PATIMPORT.hausdorffMaxMm);
        if (own <= PATIMPORT.hausdorffMaxMm) {
          dw = Math.min(dw, own);
          dev[dev.length - 1] = dw;
          d.push(dw);
          if (!far || dw > far.d) far = { p, d: dw };
          continue;
        }
      }
      if (dw > snap && dw === foot.d && (foot.end || dw > reachMm || !Number.isFinite(dw))) {
        if (onDeclared(p)) {
          explained[explained.length - 1] = true;
          continue;
        }
        bare[bare.length - 1] = true;
        continue;
      }
      if (dw > PATIMPORT.hausdorffMaxMm && onDeclared(p)) {
        explained[explained.length - 1] = true;
        continue;
      }
      dev[dev.length - 1] = dw;
      d.push(dw);
      if (!far || dw > far.d) far = { p, d: dw };
    }
    if (explained.some(Boolean)) {
      const ink = ctx.expect.sharedOwnInkByBlock?.[b.block] ?? [];
      const rows = sharedRows(b.block, line, samples, explained, ink);
      if (rows.length) {
        sharedPlaces.push(...rows);
        sharedBlocks.push(b.block);
      }
    }
    const noPrint = bareRuns(bare, samples);
    if (noPrint.totalMm > 0) {
      const mid = samples[noPrint.longestMid];
      const pl = mid ? placeOf(b.block, line, mid, null, 'no print under the cut') : null;
      bareNotes.push(
        `${b.block}: no print under the cut: ${noPrint.totalMm.toFixed(1)} mm (longest ${noPrint.longestMm.toFixed(1)} mm${pl ? ` ${placeWords(pl)}` : ''})`,
      );
      for (const r of noPrint.runs) {
        const at = samples[r.mid];
        const p = at ? placeOf(b.block, line, at, r.mm, 'no print under the cut') : null;
        if (p) noPrint4.push(p);
      }
    }
    if (excused) {
      excusedMm += excused * 0.5;
      excusedBlocks++;
    }
    const p95 = d.length ? quantile(d, 0.95) : 0;
    const mx = d.length ? Math.max(...d) : 0;
    worstP95 = Math.max(worstP95, p95);
    worstMax = Math.max(worstMax, mx);
    if (!(p95 <= p95Max) || !(mx <= PATIMPORT.hausdorffMaxMm)) {
      if (!hd.includes(b.block)) hd.push(b.block);
      // One place per stretch of the cut over the limit, worst first: a false far value on one
      // edge must not hide a real one elsewhere (Harrington FP 38: 28.8 mm on CF over a 1.6 mm
      // corner). Only p95 over its limit: the farthest written point. ∞ = no drawn wall within
      // 20 mm of it.
      const over = overRuns(dev, PATIMPORT.hausdorffMaxMm);
      const spots = over.length
        ? over.map((i) => ({ p: samples[i], d: dev[i] }))
        : far
          ? [far]
          : [];
      const pls = spots.flatMap((f) => {
        const pl = placeOf(b.block, line, f.p, f.d, 'farthest point of the written line');
        return pl ? [pl] : [];
      });
      places4.push(...pls);
      const pl = pls[0];
      notes4.push(
        `${b.block}: p95 ${p95.toFixed(3)} max ${Number.isFinite(mx) ? mx.toFixed(3) : '∞'} mm${pl ? ` (${placeWords(pl)})` : ''}${pls.length > 1 ? `, ${pls.length} places over ${PATIMPORT.hausdorffMaxMm} mm` : ''}`,
      );
    }
  }
  const plain = unverified.length - byOperator.length - byGrade.length;
  const unmeasured = [
    ...(byOperator.length
      ? [`${byOperator.join(', ')}: outline set by the operator — not measured against the print`]
      : []),
    ...(byGrade.length
      ? [
          `${byGrade.join(', ')}: outline derived from the neighbour sizes — not measured against the print`,
        ]
      : []),
    ...(plain ? [`no source walls for ${plain} block(s) — not verified`] : []),
  ];
  notes3.push(...unmeasured);
  notes4.push(...unmeasured);
  // the bare stretches are named whether G4 passes or not: they are what G3 is about
  notes4.push(...bareNotes);
  if (excusedMm)
    notes4.push(
      `≈ ${excusedMm.toFixed(1)} mm of written line in ${excusedBlocks} block(s) runs on derived edges G15 audited — not measured here`,
    );
  // Any hard miss blocks; soft misses and unverified blocks only warn.
  const c3 = check(
    'G3-coverage',
    [...hard, ...soft, ...unverified],
    hard.length ? 'block' : soft.length || unverified.length ? 'warn' : 'block',
    notes3.join('; ') || 'every wall is on the written line',
    fmt(worstCov, 4),
    `≥ ${PATIMPORT.coverageWarn} (block < ${PATIMPORT.coverageBlock} or a ${PATIMPORT.coverageGapMm} mm run off)`,
  );
  // A ring the operator set (or a size derived from its neighbours) with no print of its own size
  // under it at all is not measured: the operator's to confirm on the piece, never a header warning
  // (it was the way out of both measuring checks).
  const unmeasuredRing = [...byOperator, ...byGrade].filter((b) => !hd.includes(b));
  const g4Blocks = [...hd, ...unmeasuredRing];
  const c4 = check(
    'G4-hausdorff',
    unverified.length && !g4Blocks.length ? unverified : g4Blocks,
    g4Blocks.length ? 'block' : unverified.length ? 'warn' : 'block',
    notes4.join('; ') || `p95 ≤ ${p95Max} mm, max ≤ ${PATIMPORT.hausdorffMaxMm} mm`,
    `p95 ${fmt(worstP95)} / max ${fmt(worstMax)}${spiked ? ` / ${spiked} spiked line(s)` : ''}`,
    `p95 ≤ ${p95Max}; max ≤ ${PATIMPORT.hausdorffMaxMm}; no line folding back ≥ ${SPIKE_GATE_TURN_DEG}° within ${SPIKE_GATE_WIDTH_MM} mm`,
  );
  const withFacts = (c: GateCheck): GateCheck => {
    const f = facts.filter((b) => c.blocks.includes(b));
    return f.length ? { ...c, facts: f } : c;
  };
  return [
    withFacts(places3.length ? { ...c3, places: places3 } : c3),
    withFacts({
      ...c4,
      ...(places4.length ? { places: places4 } : {}),
      ...(noPrint4.length ? { noPrint: noPrint4 } : {}),
    }),
    // (iii) only where the operator declared a shared line: no other report changes
    ...(Object.keys(ctx.expect.sharedWallsByBlock ?? {}).length
      ? [g4SharedCheck(sharedBlocks, sharedPlaces)]
      : []),
  ];
}

/** (iii) Reach of the own-print search under a declared shared stretch, mm. */
export const SHARED_OWN_REACH_MM = 20;

/**
 * (iii) G4-shared rows of one block: each stretch of the written line whose samples a declared
 * shared line explained (`explained`, from G4's own measuring), its place, length and the largest
 * distance to this size's own printed ink along it. Shown, never blocking: the declaration is the
 * operator's, and this row is how a real departure onto another size's line stays visible.
 *
 * A sample whose nearest own stroke is that stroke's free end (the foot lies past where the stroke
 * stops — G4's `freeEnds`, the same 1 mm) has no own print under it: it adds to «no own print for
 * N mm», not to the distance. The distance is the max over samples with a stroke's body under them
 * (b9, 6 Dec: at a belt corner the own print stops short of the corner, and the distance to the end
 * of a side stroke read as a departure). A glyph pen's ink (lone points) has no body and no end:
 * its distance stays the one to the nearest point, bounded by the glyph spacing, and the row says
 * «dotted print». None of either within reach: null, «no own print under this stretch».
 */
function sharedRows(
  block: string,
  line: PtMm[],
  samples: readonly PtMm[],
  explained: readonly boolean[],
  ink: readonly PtMm[][],
): GatePlace[] {
  // a glyph pen's ink is one point per glyph: index a lone point as a zero-length segment, apart
  // from the strokes, whose free ends say where the own print stops
  const strokes = ink.filter((w) => w.length > 1);
  const dots = ink.filter((w) => w.length === 1);
  const strokeIdx = strokes.length
    ? new SegmentIndex(
        strokes.map((w, i) => ({ pts: w, closed: false, free: freeEnds(strokes, i) })),
        5,
      )
    : null;
  const dotIdx = dots.length
    ? new SegmentIndex(
        dots.map((w) => ({ pts: [w[0], w[0]], closed: false })),
        5,
      )
    : null;
  /** Own print under `p`: the distance (and whether it is a glyph's), or null where there is none. */
  const ownAt = (p: PtMm): { d: number; dotted: boolean } | null => {
    const st = strokeIdx?.nearestFoot(p, SHARED_OWN_REACH_MM);
    const dd = dotIdx ? dotIdx.nearest(p, SHARED_OWN_REACH_MM) : Infinity;
    const ds = st ? st.d : Infinity;
    if (dd <= SHARED_OWN_REACH_MM && dd < ds) return { d: dd, dotted: true };
    if (!st || ds > SHARED_OWN_REACH_MM || st.end) return null;
    return { d: ds, dotted: false };
  };
  const n = samples.length;
  const places: GatePlace[] = [];
  // start after an unexplained sample, so no stretch is cut at the ring's seam
  const start = explained.every(Boolean) ? 0 : (explained.findIndex((x) => !x) + 1) % n;
  let run: PtMm[] = [];
  const flush = () => {
    if (run.length < 2) {
      run = [];
      return;
    }
    let len = 0;
    for (let i = 1; i < run.length; i++) len += dist(run[i - 1], run[i]);
    let worst = -1;
    let bare = 0;
    let dotted = false;
    for (let i = 0; i < run.length; i++) {
      const own = ownAt(run[i]);
      if (!own) {
        if (i) bare += dist(run[i - 1], run[i]);
      } else {
        worst = Math.max(worst, own.d);
        dotted ||= own.dotted;
      }
    }
    const mid = run[Math.floor(run.length / 2)];
    const what =
      worst < 0
        ? `declared shared line, ${len.toFixed(1)} mm: no own print under this stretch`
        : `declared shared line, ${len.toFixed(1)} mm: own print up to ${worst.toFixed(1)} mm` +
          (bare.toFixed(1) !== '0.0' ? `; no own print for ${bare.toFixed(1)} mm` : '') +
          (dotted ? '; dotted print' : '');
    const pl = placeOf(block, line, mid, worst < 0 ? null : worst, what);
    if (pl) places.push(pl);
    run = [];
  };
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (explained[i]) run.push(samples[i]);
    else flush();
  }
  flush();
  return places;
}

function g4SharedCheck(blocks: string[], unsorted: GatePlace[]): GateCheck {
  // worst first: no own print under the stretch, then the farthest own print (b9, 6 Dec)
  const far = (p: GatePlace) => p.mm ?? Infinity;
  const places = unsorted
    .map((p, i) => ({ p, i }))
    .sort((a, b) => far(b.p) - far(a.p) || a.i - b.i)
    .map((o) => o.p);
  const bare = places.filter((p) => p.mm == null).length;
  const c = check(
    'G4-shared',
    blocks,
    'warn',
    places.length
      ? `${places.length} stretch(es) of the cut on a line the operator declared shared, off the own print${bare ? `, ${bare} with no own print under them` : ''}`
      : 'no stretch explained by a declared shared line',
    places.length ? `${places.length} stretch(es)` : null,
    null,
  );
  return places.length ? { ...c, places } : c;
}

/** (iii) The G4-shared row `g3g4` returns where a shared line is declared (tests, callers). */
export function g4Shared(ctx: GateCtx): GateCheck {
  return g3g4(ctx).find((c) => c.id === 'G4-shared') ?? g4SharedCheck([], []);
}

/**
 * [first, last] of wall `i` is a free end: no other wall, and not its own other end, lies within
 * G4's max of it. Two walls meeting at a corner are not free there, so a chord across that corner
 * stays a deviation; a wall that stops short of a corner the other one never reaches is.
 */
function freeEnds(walls: readonly (readonly PtMm[])[], i: number): [boolean, boolean] {
  const w = walls[i];
  const tol = PATIMPORT.hausdorffMaxMm;
  const free = (q: PtMm, other: PtMm) => {
    if (dist(q, other) <= tol && w.length > 2) return false;
    for (let j = 0; j < walls.length; j++) {
      if (j === i || walls[j].length < 2) continue;
      if (closestOnPolyline(q, walls[j], false).d <= tol) return false;
    }
    return true;
  };
  return w.length < 2 ? [false, false] : [free(w[0], w[w.length - 1]), free(w[w.length - 1], w[0])];
}

// Each sample represents half of each adjacent segment. The step is an upper
// bound, since sampling starts over at each vertex of the written contour.
function bareRuns(bare: readonly boolean[], samples: readonly PtMm[]) {
  const runs: { mm: number; mid: number }[] = [];
  const n = samples.length;
  const start = bare.indexOf(false) + 1;
  let totalMm = 0;
  const weight = (i: number) =>
    (dist(samples[(i + n - 1) % n], samples[i]) + dist(samples[i], samples[(i + 1) % n])) / 2;
  for (let k = 0; k < n; ) {
    if (!bare[(start + k) % n]) {
      k++;
      continue;
    }
    const from = k;
    let mm = 0;
    while (k < n && bare[(start + k) % n]) mm += weight((start + k++) % n);
    if (!mm) continue;
    let left = mm / 2;
    let mid = (start + from) % n;
    for (let j = from; j < k; j++) {
      mid = (start + j) % n;
      left -= weight(mid);
      if (left <= 0) break;
    }
    totalMm += mm;
    runs.push({ mm, mid });
  }
  runs.sort((a, b) => b.mm - a.mm);
  return { totalMm, longestMm: runs[0]?.mm ?? 0, longestMid: runs[0]?.mid ?? -1, runs };
}

// ── G15 (F14b, Codex C1) ───────────────────────────────────────────────────────────────────

/**
 * The most one derived edge may add OFF the drawing (its length farther than `snapMm` from every
 * wall and, for a band cut its tick carries, from that tick), mm, by kind:
 *   bridge          — the fill's own gap close. A dangling end to the nearest wall: `autoBridgeMm`
 *                     default 3. Two open ends that continue one stroke: `FACING_BRIDGE_MM`
 *                     (pieces/bridges.ts), and only when both ends land on open wall ends;
 *   operator-bridge — the wizard's "close gap": 30 mm. The tool is for a junction the drawing leaves
 *                     open (a dash phase, a line stopping short: palto 4.7 mm); 30 mm is 10× the
 *                     automatic close and still well under any real piece edge — a longer gap is an
 *                     outline the source does not draw, which only a drawn line ("use a line") may
 *                     supply, never a straight chord the operator invents;
 *   band-cut        — a size tick carried across its band where it stops short (reef's L: 8.5 mm):
 *                     the same 30 mm bound;
 *   grade-fill      — GRADE P2: a hole in a repaired size's own line filled from the grade model of its
 *                     two neighbouring anchors (E2: ≤ 15 mm, both ends ends of its own line).
 */
export const DERIVED_OFF_MAX_MM: Record<DerivedEdgeKind, number> = {
  bridge: 3,
  'operator-bridge': 30,
  'band-cut': 30,
  'grade-fill': 15,
  // bounded per block by its share of the line (DERIVED_DRAWN_MAX_SHARE), not per edge
  'grade-draw': Infinity,
  // a mark of a size the operator or the grade decided, never audited here (`derivedByBlockFor`)
  unconfirmed: Infinity,
};
/**
 * 'grade-draw' edges (GRADE P2 draw mode): together at most this share of the written line — the
 * repair's own bound (GFIT_REPAIR.drawMaxShare). They are not counted in the per-block count / share
 * / mm of the other kinds: those bound what the pipeline INVENTS as chords; a drawn stretch follows
 * the piece's grade model, which E3 checked, and the manifest flags the block as drawn.
 */
export const DERIVED_DRAWN_MAX_SHARE = GFIT_REPAIR.drawMaxShare;
/** An end lands when the edge comes within `snapMm` of one of the piece's walls this close to that
 * end, mm (operator bridges overshoot their landing by 0.6 mm, pieces/operator.ts). */
export const DERIVED_LAND_REACH_MM = 1;
/**
 * The TOTAL length one derived edge may have, whatever runs beside it (F14e, Codex R1: a 100 mm
 * "bridge" along an unrelated line 0.2 mm away was 0 mm off the drawing and passed). A bridge is a
 * chord the pipeline drew: its off-drawing bound plus `DERIVED_LAND_REACH_MM` at each end (corpus:
 * auto ≤ 2.80 mm, palto's operator bridge 5.9 mm with its 0.6 mm overshoots). Only a band cut may
 * be longer, and only when it is CARRIED: its own tick (or the piece's walls) runs along it in one
 * contiguous stretch of ≥ `PATIMPORT.derivedAlongMinShare` of its length — then up to the longest
 * tick a band ladder takes (`bandTicks`: 250 mm) plus the reach (reef's L: 95.25 mm, 91.1 % on
 * its tick). An uncarried band cut is bounded like an operator bridge. A band cut's walls count
 * toward its carrying stretch (one that lies on the piece's own line invents nothing); a bridge's
 * never do.
 */
export const DERIVED_LEN_MAX_MM: Record<DerivedEdgeKind, number> = {
  bridge: DERIVED_OFF_MAX_MM.bridge + 2 * DERIVED_LAND_REACH_MM,
  'operator-bridge': DERIVED_OFF_MAX_MM['operator-bridge'] + 2 * DERIVED_LAND_REACH_MM,
  'band-cut': DERIVED_OFF_MAX_MM['band-cut'] + 2 * DERIVED_LAND_REACH_MM,
  'grade-fill': DERIVED_OFF_MAX_MM['grade-fill'] + 2 * DERIVED_LAND_REACH_MM,
  'grade-draw': Infinity,
  unconfirmed: Infinity,
};
export const DERIVED_CARRIED_LEN_MAX_MM = 250 + 2 * DERIVED_LAND_REACH_MM;
/**
 * Per block: at most this many derived edges; what they INVENT — a bridge's whole length, a band
 * cut's stretch off its walls and carrying tick — at most this share of the written line and this
 * many mm in all. The corpus (F4 fill, every sample) has at most 3 per candidate (reef) and invents
 * ≤ 8.5 mm per piece (reef's L band cut; three auto bridges 7.3 mm; palto's bridge 5.9 mm), ≤ 0.32 %
 * of the line: 2×, ~7× and ~15× headroom, while a piece can never be 1/20 invented.
 */
export const DERIVED_MAX_PER_BLOCK = 6;
export const DERIVED_MAX_SHARE = PATIMPORT.derivedMaxShare;
export const DERIVED_MAX_TOTAL_MM = 60;

const r1 = (v: number) => Math.round(v * 10) / 10;

export type DerivedVerdict = {
  check: GateCheck;
  /** Per block: the derived edges that passed (the whole block passed) — G4 may excuse them. */
  ok: Map<string, DerivedEdge[]>;
  audit: DerivedEdgeAudit[];
};

/**
 * G15: every derived edge is anchored and short. Both ends land on the block's walls (≤ `snapMm`
 * within `DERIVED_LAND_REACH_MM` of the end); its total length is ≤ `DERIVED_LEN_MAX_MM` of its
 * kind — a band cut up to `DERIVED_CARRIED_LEN_MAX_MM` only when carried (its walls + its OWN
 * `along`, never another edge's, run along it in one contiguous stretch of ≥
 * `PATIMPORT.derivedAlongMinShare`); the stretch off the drawing (farther than `snapMm` from the
 * walls and, for a carried band cut, its tick) is ≤ its kind's `DERIVED_OFF_MAX_MM`. Per block
 * ≤ `DERIVED_MAX_PER_BLOCK` edges, inventing (a bridge whole, a band cut off its support) ≤
 * `DERIVED_MAX_SHARE` of the written line and ≤ `DERIVED_MAX_TOTAL_MM`. A block whose edges cannot
 * be checked (no walls) fails. The edges of a block that passes are the audited list the manifest
 * carries; an uncarried band cut's `along` is dropped there, so G4 never measures against it.
 */
export function g15(ctx: GateCtx): DerivedVerdict {
  const snap = PATIMPORT.snapMm;
  const failed: string[] = [];
  const notes: string[] = [];
  const ok = new Map<string, DerivedEdge[]>();
  const audit: DerivedEdgeAudit[] = [];
  let edges = 0;
  let worstShare = 0;
  for (const b of ctx.blocks) {
    const list = ctx.expect.derivedByBlock?.[b.block] ?? [];
    if (!list.length) continue;
    edges += list.length;
    const bad = (why: string) => {
      failed.push(b.block);
      notes.push(`${b.block}: ${why}`);
    };
    const walls = ctx.expect.wallsByBlock[b.block];
    if (!walls?.length) {
      bad(`${list.length} derived edge(s) and no drawn walls to land them on`);
      continue;
    }
    // ends land on the piece's own walls; "off the drawing" = off the walls and, for a carried
    // band cut, off its own tick — IR lines, never derived ones, never another edge's support
    const open = (ls: PtMm[][]) => ls.map((w) => ({ pts: w, closed: false }));
    const wallIdx = new SegmentIndex(open(walls), 5);
    const before = failed.length;
    let invented = 0;
    let drawnMm = 0;
    const rows: DerivedEdgeAudit[] = [];
    const passed: DerivedEdge[] = [];
    for (const e of list) {
      const len = polylineLength(e.pts, false);
      const s = sampleAlong(e.pts, false, 0.25);
      const dw = s.map((p) => wallIdx.nearest(p, 5));
      const tick =
        e.kind === 'band-cut' && e.along?.length ? new SegmentIndex(open(e.along), 5) : null;
      const dt = tick ? s.map((p) => tick.nearest(p, 5)) : null;
      const on = (i: number) => dw[i] <= snap || (!!dt && dt[i] <= snap);
      // the longest contiguous stretch on walls ∪ this edge's own tick, and the arc
      let arc = 0;
      let run = 0;
      let carry = 0;
      const arcs: number[] = [0];
      for (let i = 1; i < s.length; i++) {
        const l = dist(s[i - 1], s[i]);
        arc += l;
        arcs.push(arc);
        run = on(i - 1) && on(i) ? run + l : 0;
        carry = Math.max(carry, run);
      }
      const carried = e.kind === 'band-cut' && carry >= PATIMPORT.derivedAlongMinShare * len;
      // off the drawing: off the walls, and off the tick only when the tick carries the edge
      let off = 0;
      for (let i = 1; i < s.length; i++) {
        const offAt = (k: number) => (dw[k] > snap && !(carried && !!dt && dt[k] <= snap) ? 1 : 0);
        off += (arcs[i] - arcs[i - 1]) * ((offAt(i - 1) + offAt(i)) / 2);
      }
      // nearest approach to a wall within reach of each end
      let landA = Infinity;
      let landB = Infinity;
      for (let i = 0; i < s.length; i++) {
        if (arcs[i] <= DERIVED_LAND_REACH_MM) landA = Math.min(landA, dw[i]);
        if (arc - arcs[i] <= DERIVED_LAND_REACH_MM) landB = Math.min(landB, dw[i]);
      }
      const a = e.pts[0];
      const z = e.pts[e.pts.length - 1];
      // a bridge longer than the 3 mm nearest-wall close is the fill joining two open ends of one
      // stroke. Both ends sit on a wall's endpoint; a chord that lands mid-wall stays at 3 mm.
      const onOpenEnd = (p: PtMm) =>
        walls.some(
          (w) =>
            w.length >= 2 &&
            (dist(p, w[0]) <= snap + DERIVED_LAND_REACH_MM ||
              dist(p, w[w.length - 1]) <= snap + DERIVED_LAND_REACH_MM),
        );
      const endToEnd = e.kind === 'bridge' && onOpenEnd(a) && onOpenEnd(z);
      const offMax = endToEnd ? FACING_BRIDGE_MM : DERIVED_OFF_MAX_MM[e.kind];
      const lenMax = carried
        ? DERIVED_CARRIED_LEN_MAX_MM
        : endToEnd
          ? FACING_BRIDGE_MM + 2 * DERIVED_LAND_REACH_MM
          : DERIVED_LEN_MAX_MM[e.kind];
      const what = `${e.kind} ${len.toFixed(1)} mm`;
      if (!Number.isFinite(len) || !(len > 0) || s.some((p) => !Number.isFinite(p.x + p.y)))
        bad(`${what}: not a finite edge`);
      else if (!(landA <= snap) || !(landB <= snap))
        bad(
          `${what}: an end does not land on a drawn wall (${fmt(landA, 2) ?? '∞'} / ${fmt(landB, 2) ?? '∞'} mm)`,
        );
      else if (!(len <= lenMax))
        bad(
          `${what}: longer than ${lenMax} mm${
            e.kind === 'band-cut'
              ? ` (its tick runs along ${((carry / len) * 100).toFixed(1)} % of it in one stretch; carried needs ≥ ${PATIMPORT.derivedAlongMinShare * 100} %)`
              : ' — whatever runs beside it, a bridge is a chord the pipeline drew'
          }`,
        );
      else if (!(off <= offMax))
        bad(`${what}: ${off.toFixed(1)} mm off the drawing (≤ ${offMax} mm)`);
      // what the edge invents: a bridge whole (a chord, wherever it runs), a band cut off its support
      if (e.kind === 'grade-draw') drawnMm += len;
      else invented += e.kind === 'band-cut' ? off : len;
      rows.push({
        block: b.block,
        kind: e.kind,
        lengthMm: r1(len),
        offSourceMm: r1(off),
        a: [r1(a.x), r1(a.y)],
        b: [r1(z.x), r1(z.y)],
      });
      passed.push(carried && e.along ? e : { kind: e.kind, pts: e.pts });
    }
    const chords = list.filter((e) => e.kind !== 'grade-draw').length;
    if (chords > DERIVED_MAX_PER_BLOCK) bad(`${chords} derived edges (≤ ${DERIVED_MAX_PER_BLOCK})`);
    const { line } = linesFor(ctx, b);
    const per = line ? polylineLength(line, true) : NaN;
    if (drawnMm > 0 && !(drawnMm / per <= DERIVED_DRAWN_MAX_SHARE))
      bad(
        `drawn from the grade ${drawnMm.toFixed(1)} mm${line ? ` = ${((drawnMm / per) * 100).toFixed(1)} % of the line` : ' and there is no written line'} (≤ ${DERIVED_DRAWN_MAX_SHARE * 100} %)`,
      );
    const share = invented / per;
    if (Number.isFinite(share)) worstShare = Math.max(worstShare, share);
    if (!(share <= DERIVED_MAX_SHARE))
      bad(
        `derived edges invent ${invented.toFixed(1)} mm${line ? ` = ${(share * 100).toFixed(1)} % of the line` : ' and there is no written line'} (≤ ${DERIVED_MAX_SHARE * 100} %)`,
      );
    else if (!(invented <= DERIVED_MAX_TOTAL_MM))
      bad(`derived edges invent ${invented.toFixed(1)} mm in all (≤ ${DERIVED_MAX_TOTAL_MM} mm)`);
    if (failed.length === before) {
      ok.set(b.block, passed);
      audit.push(...rows);
    }
  }
  return {
    check: check(
      'G15-derived',
      failed,
      'block',
      notes.join('; ') ||
        (edges
          ? `${edges} derived edge(s) land on drawn walls and stay short — listed in the manifest`
          : 'no derived edges'),
      `${edges} edge(s) / ${fmt(worstShare * 100, 2)} %`,
      `ends ≤ ${snap} mm on a wall; length ≤ ${DERIVED_LEN_MAX_MM.bridge} mm to a wall, ≤ ${FACING_BRIDGE_MM} mm between two open ends, ≤ ${DERIVED_LEN_MAX_MM['operator-bridge']} mm for an operator bridge or a band cut; a band cut its tick carries (≥ ${PATIMPORT.derivedAlongMinShare * 100} % in one stretch) ≤ ${DERIVED_CARRIED_LEN_MAX_MM} mm; off the drawing ≤ ${DERIVED_OFF_MAX_MM.bridge} / ${FACING_BRIDGE_MM} / ${DERIVED_OFF_MAX_MM['operator-bridge']} mm; ≤ ${DERIVED_MAX_PER_BLOCK} per block inventing ≤ ${DERIVED_MAX_SHARE * 100} % of the line and ≤ ${DERIVED_MAX_TOTAL_MM} mm`,
    ),
    ok,
    audit,
  };
}

// ── G5 ─────────────────────────────────────────────────────────────────────────────────────

/** W3: AAMA layers the R12 writer adds (write/r12.ts). */
const AAMA_MIRROR_LAYER = '6';
const AAMA_DRILL_LAYER = '13';

export function g5(ctx: GateCtx): GateCheck {
  const notchReadbacks: NonNullable<GateCheck['notchReadbacks']> = {};
  const failed: string[] = [];
  const places: GatePlace[] = [];
  const notes: string[] = [];
  let onlyNotchPlacement = true;
  const r12 = ctx.raw?.acadver === 'AC1009';
  if (!ctx.raw) return check('G5-features', ['*'], 'block', `own reader failed: ${ctx.rawError}`);
  for (const b of ctx.blocks) {
    const ents = rawOf(ctx, b.block);
    const bad = (why: string, notchPlacement = false) => {
      if (!notchPlacement) onlyNotchPlacement = false;
      failed.push(b.block);
      notes.push(`${b.block}: ${why}`);
    };
    const s = b.size;
    if (!s || !b.spec) {
      bad('no spec for this block');
      continue;
    }
    const cut = rawCut(ctx, b.block);
    // notches: one LINE from the cut line inward in both dialects (W3: AAMA layer 4 slit notch)
    const notches = onLayer(ents, LAYERS.notch).filter((e) => e.type === 'LINE');
    if (onLayer(ents, LAYERS.notch).length !== notches.length)
      bad('layer 4 carries something other than notch LINEs');
    if (notches.length !== s.notches.length)
      bad(`notches ${notches.length} ≠ source ${s.notches.length}`);
    if (b.mb.notches !== notches.length)
      bad(`manifest notches ${b.mb.notches} ≠ file ${notches.length}`);
    for (const n of notches) {
      if (cut) {
        const d = closestOnPolyline(n.pts[0], cut, true).d;
        if (d > PATIMPORT.snapMm) {
          const pl = placeOf(b.block, cut, n.pts[0], d, 'notch off the cut line');
          places.push(pl);
          bad(`notch ${d.toFixed(2)} mm off the cut line (${placeWords(pl)})`, true);
        }
      }
      const depth = n.pts.length === 2 ? dist(n.pts[0], n.pts[1]) : 0;
      if (!(depth > 0 && depth < 10))
        bad(`notch depth ${depth.toFixed(2)} mm (must be < 1 cm)`, true);
    }
    // grain: exactly one L7 entity; R2000 = CLO 3-vertex arrow, R12 = 2-point LINE, 180 mm shaft
    const grains = onLayer(ents, LAYERS.grain);
    if (grains.length !== 1) bad(`${grains.length} grain entities on layer 7 (exactly 1)`);
    else {
      const g = grains[0];
      const shapeOk = r12
        ? g.type === 'LINE' && g.pts.length === 2
        : g.type === 'LWPOLYLINE' && !g.closed && g.pts.length === 3;
      if (!shapeOk)
        bad(
          `grain is ${g.type}/${g.pts.length} pts, not the ${r12 ? 'R12 LINE' : 'CLO 3-vertex arrow'}`,
        );
      else {
        const [p0, p1] = g.pts;
        if (Math.abs(dist(p0, p1) - GRAIN_SHAFT_MM) > 0.01)
          bad(`grain shaft ${dist(p0, p1).toFixed(2)} mm ≠ 180`);
        if (!r12) {
          const u = { x: (p1.x - p0.x) / GRAIN_SHAFT_MM, y: (p1.y - p0.y) / GRAIN_SHAFT_MM };
          const want = {
            x: p1.x - GRAIN_BARB_BACK_MM * u.x - GRAIN_BARB_SIDE_MM * u.y,
            y: p1.y - GRAIN_BARB_BACK_MM * u.y + GRAIN_BARB_SIDE_MM * u.x,
          };
          if (dist(want, g.pts[2]) > 0.01) bad('grain barb is not the CLO barb (P1 − 27u + 13.5n)');
        }
        if (s.grain) {
          const a0 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const a1 = Math.atan2(s.grain.b.y - s.grain.a.y, s.grain.b.x - s.grain.a.x);
          let dd = Math.abs(a0 - a1) % (2 * Math.PI);
          if (dd > Math.PI) dd = 2 * Math.PI - dd;
          if ((dd * 180) / Math.PI > 0.5)
            bad(`grain direction off by ${((dd * 180) / Math.PI).toFixed(2)}°`);
        }
        // GRAIN lane: the written arrow is centred on the piece (its 180 mm shaft may outrun a
        // short piece by design; its middle may not leave it) — or, a drawn arrow on a crescent,
        // runs through the piece (GRAIN_THROUGH_MIN_MM)
        if (cut && cut.length >= 3) {
          const on = grainOnRing(p0, p1, cut, drawnGrain(s.grain));
          if (!on.ok)
            bad(
              `the grain arrow is centred outside the cut line${Number.isFinite(on.throughMm) ? ` (${on.throughMm.toFixed(1)} mm of it on the piece)` : ''}`,
            );
        }
      }
    }
    if (!s.grain) bad('source has no grain (export blocked)');
    // GRAIN lane: the grainline lies on its piece — one measured on another size's outline, on an
    // unfolded half's mirror image, or clicked beside the piece would lay the marker by a line the
    // piece does not have. A source DXF's own grain arrow (its layer, its author) is a fixed-length
    // marker that may outrun a short piece (CLO's 180 mm shaft on a 116 mm collar): its middle, or
    // on a crescent (the middle of the box in the bay) GRAIN_THROUGH_MIN_MM of it on the piece.
    else if (s.cut.length >= 3) {
      const g = s.grain;
      if (drawnGrain(g)) {
        const on = grainOnRing(g.a, g.b, s.cut, true);
        if (!on.ok)
          bad(
            `the source's grain arrow (${g.origin}) is centred outside the cut line and only ${on.throughMm.toFixed(1)} mm of it runs on the piece (≥ ${GRAIN_THROUGH_MIN_MM})`,
          );
      } else {
        const off = grainOutsideMm(g.a, g.b, [s.cut]);
        if (off > 0) {
          // the end the outside run is on (the source frame: the spec's own cut)
          const mid = { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 };
          const end =
            grainOutsideMm(g.a, mid, [s.cut]) >= grainOutsideMm(mid, g.b, [s.cut]) ? g.a : g.b;
          const pl = placeOf(b.block, s.cut, end, off, GRAIN_OUTSIDE);
          places.push(pl);
          bad(
            `grainline (${g.origin}${g.evidence?.length ? ` [${g.evidence.join('+')}]` : ''}) runs ${off.toFixed(1)} mm outside the cut line (> ${GRAIN_INSIDE_TOL_MM} mm off it; ${placeWords(pl)})`,
          );
        }
      }
    }
    if (!b.mb.hasGrain) bad('manifest hasGrain = false');
    // drills / internal (layer 8)
    const l8 = onLayer(ents, LAYERS.internal).filter(isPoly);
    const drillMarks = l8.filter(isDrill);
    // A closed 10 mm internal loop is ambiguous in a foreign file: it can be a drill, or ordinary
    // geometry (generated fusing sheets carry small zone loops). The semantic source and manifest
    // agree on whether this block has drills; when both say zero, keep the loop internal. An added
    // loop still changes the exact internal count below and blocks.
    const drills = s.drills.length || b.mb.drills ? drillMarks : [];
    // W3 (R12): a half's fold line is the AAMA mirror line on layer 6 — still one of the piece's
    // internal lines for the manifest; every drill square has its AAMA drill POINT on layer 13
    const mirror = onLayer(ents, AAMA_MIRROR_LAYER).filter(isPoly);
    const internal = [...l8.filter((e) => !drills.includes(e)), ...mirror];
    if (r12) {
      const holes = onLayer(ents, AAMA_DRILL_LAYER).filter((e) => e.type === 'POINT');
      const unmatched = drills.filter((q) => {
        const xs = q.pts.map((p) => p.x);
        const ys = q.pts.map((p) => p.y);
        const c = {
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
        };
        return !holes.some((h) => h.pts[0] && dist(h.pts[0], c) <= 0.01);
      });
      if (holes.length !== drills.length || unmatched.length)
        bad(`drill POINTs on layer 13: ${holes.length}, drill squares: ${drills.length}`);
      if (mirror.length !== (s.fold && !b.spec.unfoldedFold ? 1 : 0))
        bad(`${mirror.length} mirror line(s) on layer 6 (a half's fold line only)`);
    }
    if (drills.length !== s.drills.length)
      bad(`drills ${drills.length} ≠ source ${s.drills.length}`);
    else {
      // each mark in the form and size the source drew (a button: a circle of its own diameter)
      const have = drills.map((e) => drillMarkKeyOf(drillMarkOf(e)!)).sort();
      const want = s.drills.map(drillMarkKey).sort();
      if (have.join(',') !== want.join(','))
        bad(`drill marks ${have.join(', ')} ≠ source ${want.join(', ')}`);
    }
    const wantInternal = s.internal.length + (s.fold ? 1 : 0);
    if (internal.length !== wantInternal)
      bad(`internal lines ${internal.length} ≠ source ${wantInternal}`);
    if (b.mb.drills !== drills.length || b.mb.internal !== internal.length)
      bad('manifest drill/internal counts ≠ file');
    // K1 obligation 14: no 2-point open line ≥ 1 cm off layer 7 — the card takes it for the grain
    for (const e of internal)
      if (!e.closed && e.pts.length === 2) bad('2-point open line on layer 8');
    const cand = (ctx.rtByBlock.get(b.block)?.[0]?.grain ?? []).filter(
      (g) => g.layer !== LAYERS.grain,
    );
    if (cand.length)
      bad(
        `card parser sees grain candidates on layer(s) ${[...new Set(cand.map((g) => g.layer))].join(',')}`,
      );
    // The card parser reads the grain itself since F15 (the CLO 3-vertex arrow in R2000, the
    // 2-point LINE in R12): exactly one candidate on the grain layer.
    const own = (ctx.rtByBlock.get(b.block)?.[0]?.grain ?? []).filter(
      (g) => g.layer === LAYERS.grain,
    );
    if (own.length !== 1)
      bad(`card parser sees ${own.length} grain candidates on layer ${LAYERS.grain}`);
    // What the CARD carries onto the marker: its layer-1 piece's inner geometry (4000-point
    // budget in pieces.ts) must still hold every notch and drill. R12 POINT notches are read since
    // F15 (K2 pitfall 2), so both dialects count.
    const l1 = ctx.rtByBlock.get(b.block)?.find((p) => p.layer === LAYERS.cut);
    if (l1) {
      const inner = l1.inner ?? [];
      const n4 = inner.filter((p) => p.layer === LAYERS.notch).length;
      const n8 = inner.filter((p) => p.layer === LAYERS.internal).length;
      if (n4 !== s.notches.length) {
        notchReadbacks[b.block] = {
          identity: b.spec.identity,
          size: s.sizeToken,
          expected: s.notches.length,
          actual: n4,
        };
        bad(`card parser keeps ${n4} of ${s.notches.length} notches`);
      }
      const confirmedMirror = !!(b.spec.halfFold && !b.spec.unfoldedFold && s.fold);
      if (!r12 && confirmedMirror && s.fold) {
        const kept = inner.filter((p) => p.layer === AAMA_MIRROR_LAYER);
        const expected = [
          s.fold.a,
          { x: (s.fold.a.x + s.fold.b.x) / 2, y: (s.fold.a.y + s.fold.b.y) / 2 },
          s.fold.b,
        ];
        const p = kept[0];
        if (
          mirror.length !== 1 ||
          kept.length !== 1 ||
          !p ||
          p.closed ||
          p.pts.length !== expected.length ||
          !p.pts.every(
            (v, i) =>
              num((v.x + (l1.originX ?? 0)) * 10) === num(expected[i]!.x) &&
              num((v.y + (l1.originY ?? 0)) * 10) === num(expected[i]!.y),
          )
        )
          bad('card parser lost the directed confirmed half axis on layer 6');
      }
      const expected8 = s.drills.length + wantInternal - Number(confirmedMirror);
      if (!r12 && n8 !== expected8) bad(`card parser keeps ${n8} of ${expected8} layer-8 paths`);
    }
  }
  // SHAPE (owner 16.10): one piece, one shape — the sizes of an identity carry the same features
  // and the same cut-line structure (gate/shape.ts)
  // (SHAPE-KINK: the turn hold is its own G5 check with shapeIssues and the check-step door —
  // gate/shape.ts g5Shape; this check keeps the per-block feature findings)
  const c = check(
    'G5-features',
    failed,
    'block',
    (notes.length ? notes.join('; ') + '; ' : '') +
      'grain verified by the gate reader + manifest, and read by the card parser (CLO arrow / R12 LINE, F15)',
    null,
    'exact',
  );
  if (failed.length && onlyNotchPlacement) c.draftNotchPlacementOnly = true;
  if (Object.keys(notchReadbacks).length) c.notchReadbacks = notchReadbacks;
  return places.length ? { ...c, places } : c;
}

// ── G6 ─────────────────────────────────────────────────────────────────────────────────────

export const OFFSET_HULL_RATIO = 0.995;
/** The base line must be at least this concave for a convex derived line to be a collapse (see
 * semantics/offset.ts HULL_SOURCE_CONCAVE_MAX: notch bays on a near-rectangle fill legitimately). */
export const OFFSET_HULL_SOURCE_MAX = 0.99;
export const OFFSET_MAX_DEV_MM = 0.2;

export function g6(ctx: GateCtx): GateCheck[] {
  const failed: string[] = [];
  const notes: string[] = [];
  /** Stage 2: 'run' refusals the operator overruled («unfold anyway») — a warning, not a block. */
  const confirmed: string[] = [];
  const confirmedNotes: string[] = [];
  let worstDev = 0;
  // stage 2 item 4: a derived seam the session wrote off its parallel (`seamUnverified`) — its
  // distance is the operator's to confirm; every other failure of a block stays a fact
  const hard = new Set<string>();
  const places: GatePlace[] = [];
  // E1a (D3): a fold the sheet claims but nobody resolved blocks the whole file, not just the piece
  for (const q of ctx.expect.openFolds ?? []) {
    failed.push('*');
    notes.push(`fold question open — ${q}`);
  }
  for (const b of ctx.blocks) {
    const s = b.size;
    const spec = b.spec;
    if (!s || !spec) continue;
    const soft = (why: string) => {
      if (!failed.includes(b.block)) failed.push(b.block);
      notes.push(`${b.block}: ${why}`);
    };
    const bad = (why: string) => {
      soft(why);
      hard.add(b.block);
    };
    const cut = ctx.contours.get(b.block)?.get(LAYERS.cut) ?? null;
    const seam = ctx.contours.get(b.block)?.get(LAYERS.seam) ?? null;
    /** The derived line is the seam and the session marked it unverified: its distance is soft. */
    const seamSoft = !!s.seamUnverified && spec.allowance.meaning !== 'seam';
    // owner decision 8 + "fold edge offset 0": fold pieces are exported unfolded; the fold line
    // then spans the piece from cut line to cut line.
    if (s.fold && spec.halfFold) {
      // L13 (owner decision 19.10 a): a half on fold is written as drawn — its fold line is the cut
      // line's own straight run (end to end on the cut, the cut along it all the way), never a
      // line across the piece; no unfold to judge
      if (spec.unfoldedFold) bad('a half on fold marked unfolded');
      else if (cut) {
        const da = closestOnPolyline(s.fold.a, cut, true).d;
        const db = closestOnPolyline(s.fold.b, cut, true).d;
        if (Math.max(da, db) > PATIMPORT.snapMm)
          bad(`fold line ends ${da.toFixed(2)}/${db.toFixed(2)} mm off the cut line`);
        const len = dist(s.fold.a, s.fold.b);
        const steps = Math.max(2, Math.ceil(len / 2));
        let on = 0;
        for (let k = 0; k <= steps; k++) {
          const q = {
            x: s.fold.a.x + ((s.fold.b.x - s.fold.a.x) * k) / steps,
            y: s.fold.a.y + ((s.fold.b.y - s.fold.a.y) * k) / steps,
          };
          if (closestOnPolyline(q, cut, true).d <= PATIMPORT.snapMm) on++;
        }
        if (on < 0.95 * (steps + 1))
          bad(
            `half on fold: the cut runs along only ${Math.round((100 * on) / (steps + 1))} % of its fold line`,
          );
      }
    } else if (s.fold) {
      if (!spec.unfoldedFold) bad('fold piece not unfolded');
      else if (cut) {
        const da = closestOnPolyline(s.fold.a, cut, true).d;
        const db = closestOnPolyline(s.fold.b, cut, true).d;
        if (Math.max(da, db) > PATIMPORT.snapMm)
          bad(`fold line ends ${da.toFixed(2)}/${db.toFixed(2)} mm off the cut line`);
        // E1a: the written whole must be a believable unfold — symmetric about its fold line, simple,
        // no slot along the fold (a half mirrored across the wrong edge)
        const why = foldShapeIssue(cut, [s.fold.a, s.fold.b]);
        // 'run' is the last test of foldShapeIssue: reaching it, every other shape test passed
        if (
          why?.kind === 'run' &&
          spec.foldOverrule?.kind === 'run' &&
          spec.foldOverrule.sizes.includes(s.sizeToken)
        ) {
          confirmed.push(b.block);
          confirmedNotes.push(`${b.block}: unfold: ${why.detail} — confirmed by the operator`);
        } else if (why) bad(`unfold: ${why.detail}`);
      }
    } else if (spec.unfoldedFold) bad('marked unfolded but carries no fold line');
    else if (spec.halfFold) bad('a half on fold carries no fold line');
    const derived = s.offset != null || spec.allowance.meaning === 'seam';
    if (!derived) continue;
    const r = s.offset;
    if (!r) {
      bad('cut line derived from the seam line without an OffsetReport');
      continue;
    }
    if (!r.ok)
      (seamSoft && r.onlyDeviation ? soft : bad)(
        `offset not ok${r.reason ? ` (${r.reason})` : ''}`,
      );
    if (r.loops !== 1) bad(`offset gave ${r.loops} loops`);
    if (r.selfIntersects) bad('offset self-intersects');
    if (r.maxDeviationMm > OFFSET_MAX_DEV_MM)
      (seamSoft && r.onlyDeviation ? soft : bad)(
        `offset deviation ${r.maxDeviationMm.toFixed(3)} mm (semantics report)`,
      );
    if (!cut || !seam) {
      bad('cut/seam pair missing — offset not verifiable');
      continue;
    }
    // Hull collapse: the derived line is (nearly) convex while the line it came from is not.
    const baseLine = spec.allowance.meaning === 'seam' ? seam : cut;
    const derivedLine = spec.allowance.meaning === 'seam' ? cut : seam;
    const hrBase = hullRatio(baseLine);
    const hrDerived = hullRatio(derivedLine);
    if (
      hrBase < OFFSET_HULL_SOURCE_MAX &&
      (hrDerived >= OFFSET_HULL_RATIO || r.hullRatio >= OFFSET_HULL_RATIO)
    ) {
      const msg = `offset collapsed to the convex hull (hull ratio ${hrDerived.toFixed(4)} vs source ${hrBase.toFixed(4)})`;
      const d = spec.allowance.allowanceMm;
      if (!hullPocketsOn() || hullPocketBlocks(baseLine, derivedLine, d)) bad(msg);
      else notes.push(`${b.block}: ${msg} (narrow bays)`);
    }
    // Independent check on the FILE (W2): the DERIVED line, read back, is the mitred allowance
    // offset of the line it came from — never closer than the allowance anywhere (a bitten bay, a
    // bevelled corner, a hull collapse across a neck), never further except inside a convex corner's
    // mitre (sides extended to their intersection) or, past MITER_LIMIT × allowance, its square cut.
    // A round join's arc stays inside the mitre and passes; a lobe or a corner overshoot does not.
    const allowance = spec.allowance.allowanceMm;
    const measured = parallelMeasure(
      derivedLine,
      baseLine,
      spec.allowance.meaning === 'seam' ? allowance : -allowance,
      // L13: a half on fold keeps no allowance across its fold line
      { lenient: true, fold: spec.halfFold && s.fold ? { a: s.fold.a, b: s.fold.b } : null },
    );
    const dev = measured.dev;
    worstDev = Math.max(worstDev, dev);
    if (dev > OFFSET_MAX_DEV_MM) {
      if (seamSoft && Number.isFinite(dev)) {
        soft(`seam line off the cut by up to ${dev.toFixed(2)} mm (SEAM LINE UNVERIFIED)`);
        if (measured.at) places.push(placeOf(b.block, cut, measured.at, dev, SEAM_OFF_CUT));
      } else bad(`derived line deviates ${dev.toFixed(3)} mm from a ${allowance} mm parallel`);
    }
  }
  const warn = confirmed.length
    ? [
        check(
          'G6-offset',
          confirmed,
          'warn',
          confirmedNotes.join('; '),
          null,
          "the operator's «unfold anyway» lifts only the 'run' check",
        ),
      ]
    : [];
  const facts = failed.filter((b) => b === '*' || hard.has(b));
  const main = check(
    'G6-offset',
    failed,
    'block',
    notes.join('; ') ||
      'derived lines are mitred allowance offsets (1 loop, no hull collapse, sides parallel, corners = mitre or square cut)',
    fmt(worstDev),
    `1 loop, no self-intersection, hull < ${OFFSET_HULL_RATIO}, dev ≤ ${OFFSET_MAX_DEV_MM} mm from the mitred offset (limit ${MITER_LIMIT} × allowance)`,
  );
  return [
    {
      ...main,
      ...(places.length ? { places } : {}),
      ...(failed.length ? { facts } : {}),
    },
    ...warn,
  ];
}

/** What the check step says at a G6 place of an unverified seam. */
export const SEAM_OFF_CUT = 'seam line off the cut';

// ── G7 ─────────────────────────────────────────────────────────────────────────────────────

export function g7(ctx: GateCtx): GateCheck {
  const ov = ctx.expect.overview;
  if (!ov || !Object.keys(ov).length) {
    return check('G7-overview', [], 'warn', 'no overview sheet — not evaluated');
  }
  const failed: string[] = [];
  const notes: string[] = [];
  for (const [identity, box] of Object.entries(ov)) {
    const bs = ctx.blocks.filter((b) => b.mb.identity === identity);
    if (!bs.length) continue;
    const W = box.maxX - box.minX;
    const H = box.maxY - box.minY;
    let best = Infinity;
    let bestBlock = '';
    for (const b of bs) {
      const c = ctx.contours.get(b.block)?.get(LAYERS.cut);
      if (!c) continue;
      const bb = bboxOf(c);
      const e = Math.max(
        Math.abs(bb.maxX - bb.minX - W) -
          Math.max(PATIMPORT.overviewBboxTolMm, W * PATIMPORT.overviewBboxTolRatio),
        Math.abs(bb.maxY - bb.minY - H) -
          Math.max(PATIMPORT.overviewBboxTolMm, H * PATIMPORT.overviewBboxTolRatio),
      );
      if (e < best) {
        best = e;
        bestBlock = b.block;
      }
    }
    if (best > 0) {
      failed.push(...bs.map((b) => b.block));
      notes.push(
        `${identity}: closest size ${bestBlock} off by ${best.toFixed(2)} mm beyond tolerance`,
      );
    }
  }
  return check(
    'G7-overview',
    failed,
    'warn',
    notes.join('; ') || 'overview bbox matches',
    null,
    '±1 mm or ±1 %',
  );
}

// ── G8 ─────────────────────────────────────────────────────────────────────────────────────

export function g8(ctx: GateCtx): GateCheck {
  const sizePairs: NonNullable<GateCheck['sizePairs']> = [];
  const failed: string[] = [];
  const notes: string[] = [];
  let worstSizes = 0;
  let preservedDxfPairs = 0;
  let confirmedPairs = 0;
  const rankOf = new Map(ctx.m.sizes.map((s) => [s.token, s.rank]));
  const byId = new Map<string, BlockInfo[]>();
  for (const b of ctx.blocks) {
    if (b.mb.sizeToken === UNI_TOKEN) continue;
    const list = byId.get(b.mb.identity) ?? [];
    list.push(b);
    byId.set(b.mb.identity, list);
  }
  const ev = ctx.expect.gradeByBlock;
  for (const [identity, bs] of byId) {
    if (bs.length < 2) continue;
    // SILENT-TAIL (17.10): the run is measured on the DRAWN line (layer 14 for a piece drawn on its
    // seam, layer 1 for one drawn on its cut), never on the allowance offset: the offset's corner
    // treatment is not a grade (palto SL: a 60 mm mitre spike at the underarm tip in 76–84 and a
    // bevel in 88 read "88 is 28 mm shorter than 84" on the cut while the seams grow 1321 → 1333).
    // The cut layer only when a size has no drawn line in the file (G1 names that block).
    const drawn = bs.map((b) => linesFor(ctx, b).line);
    const lineOf = (b: BlockInfo, i: number) =>
      drawn.every((l) => l) ? drawn[i] : ctx.contours.get(b.block)?.get(LAYERS.cut);
    const rows = bs
      .map((b, i) => {
        const c = lineOf(b, i);
        return {
          b,
          c,
          rank: rankOf.get(b.mb.sizeToken) ?? b.size?.rank ?? 0,
          area: c ? areaOf(c) : NaN,
        };
      })
      .sort((x, y) => x.rank - y.rank);
    function matchesPrint(row: (typeof rows)[number]) {
      const area = row.b.size?.printedCutAreaMm2;
      return (
        area != null &&
        row.b.spec?.allowance.meaning !== 'seam' &&
        row.c != null &&
        samePrintedCurve(row.c, row.b.size!.cut)
      );
    }
    const printedDrops = new Set(
      rows
        .filter(
          (r, i) =>
            i > 0 &&
            r.area < rows[i - 1].area &&
            r.area > 0.5 * rows[i - 1].area &&
            (r.b.size?.printedCutAreaMm2 ?? Infinity) <
              (rows[i - 1].b.size?.printedCutAreaMm2 ?? 0) &&
            matchesPrint(r) &&
            matchesPrint(rows[i - 1]),
        )
        .map((r) => r.b.block),
    );
    let bad = false;
    let silent = false;
    let grossAreaLoss = false;
    const coincident = new Map<string, string>();
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1];
      const row = rows[i];
      const approved = ev?.[row.b.block]?.confirmedRank;
      const sourceRank = approved ?? ev?.[row.b.block]?.coincidentDxfRank;
      if (
        sourceRank != null &&
        sourceRank === prev.b.size?.rank &&
        prev.c &&
        row.c &&
        sameDxfRankOutline(prev.c, row.c)
      ) {
        coincident.set(row.b.block, prev.b.block);
        if (approved != null) confirmedPairs++;
        else preservedDxfPairs++;
      }
    }
    for (let i = 1; i < rows.length; i++) {
      if (
        !(rows[i].area > rows[i - 1].area) &&
        !coincident.has(rows[i].b.block) &&
        !printedDrops.has(rows[i].b.block)
      ) {
        bad = true;
        sizePairs.push({
          identity,
          size: rows[i].b.mb.sizeToken,
          peer: rows[i - 1].b.mb.sizeToken,
          kind: 'area',
        });
        if (rows[i].area < rows[i - 1].area * (1 - PATIMPORT.areaGrowthTolerance))
          grossAreaLoss = true;
        // SILENT: a size under half its smaller neighbour is a sliver, whatever the run's length
        if (rows[i].area < 0.5 * rows[i - 1].area) silent = true;
        notes.push(
          `${identity}: ${rows[i - 1].b.mb.sizeToken} ${(rows[i - 1].area / 100).toFixed(1)} cm² ≥ ${rows[i].b.mb.sizeToken} ${(rows[i].area / 100).toFixed(1)} cm²`,
        );
        break;
      }
    }
    // SILENT: the run's own band — perimeter grows by about its median step (no drop, no loop),
    // and no two sizes on one outline where the drawing grades them (Anne Waistcoat 5XL a sliver,
    // XL through 5XL's crotch curve; Albuca's 9 sizes on one outline over graded lines)
    const tokenOf = new Map(rows.map((r) => [r.b.block, r.b.mb.sizeToken]));
    for (const p of sizeRunProblems(
      rows.flatMap((r) => (r.c ? [{ key: r.b.block, rank: r.rank, ring: r.c }] : [])),
    )) {
      if (p.kind === 'collapse' && coincident.get(p.keys[1]) === p.keys[0]) continue;
      // one outline the drawing draws once for both sizes (neither draws a line of its own beside
      // it): the run shares it by design — G8's area order says the rest
      if (p.kind === 'perimeter-drop' && printedDrops.has(p.keys[0])) continue;
      if (p.kind === 'collapse' && ev && p.keys.every((k) => ev[k]?.drawsOwn === false)) continue;
      bad = true;
      silent = true;
      const named = p.keys.map((k) => tokenOf.get(k) ?? k);
      const size = named[named.length - 1];
      const peer =
        p.keys.length > 1
          ? named[0]
          : rows[rows.findIndex((r) => r.b.block === p.keys[0]) - 1]?.b.mb.sizeToken;
      if (peer && peer !== size) {
        const previous = sizePairs.find(
          (q) => q.identity === identity && q.size === size && q.peer === peer,
        );
        if (!previous) sizePairs.push({ identity, size, peer, kind: p.kind });
        else if (p.kind === 'collapse') previous.kind = p.kind;
      }
      notes.push(
        `${identity}: ${
          p.kind === 'collapse'
            ? `sizes ${named.join(' and ')} are written on one outline, the drawing grades them`
            : p.note
        }`,
      );
    }
    if (bad) {
      failed.push(...rows.map((r) => r.b.block));
      // a two-size family's area order alone warns (as before); a SILENT problem holds at any length
      worstSizes = Math.max(
        worstSizes,
        silent ? 3 : grossAreaLoss ? rows.length : Math.min(2, rows.length),
      );
    }
  }
  // SILENT (G26): the grade model's other disagreements — shown here, never held
  const warns = Object.entries(ev ?? {})
    .filter(([b, e]) => e.warn && ctx.blocks.some((x) => x.block === b))
    .map(([b, e]) => `${b}: ${e.warn}`);
  const grade = warns.length
    ? ` · grade model (warning only): ${warns.slice(0, 8).join('; ')}${warns.length > 8 ? ` … +${warns.length - 8}` : ''}`
    : '';
  const exactSourceGeometry =
    ctx.m.source.generatedFusing === true ||
    ctx.m.source.files.some((file) => /\.rul$/i.test(file.name));
  const result = check(
    'G8-monotone',
    failed,
    exactSourceGeometry ? 'warn' : worstSizes > 2 ? 'block' : failed.length ? 'warn' : 'block',
    (notes.join('; ') ||
      (preservedDxfPairs || confirmedPairs
        ? 'the drawn size run passes'
        : 'area and outline length grow with size rank for every identity, no two sizes on one outline')) +
      (preservedDxfPairs
        ? ` · ${preservedDxfPairs} identical DXF rank pairs preserved as drawn`
        : '') +
      (confirmedPairs ? ` · ${confirmedPairs} identical pairs confirmed by the constructor` : '') +
      grade,
    null,
    `on the drawn line: increasing area (loss > ${PATIMPORT.areaGrowthTolerance * 100}% blocks when > 2 sizes); perimeter: no drop > ${SIZE_RUN.dropMm} mm / ${SIZE_RUN.dropShare * 100} %, no step > ${SIZE_RUN.spikeMul}× / +${SIZE_RUN.spikeAddMm} mm the run's median; ${confirmedPairs ? 'confirmed identical adjacent ranks kept separately' : preservedDxfPairs ? 'coincident ranks require distinct labelled DXF blocks' : 'no two sizes on one outline'}`,
  );
  if (result.severity === 'block' && sizePairs.length) result.sizePairs = sizePairs;
  return result;
}

// ── G9 ─────────────────────────────────────────────────────────────────────────────────────

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}

/** JSON-normalised (drops `undefined`, the way the embedding does). */
export const sameManifest = (a: unknown, b: unknown) =>
  deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

export function g9(ctx: GateCtx): GateCheck[] {
  const failed: string[] = [];
  const silent: string[] = [];
  const notes: string[] = [];
  const names = ctx.rt?.blockNames ?? ctx.m.blocks.map((b) => b.block);
  const derived = ctx.rules.deriveBlockSizes(names, (t) => ctx.sizeBare.has(t));
  const bare = ctx.rules.bareToken;
  for (const b of ctx.blocks) {
    const d = derived.get(b.block);
    if (b.mb.sizeToken === UNI_TOKEN) {
      if (d !== undefined) {
        failed.push(b.block);
        notes.push(`${b.block}: card derives size ${d} for a UNI block`);
      }
      continue;
    }
    if (d === undefined) {
      silent.push(b.block);
      continue;
    }
    if (bare(d) !== bare(b.mb.sizeToken)) {
      failed.push(b.block);
      notes.push(`${b.block}: card derives ${d}, manifest says ${b.mb.sizeToken}`);
    } else if (ci(b.block.slice(0, b.block.length - d.length - 1)) !== ci(b.mb.identity)) {
      failed.push(b.block);
      notes.push(`${b.block}: card identity ≠ manifest ${b.mb.identity}`);
    }
  }
  try {
    const got = ctx.read(ctx.text);
    if (!got) {
      failed.push('*');
      notes.push('no manifest embedded');
    } else if (!sameManifest(got, ctx.m)) {
      failed.push('*');
      notes.push('embedded manifest ≠ expected manifest');
    }
  } catch (e) {
    failed.push('*');
    notes.push(`manifest unreadable: ${e instanceof Error ? e.message : e}`);
  }
  const out: GateCheck[] = [
    check(
      'G9-sizes',
      failed,
      'block',
      notes.join('; ') || 'card size derivation and embedded manifest agree',
      derived.size,
      'exact',
    ),
  ];
  if (silent.length) {
    out.push(
      check(
        'G9-sizes',
        silent,
        'warn',
        `without the manifest the card derives no size for ${silent.length} block(s) (single-size file or rare size, Codex C2) — the card relies on the manifest path (F6b) for them`,
        silent.length,
        null,
      ),
    );
  }
  return out;
}

// ── G25 ────────────────────────────────────────────────────────────────────────────────────

/**
 * G25 (owner's plan, 4 Dec 2026, stage 1 — unconditional): no size leaves the file silently. For
 * every graded piece, each size of the file is a cut on layer 1 read back from the DXF, or is listed
 * in the manifest's `absentSizes` (outside the region's printed range, or marked by the operator).
 * A UNI piece (one outline for every size) is outside the comparison. A pair both cut and listed
 * absent fails too — the cut wins, the list is wrong.
 */
export function g25(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  const key = (identity: string, token: string) =>
    `${ci(identity)}|${ctx.rules.bareToken(token).toLowerCase()}`;
  const absent = new Set((ctx.m.absentSizes ?? []).map((a) => key(a.identity, a.token)));
  const cut = new Set<string>();
  for (const b of ctx.blocks)
    if ((ctx.rtByBlock.get(b.block) ?? []).some((p) => p.layer === LAYERS.cut))
      cut.add(key(b.mb.identity, b.mb.sizeToken));
  // a pair cut AND listed absent says two things: the list must not contradict the file
  for (const a of ctx.m.absentSizes ?? [])
    if (cut.has(key(a.identity, a.token))) {
      failed.push(a.identity);
      notes.push(`${a.identity}: size ${a.token} is cut but listed as absent (${a.why})`);
    }
  let pairs = 0;
  for (const piece of ctx.m.pieces) {
    const spec = ctx.specById.get(piece.identity);
    if (!spec || spec.ungraded) continue;
    const missing = ctx.m.sizes.filter((s) => {
      pairs++;
      const k = key(piece.identity, s.token);
      return !cut.has(k) && !absent.has(k);
    });
    if (!missing.length) continue;
    failed.push(piece.identity);
    notes.push(`${piece.identity}: no cut for size ${missing.map((s) => s.token).join(', ')}`);
  }
  const listed = ctx.m.absentSizes?.length ?? 0;
  return check(
    'G25-sizes-kept',
    failed,
    'block',
    notes.join('; ') ||
      `every size of every piece is a cut${listed ? ` or listed as absent (${listed})` : ''}`,
    pairs,
    null,
  );
}

// ── G28 ────────────────────────────────────────────────────────────────────────────────────

/**
 * G28 (operator-closing plan, stage 2 — a soft check, to confirm per piece): what lies inside a cut
 * reaches it. An internal line is printed once for every size (Oahu: BP's 20 lines, the same chains
 * in all nine sizes), so each one the sheet holds wholly inside a size's written cut must be bound
 * to that size, or taken out by the operator (grade D5). Not a comparison with the neighbours — a
 * larger size legitimately holds more — but "inside and not carried". The operator may ship a size
 * without its marks on purpose, never without knowing (Oahu BP 14-16: 1 of 20 carried).
 */
export function g28(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  let inside = 0;
  for (const b of ctx.blocks) {
    const e = ctx.expect.carryByBlock?.[b.block];
    if (!e) continue;
    inside += e.inside;
    if (e.carried + e.removed >= e.inside) continue;
    failed.push(b.block);
    notes.push(
      `${b.mb.identity} ${b.mb.sizeToken}: ${e.carried} of ${e.inside} internal lines carried${e.removed ? ` (${e.removed} removed by the operator)` : ''}`,
    );
  }
  return check(
    'G28-internals-carried',
    failed,
    'block',
    notes.join('; ') || 'every internal line inside a cut reaches its size',
    inside,
    null,
  );
}

// ── G27 ────────────────────────────────────────────────────────────────────────────────────

/**
 * Inspect raw layer 1 before the card parser can hide a crossing. Each block has one
 * exterior plus its declared holes or islands. G25 checks for missing cuts.
 */
export function g27(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  const places: GatePlace[] = [];
  let rings = 0;
  for (const b of ctx.blocks) {
    // lines only: the AAMA text of the block (name, size, quantity) sits on layer 1 too
    const ents = onLayer(rawOf(ctx, b.block), LAYERS.cut).filter(
      (e) => isPoly(e) || e.type === 'LINE',
    );
    if (!ents.length) continue;
    const closed = ents.filter((e) => isPoly(e) && e.closed);
    rings += closed.length;
    const expected = 1 + (b.size?.cutLoops?.length ?? 0);
    if (ents.length !== expected || closed.length !== expected) {
      failed.push(b.block);
      notes.push(
        `${b.block}: layer 1 holds ${ents.length} line(s), ${closed.length} closed — expected ${expected} closed`,
      );
      continue;
    }
    for (const { pts: ring } of closed) {
      const hits = ringSelfHits(ring);
      if (!hits.length) continue;
      failed.push(b.block);
      const h = hits[0];
      const pl = placeOf(
        b.block,
        ring,
        h.at,
        null,
        `the cut ${h.kind === 'cross' ? 'crosses' : h.kind === 'fold' ? 'folds back on' : 'touches'} itself`,
      );
      places.push(pl);
      notes.push(
        `${b.block}: the cut is not a simple ring — ${hits.length}${hits.length >= 5 ? '+' : ''} place(s), first ${h.kind} ${placeWords(pl)} (segments ${h.i}, ${h.j} of ${ring.length} vertices)`,
      );
      break;
    }
  }
  const c = check(
    'G27-simple-cut',
    failed,
    'block',
    notes.join('; ') || `all written cut rings are simple and closed (${rings})`,
    rings,
    null,
  );
  return places.length ? { ...c, places } : c;
}

// ── G10 ────────────────────────────────────────────────────────────────────────────────────

export function g10(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  const has = { has: (t: string) => ctx.sizeBare.has(t) };
  const uni: { raw: string; uniBase: string }[] = [];
  const graded = new Set<string>();
  for (const b of ctx.blocks) {
    const code = ctx.rules.splitBlockSize(b.block, has);
    const declared = b.mb.sizeToken === UNI_TOKEN;
    if (code.uni !== declared) {
      failed.push(b.block);
      notes.push(
        `${b.block}: ${declared ? 'ungraded piece' : 'graded block'} but the card reads uni=${code.uni}`,
      );
    }
    if (code.uni) uni.push({ raw: b.block, uniBase: code.uniBase });
    else graded.add(ci(b.mb.identity));
  }
  const groups = ctx.rules.uniGroupsOf(uni);
  const conflicts = [
    ...ctx.rules.uniDuplicateConflicts(groups),
    ...ctx.rules.uniGradedConflicts(groups, graded),
  ];
  for (const c of conflicts) {
    failed.push(...c.blocks);
    notes.push(`${c.kind}: ${c.subject} (${c.blocks.join(', ')})`);
  }
  return check(
    'G10-uni',
    failed,
    'block',
    notes.join('; ') || 'no UNI conflicts',
    conflicts.length,
    0,
  );
}

// ── G11 ────────────────────────────────────────────────────────────────────────────────────

export function g11(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  const seenBlocks = new Map<string, string>();
  const seenIds = new Map<string, string>();
  const exactRulGrade = ctx.m.source.files.some((file) => /\.rul$/i.test(file.name));
  // A PIECE NAME or separate SIZE label proves the source identity was already segmented: PLCK_L
  // is the identity while its size lives elsewhere. A bare block-name tail such as fresh FP_XS
  // proves no such split and is deliberately absent from this set.
  const presegmentedIdentities = new Set(
    (ctx.m.source.presegmentedIdentities ?? []).map((identity) => ci(identity)),
  );
  for (const p of ctx.m.pieces) {
    const k = ci(p.identity);
    if (seenIds.has(k)) {
      failed.push(p.identity);
      notes.push(`identity ${p.identity} not unique`);
    }
    seenIds.set(k, p.identity);
    // Grammar + "last token is not a size of the run" with the ONE exemption, the declared hand
    // of a pair (owner decision 9) — the same function the wizard's code cell runs
    // (manifest/identity.ts). G9 proves the card still splits FP_L_L right.
    const problem = identityProblem(p.identity, {
      isSizeToken: ctx.isSize,
      pair: { hand: p.pairHand, of: p.pairOf },
      isKnownCode: ctx.rules.isKnownCode,
    });
    if (
      problem &&
      !(
        (exactRulGrade || presegmentedIdentities.has(k)) &&
        /reads as a size of the run/.test(problem)
      )
    ) {
      failed.push(p.identity);
      notes.push(`${p.identity}: ${problem}`);
    }
    if ([p.code, ...p.mods].join('_') !== p.identity) {
      failed.push(p.identity);
      notes.push(`${p.identity}: ≠ code+mods ${[p.code, ...p.mods].join('_')}`);
    }
  }
  for (const b of ctx.m.blocks) {
    const want = `${b.identity}_${b.sizeToken}`;
    if (b.block !== want) {
      failed.push(b.block);
      notes.push(`${b.block}: not IDENTITY_SIZE (${want})`);
    }
    if (b.sizeToken !== UNI_TOKEN && !ctx.isSize(b.sizeToken)) {
      failed.push(b.block);
      notes.push(`${b.block}: size ${b.sizeToken} not in the card's run`);
    }
    if (/[^\x20-\x7e]/.test(b.block)) {
      failed.push(b.block);
      notes.push(`${b.block}: non-ASCII`);
    }
    const k = ci(b.block);
    if (seenBlocks.has(k)) {
      failed.push(b.block);
      notes.push(`block ${b.block} not unique`);
    }
    seenBlocks.set(k, b.block);
  }
  return check(
    'G11-grammar',
    failed,
    'block',
    notes.join('; ') || 'every block is IDENTITY_SIZE with a valid identity',
  );
}

// ── G12 ────────────────────────────────────────────────────────────────────────────────────

function grainOf(ctx: GateCtx, block: string): [PtMm, PtMm] | null {
  const g = onLayer(rawOf(ctx, block), LAYERS.grain)[0];
  return g && g.pts.length >= 2 ? [g.pts[0], g.pts[1]] : null;
}

export function g12(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  const pieces = new Map(ctx.m.pieces.map((p) => [p.identity, p]));
  let worstArea = 0;
  let worstBox = 0;
  let worstHd = 0;
  for (const L of ctx.m.pieces) {
    if (!L.pairHand) continue;
    const R = L.pairOf ? pieces.get(L.pairOf) : undefined;
    if (!R) {
      failed.push(L.identity);
      notes.push(`${L.identity}: pair sibling ${L.pairOf ?? '∅'} not in this file`);
      continue;
    }
    if (R.pairOf !== L.identity || R.pairHand === L.pairHand || !R.pairHand) {
      failed.push(L.identity, R.identity);
      notes.push(`${L.identity}/${R.identity}: pairOf/pairHand not reciprocal`);
      continue;
    }
    if (L.pairHand !== 'L') continue; // each pair once, from the left hand
    const lb = ctx.m.blocks.filter((b) => b.identity === L.identity);
    const rb = new Map(
      ctx.m.blocks.filter((b) => b.identity === R.identity).map((b) => [b.sizeToken, b]),
    );
    if (lb.length !== rb.size) {
      failed.push(L.identity, R.identity);
      notes.push(`${L.identity}/${R.identity}: size sets differ`);
    }
    for (const l of lb) {
      const r = rb.get(l.sizeToken);
      if (!r) continue;
      const lc = rawCut(ctx, l.block);
      const rc = rawCut(ctx, r.block);
      const bad = (why: string) => {
        failed.push(l.block, r.block);
        notes.push(`${l.block}/${r.block}: ${why}`);
      };
      if (!lc || !rc) {
        bad('cut line missing');
        continue;
      }
      // F14b (Codex C2): a zero / non-finite area made the ratio NaN, and NaN passed every `>`.
      const la = areaOf(lc);
      const ra = areaOf(rc);
      if (!(Number.isFinite(la) && la > 0 && Number.isFinite(ra) && ra > 0)) {
        bad(`cut area not a positive number (${fmt(la, 1)} / ${fmt(ra, 1)} mm²)`);
        continue;
      }
      const dA = Math.abs(la - ra) / Math.max(la, ra);
      worstArea = Math.max(worstArea, dA);
      if (!(dA <= PATIMPORT.pairAreaTol)) bad(`area differs ${(dA * 100).toFixed(3)} %`);
      if (l.notches !== r.notches) bad(`notches ${l.notches} ≠ ${r.notches}`);
      const lg = grainOf(ctx, l.block);
      const rg = grainOf(ctx, r.block);
      if (!lg || !rg || !(dist(lg[0], lg[1]) > 0) || !(dist(rg[0], rg[1]) > 0)) {
        // the mirror axis IS the grain (semantics/pairs.ts mirrorSizeAcrossGrain): without it the
        // mirror cannot be checked — G5 blocks a missing grain too
        bad('no grain axis — the mirror cannot be verified');
        continue;
      }
      // The writer's own transform (semantics/pairs.ts): `_R` = `_L` reflected across `_L`'s grain;
      // layout then translates the hands apart, so align the grain tails. The mirror axis is a
      // LINE: a source whose other hand carries the grain line reversed (CLO's mirrored piece —
      // the arrow's mirror image, tail and head swapped) is the same axis, so L's tail then lands
      // on R's head. A grain that is not parallel is another axis — R is not L's mirror across it.
      const ang = (g: [PtMm, PtMm]) => Math.atan2(g[1].y - g[0].y, g[1].x - g[0].x);
      let dd = Math.abs(ang(lg) - ang(rg)) % (2 * Math.PI);
      if (dd > Math.PI) dd = 2 * Math.PI - dd;
      const ddDeg = (dd * 180) / Math.PI;
      const reversed = Math.abs(ddDeg - 180) <= 0.5;
      if (!(ddDeg <= 0.5 || reversed)) bad(`grain directions differ (${ddDeg.toFixed(2)}°)`);
      const anchor = reversed ? rg[1] : rg[0];
      const T = reflection(lg[0], lg[1]);
      const dx = anchor.x - lg[0].x;
      const dy = anchor.y - lg[0].y;
      const M = lc.map((p) => {
        const q = applyAffine(T, p);
        return { x: q.x + dx, y: q.y + dy };
      });
      const bm = bboxOf(M);
      const br = bboxOf(rc);
      const box = Math.max(
        Math.abs(bm.minX - br.minX),
        Math.abs(bm.minY - br.minY),
        Math.abs(bm.maxX - br.maxX),
        Math.abs(bm.maxY - br.maxY),
      );
      worstBox = Math.max(worstBox, box);
      if (!(box <= PATIMPORT.pairBboxTolMm))
        bad(`R is not the mirror of L across the grain (bbox off ${box.toFixed(3)} mm)`);
      // The whole outline, not just its box (F14b, Codex C2): symmetric Hausdorff of mirrored L vs
      // R, both ways, sampled every 0.5 mm — an R with L's area and box but another shape fails.
      const h = pairHausdorff(M, rc);
      worstHd = Math.max(worstHd, Number.isFinite(h) ? h : Infinity);
      if (!(h <= PATIMPORT.pairHausdorffMm))
        bad(
          `R's outline is ${Number.isFinite(h) ? h.toFixed(3) : '∞'} mm off the mirror of L (≤ ${PATIMPORT.pairHausdorffMm})`,
        );
    }
  }
  return check(
    'G12-pair',
    failed,
    'block',
    notes.join('; ') || 'every _R is the mirror of its _L',
    `area ${fmt(worstArea * 100, 4)} % / bbox ${fmt(worstBox)} mm / outline ${fmt(worstHd)} mm`,
    `area ±${PATIMPORT.pairAreaTol * 100} %, bbox ±${PATIMPORT.pairBboxTolMm} mm, outline ≤ ${PATIMPORT.pairHausdorffMm} mm`,
  );
}

/** Symmetric Hausdorff distance of two closed lines, sampled every 0.5 mm (Infinity if far). */
function pairHausdorff(a: readonly PtMm[], b: readonly PtMm[]): number {
  const reach = 20;
  let h = 0;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const idx = new SegmentIndex([{ pts: y, closed: true }], 5);
    for (const p of sampleAlong(x, true, 0.5)) {
      h = Math.max(h, idx.nearest(p, reach));
      if (!(h <= reach)) return Infinity;
    }
  }
  return h;
}

// ── G13 ────────────────────────────────────────────────────────────────────────────────────

export function g13(m: ConversionManifest, requireGate: boolean): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  if (m.cutLayerIsFinal !== true) notes.push('cutLayerIsFinal is not true');
  if (m.units !== 'mm') notes.push(`units ${m.units}`);
  if (JSON.stringify(m.layers) !== JSON.stringify(LAYERS))
    notes.push('layer map differs from 1/14/7/4/8');
  for (const s of m.sizes) {
    if (!(s.sizeId > 0)) {
      failed.push(s.token);
      notes.push(`size ${s.token} has no card sizeId`);
    }
  }
  const ids = new Set(m.pieces.map((p) => p.identity));
  for (const p of m.pieces) {
    if (!p.fabrics.length) {
      failed.push(p.identity);
      notes.push(`${p.identity}: no fabric`);
    }
  }
  for (const b of m.blocks) {
    if (!ids.has(b.identity)) {
      failed.push(b.block);
      notes.push(`${b.block}: identity ${b.identity} not in pieces`);
    }
    if (!(b.sizeId > 0)) {
      failed.push(b.block);
      notes.push(`${b.block}: no card sizeId`);
    }
  }
  if (requireGate && !m.gate) notes.push('gate report not embedded');
  if (notes.length && !failed.length) failed.push('*');
  return check('G13-manifest', failed, 'block', notes.join('; ') || 'manifest invariants hold');
}

// ── G16 / G18 (A8 safety net) ────────────────────────────────────────────────────────
//
// The owner's wm M import (10.10) passed a DXF whose pieces carried the watermark WWW.PAFAVE.PL
// and stroke-font labels as ~300 layer-8 polylines per block, with grainlines taken from letter
// strokes. The real fix cleans the input sheet (stage A8 `clean`); these checks only refuse to
// vouch for such a file (D3: what the drawing does not prove, we ask).

/** One layer-8 item as the gate counts it (drill squares excluded). */
export type InternalStroke = { pts: PtMm[]; closed: boolean; lengthMm: number; cell: string };

export type GlyphStats = {
  strokes: InternalStroke[];
  short: InternalStroke[];
  /** Short strokes per 60 mm cell (absolute grid, by the stroke's first point). */
  cells: Map<string, number>;
  densest: { cell: string; n: number; at: PtMm } | null;
  lengthMm: number;
};

const cellKey = glyphCellKey;

/** Layer-8 strokes of one block, short ones (< `glyphShortMm`) and their densest cell. */
export function glyphStats(ents: readonly RawEntity[]): GlyphStats {
  const strokes: InternalStroke[] = [];
  for (const e of ents) {
    if (e.layer !== LAYERS.internal || e.pts.length < 2) continue;
    if (!(isPoly(e) || e.type === 'LINE') || isDrill(e)) continue;
    strokes.push({
      pts: e.pts,
      closed: e.closed,
      lengthMm: polylineLength(e.pts, e.closed),
      cell: cellKey(e.pts[0]),
    });
  }
  const short = undashed(strokes.filter((s) => s.lengthMm < PATIMPORT.glyphShortMm));
  const cells = new Map<string, number>();
  for (const s of short) cells.set(s.cell, (cells.get(s.cell) ?? 0) + 1);
  let densest: GlyphStats['densest'] = null;
  for (const [cell, n] of cells) {
    if (densest && n <= densest.n) continue;
    const [i, j] = cell.split(',').map(Number);
    densest = {
      cell,
      n,
      at: { x: (i + 0.5) * PATIMPORT.glyphCellMm, y: (j + 0.5) * PATIMPORT.glyphCellMm },
    };
  }
  return { strokes, short, cells, densest, lengthMm: strokes.reduce((a, s) => a + s.lengthMm, 0) };
}

/** G16's verdict on one block's strokes: null = fine, else the reason (no block prefix). */
export function glyphProblem(st: GlyphStats): string | null {
  const nShort = st.short.length;
  const d = st.densest;
  const tooMany = nShort >= PATIMPORT.glyphMaxShortPerBlock;
  const tooDense = !!d && d.n >= PATIMPORT.glyphMaxShortPerCell;
  if (!tooMany && !tooDense) return null;
  return `${nShort} short strokes (< ${PATIMPORT.glyphShortMm} mm) inside, densest ${PATIMPORT.glyphCellMm} mm cell ${d?.n ?? 0} around (${d ? `${d.at.x.toFixed(0)}, ${d.at.y.toFixed(0)}` : '—'})`;
}

const glyphCache = new WeakMap<GateCtx, Map<string, GlyphStats>>();
function glyphsOf(ctx: GateCtx, block: string): GlyphStats {
  let m = glyphCache.get(ctx);
  if (!m) glyphCache.set(ctx, (m = new Map()));
  let st = m.get(block);
  if (!st) m.set(block, (st = glyphStats(rawOf(ctx, block))));
  return st;
}

const GLYPH_WHY =
  'lines inside the piece look like lettering or a watermark — the drawing has junk inside the piece';

export function g16(ctx: GateCtx): GateCheck {
  if (!ctx.raw) return check('G16-glyphs', ['*'], 'block', `own reader failed: ${ctx.rawError}`);
  const failed: string[] = [];
  const notes: string[] = [];
  let worstShort = 0;
  let worstCell = 0;
  for (const { block } of ctx.blocks) {
    const st = glyphsOf(ctx, block);
    worstShort = Math.max(worstShort, st.short.length);
    worstCell = Math.max(worstCell, st.densest?.n ?? 0);
    const why = glyphProblem(st);
    if (!why) continue;
    failed.push(block);
    notes.push(`${block}: ${why}`);
  }
  return check(
    'G16-glyphs',
    failed,
    'block',
    failed.length
      ? [GLYPH_WHY, ...notes].join('; ')
      : 'no lettering-like strokes inside the pieces',
    `${worstShort} short / ${worstCell} per cell`,
    `< ${PATIMPORT.glyphMaxShortPerBlock} short per block, < ${PATIMPORT.glyphMaxShortPerCell} per ${PATIMPORT.glyphCellMm} mm cell`,
  );
}

// ── G20 (A2) ─────────────────────────────────────────────────────────────────────────────
//
// wm M (10.10): the collar drawn inside the back was written as a rectangle on the back's layer 8
// — a piece lost and a line cut into the back. The pieces stage now seeds such an outline and keeps
// it off the host's internal lines; this check refuses to vouch for a file where it happened anyway.

const shoelace = (pts: readonly PtMm[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
};

/** Layer-8 contours of one block that look like a piece drawn inside it: [area mm², at]. */
export function nestedPieces(ents: readonly RawEntity[]): { areaMm2: number; at: PtMm }[] {
  const cut = ents.find((e) => e.layer === LAYERS.cut && isPoly(e) && e.closed && e.pts.length > 2);
  if (!cut) return [];
  const A = shoelace(cut.pts);
  const out: { areaMm2: number; at: PtMm }[] = [];
  for (const e of ents) {
    if (e.layer !== LAYERS.internal || e.pts.length < 3 || !(isPoly(e) || e.type === 'LINE'))
      continue;
    const n = e.pts.length;
    const shut =
      e.closed || Math.hypot(e.pts[0].x - e.pts[n - 1].x, e.pts[0].y - e.pts[n - 1].y) <= 0.5;
    if (!shut || isDrill(e)) continue;
    const a = shoelace(e.pts);
    // its own shape (a seam line or another size's outline is ≥ 45 % of the cut and stays a copy)
    if (a < PATIMPORT.nestedPieceMinMm2 || a > 0.45 * A) continue;
    const b = bboxOf(e.pts);
    out.push({ areaMm2: a, at: { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } });
  }
  return out;
}

export function g20(ctx: GateCtx): GateCheck {
  if (!ctx.raw)
    return check('G20-nested-piece', ['*'], 'block', `own reader failed: ${ctx.rawError}`);
  const failed: string[] = [];
  const notes: string[] = [];
  let worst = 0;
  for (const { block } of ctx.blocks) {
    const hits = nestedPieces(rawOf(ctx, block));
    if (!hits.length) continue;
    const big = hits.sort((x, y) => y.areaMm2 - x.areaMm2)[0];
    worst = Math.max(worst, big.areaMm2);
    failed.push(block);
    notes.push(
      `${block}: a closed ${(big.areaMm2 / 100).toFixed(0)} cm² outline inside at (${big.at.x.toFixed(0)}, ${big.at.y.toFixed(0)})`,
    );
  }
  return check(
    'G20-nested-piece',
    failed,
    'block',
    failed.length
      ? ['a piece seems drawn inside another piece — seed it on the pieces step', ...notes].join(
          '; ',
        )
      : 'no closed outline of a piece inside another piece',
    `${(worst / 100).toFixed(0)} cm²`,
    `< ${PATIMPORT.nestedPieceMinMm2 / 100} cm² (a shape ≤ 45 % of the cut)`,
  );
}

/** Distance from `p` to segment a–b. */
function segDist(p: PtMm, a: PtMm, b: PtMm): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export function g18(ctx: GateCtx): GateCheck {
  const near = PATIMPORT.grainStrokeNearMm;
  const dense = PATIMPORT.glyphMaxShortPerCell;
  const hard: string[] = [];
  const soft: string[] = [];
  const notes: string[] = [];
  for (const b of ctx.blocks) {
    const g = b.size?.grain;
    if (!g || g.origin === 'operator') continue; // two clicks are the operator's word
    const st = glyphsOf(ctx, b.block);
    if (!st.short.length) continue;
    const ev = g.evidence?.length ? g.evidence.join('+') : 'unrecorded';
    // the end's own cell, and the cells of the short strokes it touches (its "arrowheads")
    let lettered: { at: PtMm; n: number } | null = null;
    for (const end of [g.a, g.b]) {
      const heads = st.short.filter((s) => closestOnPolyline(end, s.pts, s.closed).d <= near);
      for (const c of [cellKey(end), ...heads.map((s) => s.cell)]) {
        const n = st.cells.get(c) ?? 0;
        if (n >= dense && (!lettered || n > lettered.n)) lettered = { at: end, n };
      }
    }
    if (lettered) {
      hard.push(b.block);
      notes.push(
        `${b.block}: the grainline (${g.origin}, ${ev}) ends among ${lettered.n} short strokes at (${lettered.at.x.toFixed(0)}, ${lettered.at.y.toFixed(0)}) — it was read from lettering; draw it in details`,
      );
      continue;
    }
    // a grain the source DXF draws on its own grain layer is its author's word: only lettering
    // around its ends speaks against it (CLO's notch-side marks sit beside the grain)
    if (g.evidence?.includes('dxf-layer')) continue;
    const touching = st.short.filter((s) => s.pts.some((p) => segDist(p, g.a, g.b) <= near));
    if (touching.length) {
      soft.push(b.block);
      notes.push(
        `${b.block}: the grainline (${g.origin}, ${ev}) touches ${touching.length} short stroke(s) inside the piece`,
      );
    }
  }
  return check(
    'G18-grain-source',
    [...hard, ...soft],
    hard.length ? 'block' : 'warn',
    notes.join('; ') || 'no found grainline stands on lettering',
    hard.length ? `${hard.length} from lettering` : soft.length ? `${soft.length} touching` : 0,
    `ends not in a ${PATIMPORT.glyphCellMm} mm cell of ≥ ${dense} short strokes; ≥ ${near} mm from short strokes`,
  );
}

// ── G19 (A8b): the cut line traced around tile chrome ─────────────────────────────────────

const CHROME_WHY = 'the cut line runs around a registration mark / tile chrome';

/**
 * One block's written rings (cut, seam) against the tile chrome near it, in words:
 *  - `block`: a hairpin round a 1 mm bar within 1 mm of chrome (the bracket-trace signature — a
 *    standalone hairpin, a slit notch, a narrow dart, a belt loop, is not judged), and a stretch
 *    ≥ 5 mm ON a mark (a bracket, a tile label);
 *  - `warn`: a stretch ≥ 5 mm ON a frame line — a CF / fold / hem may lie on a tile edge.
 * Chrome the operator kept as line work never reaches here: there is always a way out.
 */
export function chromeProblems(
  ents: readonly RawEntity[],
  chrome: readonly ChromeLine[] | undefined,
  /** A traced scan: its line wobbles in 2 mm steps (leonie), and a scan has no vector chrome. */
  raster = false,
  visibleSourceCut?: PtMm[],
  support?: ChromeSupport,
): { block: string[]; warn: string[] } {
  const out = { block: [] as string[], warn: [] as string[] };
  if (!chrome?.length) return out;
  const marks = new ChromeIndex(chrome.filter((c) => c.mark).map((c) => c.pts));
  const frames = new ChromeIndex(chrome.filter((c) => !c.mark).map((c) => c.pts));
  const r = CHROME_GATE.hairpinNearMm;
  const nearChrome = (p: PtMm) => marks.near(p, r) || frames.near(p, r);
  const onFrame: { word: string; run: ReturnType<typeof onChrome>[number] }[] = [];
  for (const layer of [LAYERS.cut, LAYERS.seam]) {
    for (const e of ents) {
      if (e.layer !== layer || !isPoly(e) || e.pts.length < 4) continue;
      const word = layer === LAYERS.cut ? 'cut' : 'seam';
      for (const h of raster ? [] : hairpins(e.pts, e.closed))
        if ([h.at, ...h.pts].some(nearChrome))
          out.block.push(
            `the ${word} line goes out and back round a ${h.capMm.toFixed(1)} mm bar ${h.legMm.toFixed(0)} mm long at (${h.at.x.toFixed(0)}, ${h.at.y.toFixed(0)})`,
          );
      let runs = onChrome(e.pts, e.closed, marks);
      if (
        runs.length &&
        word === 'cut' &&
        e.closed &&
        visibleSourceCut &&
        samePrintedCurve(e.pts, visibleSourceCut)
      ) {
        const source = new ChromeIndex([[...visibleSourceCut, visibleSourceCut[0]]]);
        runs = onChrome(e.pts, e.closed, marks, source);
      }
      for (const run of runs) {
        if (
          !raster &&
          e.closed &&
          support &&
          supportedPassage(run, e.pts, marks, support, word === 'seam')
        ) {
          out.warn.push(
            `the ${word} line passes a registration mark for ${run.lengthMm.toFixed(1)} mm along a supported straight edge`,
          );
          continue;
        }
        out.block.push(
          `the ${word} line runs ${run.lengthMm.toFixed(0)} mm on a registration mark from (${run.from.x.toFixed(0)}, ${run.from.y.toFixed(0)})`,
        );
      }
      // a frame: a short contact may be a CF / fold on the tile edge (warn); a long one — more
      // than 100 mm per block, cut and seam together — is the frame traced as the piece edge
      // (Redcafe BP_L_53_52: the seam ran 273 mm along a tile frame and passed)
      for (const run of onChrome(e.pts, e.closed, frames)) onFrame.push({ word, run });
    }
  }
  if (onFrame.length) {
    const total = onFrame.reduce((a, f) => a + f.run.lengthMm, 0);
    const words = [...new Set(onFrame.map((f) => f.word))].join(' and ');
    const at = onFrame[0].run.from;
    const where = `from (${at.x.toFixed(0)}, ${at.y.toFixed(0)})`;
    if (CHROME_GATE.frameBlocks || total > CHROME_GATE.frameBlockMm)
      out.block.push(
        `the ${words} runs ${total.toFixed(0)} mm along a tile frame ${where} — the frame was traced as the piece edge; if the edge truly lies on the tile edge, keep the frame on the Files step`,
      );
    else
      out.warn.push(
        `the ${words} line runs ${total.toFixed(0)} mm on a tile frame ${where} — check it is the garment edge (a CF / fold on the tile edge)`,
      );
  }
  return out;
}

export function g19(ctx: GateCtx): GateCheck {
  if (!ctx.raw) return check('G19-chrome', ['*'], 'block', `own reader failed: ${ctx.rawError}`);
  const hard: string[] = [];
  const soft: string[] = [];
  const notes: string[] = [];
  let n = 0;
  for (const { block, spec, size } of ctx.blocks) {
    const print = ctx.expect.ownPrintByBlock?.[block];
    const cut = ctx.contours.get(block)?.get(LAYERS.cut);
    const support =
      ctx.expect.manifest.automaticDraft &&
      print?.length &&
      cut &&
      size &&
      spec?.allowance.meaning === 'cut' &&
      !size.unconfirmed &&
      !size.repair &&
      !size.notChecked &&
      !size.builtLine &&
      !size.cutLoops?.length
        ? {
            print,
            cut,
            seamAllowance:
              size.offset?.ok && !size.seamUnverified ? spec.allowance.allowanceMm : undefined,
          }
        : undefined;
    const why = chromeProblems(
      rawOf(ctx, block),
      ctx.expect.chromeByBlock?.[block],
      ctx.expect.hausdorffP95Mm > PATIMPORT.hausdorffP95VectorMm,
      ctx.expect.identityByBlock?.[block]?.visibleSourceCut,
      support,
    );
    const all = [...why.block, ...why.warn];
    if (!all.length) continue;
    n += all.length;
    (why.block.length ? hard : soft).push(block);
    notes.push(
      `${block}: ${all.slice(0, 3).join('; ')}${all.length > 3 ? ` (+${all.length - 3})` : ''}`,
    );
  }
  return check(
    'G19-chrome',
    [...hard, ...soft],
    hard.length ? 'block' : 'warn',
    hard.length || soft.length
      ? [hard.length ? CHROME_WHY : 'a garment edge runs near page markings', ...notes].join('; ')
      : 'no cut or seam line traced around tile chrome',
    n,
    'no hairpin ≤ 2 mm wide, 3–25 mm long within 1 mm of tile chrome; no unsupported stretch ≥ 5 mm on a mark (block); on frames > 100 mm per block blocks, less warns',
  );
}

// ── G21 (P1): continuity provenance ────────────────────────────────────────────────────────────

/** G21: a stretch lies on the chains it names: share of it (ends' junction hops left out). */
export const CONTINUITY_ON_CHAIN_SHARE = 0.98;
/** G21: the written line runs along the used stretch: share of it within reach of the line. */
export const CONTINUITY_COVER_SHARE = 0.9;
/** Roles an R0 path may never lie on (pieces/walls.ts NOT_EDGE_ROLES). */
const CONT_NOT_EDGE = new Set(['notch', 'internal', 'grain', 'seam']);
/** Roles an R1 / R2 stretch may never lie on (pieces/walls.ts NOT_SPAN_ROLES). */
const CONT_NOT_SPAN = new Set(['internal', 'grain', 'seam']);

/**
 * G21 (P1): a size closed through continuity walls must carry its proof, and the proof must hold —
 * the manifest entry matches the run's record (rules, chains, anchors); every edge's rule holds
 * (R0 never on a notch / internal / grain / seam line, R1 / R2 never on an internal / grain / seam
 * line and on one line, a bracketed path between anchors on both sides); the stretch lies on the chains it
 * names (ownership) and the written line runs along it (coverage); the D3 verdict is recorded, on
 * ≥ 2 anchor ranks, and every measured check is within what it allowed. Any mismatch blocks.
 */
export function g21(ctx: GateCtx): GateCheck {
  const failed: string[] = [];
  const notes: string[] = [];
  let n = 0;
  const reach = Math.max(PATIMPORT.snapMm, 0.5);
  for (const b of ctx.blocks) {
    const rec = b.size?.continuity;
    const mc = b.mb.continuity;
    if (!rec && !mc) continue;
    n++;
    const bad = (why: string) => {
      failed.push(b.block);
      notes.push(`${b.block}: ${why}`);
    };
    if (!rec || !mc) {
      bad(
        rec
          ? 'the manifest does not record its continuity closure'
          : 'a continuity entry with no closure behind it',
      );
      continue;
    }
    if (JSON.stringify(continuityOfBlock(rec)) !== JSON.stringify(continuityOfBlock(mc))) {
      bad('the manifest entry does not match the run');
      continue;
    }
    // from here on the DURABLE record (the manifest's) is what is checked
    if (!mc.edges.length) {
      bad('closed through continuity walls but names none');
      continue;
    }
    const v = mc.verdict;
    if (!v || v.anchors.length < 2 || !v.checks.length) {
      bad('no D3 verdict on ≥ 2 anchor ranks');
      continue;
    }
    const off = v.checks.find(
      (c) =>
        !(c.hMm <= c.hAllowMm) ||
        !(c.hu <= c.huAllow) ||
        !(c.growth >= c.band[0] && c.growth <= c.band[1]) ||
        !(c.dk <= c.kMax),
    );
    if (off) {
      bad(`the recorded verdict against rank ${off.vs} is outside what it allowed`);
      continue;
    }
    const geo = ctx.expect.continuityByBlock?.[b.block];
    if (!geo || geo.edges.length !== mc.edges.length) {
      bad('its continuity stretches cannot be checked (no geometry)');
      continue;
    }
    mc.edges.forEach((e, k) => {
      const what = `${e.rule} on chain ${e.chains.join('+')}`;
      if (e.roles.some((r) => (e.rule === 'R0' ? CONT_NOT_EDGE : CONT_NOT_SPAN).has(r)))
        bad(`${what}: lies on a ${e.roles.join('/')} line`);
      else if (e.rule !== 'R0' && e.chains.length !== 1) bad(`${what}: ${e.rule} names one line`);
      else if (
        e.bracket &&
        !(v.anchors.some((a) => a < rec.rank) && v.anchors.some((a) => a > rec.rank))
      )
        bad(`${what}: through an unclassified line without anchors on both sides`);
      const g = geo.edges[k];
      const chainIdx = new SegmentIndex(
        g.chainLines.map((l) => ({ pts: l, closed: false })),
        5,
      );
      const { line } = linesFor(ctx, b);
      const lineIdx = line ? new SegmentIndex([{ pts: line, closed: true }], 5) : null;
      let tot = 0;
      let onChain = 0;
      let covered = 0;
      for (const pl of g.pts) {
        const s = sampleAlong(pl, false, 0.25);
        const L = polylineLength(pl, false);
        let arc = 0;
        for (let i = 0; i < s.length; i++) {
          if (i) arc += dist(s[i - 1], s[i]);
          if (arc < 1.2 || L - arc < 1.2) continue; // the junction hops onto the line
          tot++;
          if (chainIdx.nearest(s[i], 2) <= 0.35) onChain++;
          if (lineIdx && lineIdx.nearest(s[i], 2) <= reach) covered++;
        }
      }
      if (!tot) return;
      if (onChain / tot < CONTINUITY_ON_CHAIN_SHARE)
        bad(
          `${what}: ${((onChain / tot) * 100).toFixed(1)} % of the stretch lies on the chains it names`,
        );
      else if (covered / tot < CONTINUITY_COVER_SHARE)
        bad(`${what}: the written line runs along ${((covered / tot) * 100).toFixed(1)} % of it`);
    });
  }
  return check(
    'G21-continuity',
    failed,
    'block',
    notes.length
      ? notes.slice(0, 6).join('; ')
      : n
        ? `${n} block(s) closed through continuity walls: provenance and verdict hold`
        : 'no block closed through continuity walls',
  );
}

// ── G23 (D6): every tile sheet in the export, no piece twice or in halves ─────────────────────

/**
 * G23 (D6, one PDF = one garment): every tile sheet the pages carry is in the drawing; every sheet
 * that holds pieces exports at least one (none dropped silently); and no cross-sheet question that
 * would put a piece in the export twice (a copy, an alternative rendering of the whole pattern) or
 * in halves (a piece split between sheets) is left open. The passport's expected pieces (when it
 * lists them) are compared in the note — an expectation, never a block.
 */
export function g23(ctx: GateCtx): GateCheck {
  const sc = ctx.expect.sheets;
  if (!sc) return check('G23-sheets', [], 'block', 'one tile sheet (nothing to check)');
  const problems: string[] = [];
  const inDrawing = new Set(sc.parts.map((p) => p.sheet));
  const gone = sc.tileSheets.filter((k) => !inDrawing.has(k));
  if (gone.length)
    problems.push(`tile sheet ${gone.map((k) => k + 1).join(', ')} is not in the drawing`);
  for (const p of sc.parts)
    if (p.pieces > 0 && p.exported === 0)
      problems.push(
        `sheet ${p.sheet + 1} holds ${p.pieces} ${p.pieces === 1 ? 'piece' : 'pieces'}, none is in the export`,
      );
  problems.push(...sc.open);
  const found = sc.parts.map((p) => `sheet ${p.sheet + 1}: ${p.exported}/${p.pieces}`).join(', ');
  const passport =
    sc.expected != null
      ? `; passport expects ${sc.expected} pieces${sc.expectedMissing?.length ? `, not found: ${sc.expectedMissing.slice(0, 6).join(', ')}` : ''}`
      : '';
  return check(
    'G23-sheets',
    problems.length ? ['*'] : [],
    'block',
    problems.length
      ? `${problems.join('; ')} (exported per sheet ${found})${passport}`
      : `every tile sheet is in the export (${found})${passport}`,
    `${sc.parts.length} sheets`,
    'every sheet with pieces exports; no piece twice or in halves',
  );
}

// ── G22 / G24 (MOOD Ф0) ───────────────────────────────────────────────────────────────────

/** G22: share of the written line that must lie on the rank's own pen (off the common edges). */
export const IDENTITY_SHARE_MIN = 0.85;
/** G22: a written sample lies on a source line within this distance, mm. */
export const IDENTITY_REACH_MM = 0.5;
/** G22: below this share of the line off the common edges the size claims no pen (a band). */
const IDENTITY_OWN_FLOOR = 0.2;

/**
 * G22: a pen measured off the drawing (a recovered rhythm; the class's own lines) reads off by
 * more — a size drawn in such a rhythm passes at this share (palto's sleeve: 80 % own, 20 % on a
 * line the neighbour size was ranked with where the two coincide).
 */
export const IDENTITY_SHARE_MIN_MEASURED = 0.75;
/** G22: at least this share of the line (off the common edges) on the size's own pen at all. */
export const IDENTITY_OWN_MIN = 0.5;

/**
 * G22 measure on a written closed line: per 0.5 mm sample, on the size's own pen (`own`), on an
 * edge every size uses (`excused`: common lines; `shared`: another pen's line this size lands on,
 * at most half the line), on a line provably another size's (`foreign`), or on nothing known.
 * `share` = own / (own + foreign) — the pen it lies on; `ownAll` = own / everything not excused.
 * `share` null: the line runs on the excused edges almost everywhere (no pen claim to check).
 */
export function identityShare(
  line: readonly PtMm[],
  g: {
    own: readonly PtMm[][];
    excused: readonly PtMm[][];
    shared?: readonly PtMm[][];
    foreign?: readonly PtMm[][];
  },
  reachMm = IDENTITY_REACH_MM,
): { share: number | null; ownAll: number; foreignAll: number; samples: number } {
  const s = sampleAlong(line, true, 0.5);
  const idx = (ls: readonly PtMm[][] = []) =>
    new SegmentIndex(
      ls.map((pts) => ({ pts, closed: false })),
      5,
    );
  const ownIdx = idx(g.own);
  const excIdx = idx(g.excused);
  const shIdx = idx(g.shared);
  const forIdx = idx(g.foreign);
  const near = (ix: SegmentIndex, p: PtMm) => !ix.empty && ix.nearest(p, reachMm) <= reachMm;
  let on = 0;
  let off = 0;
  let counted = 0;
  let sharedN = 0;
  for (const p of s) {
    if (near(ownIdx, p)) {
      on++;
      counted++;
      continue;
    }
    if (near(excIdx, p)) continue;
    // an edge drawn once by another pen that this size lands on: excused up to half the line
    if (sharedN < 0.5 * s.length && near(shIdx, p)) {
      sharedN++;
      continue;
    }
    counted++;
    if (near(forIdx, p)) off++;
  }
  // the line runs on edges every size uses almost everywhere: no pen claim — unless what is left
  // lies mostly on another size's line (the one stretch that tells the sizes apart is foreign)
  if (!s.length || !counted || (counted < IDENTITY_OWN_FLOOR * s.length && off <= 0.5 * counted))
    return { share: null, ownAll: 1, foreignAll: 0, samples: s.length };
  return {
    share: on + off ? on / (on + off) : 0,
    ownAll: on / counted,
    foreignAll: off / counted,
    samples: s.length,
  };
}

/**
 * G22 (MOOD Ф0, R12): a size block of an identity-encoded run lies on its rank's pen. The source
 * says which pen draws each size (declared dash, recovered motif, its key); a written size whose
 * line runs on another pen is another size under this one's label (Mood Paris: "16" = 00's line,
 * monotone, closed, every other check green). A rank whose pen is unknown proves nothing.
 */
export function g22(ctx: GateCtx): GateCheck {
  const by = ctx.expect.identityByBlock;
  // SILENT (G26, inside G22): the grade model's neighbour verdict — the size's outline leaves the
  // family's grade for ANOTHER size's drawn line. Evidence of the same claim G22 makes (a size lies
  // on its own line) read off the geometry, so it holds on every run with a wall model, keyed or not
  const gradeFailed: string[] = [];
  const gradeNotes: string[] = [];
  for (const b of ctx.blocks) {
    const e = ctx.expect.gradeByBlock?.[b.block];
    if (!e?.hold) continue;
    gradeFailed.push(b.block);
    gradeNotes.push(
      `${b.block}: off its own line onto another size's (grade model, G26) — ${e.hold}`,
    );
  }
  if (!by || f0Off())
    return gradeFailed.length
      ? check(
          'G22-identity',
          gradeFailed,
          'block',
          gradeNotes.join('; '),
          null,
          "no size outline on another size's line where the grade puts its own (G26)",
        )
      : check('G22-identity', [], 'block', 'no identity-encoded size run — not evaluated');
  const failed: string[] = [...gradeFailed];
  const notes: string[] = [...gradeNotes];
  const facts22: string[] = [];
  let worst = 1;
  let measured = 0;
  let kinked = 0;
  const places22: GatePlace[] = [];
  for (const b of ctx.blocks) {
    const g0 = by[b.block];
    if (!g0) continue;
    if (!g0.pen) {
      failed.push(b.block);
      notes.push(`${b.block}: the size's own line is not known (no key sample matches it)`);
      continue;
    }
    // the size's own print (its ink layer with the blanks of its dash) is its own line as much as
    // the chains of its class are: the outline was built on it
    const print = ownPrintOfBlock(ctx, b.block, linesFor(ctx, b).line ?? []);
    const g: IdentityGeometry = print.length
      ? {
          ...g0,
          own: [...g0.own, ...print],
          ...(g0.ownStrict ? { ownStrict: [...g0.ownStrict, ...print] } : {}),
        }
      : g0;
    const { line, layer } = linesFor(ctx, b);
    if (!line) {
      failed.push(b.block);
      facts22.push(b.block);
      notes.push(`${b.block}: no written line on layer ${layer}`);
      continue;
    }
    // KINKS: no bend off its own line, whatever the share (a stretch on a neighbour's line is a
    // few % of a long outline)
    const kinks = kinksOfBlock(ctx, b, g, line);
    if (kinks.length) {
      failed.push(b.block);
      kinked++;
      const k0 = kinks.reduce((a, r) => (r.offMm * r.lengthMm > a.offMm * a.lengthMm ? r : a));
      notes.push(
        `${b.block}: ${kinks.length} bend${kinks.length > 1 ? 's' : ''} off its own line (${g.pen}) the drawing does not make — worst ${k0.lengthMm.toFixed(1)} mm long, ${k0.offMm.toFixed(1)} mm off, turning ${k0.turnDeg.toFixed(0)}°`,
      );
      // the place: the worst bend (length × offset), the one the note names
      places22.push(placeOf(b.block, line, k0.at, k0.offMm, 'worst bend off its own line'));
    }
    const { share, ownAll, foreignAll } = identityShare(line, g);
    if (share == null) continue;
    measured++;
    worst = Math.min(worst, share);
    const min = g.exact ? IDENTITY_SHARE_MIN : IDENTITY_SHARE_MIN_MEASURED;
    if (share < min || ownAll < IDENTITY_OWN_MIN) {
      failed.push(b.block);
      notes.push(
        `${b.block}: ${(ownAll * 100).toFixed(0)} % on its own line (${g.pen}), ${(foreignAll * 100).toFixed(0)} % on another size's`,
      );
    }
  }
  const c22 = check(
    'G22-identity',
    failed,
    'block',
    notes.join('; ') ||
      `every size lies on its own line (${measured} measured, worst ${(worst * 100).toFixed(0)} %, no bend off it)`,
    fmt(worst),
    `≥ ${IDENTITY_SHARE_MIN} (declared pen) / ${IDENTITY_SHARE_MIN_MEASURED} (measured) of own + another size's line on its own pen, ≥ ${IDENTITY_OWN_MIN} of the line; no stretch > ${KINK.runMm} mm off it by ≥ ${KINK.offMm} mm${kinked ? ` (${kinked} kinked)` : ''}`,
  );
  const withPlaces = places22.length ? { ...c22, places: places22 } : c22;
  return facts22.length ? { ...withPlaces, facts: facts22 } : withPlaces;
}

/** G24: an area step bigger than this × its neighbours' grade step is a face across two pieces. */
export const ONE_PIECE_JUMP = 1.25;
/** G24: the jump's excess over the neighbours' step, in median grade steps of the identity. */
export const ONE_PIECE_EXCESS = 2;
/** G24: …and at least this share of the smaller size's area. */
export const ONE_PIECE_SHARE = 0.1;

/**
 * G24 (MOOD Ф0): one outline holds one piece. The pieces stage names faces that hold another
 * piece's header or overlap another piece's outline of the same size (`onePieceByBlock`); here, per
 * identity over its written sizes, an area step larger than ×1.25 the steps on both sides of it (a
 * face that grew by a neighbouring piece — Mood Margaux's collar joining the front's neckline).
 */
export function g24(ctx: GateCtx): GateCheck {
  if (f0Off()) return check('G24-one-piece', [], 'block', 'probe switch: not evaluated');
  const failed: string[] = [];
  const notes: string[] = [];
  for (const [block, why] of Object.entries(ctx.expect.onePieceByBlock ?? {}))
    if (ctx.blocks.some((b) => b.block === block)) {
      failed.push(block);
      notes.push(`${block}: ${why}`);
    }
  const rankOf = new Map(ctx.m.sizes.map((s) => [s.token, s.rank]));
  const byId = new Map<string, { block: string; rank: number; area: number }[]>();
  for (const b of ctx.blocks) {
    if (b.mb.sizeToken === UNI_TOKEN) continue;
    const c = ctx.contours.get(b.block)?.get(LAYERS.cut);
    if (!c) continue;
    const list = byId.get(b.mb.identity) ?? [];
    list.push({
      block: b.block,
      rank: rankOf.get(b.mb.sizeToken) ?? b.size?.rank ?? 0,
      area: areaOf(c),
    });
    byId.set(b.mb.identity, list);
  }
  let worst = 0;
  for (const [identity, rows0] of byId) {
    const rows = rows0.sort((x, y) => x.rank - y.rank);
    if (rows.length < 3) continue;
    // per-rank step between written neighbours (a skipped rank spreads the step)
    const step = rows.map((r, i) =>
      i ? (r.area - rows[i - 1].area) / Math.max(1, r.rank - rows[i - 1].rank) : NaN,
    );
    const pos = step.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    const median = pos.length ? pos[pos.length >> 1] : 0;
    for (let i = 1; i < rows.length; i++) {
      const nb = [step[i - 1], step[i + 1]].filter((v) => Number.isFinite(v) && v > 0);
      if (!nb.length || !(step[i] > 0)) continue;
      const ratio = step[i] / Math.max(...nb);
      worst = Math.max(worst, ratio);
      // …and the excess is a piece, not a grade break: ≥ 2 median steps over the neighbours'
      // (leonie's 44 → 46 grows ×2 its neighbours' step on a real grade change, +1 median step)
      // …and a piece's worth: ≥ 10 % of the smaller outline (a grade breakpoint adds a few %)
      if (
        ratio > ONE_PIECE_JUMP &&
        step[i] - Math.max(...nb) >= ONE_PIECE_EXCESS * median &&
        step[i] - Math.max(...nb) >= ONE_PIECE_SHARE * rows[i - 1].area
      ) {
        failed.push(rows[i].block);
        notes.push(
          `${identity}: ${rows[i - 1].block} → ${rows[i].block} grows ${(step[i] / 100).toFixed(1)} cm² per size, ×${ratio.toFixed(2)} its neighbours' step`,
        );
      }
    }
  }
  return check(
    'G24-one-piece',
    failed,
    'block',
    notes.join('; ') || 'every outline holds one piece',
    fmt(worst),
    `no other piece's header or same-size overlap > 5 %; area step ≤ ×${ONE_PIECE_JUMP} its neighbours' or < ${ONE_PIECE_EXCESS} median steps / ${ONE_PIECE_SHARE * 100} % of the area over them`,
  );
}

// ── G25 (KINKS) ───────────────────────────────────────────────────────────────────────────

/**
 * G25 (inside G22): a written size line leaves its own drawn line. Samples every `stepMm`; a
 * sample is ON when it lies within `reachMm` of the size's own lines, their end tangents carried
 * `extMm` (a corner closed by its own stub, ramp or extended edges lies on them), a common edge or
 * a derived edge G15 audits (bridge, band cut). A KINK is a run of OFF samples longer than `runMm`
 * that is ≥ `offMm` off the own lines at its worst — the mood probe's (4) measure, read on the
 * gate's own evidence. Measured on the Mood sample (11 files, 452 outlines), no outline the probe
 * finds clean has such a run; a hold is a question, never a wrong export.
 */
export const KINK = {
  stepMm: 0.25,
  reachMm: 0.5,
  extMm: 12,
  runMm: 2,
  offMm: 0.5,
  /** own lines farther than this from a sample count as this far (no own line near at all) */
  farMm: 50,
};

export type KinkRun = { at: PtMm; lengthMm: number; offMm: number; turnDeg: number };

/** The open lines' end tangents (from ~2 mm back) carried `extMm` past each end. */
function tangentExtensions(lines: readonly PtMm[][], extMm: number): PtMm[][] {
  const out: PtMm[][] = [];
  for (const pts of lines) {
    const n = pts.length;
    if (n < 2 || dist(pts[0], pts[n - 1]) < 0.05) continue;
    if (polylineLength(pts, false) < 3) continue;
    for (const end of [0, 1] as const) {
      const p = end ? pts[n - 1] : pts[0];
      let k = end ? n - 1 : 0;
      const step = end ? -1 : 1;
      let acc = 0;
      while (k + step >= 0 && k + step < n && acc < 2) {
        acc += dist(pts[k], pts[k + step]);
        k += step;
      }
      const q = pts[k];
      const L = dist(p, q);
      if (L < 1e-6) continue;
      out.push([p, { x: p.x + ((p.x - q.x) / L) * extMm, y: p.y + ((p.y - q.y) / L) * extMm }]);
    }
  }
  return out;
}

/**
 * G25 measure: the kinks of a written closed line against its own lines (see `KINK`). `own` are the
 * size's own drawn lines; `excused` the common edges and audited derived edges (never measured as
 * own: a sample on them is simply not off).
 */
export function kinkRuns(
  line: readonly PtMm[],
  own: readonly PtMm[][],
  excused: readonly PtMm[][],
  k = KINK,
): KinkRun[] {
  if (line.length < 3) return [];
  const idx = (ls: readonly PtMm[][]) =>
    new SegmentIndex(
      ls.map((pts) => ({ pts, closed: false })),
      4,
    );
  const ownIdx = idx(own);
  const onIdx = idx([...own, ...tangentExtensions(own, k.extMm), ...excused]);
  const s = sampleAlong(line, true, k.stepMm);
  const n = s.length;
  if (!n) return [];
  const off = s.map((p) => onIdx.nearest(p, k.reachMm) > k.reachMm);
  const first = off.indexOf(false);
  // nowhere on a line it may lie on (Codex: no own line at all, or a line wholly another size's):
  // the whole outline is one run off its own line
  if (first < 0)
    return [
      {
        at: s[n >> 1],
        lengthMm: n * k.stepMm,
        offMm: own.length ? Math.min(k.farMm, ownIdx.nearest(s[n >> 1], k.farMm)) : k.farMm,
        turnDeg: 0,
      },
    ];
  // heading change over ±1.5 mm around sample i (degrees, 0…180)
  const w = Math.max(1, Math.round(1.5 / k.stepMm));
  const turnAt = (i: number) => {
    const a = s[(i - w + n) % n];
    const b = s[i];
    const c = s[(i + w) % n];
    const h1 = Math.atan2(b.y - a.y, b.x - a.x);
    const h2 = Math.atan2(c.y - b.y, c.x - b.x);
    let t = Math.abs(((h2 - h1) * 180) / Math.PI) % 360;
    if (t > 180) t = 360 - t;
    return t;
  };
  const out: KinkRun[] = [];
  let run: number[] = [];
  const flush = () => {
    const L = run.length * k.stepMm;
    if (L > k.runMm) {
      let worst = 0;
      let turn = 0;
      for (const i of run) {
        worst = Math.max(worst, Math.min(k.farMm, ownIdx.nearest(s[i], k.farMm)));
        turn = Math.max(turn, turnAt(i));
      }
      // the bends where it leaves and rejoins its line count too
      turn = Math.max(turn, turnAt((run[0] - 1 + n) % n), turnAt((run[run.length - 1] + 1) % n));
      out.push({ at: s[run[run.length >> 1]], lengthMm: L, offMm: worst, turnDeg: turn });
    }
    run = [];
  };
  for (let j = 1; j <= n; j++) {
    const i = (first + j) % n;
    if (off[i]) run.push(i);
    else flush();
  }
  return out;
}

/** G25: is this run a kink — long enough off every line it may lie on, and off its own line? */
export const isKink = (r: KinkRun, k = KINK) => r.lengthMm > k.runMm && r.offMm >= k.offMm;

/**
 * G25 (KINKS) inside G22: per measured block, its kinks (`isKink` runs) — a size block of an
 * identity-encoded run has no bend its own drawn line does not have: no stretch where it leaves its
 * own pen's line (for a neighbouring size's line, a tile mark, a corner cut short) and comes back.
 * The owner (Ulmus, 12.10): "part of the lines in some sizes are crooked with bends — it must not
 * be so". A kinked outline that passed every other check is the silent wrong export D3 forbids.
 */
function kinksOfBlock(ctx: GateCtx, b: BlockInfo, g: IdentityGeometry, line: PtMm[]): KinkRun[] {
  // only a size the drawing's own KEY names (a printed size-line key sample): there the pen is the
  // size's identity and its line is the line the outline must lie on (palto measures a rhythm per
  // size with no key, and its sizes coincide along long edges)
  if (!g.keyed) return [];
  // an empty strict set (every line of the pen is another size's class line: S and L read as one
  // row) is no line of its own to lie on — one run off it, held (Codex)
  const own = g.ownStrict ?? g.own;
  const derived = (ctx.expect.derivedByBlock?.[b.block] ?? []).map((d) => d.pts);
  // GRADE P1: the chord across a notch drawn as the outline is no bend (the notch is on layer 4)
  const chords = (ctx.expect.notchChordsByBlock?.[b.block] ?? []).map((c) => [...c.chord]);
  // (iii) a line the operator declared shared by this size explains a stretch lying on it (as an
  // excused line: not off), never measures one — the off distance stays to the own line
  const declared = ctx.expect.sharedWallsByBlock?.[b.block] ?? [];
  const runs = kinkRuns(line, own, [...g.excused, ...derived, ...chords, ...declared]);
  if (typeof process !== 'undefined' && process.env?.PATIMPORT_KINK_DEBUG)
    console.log(
      `@@KINK ${JSON.stringify({ block: b.block, runs: runs.map((r) => ({ ...r, kink: isKink(r) })) })}`,
    );
  return runs.filter((r) => isKink(r));
}

/** Whole garment, before multiplication by size, mirrored copy or fabric. */
export function g29({ expected, exported }: { expected: number; exported: number }): GateCheck {
  return check(
    'G29-piece-list',
    ['*'],
    'block',
    `Incomplete pattern. The PDF lists ${expected} pieces. The export includes ${exported} distinct source ${exported === 1 ? 'piece' : 'pieces'} across all fabrics.`,
    exported,
    expected,
  );
}
