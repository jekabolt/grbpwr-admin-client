// F5 probe — piece semantics + proposeSizeMap (08-CONTRACT §7). Sections:
//   A  offsetContour: analytic square, slit, concave bodice (no hull), inset, split → topology
//   B  allowance text: multilingual statements + the sheet text of every corpus PDF vs truth.json
//   C  proposeSizeMap: every corpus size run × typical card runs
//   D  synthetic families → buildPieceSpecs → writeAndGate: seam-only offset (G6 ±0.2), forced
//      hull (negative), fold → unfold (area ×2 ±0.1 %), "cut 2" pair → `_R` mirror (G12), grain gate,
//      PDF-style features (notches, drill, labelled grain, dart), names / UNI / duplicates
//   E  every CLO DXF of the corpus via the fast path → buildPieceSpecs → writeAndGate G1–G13
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as blockCode from 'components/managers/tech-card/components/nesting/block-code';
import { decide } from 'components/managers/tech-card/components/pattern-import/autopilot/policy';
import {
  chooseDxfSizeLabel,
  dxfPresegmentedIdentities,
  readDxf,
  segmentDxf,
  dxfFastPath,
} from 'lib/pattern-import/adapters/dxf';
import type { DxfPieceCandidate } from 'lib/pattern-import/adapters/dxf';
import { extractPdf, DEFAULT_EXTRACT_OPTS, setPdfjsLoader } from 'lib/pattern-import/adapters/pdf';
import {
  cornersOf,
  familyCornerKinds,
  familySharedSquares,
} from 'lib/pattern-import/semantics/offset';
import type { PdfjsModule } from 'lib/pattern-import/adapters/pdf';
import { type CardBlockRules, writeAndGate } from 'lib/pattern-import/gate';
import {
  allowanceFromTexts,
  buildPieceSpecsDetailed,
  detectAllowance,
  offsetContour,
  parallelDeviation,
  readAllowanceText,
  unfoldAreaError,
} from 'lib/pattern-import/semantics';
import {
  SegIndex,
  areaOf,
  bboxOf,
  convexHull,
  hullRatio,
  reflection,
  applyAffine,
  sampleAlong,
} from 'lib/pattern-import/semantics/geom';
import { isTitleLabel } from 'lib/pattern-import/semantics/names';
import { drawnSeam, measuredAllowance } from 'lib/pattern-import/semantics/allowance';
import { classifyFeatures } from 'lib/pattern-import/semantics/features';
import {
  createProposeSizeMap,
  needsConfirmation,
  proposeSizeMap,
} from 'lib/pattern-import/sizes/map';
import type {
  AllowanceDecision,
  BoxMm,
  CardSize,
  Chain,
  ChainSet,
  GateCheckId,
  GateReport,
  IRText,
  LineClass,
  ManifestSize,
  ManifestSource,
  PieceCandidate,
  PieceFamily,
  PieceSpec,
  PtMm,
  SemanticsInput,
  Sheet,
  SizeMap,
  SizeRun,
  WriteJob,
} from 'lib/pattern-import/types';

const rules: CardBlockRules = blockCode;
const REPO = process.env.PATIMPORT_REPO ?? process.cwd();
const CORPUS =
  process.env.PATIMPORT_CORPUS ??
  '/Users/jekabolt/go/src/github.com/jekabolt/tmp/plans/pdf-to-dxf/corpus/';
const REPORTS =
  process.env.PATIMPORT_REPORTS ??
  '/Users/jekabolt/go/src/github.com/jekabolt/tmp/plans/pdf-to-dxf/reports/';
setPdfjsLoader(
  () =>
    import(
      pathToFileURL(path.resolve(REPO, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href
    ) as Promise<PdfjsModule>,
);

// ── harness ─────────────────────────────────────────────────────────────────────────────────
type Row = { section: string; what: string; ok: boolean; detail: string };
const rows: Row[] = [];
let section = '';
const ck = (ok: boolean, what: string, detail = '') => {
  rows.push({ section, what, ok, detail });
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}${detail ? `  — ${detail}` : ''}`);
  return ok;
};
const head = (s: string) => {
  section = s;
  console.log(`\n${s}`);
};
const failing = (r: GateReport) =>
  r.checks.filter((c) => !c.ok && c.severity === 'block').map((c) => c.id);
const checkOf = (r: GateReport, id: GateCheckId) => r.checks.find((c) => c.id === id);
const gateLine = (r: GateReport) =>
  r.checks
    .map((c) => `${c.id.split('-')[0]}${c.ok ? '✓' : c.severity === 'block' ? '✗' : '!'}`)
    .join(' ');
const ab = (p: string) => {
  const b = fs.readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

// ── shapes ──────────────────────────────────────────────────────────────────────────────────
function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  n: number,
): PtMm[] {
  const out: PtMm[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return out;
}
/** Front bodice (CCW): concave armhole and neckline — the shapes a hull would fill. */
function bodice(k = 1): PtMm[] {
  const s = (p: PtMm) => ({ x: p.x * k, y: p.y * k });
  return [
    { x: 0, y: 0 },
    { x: 250, y: 0 },
    ...arc(250, 560, 70, 180, -90, -180, 40),
    { x: 70, y: 600 },
    ...arc(0, 600, 70, 80, 0, -90, 30).slice(1),
  ].map(s);
}
/** Back half against a fold at x = 0 (CCW), fold edge (0,540)→(0,0). */
function backHalf(k = 1): PtMm[] {
  const s = (p: PtMm) => ({ x: p.x * k, y: p.y * k });
  return [
    { x: 0, y: 0 },
    { x: 220, y: 0 },
    ...arc(220, 560, 60, 180, -90, -180, 40),
    { x: 60, y: 600 },
    ...arc(0, 600, 60, 60, 0, -90, 30).slice(1),
  ].map(s);
}

/**
 * L13: a tapering spiral band (the ulmus LOWER SKIRT RUFFLE), CCW, its 570 mm foot on y = 0 from
 * x = 0 to 570: the band winds up and over to its narrow tip at `endDeg`, which crosses the foot's
 * line (> 180°: the half overlaps itself once unfolded) or stops short of it (< 180°: a slot).
 */
function ruffleHalf(k: number, endDeg: number): PtMm[] {
  const ro = (d: number) => 870 - (540 * d) / 180;
  const n = 120;
  const outer: PtMm[] = [];
  const inner: PtMm[] = [];
  for (let i = 0; i <= n; i++) {
    const d = (endDeg * i) / n;
    const a = (d * Math.PI) / 180;
    outer.push({ x: -300 + ro(d) * Math.cos(a), y: ro(d) * Math.sin(a) });
    inner.push({ x: -300 + 300 * Math.cos(a), y: 300 * Math.sin(a) });
  }
  return [{ x: 0, y: 0 }, ...outer, ...inner.slice(1).reverse()].map((p) => ({
    x: p.x * k,
    y: p.y * k,
  }));
}

// ── a tiny synthetic sheet + chain set builder ──────────────────────────────────────────────
type Fx = {
  chains: Chain[];
  classes: LineClass[];
  texts: IRText[];
  families: PieceFamily[];
};
function fx(): Fx & {
  cls: (role: LineClass['role'], label?: string | null) => number;
  chain: (pts: PtMm[], closed: boolean, cls: number) => number;
  text: (s: string, at: PtMm) => number;
} {
  const f: Fx = { chains: [], classes: [], texts: [], families: [] };
  const lengthOf = (pts: PtMm[], closed: boolean) => {
    let L = 0;
    for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      L += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return L;
  };
  return {
    ...f,
    get chains() {
      return f.chains;
    },
    get classes() {
      return f.classes;
    },
    get texts() {
      return f.texts;
    },
    get families() {
      return f.families;
    },
    cls(role, label = null) {
      const id = f.classes.length;
      f.classes.push({
        id,
        role,
        sizeLabel: label,
        chains: [],
        totalLengthMm: 0,
        evidence: [],
        confidence: 1,
      });
      return id;
    },
    chain(pts, closed, cls) {
      const id = f.chains.length;
      const lengthMm = lengthOf(pts, closed);
      f.chains.push({
        id,
        pts,
        closed,
        ranges: [{ path: id, from: 0, to: pts.length }],
        motif: null,
        style: 0,
        lengthMm,
      });
      f.classes[cls].chains.push(id);
      f.classes[cls].totalLengthMm += lengthMm;
      return id;
    },
    text(s, at) {
      const id = f.texts.length;
      f.texts.push({
        id,
        text: s,
        anchor: at,
        bbox: { minX: at.x, minY: at.y, maxX: at.x + 30, maxY: at.y + 5 },
        fontSizeMm: 5,
        rotationDeg: 0,
        layer: null,
        src: { file: '0', page: 0, op: 0, sub: 0 },
      });
      return id;
    },
  };
}

const RUN3: SizeRun = {
  encoding: 'declared-dash',
  sizes: ['S', 'M', 'L'].map((label, rank) => ({ label, rank, classId: null, file: null })),
  evidence: [],
};
const CARD3: CardSize[] = [
  { sizeId: 11, name: 's_46ta_m', token: 'S', rank: 0 },
  { sizeId: 12, name: 'm_48ta_m', token: 'M', rank: 1 },
  { sizeId: 13, name: 'l_50ta_m', token: 'L', rank: 2 },
];
const SCALE3 = [0.96, 1, 1.04];

function sheetOf(texts: IRText[]): Sheet {
  return {
    id: 0,
    poses: [],
    pairs: [],
    bbox: { minX: -1000, minY: -1000, maxX: 5000, maxY: 5000 },
    missing: [],
    paths: [],
    texts,
    rasters: [],
    styles: [],
    warnings: [],
  };
}
const inside = (p: PtMm, poly: PtMm[]) => {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
};

/** One family × 3 sizes: each rank's outline is its own size-class chain; extras are shared. */
function addFamily(
  F: ReturnType<typeof fx>,
  seed: number,
  shape: (k: number) => PtMm[],
  dx: number,
  extras: { pts: PtMm[]; closed: boolean; role: LineClass['role'] }[] = [],
  texts: string[] = [],
  ranks = [0, 1, 2],
) {
  const sizeCls = RUN3.sizes.map(
    (s) =>
      F.classes.find((c) => c.role === 'size' && c.sizeLabel === s.label)?.id ??
      F.cls('size', s.label),
  );
  const move = (p: PtMm) => ({ x: p.x + dx, y: p.y });
  const extraIds = extras.map((e) => {
    const k = F.classes.find((c) => c.role === e.role && c.sizeLabel == null)?.id ?? F.cls(e.role);
    return F.chain(e.pts.map(move), e.closed, k);
  });
  const textIds = texts.map((t, i) => F.text(t, move({ x: 60, y: 200 + i * 12 })));
  const cands: PieceCandidate[] = ranks.map((r) => {
    const outer = shape(SCALE3[r]).map(move);
    const wall = F.chain(outer, true, sizeCls[r]);
    return {
      seed,
      rank: r,
      outer,
      walls: [wall],
      inside: extraIds.filter((id) => F.chains[id].pts.every((p) => inside(p, outer))),
      textsInside: textIds,
      outcome: 'closed',
      areaMm2: areaOf(outer),
      bbox: bboxOf(outer),
      sourceCoverage: 1,
      p95Mm: 0,
    };
  });
  F.families.push({ seed, candidates: cands, monotone: true });
}

const SCOPE = {
  scopeKey: 'main',
  fabricPurpose: 'main',
  bomLineKey: '',
  label: 'main',
  isInterlining: false,
};
const SOURCE: ManifestSource = {
  files: [{ name: 'probe', sha256: '0'.repeat(64), bytes: 0, kind: 'pdf', pages: 1 }],
  scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
  sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
  sizeEncoding: 'declared-dash',
  variant: null,
};

async function gate(
  pieces: PieceSpec[],
  map: SizeMap,
  wallsOf: (id: string, rank: number) => PtMm[][] | undefined,
  src = SOURCE,
  dialect: WriteJob['dialect'] = 'r2000',
  openFolds?: string[],
  automaticDraft = false,
) {
  const sizes: ManifestSize[] = map.entries.flatMap((e) =>
    e.card
      ? [
          {
            token: e.card.token,
            sizeId: e.card.sizeId,
            name: e.card.name,
            sourceLabel: e.source.label,
            rank: e.card.rank,
          },
        ]
      : [],
  );
  const job: WriteJob = {
    techCardId: 1,
    scope: SCOPE,
    pieces: pieces.map((p) => ({ ...p, fabrics: ['main'] })),
    sizes,
    source: src,
    generator: 'patimport:semantics',
    dialect,
  };
  const tokens = new Set(
    [
      ...map.entries.flatMap((e) => (e.card ? [e.card.token] : [])),
      ...map.unmapped.map((c) => c.token),
    ].map((t) => t.toLowerCase()),
  );
  return writeAndGate(job, {
    automaticDraft,
    rules,
    sizeTokens: tokens,
    wallsOf,
    now: () => new Date(0),
    ...(openFolds ? { openFolds } : {}),
  });
}

const CUT10: AllowanceDecision = {
  meaning: 'cut',
  allowanceMm: 10,
  origin: 'operator',
  evidence: [],
};
const SEAM10: AllowanceDecision = {
  meaning: 'seam',
  allowanceMm: 10,
  origin: 'operator',
  evidence: [],
};

function input(
  F: ReturnType<typeof fx>,
  fileAllowance: AllowanceDecision,
  extra: Partial<SemanticsInput> = {},
): SemanticsInput {
  const set: ChainSet = {
    chains: F.chains,
    classes: F.classes,
    bundles: [],
    orphans: [],
    warnings: [],
  };
  return {
    sheet: sheetOf(F.texts),
    set,
    run: RUN3,
    sizeMap: proposeSizeMap(RUN3, CARD3),
    families: F.families,
    fileAllowance,
    pieceOverrides: {},
    operatorGrain: {},
    ...extra,
  };
}

/** A1: arrowhead barbs (8 mm back, 4 mm aside, ≈ 27°) at both ends of a vertical grain line. */
const barbs = (x: number, y0: number, y1: number, ends: 0 | 1 | 2 = 2) =>
  [
    [y0, 1],
    [y1, -1],
  ]
    .slice(0, ends)
    .flatMap(([y, dir]) =>
      [-4, 4].map((dx) => ({
        pts: [
          { x, y },
          { x: x + dx, y: y + dir * 8 },
        ],
        closed: false,
        role: 'internal' as const,
      })),
    );

const grainLine = (x: number, y0: number, y1: number) => [
  { x, y: y0 },
  { x, y: (y0 + y1) / 2 },
  { x, y: y1 },
];

// ═════════════════════════════════════════════════════════════════════════════════════════
export async function main(args: string[] = []): Promise<number> {
  const synthetic = args.includes('--synthetic');
  const json: Record<string, unknown> = {};

  // ── A ─────────────────────────────────────────────────────────────────────────────────
  head('A  offsetContour (clipper-based)');
  {
    const sq = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const r = offsetContour(sq, 10);
    const b = bboxOf(r.pts);
    ck(
      Math.abs(areaOf(r.pts) - 120 * 120) < 0.01 &&
        r.pts.length === 4 &&
        Math.abs(b.minX + 10) < 1e-3 &&
        Math.abs(b.maxX - 110) < 1e-3 &&
        r.report.ok &&
        r.report.maxDeviationMm <= 0.01,
      'W2 square +10 mm: mitred corners — exactly 120 × 120, 4 vertices, no arc',
      `${areaOf(r.pts).toFixed(2)} mm², ${r.pts.length} vertices, bbox ${b.minX}..${b.maxX}, dev ${r.report.maxDeviationMm.toFixed(4)}`,
    );
    // W2: an L (reflex corner) both ways — every corner sharp, areas analytic
    const Lsh = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 50, y: 50 },
      { x: 50, y: 100 },
      { x: 0, y: 100 },
    ];
    const lo = offsetContour(Lsh, 10);
    const li = offsetContour(Lsh, -10);
    ck(
      Math.abs(areaOf(lo.pts) - 11900) < 0.01 &&
        lo.pts.length === 6 &&
        Math.abs(areaOf(li.pts) - 3900) < 0.01 &&
        li.pts.length === 6 &&
        lo.report.ok &&
        li.report.ok,
      'W2 L-shape ±10: reflex corner mitred inward, convex corners outward (11900 / 3900 mm², 6 vertices)',
      `${areaOf(lo.pts).toFixed(2)} (${lo.pts.length}) / ${areaOf(li.pts).toFixed(2)} (${li.pts.length})`,
    );
    const narrowBay = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 180, y: 100 },
      { x: 180, y: 50 },
      { x: 120, y: 50 },
      { x: 120, y: 100 },
      { x: 60, y: 100 },
      { x: 60, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    const closedBay = offsetContour(narrowBay, 15);
    ck(
      closedBay.report.ok && closedBay.report.loops === 1,
      'outward allowance may close one narrow bay without inventing an inner cut',
      `${closedBay.report.reason ?? 'ok'}; loops ${closedBay.report.loops}`,
    );
    ck(
      chooseDxfSizeLabel([
        { value: 'S', layer: '15' },
        { value: 'L', layer: '1' },
      ]) === 'L' &&
        chooseDxfSizeLabel([
          { value: 'S', layer: '1' },
          { value: 'M', layer: '15', tagged: true },
        ]) === 'M',
      'DXF piece size outranks garment annotation; ATTRIB remains authoritative',
    );
    // W2: a 20° tip — the mitre would reach 10 / sin 10° = 57.6 mm: square-cut at 2 × 10 mm
    // (MITER_LIMIT, SILENT-TAIL: real CAD never reaches further), perpendicular to the bisector
    const tip = [
      { x: 0, y: -200 * Math.tan((10 * Math.PI) / 180) },
      { x: 200, y: 0 },
      { x: 0, y: 200 * Math.tan((10 * Math.PI) / 180) },
    ];
    const rt = offsetContour(tip, 10);
    const reachX = Math.max(...rt.pts.map((p) => p.x));
    const atCut = rt.pts.filter((p) => Math.abs(p.x - 220) < 1e-6);
    ck(
      rt.report.ok &&
        Math.abs(reachX - 220) < 1e-6 &&
        atCut.length === 2 &&
        rt.report.maxDeviationMm <= 0.01,
      'W2 20° tip +10: square cut at 2 × allowance (x = 220), perpendicular to the bisector',
      `reach ${reachX.toFixed(3)}, ${atCut.length} points on the cut, dev ${rt.report.maxDeviationMm.toFixed(4)}`,
    );
    // SILENT-TAIL: one corner, one treatment in every size. A sleeve-like tip (≈ 152° turn, 15 mm
    // allowance) drawn sharp in two sizes and with a 0.9 mm flat across its point in the third
    // (palto SL 88: 87.8° + 63.5°): the flat size's cut is the same square cut at 2 × 15 mm from
    // the point where its sides meet, and the cut perimeters grow with the seams (the old per-vertex
    // mitres gave a 60 mm spike in the sharp sizes and a bevel in the flat one: 88 "28 mm shorter").
    {
      const tipRun = (k: number, flat: boolean) => {
        // apex at (0, 0) pointing down (−y), each side 14° off the vertical → a 152° turn
        const L = 300 * k;
        const t = Math.tan((14 * Math.PI) / 180);
        const at = (y: number, side: -1 | 1) => ({ x: side * y * t, y });
        // a 0.9 mm flat across the point, its ends 0.1 mm apart in height (a fill artefact)
        const h = 0.45 / t;
        const tip = flat ? [at(h + 0.1, 1), at(h - 0.1, -1)] : [{ x: 0, y: 0 }];
        return [at(L, 1), ...tip, at(L, -1), { x: 0, y: L * 1.2 }].reverse();
      };
      const per = (p: PtMm[]) =>
        p.reduce(
          (s0, q, i) =>
            s0 + Math.hypot(p[(i + 1) % p.length].x - q.x, p[(i + 1) % p.length].y - q.y),
          0,
        );
      const sizes = [
        { k: 0.98, flat: false },
        { k: 1.0, flat: false },
        { k: 1.02, flat: true },
      ].map((z) => {
        const seam = tipRun(z.k, z.flat);
        const r = offsetContour(seam, 15);
        return {
          seam,
          r,
          reach: -Math.min(...r.pts.map((q) => q.y)),
          per: per(r.pts),
          seamPer: per(seam),
        };
      });
      const ok =
        sizes.every((z) => z.r.report.ok && z.r.report.maxDeviationMm <= 0.01) &&
        sizes.every((z) => Math.abs(z.reach - sizes[0].reach) < 0.2) &&
        sizes[1].per > sizes[0].per &&
        sizes[2].per > sizes[1].per &&
        sizes[2].seamPer > sizes[1].seamPer;
      ck(
        ok,
        'SILENT-TAIL 152° tip, 15 mm: sharp sizes and a 0.9 mm-flat size get one corner (same square cut at 2 × allowance), cut perimeters grow with the seams',
        sizes
          .map(
            (z) =>
              `reach ${z.reach.toFixed(2)} cut ${z.per.toFixed(1)} seam ${z.seamPer.toFixed(1)} dev ${z.r.report.maxDeviationMm.toFixed(3)}`,
          )
          .join(' · '),
      );
      // a real drawn bevel (4 mm across the point) is two corners, each mitred on its own: the cut
      // keeps the bevel (reach stays near the flat, well short of the merged tip's square cut)
      const bev = (() => {
        const t = Math.tan((14 * Math.PI) / 180);
        const h = 2 / t;
        return [
          { x: 300 * t, y: 300 },
          { x: 2, y: h },
          { x: -2, y: h },
          { x: -300 * t, y: 300 },
          { x: 0, y: 360 },
        ].reverse();
      })();
      const rb = offsetContour(bev, 15);
      // how far the cut reaches below the drawn bevel (merged into one tip: 30 mm below the
      // point its sides meet, 8 mm further)
      const reachB = 2 / Math.tan((14 * Math.PI) / 180) - Math.min(...rb.pts.map((q) => q.y));
      ck(
        rb.report.ok && reachB < 30,
        'SILENT-TAIL a drawn 4 mm bevel across a tip stays two corners (not merged into one square cut)',
        `reach from the bevel ${reachB.toFixed(2)} mm, dev ${rb.report.maxDeviationMm.toFixed(3)}`,
      );
      // SILENT-TAIL family pass: a hem corner with a step beside it that grades 9 → 13.8 → 16.9 mm
      // against a 15 mm allowance (palto SL 80/84/88): round, round, mitred size by size; the
      // family cuts it round in every size
      const stepRun = [9, 13.8, 16.9].map((w) => [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 400 },
        { x: 200 - w, y: 400 },
        { x: 200 - w, y: 402 },
        { x: 0, y: 402 },
      ]);
      const ownS = stepRun.map((l) =>
        cornersOf(l, 15)
          .filter((c) => c.at.y > 390 && c.at.x > 150 && c.turnDeg > 0)
          .map((c) => c.kind)
          .join('+'),
      );
      const famS = familyCornerKinds(stepRun, 15);
      const cutsS = stepRun.map((l, i) =>
        offsetContour(l, 15, { cornerKinds: famS[i] ?? undefined }),
      );
      const reachS = cutsS.map((r) => Math.max(...r.pts.map((q) => q.x + q.y)) - 602);
      ck(
        ownS[0].startsWith('step') &&
          ownS[2].includes('mitre') &&
          cutsS.every((r) => r.report.ok) &&
          reachS.every((x) => Math.abs(x - reachS[0]) < 0.5),
        'SILENT-TAIL family: a corner round in two sizes (step rule) and mitred in the third is cut round in all three',
        `own ${ownS.join(' | ')} · reach past x+y=602: ${reachS.map((x) => x.toFixed(2)).join(' / ')}`,
      );
      // …and a tip whose mitre straddles the limit (1.93 / 2.07 × allowance) is square-cut in both
      const tipAt = (deg: number) => {
        const t = Math.tan((deg * Math.PI) / 180);
        return [
          { x: 0, y: 0 },
          { x: 300 * t, y: 300 },
          { x: 0, y: 360 },
          { x: -300 * t, y: 300 },
        ];
      };
      const straddle = [tipAt(31.2), tipAt(28.9)];
      const ownT = straddle.map((l) => cornersOf(l, 10).find((c) => c.at.y < 1)?.kind);
      const famT = familyCornerKinds(straddle, 10);
      const cutT = straddle.map((l, i) =>
        offsetContour(l, 10, { cornerKinds: famT[i] ?? undefined }),
      );
      const tipPts = cutT.map((r) => r.pts.filter((q) => q.y < -5).length);
      ck(
        ownT[0] === 'mitre' &&
          ownT[1] === 'square' &&
          cutT.every((r) => r.report.ok) &&
          tipPts.every((k) => k === 2),
        'SILENT-TAIL family: a tip mitred in one size and square-cut in the next is square-cut (two points) in both',
        `own ${ownT.join(' / ')} · points at the tip ${tipPts.join(' / ')}`,
      );
    }
    // SILENT-TAIL (Codex r2): SHAPE reads a square-cut corner as its mitre point only when every
    // size square-cuts it; an extra sharp corner one size alone has stays cut (a shape difference)
    {
      const house = (theta: number, k: number) => {
        const half = (((180 - theta) / 2) * Math.PI) / 180;
        const w = 100 * k;
        return [
          { x: -w, y: 0 },
          { x: w, y: 0 },
          { x: w, y: 150 * k },
          { x: 0, y: 150 * k + w / Math.tan(half) },
          { x: -w, y: 150 * k },
        ];
      };
      const shared = (ths: number[]) => {
        const seams = ths.map((t, i) => house(t, 1 + 0.03 * i));
        const f = familySharedSquares(seams, 10);
        return seams.map((l, i) =>
          cornersOf(l, 10)
            .filter((c) => c.kind === 'square')
            .map((c) => f[i](c)),
        );
      };
      const all = shared([124, 128, 132]);
      const one = shared([30, 30, 130]);
      ck(
        all.every((x) => x.length === 1 && x[0]) && one[2].length === 1 && !one[2][0],
        'SILENT-TAIL SHAPE: a tip square-cut in every size is shared (read as its mitre point); one only the largest size has is not',
        `${JSON.stringify(all)} · ${JSON.stringify(one)}`,
      );
    }
    // W2: a 1.3 mm jog of the seam line (< allowance) is not a corner: no mitre spike, the cut line
    // climbs the 1.3 mm once and never overshoots it
    const jog = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 101.3 },
      { x: 100, y: 101.3 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const rj = offsetContour(jog, 10);
    const top = rj.pts.filter((p) => p.y > 50 && p.x > -5 && p.x < 205).sort((p, q) => p.x - q.x);
    const monotone = top.every((p, i) => i === 0 || p.y >= top[i - 1].y - 1e-6);
    const bb = bboxOf(rj.pts);
    ck(
      rj.report.ok &&
        bb.maxY <= 111.3 + 1e-6 &&
        monotone &&
        Math.abs(bb.minX + 10) < 1e-6 &&
        Math.abs(bb.maxX - 210) < 1e-6,
      'W2 1.3 mm jog +10: no bump — the cut climbs 1.3 mm once (monotone, top ≤ 111.3), outer corners mitred',
      `top ${bb.maxY.toFixed(3)}, monotone ${monotone}, bbox x ${bb.minX}..${bb.maxX}`,
    );
    // W2: the Ulmus jog (BP_L S) — a ≈ 20° side with a 3 mm flat and a 1 mm riser in it (a fill
    // artefact). A mitre on the flat/riser corner pushed a ~4 mm spike outward past both sides'
    // parallels; the cut must stay within the riser's height of them.
    const sl0 = 0.36;
    const slanted = [
      { x: 0, y: 0 },
      { x: 100, y: 100 * sl0 },
      { x: 103, y: 100 * sl0 },
      { x: 103, y: 100 * sl0 + 1 },
      { x: 300, y: 300 * sl0 + 1 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ];
    const rs2 = offsetContour(slanted, 10);
    const nrmL = Math.hypot(1, sl0);
    const parA = (x: number) => sl0 * x - 10 * nrmL;
    const parB = (x: number) => sl0 * (x - 103) + 100 * sl0 + 1 - 10 * nrmL;
    const out2 = Math.max(
      ...rs2.pts
        .filter((p) => p.x > 20 && p.x < 280 && p.y < 200)
        .map((p) => Math.min(parA(p.x), parB(p.x)) - p.y),
    );
    ck(
      rs2.report.ok && out2 <= 1.2,
      'W2 Ulmus-style jog on a 20° side: the cut stays within the 1 mm riser of the sides’ parallels (no mitre spike)',
      `max ${out2.toFixed(3)} mm outside both parallels`,
    );
    // negative control for the deviation metric: a bevelled corner (chord P+vk → P+vj) sits inside
    // the allowance at the corner — the mitre-aware check must still see it
    const bevel = [
      { x: 0, y: -10 },
      { x: 100, y: -10 },
      { x: 110, y: 0 },
      { x: 110, y: 100 },
      { x: 100, y: 110 },
      { x: 0, y: 110 },
      { x: -10, y: 100 },
      { x: -10, y: 0 },
    ];
    const bevDev = parallelDeviation(bevel, sq, 10);
    ck(
      bevDev > 2.5,
      'negative control: a bevelled corner deviates (closer than the allowance at the corner)',
      `${bevDev.toFixed(3)} mm`,
    );
    // Codex R2: a lobe that stays within the mitre's RADIUS but outside the mitre (r = 12 around
    // the corner, past both shifted sides) is still a deviation
    const arc12: PtMm[] = [];
    for (let k = 0; k <= 20; k++) {
      const t = (-Math.PI / 2) * (1 - k / 20);
      arc12.push({ x: 100 + 12 * Math.cos(t), y: 12 * Math.sin(t) });
    }
    const round12 = [
      { x: 0, y: -10 },
      { x: 100, y: -10 },
      ...arc12,
      { x: 110, y: 0 },
      { x: 110, y: 110 },
      { x: -10, y: 110 },
      { x: -10, y: 0 },
    ];
    const r12Dev = parallelDeviation(round12, sq, 10);
    ck(
      r12Dev > 1,
      'negative control: an r = 12 lobe inside the mitre radius but past the shifted sides deviates',
      `${r12Dev.toFixed(3)} mm`,
    );
    const lobe = [...r.pts.slice(0, 2), { x: 140, y: 50 }, ...r.pts.slice(2)];
    const lobeDev = parallelDeviation(lobe, sq, 10);
    ck(
      lobeDev > 5,
      'negative control: a lobe past the mitre reach deviates',
      `${lobeDev.toFixed(3)} mm`,
    );
    const ri = offsetContour(sq, -10);
    ck(
      Math.abs(areaOf(ri.pts) - 6400) < 0.01 && ri.report.ok,
      'square −10 mm: 80×80',
      areaOf(ri.pts).toFixed(3),
    );
    const B = bodice();
    const ro = offsetContour(B, 10);
    ck(
      ro.report.ok && ro.report.loops === 1 && !ro.report.selfIntersects,
      'concave bodice +10: one loop, simple',
      JSON.stringify(ro.report),
    );
    ck(
      ro.report.hullRatio < 0.995 && ro.report.hullRatio < ro.sourceHullRatio + 0.05,
      'concave bodice keeps armhole/neckline (no hull)',
      `hull ratio ${ro.report.hullRatio.toFixed(4)} (source ${ro.sourceHullRatio.toFixed(4)})`,
    );
    ck(
      ro.report.maxDeviationMm <= 0.05,
      'bodice +10 is a true parallel',
      `${ro.report.maxDeviationMm.toFixed(4)} mm`,
    );
    const hull = convexHull(ro.pts);
    ck(
      hullRatio(hull) >= 0.995 && hullRatio(B) < 0.995,
      'negative control: the hull of it would read as collapsed',
      `${hullRatio(hull).toFixed(4)}`,
    );
    ck(
      hullRatio(B) < 0.99,
      'the bodice is concave enough for the hull test (< 0.99)',
      `${hullRatio(B).toFixed(4)}`,
    );
    // I2: a 30 × 200 mm strip with two 6 mm deep V notches cut in (kombinezon's straps, hull ratio
    // between 0.99 and 0.995): the bays are narrower than 2 × 10 mm, so the true +10 parallel fills
    // them and turns convex — not a collapse.
    const strip = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 96 },
      { x: 24, y: 100 },
      { x: 30, y: 104 },
      { x: 30, y: 200 },
      { x: 0, y: 200 },
      { x: 0, y: 54 },
      { x: 6, y: 50 },
      { x: 0, y: 46 },
    ];
    const rs = offsetContour(strip, 10);
    ck(
      rs.report.ok &&
        rs.report.maxDeviationMm <= 0.05 &&
        rs.sourceHullRatio < 0.995 &&
        rs.sourceHullRatio >= 0.99,
      'notched strip +10: bays fill, true parallel, not a hull collapse',
      `source hull ${rs.sourceHullRatio.toFixed(4)} → ${rs.report.hullRatio.toFixed(4)}, dev ${rs.report.maxDeviationMm.toFixed(4)} mm${rs.report.reason ? ` · ${rs.report.reason}` : ''}`,
    );
    const rin = offsetContour(B, -10);
    ck(
      rin.report.ok && rin.report.maxDeviationMm <= 0.05,
      'bodice −10 (cut → seam) is a true parallel',
      `${rin.report.maxDeviationMm.toFixed(4)} mm`,
    );
    // a waist: inset by more than half the neck splits the outline → topology
    const waist = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 110, y: 100 },
      { x: 110, y: 150 },
      { x: 200, y: 150 },
      { x: 200, y: 250 },
      { x: 0, y: 250 },
      { x: 0, y: 150 },
      { x: 90, y: 150 },
      { x: 90, y: 100 },
      { x: 0, y: 100 },
    ];
    const rw = offsetContour(waist, -15);
    ck(
      !rw.report.ok && rw.report.loops >= 2,
      'negative control: inset through a 20 mm neck → topology change',
      rw.report.reason ?? '',
    );
    json.offset = { square: r.report, bodice: ro.report, bodiceIn: rin.report, waist: rw.report };
  }

  // ── B ─────────────────────────────────────────────────────────────────────────────────
  head('B  seam allowance from text (EN/DE/RU/FR/NL/PL/DA/ES/IT)');
  {
    const cases: [string, boolean | null, number | null][] = [
      ['1/2" seam allowances (SA\'s) included unless stated otherwise.', true, 12.7],
      ['All Patterns are without seam allowances, unless otherwise indicated', false, null],
      ['1 cm seam allowance included.', true, 10],
      ['Nahtzugaben sind enthalten (1 cm).', true, 10],
      ['Schnitt ohne Nahtzugaben. Nahtzugabe 1,5 cm zugeben, Saum 4 cm.', false, 15],
      ['Припуски на швы включены 1 см', true, 10],
      ['Выкройка без припусков на швы', false, null],
      ['На швы и по срезам — 1,5 см, на подгибку низа ... 4 см', false, 15],
      ['Marges de couture comprises (1 cm)', true, 10],
      ['Patron sans marges de couture', false, null],
      ['Naadtoeslag inbegrepen', true, null],
      ['zonder naadtoeslag', false, null],
      ['Wykrój z zapasami na szwy 1 cm', true, 10],
      ['Resten af mønsteret klippes med 1 cm sømrum. (3 cm hem included)', false, 10],
      ['Margen de costura incluido de 1 cm', true, 10],
      ['Hem 3 cm', null, null],
    ];
    for (const [t, inc, mm] of cases) {
      const d = allowanceFromTexts([t]).decision;
      const r = d && {
        included: d.meaning === 'cut',
        allowanceMm: d.evidence.some((e) => e.startsWith('no amount')) ? null : d.allowanceMm,
      };
      const ok = inc == null ? r == null : !!r && r.included === inc && r.allowanceMm === mm;
      ck(
        ok,
        `«${t.slice(0, 60)}»`,
        r ? `${r.included ? 'included' : 'to add'} ${r.allowanceMm ?? '?'} mm` : 'no statement',
      );
    }
    ck(
      readAllowanceText('Patron sans marges de couture')?.included === false,
      'readAllowanceText: one statement',
    );
    // FLY M3: a sentence that names a piece, or gives values edge by edge, is not the file's
    const pieceOnly: string[] = [
      'Кокетки – по плечевому срезу и срезу горловины припуск 1.5 см, по остальным 2 см.',
      'Капюшон - по всем срезам припуск 1.5 см.',
      'Карман - по верхнему срезу припуск 3.5 см, по остальным срезам припуск 2 см.',
      'Hood: seam allowance 1.5 cm on all edges.',
      'Seam allowance 1 cm on the shoulder and neck edges, 2 cm on the other edges.',
    ];
    for (const t of pieceOnly) {
      const r = allowanceFromTexts([t]);
      ck(
        r.decision == null && r.context.length > 0,
        `M3 piece/edge sentence is context, not file evidence: «${t.slice(0, 48)}»`,
        r.decision
          ? `${r.decision.meaning} ${r.decision.allowanceMm}`
          : `context ${r.context.length}`,
      );
    }
    const general: [string, number][] = [
      ['Nahtzugaben 1 cm', 10],
      ['Все припуски 1 см.', 10],
      ['Seam allowance 1 cm not included.', 10],
      ['Naht- und Saumzugaben müssen 1,5 cm an allen Kanten zugegeben werden.', 15],
    ];
    for (const [t, mm] of general) {
      const d = allowanceFromTexts([t]).decision;
      ck(
        !!d && d.allowanceMm === mm,
        `M3 general sentence stays file evidence: «${t.slice(0, 48)}»`,
        d ? `${d.meaning} ${d.allowanceMm}` : 'none',
      );
    }
    {
      // a general "without" next to per-piece amounts: no silent 10 mm default, the outline is asked
      const r = allowanceFromTexts([
        'Детали выкраиваются без припусков.',
        'Кокетки – по плечевому срезу припуск 1.5 см, по остальным 2 см.',
      ]);
      ck(
        r.decision == null,
        'M3 "without" + per-piece amounts only → no file decision (asked, not 10 mm default)',
        r.decision ? `${r.decision.meaning} ${r.decision.allowanceMm}` : 'none',
      );
    }
    // the real sheets
    const truth = synthetic
      ? { samples: [] }
      : (JSON.parse(fs.readFileSync(path.join(CORPUS, 'truth.json'), 'utf8')) as {
          samples: {
            id: string;
            files: string[];
            seam_allowance: {
              included: boolean | string;
              mm: unknown;
              source_quote?: string | null;
            };
          }[];
        });
    const pdfRows: unknown[] = [];
    for (const s of truth.samples) {
      const file = s.files[0];
      const full = path.join(CORPUS, file);
      if (!fs.existsSync(full)) continue;
      let texts: string[] = [];
      try {
        const doc = await extractPdf(
          { id: '0', name: path.basename(file), bytes: ab(full) },
          DEFAULT_EXTRACT_OPTS,
        );
        texts = doc.pages.flatMap((p) => p.texts.map((t) => t.text));
      } catch (e) {
        ck(false, `${s.id}: extract`, String(e));
        continue;
      }
      const got = allowanceFromTexts(texts).decision;
      const inc = s.seam_allowance.included;
      // known only when the sheet itself says it (truth quotes it); conventions are not text
      // a per-piece table (mm is a description, not one number): the file has no value — asked
      const perPiece = typeof s.seam_allowance.mm === 'string';
      const wantKnown =
        (inc === true || inc === false) && !!s.seam_allowance.source_quote && !perPiece;
      const wantMm =
        typeof s.seam_allowance.mm === 'number' ? (s.seam_allowance.mm as number) : null;
      let ok: boolean;
      let detail: string;
      if (perPiece) {
        ok = !got;
        detail = got
          ? `per-piece allowances applied to the file as ${got.allowanceMm} mm (FLY M3)`
          : 'per-piece allowances only → no file decision, the outline is asked';
      } else if (!got) {
        ok = !wantKnown || texts.join('').length < 50; // no text layer (leonie scan, wm strokes) is honest
        detail = `no statement found (${texts.length} text items)${wantKnown ? ` — truth: ${inc ? 'included' : 'without'}` : ''}`;
      } else {
        const gotInc = got.meaning === 'cut';
        ok = !wantKnown
          ? true
          : gotInc === inc &&
            (wantMm == null || !gotInc || Math.abs(got.allowanceMm - wantMm) < 0.5) &&
            (wantMm == null || gotInc || Math.abs(got.allowanceMm - wantMm) < 0.5);
        detail = `${got.meaning === 'cut' ? 'included' : 'to add'} ${got.allowanceMm} mm · truth ${String(inc)} ${String(s.seam_allowance.mm)} · ${got.evidence[0].slice(0, 90)}`;
      }
      ck(ok, `${s.id}`, detail);
      pdfRows.push({ id: s.id, got, truth: s.seam_allowance, ok });
    }
    json.allowancePdf = pdfRows;
  }

  // ── C ─────────────────────────────────────────────────────────────────────────────────
  head('C  proposeSizeMap: corpus runs × card runs');
  {
    const card = (names: string[], base = 100): CardSize[] =>
      names.map((n, rank) => ({
        sizeId: base + rank,
        name: n,
        token: n.split('_')[0].toUpperCase(),
        rank,
      }));
    const CARDS: Record<string, CardSize[]> = {
      'letters XS–XXL (RU 44–54)': card(
        ['xs_44ta_m', 's_46ta_m', 'm_48ta_m', 'l_50ta_m', 'xl_52ta_m', 'xxl_54ta_m'],
        100,
      ),
      'letters XS–XL (no numbers)': card(['xs', 's', 'm', 'l', 'xl'], 200),
      'DE 34–46': card(['34', '36', '38', '40', '42', '44', '46'], 300),
      'UK 6–16': card(['6', '8', '10', '12', '14', '16'], 400),
    };
    const run = (labels: string[], enc: SizeRun['encoding'] = 'declared-dash'): SizeRun => ({
      encoding: enc,
      sizes: labels.map((label, rank) => ({ label, rank, classId: null, file: null })),
      evidence: [],
    });
    // corpus runs (truth.json) + the DXF runs
    const RUNS: Record<string, { run: SizeRun; expect: Record<string, string> }> = {
      'reef XS–5XL': {
        run: run(['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL']),
        expect: {
          'letters XS–XXL (RU 44–54)': 'XS:XS S:S M:M L:L XL:XL 2XL:XXL 3XL:- 4XL:- 5XL:-',
        },
      },
      'robe/leonie 36–46': {
        run: run(['36', '38', '40', '42', '44', '46']),
        expect: { 'DE 34–46': '36:36 38:38 40:40 42:42 44:44 46:46' },
      },
      'viola 34–48': {
        run: run(['34', '36', '38', '40', '42', '44', '46', '48']),
        expect: { 'DE 34–46': '34:34 36:36 38:38 40:40 42:42 44:44 46:46 48:-' },
      },
      'palto 72–88 (tall)': {
        run: run(['72', '76', '80', '84', '88']),
        expect: { 'DE 34–46': '72:36 76:38 80:40 84:42 88:44' },
      },
      'kombinezon UK 6–20': {
        run: run(['6', '8', '10', '12', '14', '16', '18', '20']),
        expect: {
          'UK 6–16': '6:6 8:8 10:10 12:12 14:14 16:16 18:- 20:-',
          'letters XS–XL (no numbers)': '6:- 8:- 10:- 12:- 14:- 16:- 18:- 20:-',
        },
      },
      'redcafe/r4454/polupalto 44–54': {
        run: run(['44', '46', '48', '50', '52', '54'], 'file-per-size'),
        expect: {
          'letters XS–XXL (RU 44–54)': '44:XS 46:S 48:M 50:L 52:XL 54:XXL',
          'DE 34–46': '44:44 46:46 48:- 50:- 52:- 54:-',
        },
      },
      'wm XS–XXXL': {
        run: run(['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'], 'file-per-size'),
        expect: { 'letters XS–XXL (RU 44–54)': 'XS:XS S:S M:M L:L XL:XL XXL:XXL XXXL:-' },
      },
      'blazer M': { run: run(['M'], 'single'), expect: { 'letters XS–XL (no numbers)': 'M:M' } },
      'CLO DXF XS–XL': {
        run: run(['XS', 'S', 'M', 'L', 'XL'], 'dxf-block'),
        expect: {
          'letters XS–XL (no numbers)': 'XS:XS S:S M:M L:L XL:XL',
          'letters XS–XXL (RU 44–54)': 'XS:XS S:S M:M L:L XL:XL',
        },
      },
      // the wizard gives an unlabelled size line the label '' (sizes/detect.ts): no kind, so it is
      // still ordered onto the card (Ф6 asks only when the kinds disagree)
      'zhaket 5 unlabelled': {
        run: run(['', '', '', '', '']),
        expect: { 'letters XS–XL (no numbers)': ':XS :S :M :L :XL' },
      },
      // Ф6: a run that IS labelled with plain numbers is never ordered onto letters — asked
      'numbers 1–5 on letters (Ф6)': {
        run: run(['1', '2', '3', '4', '5']),
        expect: { 'letters XS–XL (no numbers)': '1:- 2:- 3:- 4:- 5:-' },
      },
    };
    const table: unknown[] = [];
    for (const [rn, { run: r, expect }] of Object.entries(RUNS)) {
      for (const [cn, c] of Object.entries(CARDS)) {
        const m = proposeSizeMap(r, c);
        const got = m.entries.map((e) => `${e.source.label}:${e.card?.token ?? '-'}`).join(' ');
        const conf = m.entries
          .map((e) => (e.card ? (e.confidence ?? 0).toFixed(2) : '–'))
          .join(' ');
        const silent = m.entries.some((e) => !e.card && !(e.evidence ?? []).length);
        const injective =
          new Set(m.entries.flatMap((e) => (e.card ? [e.card.sizeId] : []))).size ===
          m.entries.filter((e) => e.card).length;
        const want = expect[cn];
        if (want)
          ck(
            got === want && !silent && injective,
            `${rn} → ${cn}`,
            `${got}  [${conf}]  ask ${needsConfirmation(m).length}`,
          );
        else ck(!silent && injective, `${rn} → ${cn} (explicit, injective)`, `${got}  [${conf}]`);
        table.push({
          run: rn,
          card: cn,
          got,
          conf,
          unmapped: m.unmapped.map((u) => u.token),
          ask: needsConfirmation(m).length,
        });
      }
    }
    // the card's own sizeTokensOf, injected (lib must not import components — the probe may)
    const injected = createProposeSizeMap({
      tokensOf: (c) => [c.token, ...blockCode.sizeTokensOf(c.name)],
    });
    const m = injected(
      RUNS['redcafe/r4454/polupalto 44–54'].run,
      CARDS['letters XS–XXL (RU 44–54)'],
    );
    ck(
      m.entries.every((e) => e.card && e.confidence === 0.9),
      'injected block-code sizeTokensOf: 44 → XS (xs_44ta_m)',
      m.entries.map((e) => `${e.source.label}:${e.card?.token}`).join(' '),
    );
    json.sizeMap = table;
  }

  // ── D ─────────────────────────────────────────────────────────────────────────────────
  head('D1 seam-only concave bodice: cut = seam + 10 mm (G6), no hull');
  {
    const F = fx();
    addFamily(
      F,
      1,
      bodice,
      0,
      [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }],
      ['FRONT'],
    );
    // D3: no quantity printed on an asymmetric outline → a PAIR is suggested, unproven
    const d0 = buildPieceSpecsDetailed(input(F, SEAM10));
    const q0 = d0.output.unproven.find((u) => u.kind === 'quantity');
    ck(
      d0.output.pieces.map((x) => x.identity).join(',') === 'FP_L,FP_R' && q0?.shown === 'pair×1',
      'D3: no "cut n", asymmetric outline → pair suggested (FP_L + FP_R), quantity unproven',
      `${d0.output.pieces.map((x) => x.identity)} ${JSON.stringify(q0)}`,
    );
    ck(
      !d0.output.unproven.some((u) => u.kind === 'allowance' || u.kind === 'name'),
      'D3: operator allowance and the title «FRONT» → no allowance / name question',
      JSON.stringify(d0.output.unproven),
    );
    // the operator answers "single": that is the piece's count now (proven)
    const d = buildPieceSpecsDetailed(
      input(F, SEAM10, { pieceOverrides: { 1: { pairHand: null } } }),
    );
    ck(
      d.output.pieces.length === 1 &&
        d.output.blocked.length === 0 &&
        !d.output.unproven.some((u) => u.kind === 'quantity'),
      'one piece, nothing blocked (operator: single — no question left)',
      JSON.stringify(d.output.blocked),
    );
    const p = d.output.pieces[0];
    ck(
      p?.identity === 'FP' && p.allowance.meaning === 'seam',
      'identity FP from «FRONT», meaning seam',
      `${p?.identity} ${p?.allowance.meaning}`,
    );
    ck(
      p.sizes.every((s) => s.offset?.ok && s.offset.hullRatio < 0.995),
      'offset reports ok, hull < 0.995',
      p.sizes.map((s) => s.offset?.hullRatio.toFixed(4)).join(' '),
    );
    const g = await gate(d.output.pieces, input(F, SEAM10).sizeMap, d.wallsOf);
    const g6 = checkOf(g.report, 'G6-offset');
    ck(g.report.passed, 'gate passes', gateLine(g.report));
    ck(!!g6?.ok && Number(g6.value) <= 0.2, 'G6 deviation ≤ 0.2 mm', `${g6?.value}`);
    // negative control: force the convex hull onto the cut line (with a lying OffsetReport)
    const forced = d.output.pieces.map((s) => ({
      ...s,
      sizes: s.sizes.map((z) => ({
        ...z,
        cut: convexHull(z.cut),
        offset: { ...z.offset!, ok: true, hullRatio: 0.98 },
      })),
    }));
    const gh = await gate(forced, input(F, SEAM10).sizeMap, d.wallsOf);
    ck(
      failing(gh.report).includes('G6-offset'),
      'negative control: hull forced onto the cut → G6 blocks',
      checkOf(gh.report, 'G6-offset')?.note.slice(0, 120) ?? '',
    );
    // FLY copy 2 (b): "cut line · as drawn" adds NO allowance — the cut ring is the drawn outline;
    // "seam line" grows it by the allowance
    const CUT10: AllowanceDecision = { ...SEAM10, meaning: 'cut' };
    const dc = buildPieceSpecsDetailed(
      input(F, CUT10, { pieceOverrides: { 1: { pairHand: null } } }),
    ).output.pieces[0];
    const drawnA = (r: number) =>
      Math.abs(
        areaOf(F.families.find((f) => f.seed === 1)!.candidates.find((c) => c.rank === r)!.outer),
      );
    const cutSame = dc.sizes.every(
      (z) => Math.abs(Math.abs(areaOf(z.cut)) - drawnA(z.rank)) / drawnA(z.rank) < 1e-6,
    );
    const seamGrows = p.sizes.every((z) => Math.abs(areaOf(z.cut)) > drawnA(z.rank) * 1.01);
    ck(
      cutSame && seamGrows && dc.allowance.meaning === 'cut',
      'cut line · as drawn: cut ring == drawn outline (no 10 mm added); seam line: cut ring grows',
      dc.sizes
        .map(
          (z) =>
            `${(Math.abs(areaOf(z.cut)) / 100).toFixed(1)}/${(drawnA(z.rank) / 100).toFixed(1)}`,
        )
        .join(' '),
    );
    json.d1 = {
      gate: g.report.checks.map((c) => [c.id, c.ok, c.value]),
      forced: failing(gh.report),
    };
  }

  head('D2 fold → unfold (layer-8 fold line, area ×2, symmetric)');
  {
    // a) fold line given (AAMA mirror line / labelled fold), cut meaning: seam = cut − 10
    const F = fx();
    addFamily(
      F,
      1,
      backHalf,
      0,
      [{ pts: grainLine(100, 80, 420), closed: false, role: 'grain' }],
      ['BACK', 'CUT 1 ON FOLD'],
    );
    const inp0 = input(F, CUT10);
    // E1a (D3): a label «CUT 1 ON FOLD» says nothing about WHICH edge — the piece is asked, with
    // the straight edge on x = 0 (along the grain) as the suggestion; the operator's pick unfolds
    const d0 = buildPieceSpecsDetailed(inp0);
    const ask = d0.output.folds?.[0];
    const sug = ask && ask.suggested != null ? ask.edges[ask.suggested] : null;
    ck(
      !d0.output.pieces.length &&
        d0.output.blocked[0]?.reason === 'fold-question' &&
        !!sug &&
        Math.abs(sug.a.x) < 1e-6 &&
        Math.abs(sug.b.x) < 1e-6,
      'label-only «CUT 1 ON FOLD» → fold question, suggested edge x = 0',
      JSON.stringify({ blocked: d0.output.blocked, sug }),
    );
    const inp: typeof inp0 = { ...inp0, operatorFold: sug ? { 1: { a: sug.a, b: sug.b } } : {} };
    const d = buildPieceSpecsDetailed(inp);
    const p = d.output.pieces[0];
    ck(
      !!p && p.unfoldedFold && p.identity === 'BP',
      'BP unfolded across the picked edge',
      `${p?.identity} unfolded=${p?.unfoldedFold} ${JSON.stringify(d.output.blocked)}`,
    );
    // a fold word printed ALONG the edge (rotated 90°, 6 mm off it) is bound: unfolds by itself
    {
      const G = fx();
      addFamily(
        G,
        1,
        backHalf,
        0,
        [{ pts: grainLine(100, 80, 420), closed: false, role: 'grain' }],
        ['BACK'],
      );
      const id = G.text('PLACE ON FOLD', { x: 4, y: 300 });
      G.texts[id] = {
        ...G.texts[id],
        rotationDeg: 90,
        bbox: { minX: 4, minY: 300, maxX: 9, maxY: 360 },
      };
      for (const c of G.families[0].candidates) c.textsInside.push(id);
      const db = buildPieceSpecsDetailed(input(G, CUT10));
      const pb = db.output.pieces[0];
      ck(
        !!pb && pb.unfoldedFold && pb.sizes.every((z) => !!z.fold && Math.abs(z.fold.a.x) < 1e-6),
        'fold word along the x = 0 edge → unfolded without a question',
        `${pb?.unfoldedFold} ${JSON.stringify(db.output.blocked)}`,
      );
    }
    // negative: a fold word that labels ANOTHER line (palto 22) never unfolds by itself
    {
      const G = fx();
      addFamily(
        G,
        1,
        backHalf,
        0,
        [
          { pts: grainLine(100, 80, 420), closed: false, role: 'grain' },
          {
            pts: [
              { x: 160, y: 0 },
              { x: 160, y: 300 },
            ],
            closed: false,
            role: 'internal',
          },
        ],
        ['BACK'],
      );
      const id = G.text('facing fold', { x: 150, y: 120 });
      G.texts[id] = {
        ...G.texts[id],
        rotationDeg: 90,
        bbox: { minX: 150, minY: 120, maxX: 155, maxY: 170 },
      };
      for (const c of G.families[0].candidates) c.textsInside.push(id);
      const dn = buildPieceSpecsDetailed(input(G, CUT10));
      ck(
        !dn.output.pieces.some((x) => x.unfoldedFold || x.halfFold) &&
          !(dn.output.folds ?? []).some((q) => q.half),
        'fold word labelling an internal line → not unfolded, no half offered',
        `${JSON.stringify(dn.output.blocked)} ${dn.output.pieces.map((x) => x.unfoldedFold)}`,
      );
    }
    for (const s of p?.sizes ?? []) {
      const half = backHalf(SCALE3[s.rank]);
      const err = unfoldAreaError(half, s.cut);
      const b = bboxOf(s.cut);
      ck(
        err <= 0.001 && Math.abs(b.minX + b.maxX) < 0.01,
        `${s.sizeToken}: area = 2 × half ±0.1 %, symmetric about the fold`,
        `${(err * 100).toFixed(4)} %, x ${b.minX.toFixed(2)}..${b.maxX.toFixed(2)}`,
      );
      ck(
        !!s.fold && Math.abs(s.fold.a.x) < 1e-6 && Math.abs(s.fold.b.x) < 1e-6,
        `${s.sizeToken}: fold line kept on x = 0`,
        JSON.stringify(s.fold && [s.fold.a, s.fold.b]),
      );
    }
    const g = await gate(d.output.pieces, inp.sizeMap, d.wallsOf);
    ck(
      g.report.passed,
      'gate passes (fold ends on the cut line, written as ≥3-vertex L8)',
      gateLine(g.report),
    );
    // negative controls (E1a): a fold line that is not the mirror axis, and an open fold question
    const skew = d.output.pieces.map((x) => ({
      ...x,
      sizes: x.sizes.map((z) => ({
        ...z,
        fold: z.fold && { ...z.fold, b: { x: z.fold.b.x + 40, y: z.fold.b.y } },
      })),
    }));
    const gs = await gate(skew, inp.sizeMap, d.wallsOf);
    ck(
      failing(gs.report).includes('G6-offset'),
      'negative control: fold line off the mirror axis → G6 blocks',
      checkOf(gs.report, 'G6-offset')?.note.slice(0, 120) ?? '',
    );
    const go = await gate(d.output.pieces, inp.sizeMap, d.wallsOf, SOURCE, 'r2000', [
      'piece 7: «fold» with no edge',
    ]);
    ck(
      failing(go.report).includes('G6-offset'),
      'negative control: an open fold question → G6 blocks the file',
      checkOf(go.report, 'G6-offset')?.note.slice(0, 120) ?? '',
    );
    // b) seam meaning + fold: unfold FIRST, then +10 (fold edge gets 0 allowance)
    const d2 = buildPieceSpecsDetailed({ ...input(F, SEAM10), operatorFold: inp.operatorFold });
    const p2 = d2.output.pieces[0];
    const s2 = p2.sizes[1];
    const seamW = bboxOf(s2.seam!);
    const cutW = bboxOf(s2.cut);
    ck(
      Math.abs(cutW.maxX - cutW.minX - (seamW.maxX - seamW.minX) - 20) < 0.05,
      'seam meaning: unfolded then offset — no allowance at the fold',
      `cut width ${(cutW.maxX - cutW.minX).toFixed(2)} vs seam ${(seamW.maxX - seamW.minX).toFixed(2)}`,
    );
    const g2 = await gate(d2.output.pieces, inp.sizeMap, d2.wallsOf);
    ck(g2.report.passed, 'gate passes (seam meaning + fold)', gateLine(g2.report));
    // c) operator says not on fold → stays half
    const d3 = buildPieceSpecsDetailed({ ...inp, pieceOverrides: { 1: { unfoldedFold: false } } });
    ck(!d3.output.pieces[0].unfoldedFold, 'operator unfoldedFold:false keeps the half');
    json.d2 = {
      gate: g.report.checks.map((c) => [c.id, c.ok, c.value]),
      seamGate: g2.report.passed,
    };
  }

  head('D2h half on fold: printed «cut on fold», a bracket, the unfold fails (L13, owner 19.10 a)');
  {
    // the ulmus ruffle: S overlaps itself once unfolded, M and L leave a slot; a fold bracket (a
    // line with end ticks toward the foot) 45 mm above the foot — beyond the fold word's 40 mm
    const build = (
      o: {
        ticks?: boolean;
        endDeg?: (k: number) => number;
        meaning?: AllowanceDecision;
        shape?: (k: number) => PtMm[];
        bodyRole?: 'ignore' | 'common';
      } = {},
      extra: Partial<SemanticsInput> = {},
    ) => {
      const G = fx();
      const ticks = o.ticks ?? true;
      const endDeg = o.endDeg ?? ((k: number) => (k < 0.99 ? 182 : 178));
      const bracket = [
        {
          pts: [
            { x: 40, y: 45 },
            { x: 530, y: 45 },
          ],
          closed: false,
          role: o.bodyRole ?? ('ignore' as const),
        },
        ...(ticks
          ? [40, 530].map((x) => ({
              pts: [
                { x, y: 45 },
                { x, y: 38 },
              ],
              closed: false,
              role: 'ignore' as const,
            }))
          : []),
      ];
      addFamily(
        G,
        1,
        (k) => (o.shape ? o.shape(k) : ruffleHalf(k, endDeg(k))),
        0,
        [{ pts: grainLine(285, 60, 300), closed: false, role: 'grain' }, ...bracket],
        ['LOWER SKIRT RUFFLE'],
      );
      const say = (t: string, b: BoxMm, rot: number) => {
        const id = G.text(t, { x: b.minX, y: b.minY });
        G.texts[id] = { ...G.texts[id], rotationDeg: rot, bbox: b };
        for (const c of G.families[0].candidates) c.textsInside.push(id);
      };
      say('CUT ON FOLD OF FABRIC', { minX: 245, minY: 50, maxX: 325, maxY: 54 }, 0);
      say('CUT 1 ON FOLD', { minX: 380, minY: 120, maxX: 385, maxY: 170 }, 90);
      return input(G, o.meaning ?? CUT10, extra);
    };
    const inp = build();
    const d0 = buildPieceSpecsDetailed(inp);
    const ask = d0.output.folds?.[0];
    const h = ask?.half;
    ck(
      !d0.output.pieces.length &&
        d0.output.blocked[0]?.reason === 'fold-question' &&
        !!h?.auto &&
        Math.abs(h.edge.lenMm - 570 * 1.04) < 1 &&
        Math.abs(h.edge.a.y) < 1e-6 &&
        Math.abs(h.edge.b.y) < 1e-6 &&
        h.problems.map((x) => `${x.size}:${x.kind}`).join(' ') === 'S:overlap M:slot L:slot',
      'claim + bracket + unfold fails (overlap/slot) in every size → the half is offered, auto',
      JSON.stringify({
        blocked: d0.output.blocked,
        half: h && { ...h, edge: h.edge.lenMm.toFixed(1) },
      }),
    );
    // the autopilot's answer: half: true on the offered edge
    const half = h ? { 1: { a: h.edge.a, b: h.edge.b, half: true as const } } : {};
    const d = buildPieceSpecsDetailed({ ...inp, operatorFold: half });
    const p = d.output.pieces[0];
    ck(
      !!p && !!p.halfFold && !p.unfoldedFold && p.piecesPerGarment === 1 && !p.pairOf,
      'answered «half»: exported as the half, ×1, not unfolded',
      JSON.stringify({
        blocked: d.output.blocked,
        p: p && [p.identity, p.unfoldedFold, p.halfFold, p.piecesPerGarment],
      }),
    );
    for (const z of p?.sizes ?? []) {
      const k = SCALE3[z.rank];
      const drawn = ruffleHalf(k, k < 0.99 ? 182 : 178);
      const f = z.fold;
      const len = f ? Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) : 0;
      ck(
        !!f &&
          Math.abs(f.a.y) < 1e-6 &&
          Math.abs(f.b.y) < 1e-6 &&
          Math.abs(len - 570 * k) < 0.5 &&
          Math.abs(areaOf(z.cut) / areaOf(drawn) - 1) < 1e-3 &&
          /half/.test(f.label ?? ''),
        `${z.sizeToken}: the half as drawn (area ×1), fold line on the 570×k mm foot`,
        `fold ${f ? `${len.toFixed(1)} mm y ${f.a.y.toFixed(3)}` : 'none'} area ${(areaOf(z.cut) / areaOf(drawn)).toFixed(4)}`,
      );
      // no allowance across the fold: the seam line runs ON the fold line, inset at its ends
      const onLine = (z.seam ?? []).filter((q) => Math.abs(q.y) < 0.01);
      const xs = onLine.map((q) => q.x);
      ck(
        onLine.length >= 2 &&
          Math.abs(Math.min(...xs) - 10) < 0.5 &&
          Math.abs(Math.max(...xs) - (570 * k - 10)) < 0.5,
        `${z.sizeToken}: seam = cut − 10 except across the fold (it runs on the fold line)`,
        `seam on the fold x ${Math.min(...xs).toFixed(2)}..${Math.max(...xs).toFixed(2)}`,
      );
    }
    const g = await gate(d.output.pieces, inp.sizeMap, d.wallsOf);
    ck(
      g.report.passed,
      'gate passes (the fold line = the mirror line on layer 6)',
      gateLine(g.report),
    );
    const r12 = await gate(d.output.pieces, inp.sizeMap, d.wallsOf, SOURCE, 'r12');
    ck(
      r12.report.passed,
      'gate passes on AAMA R12 (one mirror line on layer 6)',
      gateLine(r12.report),
    );
    // negative control: the fold line moved 20 mm into the piece
    const moved = d.output.pieces.map((x) => ({
      ...x,
      sizes: x.sizes.map((z) => ({
        ...z,
        fold: z.fold && {
          ...z.fold,
          a: { x: z.fold.a.x, y: z.fold.a.y + 20 },
          b: { x: z.fold.b.x, y: z.fold.b.y + 20 },
        },
      })),
    }));
    const gm = await gate(moved, inp.sizeMap, d.wallsOf);
    ck(
      failing(gm.report).includes('G6-offset'),
      "negative control: the half's fold line off its cut edge → G6 blocks",
      checkOf(gm.report, 'G6-offset')?.note.slice(0, 140) ?? '',
    );
    // seam meaning: cut = seam + 10, none across the fold — the cut's fold run is 20 mm longer
    const ds = buildPieceSpecsDetailed(build({ meaning: SEAM10 }, { operatorFold: half }));
    const ps = ds.output.pieces[0];
    const zs = ps?.sizes[1];
    const fl = zs?.fold ? Math.hypot(zs.fold.b.x - zs.fold.a.x, zs.fold.b.y - zs.fold.a.y) : 0;
    ck(
      !!ps?.halfFold && Math.abs(fl - 590) < 0.5 && Math.abs(bboxOf(zs!.cut).minY) < 1e-3,
      'seam meaning: cut = seam + 10, no allowance across the fold (fold run 590 mm on y = 0)',
      `${fl.toFixed(2)} mm, cut minY ${zs ? bboxOf(zs.cut).minY.toFixed(3) : '-'} ${JSON.stringify(ds.output.blocked)}`,
    );
    const gs = await gate(ds.output.pieces, inp.sizeMap, ds.wallsOf);
    ck(gs.report.passed, 'gate passes (seam meaning, half on fold)', gateLine(gs.report));
    // ulmus draws the bracket's body in the shared ('common') class: it is the fold mark, never an
    // internal line of the half
    const dbc = buildPieceSpecsDetailed(build({ bodyRole: 'common' }, { operatorFold: half }));
    const pbc = dbc.output.pieces[0];
    const onBody = (pbc?.sizes ?? []).flatMap((z) =>
      z.internal.filter((f) => f.pts.every((q) => Math.abs(q.y - 45) < 1)),
    );
    ck(
      !!pbc?.halfFold && !onBody.length && pbc.sizes.length === 3,
      'the bracket body (a common line) is the fold mark: no internal line on the half',
      JSON.stringify({ blocked: dbc.output.blocked, onBody: onBody.length }),
    );
    // mutation: the bracket's ticks removed — nothing points at the foot (the word is 52 mm off):
    // the question stays, no auto
    const dn = buildPieceSpecsDetailed(build({ ticks: false }));
    const an = dn.output.folds?.[0];
    ck(
      dn.output.blocked[0]?.reason === 'fold-question' && !an?.half?.auto,
      'mutation: no bracket → still asked, never auto',
      JSON.stringify({ blocked: dn.output.blocked, half: an?.half ?? null }),
    );
    // mutation: a quarter band unfolds cleanly — the ordinary unfold, no half offered
    const du = buildPieceSpecsDetailed(build({ endDeg: () => 90 }));
    const au = du.output.folds?.[0];
    const su = au && au.suggested != null ? au.edges[au.suggested] : null;
    const duu = su
      ? buildPieceSpecsDetailed(
          build({ endDeg: () => 90 }, { operatorFold: { 1: { a: su.a, b: su.b } } }),
        )
      : null;
    ck(
      !au?.half && !!duu?.output.pieces[0]?.unfoldedFold && !duu.output.pieces[0].halfFold,
      'mutation: the unfold succeeds → no half offered, the ordinary unfold',
      JSON.stringify({ blocked: du.output.blocked, half: au?.half ?? null, sug: su && su.lenMm }),
    );
    // mutation: the foot overlaps (a lobe crosses its line past the end), but the 400 mm side
    // unfolds cleanly — the pointer and the geometry disagree: offered, never auto (D3)
    const lobe = (k: number) =>
      [
        { x: 0, y: 0 },
        { x: 570, y: 0 },
        { x: 570, y: 400 },
        { x: -100, y: 400 },
        { x: -100, y: -50 },
        { x: -20, y: -50 },
      ].map((q) => ({ x: q.x * k, y: q.y * k }));
    const dc = buildPieceSpecsDetailed(build({ shape: lobe }));
    const ac = dc.output.folds?.[0];
    ck(
      dc.output.blocked[0]?.reason === 'fold-question' &&
        !!ac?.half &&
        !ac.half.auto &&
        /unfolds cleanly/.test(ac.half.missing ?? '') &&
        ac.suggested != null,
      'mutation: another edge unfolds cleanly → the half offered, never auto',
      JSON.stringify({
        blocked: dc.output.blocked,
        half: ac?.half
          ? {
              auto: ac.half.auto,
              missing: ac.half.missing,
              problems: ac.half.problems.map((x) => x.kind),
            }
          : null,
      }),
    );
    // the autopilot on these questions (review R1 #3): the auto half is answered with its fold
    // line; another edge unfolding cleanly is a stop — never an unfold across that edge
    const pilot = (sem: typeof d0.output) =>
      decide({
        session: {
          step: 'meaning',
          busy: null,
          error: null,
          files: [],
          semantics: sem,
          names: [],
          pieces: { seeds: [], families: [] },
        } as never,
        inputs: {
          overrides: {},
          operatorGrain: {},
          operatorFold: {},
          sheetIndex: 0,
          gridOverride: null,
          cleanEdits: [],
          legend: [],
          legendConfirmed: [],
        } as never,
        card: { sizes: [] } as never,
        question: 'q',
      });
    const pa = pilot(d0.output);
    const pc = pilot(dc.output);
    ck(
      !pa.stop &&
        JSON.stringify(pa.actions).includes('"half":true') &&
        pa.assumptions.some((a) => a.kind === 'fold-edge') &&
        !!pc.stop &&
        /export the half with a fold line\?/.test(pc.stop.reason) &&
        !pc.actions.length,
      'autopilot: the auto half is answered; another edge unfolds cleanly → a stop, no unfold',
      JSON.stringify({
        auto: pa.stop ?? pa.actions.map((x) => x.kind),
        conflict: pc.stop ?? pc.actions,
      }),
    );
    // a «half» answer whose edge no longer is the cut's straight run: refused, never forced
    const bad = buildPieceSpecsDetailed({
      ...inp,
      operatorFold: { 1: { a: { x: 285, y: 60 }, b: { x: 285, y: 300 }, half: true } },
    });
    ck(
      !bad.output.pieces.length && bad.output.blocked[0]?.reason === 'fold-unresolved',
      'a «half» on an edge the outline has not → fold-unresolved',
      JSON.stringify(bad.output.blocked),
    );
    json.d2h = { gate: g.report.passed, seamGate: gs.report.passed };
  }

  head('D2l cutting list binds each "cut on fold" entry to ITS piece (Codex S5)');
  {
    // BACK and FRONT drawn as unmarked halves; CUFF and WAISTBAND unfold from a word along their
    // fold edge. The list names 1 BACK and 2 FRONT: 2 entries = 2 unfolds, which the old COUNT
    // check took as satisfied — the halves passed. Bound, BACK and FRONT are asked.
    const build = (docTexts: string[], extra: Partial<SemanticsInput> = {}) => {
      const G = fx();
      // addFamily moves the extras by the family's dx itself
      const grain = (_dx: number) => [
        { pts: grainLine(100, 80, 420), closed: false, role: 'grain' as const },
      ];
      addFamily(G, 1, backHalf, 0, grain(0), ['BACK']);
      addFamily(G, 2, backHalf, 600, grain(600), ['FRONT']);
      addFamily(G, 3, backHalf, 1200, grain(1200), ['CUFF']);
      addFamily(G, 4, backHalf, 1800, grain(1800), ['WAISTBAND']);
      for (const [k, dx] of [
        [2, 1200],
        [3, 1800],
      ] as const) {
        const id = G.text('PLACE ON FOLD', { x: dx + 4, y: 300 });
        G.texts[id] = {
          ...G.texts[id],
          rotationDeg: 90,
          bbox: { minX: dx + 4, minY: 300, maxX: dx + 9, maxY: 360 },
        };
        for (const c of G.families[k].candidates) c.textsInside.push(id);
      }
      return buildPieceSpecsDetailed(input(G, CUT10, { docTexts, ...extra })).output;
    };
    const o = build(['1 BACK cut on fold', '2 FRONT cut on fold']);
    const unfolded = (seed: number) => o.pieces.some((x) => x.seed === seed && x.unfoldedFold);
    const asked = (seed: number) =>
      o.blocked.some((b) => b.seed === seed && b.reason === 'fold-question');
    ck(
      unfolded(3) && unfolded(4),
      'CUFF and WAISTBAND unfold from the word along their edge',
      o.pieces.map((x) => `${x.identity}:${x.unfoldedFold}`).join(' '),
    );
    ck(
      asked(1) && asked(2) && !o.pieces.some((x) => x.seed === 1 || x.seed === 2),
      'BACK and FRONT (listed, drawn as halves) are asked — 2 entries vs 2 other unfolds is no answer',
      JSON.stringify(o.blocked),
    );
    ck(
      (o.folds ?? []).some((q) => q.seed === 1 && q.evidence.some((e) => e.includes('1 BACK'))) &&
        !o.foldList,
      'the question quotes its list entry; every entry is bound, no file-level check',
      JSON.stringify({ folds: o.folds?.map((q) => [q.seed, q.evidence]), list: o.foldList }),
    );
    // an entry no piece on the sheet matches stays a file-level question until seen and checked
    const u = build(['1 BACK cut on fold', '5 COLLAR cut on fold'], {
      operatorFold: {},
      pieceOverrides: { 1: { unfoldedFold: false } },
    });
    ck(
      !!u.foldList &&
        u.foldList.entries.length === 1 &&
        u.foldList.entries[0].includes('COLLAR') &&
        u.foldList.bound.some((b) => b.seed === 1),
      'unbound «5 COLLAR» stays open (named); «1 BACK» answered "not a fold" on its piece',
      JSON.stringify(u.foldList),
    );
    const v = build(['1 BACK cut on fold', '5 COLLAR cut on fold'], {
      pieceOverrides: { 1: { unfoldedFold: false } },
      foldListChecked: ['5 COLLAR cut on fold'],
    });
    ck(!v.foldList, 'checked after seeing «5 COLLAR» named → closed', JSON.stringify(v.foldList));
    const w = build(['1 BACK cut on fold', '5 COLLAR cut on fold', '6 YOKE cut on fold'], {
      pieceOverrides: { 1: { unfoldedFold: false } },
      foldListChecked: ['5 COLLAR cut on fold'],
    });
    ck(
      !!w.foldList && w.foldList.entries.some((e) => e.includes('YOKE')),
      'a new unbound entry asks again',
      JSON.stringify(w.foldList?.entries),
    );
    // T4: a 3-digit piece number (the seeds' grammar) binds; a list-shaped line the grammar
    // cannot read is never dropped — it stays a named file-level entry
    const t3 = build(['123 BACK cut on fold'], { seedLabels: { 1: '123' } });
    ck(
      (t3.folds ?? []).some(
        (q) => q.seed === 1 && q.evidence.some((e) => e.includes('123 BACK')),
      ) && !t3.foldList,
      '«123 BACK cut on fold» binds to the piece labelled 123 (3-digit number, as seeds read it)',
      JSON.stringify({ folds: t3.folds?.map((q) => [q.seed, q.evidence]), list: t3.foldList }),
    );
    const t4 = build(['1234 BACK cut on fold'], { seedLabels: { 1: '1234' } });
    ck(
      !!t4.foldList &&
        t4.foldList.entries.includes('1234 BACK cut on fold') &&
        !t4.foldList.bound.length,
      'an unparseable list-shaped fold line («1234 BACK …») stays an unbound file-level entry',
      JSON.stringify(t4.foldList),
    );
    // R5: bullets and piece words before the number; a structural backstop for the rest
    for (const line of ['• 123 BACK cut on fold', 'Piece 123 BACK cut on fold']) {
      const r = build([line], { seedLabels: { 1: '123' } });
      ck(
        (r.folds ?? []).some((q) => q.seed === 1 && q.evidence.some((e) => e.includes(line))) &&
          !r.foldList,
        `«${line}» binds to the piece labelled 123`,
        JSON.stringify({ folds: r.folds?.map((q) => [q.seed, q.evidence]), list: r.foldList }),
      );
    }
    const nn = build(['Back: cut on fold']);
    ck(
      !!nn.foldList &&
        nn.foldList.entries.includes('Back: cut on fold') &&
        !nn.foldList.bound.length,
      'a fold line with no number («Back: cut on fold») stays an unbound file-level entry',
      JSON.stringify(nn.foldList),
    );
    // a list number the PDF split off its line ("67." + "Forstykke, 1 gang mod fold") is joined
    // back; a bare "0" (a ruler) is not
    const sp = build(['67.', 'Forstykke, 1 gang mod fold'], { seedLabels: { 1: '67' } });
    ck(
      (sp.folds ?? []).some((q) => q.seed === 1) && !sp.foldList,
      '«67.» + «Forstykke, 1 gang mod fold» (split items) bind to the piece labelled 67',
      JSON.stringify({ folds: sp.folds?.map((q) => [q.seed, q.evidence]), list: sp.foldList }),
    );
    const bare = build(['0', 'Back: cut on fold'], { seedLabels: { 1: '0' } });
    ck(
      !!bare.foldList && bare.foldList.entries.includes('Back: cut on fold'),
      'a bare «0» before a fold line is not its number: the line stays unbound',
      JSON.stringify(bare.foldList),
    );
    const cs = build(['PLACE ON FOLD']);
    ck(
      !cs.foldList,
      'a fold line a piece already took as its own evidence («PLACE ON FOLD» on CUFF) is no entry',
      JSON.stringify(cs.foldList),
    );
  }

  head('D2q a pair suggested by asymmetry, with a long straight edge: "cut on fold" offered (E4)');
  {
    const G = fx();
    addFamily(
      G,
      1,
      backHalf,
      0,
      [{ pts: grainLine(100, 80, 420), closed: false, role: 'grain' }],
      ['BACK'],
    );
    const o = buildPieceSpecsDetailed(input(G, CUT10)).output;
    const q = o.unproven.find((u) => u.seed === 1 && u.kind === 'quantity');
    ck(
      !!q && q.shown.startsWith('pair') && q.foldAlt === true && !o.pieces[0]?.unfoldedFold,
      'quantity question suggests a pair, flags "cut on fold" as the alternative, unfolds nothing',
      JSON.stringify(q),
    );
    const f = buildPieceSpecsDetailed(
      input(G, CUT10, { pieceOverrides: { 1: { unfoldedFold: true } } }),
    ).output;
    const ask = f.folds?.find((x) => x.seed === 1);
    const e = ask && ask.suggested != null ? ask.edges[ask.suggested] : null;
    const g = buildPieceSpecsDetailed(
      input(G, CUT10, {
        pieceOverrides: { 1: { unfoldedFold: true } },
        operatorFold: e ? { 1: { a: e.a, b: e.b } } : {},
      }),
    ).output;
    ck(
      !!e &&
        Math.abs(e.a.x) < 1e-6 &&
        !!g.pieces[0]?.unfoldedFold &&
        !g.unproven.some((u) => u.seed === 1 && u.kind === 'quantity'),
      '"cut on fold" → fold question (edge x = 0 suggested) → unfolded, count answered (×1)',
      JSON.stringify({
        e,
        pieces: g.pieces.map((x) => [x.identity, x.unfoldedFold, x.piecesPerGarment]),
      }),
    );
  }

  head('D3 "cut 2" asymmetric piece → _L + mirror _R (G12)');
  {
    const F = fx();
    addFamily(
      F,
      1,
      bodice,
      0,
      [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }],
      ['Vorderteil', 'Cut 2'],
    );
    const inp = input(F, CUT10);
    const d = buildPieceSpecsDetailed(inp);
    const ids = d.output.pieces.map(
      (p) => `${p.identity}(${p.pairHand}→${p.pairOf}, ×${p.piecesPerGarment})`,
    );
    ck(
      d.output.pieces.length === 2 &&
        d.output.pieces[0].identity === 'FP_L' &&
        d.output.pieces[1].identity === 'FP_R',
      'two identities FP_L / FP_R',
      ids.join(' '),
    );
    ck(
      d.output.pieces.every((p) => p.piecesPerGarment === 1),
      'ppg 1 per hand',
    );
    const [L, R] = d.output.pieces;
    const mirrorOk = L.sizes.every((s, i) => {
      const T = reflection(s.grain!.a, s.grain!.b);
      const m = s.cut.map((q) => applyAffine(T, q));
      const idx = new SegIndex([{ pts: R.sizes[i].cut, closed: true }], 5);
      return Math.max(...sampleAlong(m, true, 2).map((q) => idx.nearest(q, 5))) < 1e-6;
    });
    ck(mirrorOk, '_R is the exact mirror of _L across the grain');
    const g = await gate(d.output.pieces, inp.sizeMap, d.wallsOf);
    ck(
      g.report.passed && !!checkOf(g.report, 'G12-pair')?.ok,
      'gate passes incl. G12 and G11 (FP_L declared hand vs size L)',
      `${gateLine(g.report)} · ${checkOf(g.report, 'G12-pair')?.value}`,
    );
    // symmetric piece "cut 2" → 2 identical, no pair
    const F2 = fx();
    const rect = (k: number) => [
      { x: 0, y: 0 },
      { x: 160 * k, y: 0 },
      { x: 160 * k, y: 180 * k },
      { x: 0, y: 180 * k },
    ];
    addFamily(
      F2,
      1,
      rect,
      0,
      [{ pts: grainLine(80, 30, 150), closed: false, role: 'grain' }],
      ['POCKET', 'cut 2'],
    );
    const d2 = buildPieceSpecsDetailed(input(F2, CUT10));
    ck(
      d2.output.pieces.length === 1 &&
        d2.output.pieces[0].piecesPerGarment === 2 &&
        !d2.output.pieces[0].pairHand,
      'symmetric "cut 2" → PCK ×2, no pair',
      d2.output.pieces.map((p) => `${p.identity}×${p.piecesPerGarment}`).join(' '),
    );
    // operator declares the drawn hand R
    const d3 = buildPieceSpecsDetailed({
      ...inp,
      pieceOverrides: { 1: { pairHand: 'R', piecesPerGarment: 1 } },
    });
    ck(
      d3.output.pieces.map((p) => p.identity).join(',') === 'FP_R,FP_L',
      'operator pairHand R → drawn FP_R + mirrored FP_L',
    );
    json.d3 = { ids, gate: g.report.checks.map((c) => [c.id, c.ok, c.value]) };
  }

  head('D1s N3 one pen: the seam line drawn inside the cut line is the seam, not layer 8 (wm M)');
  {
    // a 300 × 400 cut line; its seam line 7 mm inside in the SAME row (the legend's "seam line
    // inside"), broken into 3 pieces; a hem fold 20 mm up and a dart, also in the outline's pen
    const F = fx();
    const row = F.cls('common');
    const outer = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ];
    const wall = F.chain(outer, true, row);
    const seam = [
      F.chain(
        [
          { x: 7, y: 60 },
          { x: 7, y: 393 },
          { x: 150, y: 393 },
        ],
        false,
        row,
      ),
      F.chain(
        [
          { x: 160, y: 393 },
          { x: 293, y: 393 },
          { x: 293, y: 60 },
        ],
        false,
        row,
      ),
      F.chain(
        [
          { x: 293, y: 50 },
          { x: 293, y: 7 },
          { x: 7, y: 7 },
          { x: 7, y: 50 },
        ],
        false,
        row,
      ),
    ];
    const hem = F.chain(
      [
        { x: 30, y: 20 },
        { x: 270, y: 20 },
      ],
      false,
      row,
    );
    const dart = F.chain(
      [
        { x: 120, y: 393 },
        { x: 140, y: 300 },
        { x: 160, y: 393 },
      ],
      false,
      row,
    );
    const cand: PieceCandidate = {
      seed: 1,
      rank: 0,
      outer,
      walls: [wall],
      inside: [...seam, hem, dart],
      textsInside: [],
      outcome: 'closed',
      areaMm2: 120000,
      bbox: { minX: 0, minY: 0, maxX: 300, maxY: 400 },
      sourceCoverage: 1,
      p95Mm: 0,
    };
    const set: ChainSet = {
      chains: F.chains,
      classes: F.classes,
      bundles: [],
      orphans: [],
      warnings: [],
    };
    const got = drawnSeam(cand, set)?.ids ?? [];
    ck(
      got.length === 3 && seam.every((id) => got.includes(id)),
      'the three seam pieces at 7 mm, joined end to end, are the drawn seam line; the hem fold (20 mm) and the dart are not',
      JSON.stringify(got),
    );
    const m = measuredAllowance(cand, set);
    ck(!!m && Math.abs(m.mm - 7) < 0.2, 'measured allowance 7 mm', JSON.stringify(m));
    const internal = classifyFeatures(cand, set).filter((f) => f.kind === 'internal');
    ck(
      internal.length === 2,
      'layer 8 keeps the hem fold and the dart only (the seam line is not an internal line)',
      `${internal.length} internal`,
    );
    // Codex N3: a disconnected line at the same 7 mm (a topstitch / placement on the top edge,
    // 40+ mm from the seam run's ends) is no seam fragment: it stays on layer 8
    const top = F.chain(
      [
        { x: 100, y: 7 },
        { x: 200, y: 7 },
      ],
      false,
      row,
    );
    const cand2: PieceCandidate = { ...cand, inside: [seam[0], seam[1], hem, dart, top] };
    const got2 = drawnSeam(cand2, set)?.ids ?? [];
    const int2 = classifyFeatures(cand2, set).filter((f) => f.kind === 'internal');
    ck(
      got2.length === 2 && !got2.includes(top) && int2.length === 3,
      'Codex N3: a disconnected 100 mm line at the same gap stays an internal line (the run of 2 is the seam)',
      JSON.stringify({ got2, internal: int2.length }),
    );
    // Codex N3: two disconnected runs (34 % + a 20 % inner line on the right, 140 mm apart) never
    // add up to the 50 % — only ONE chain joined end to end counts
    const right = F.chain(
      [
        { x: 293, y: 100 },
        { x: 293, y: 380 },
      ],
      false,
      row,
    );
    const cand4: PieceCandidate = { ...cand, inside: [seam[0], right, hem, dart] };
    const int4 = classifyFeatures(cand4, set).filter((f) => f.kind === 'internal');
    ck(
      !drawnSeam(cand4, set) && !measuredAllowance(cand4, set) && int4.length === 4,
      'Codex N3: 34 % + a disconnected 20 % run → no seam, nothing measured, all 4 stay on layer 8',
      JSON.stringify({ seam: drawnSeam(cand4, set)?.ids, internal: int4.length }),
    );
    // one result for both: a run covering < 50 % neither measures nor leaves layer 8
    const cand3: PieceCandidate = { ...cand, inside: [seam[0], hem, dart] };
    const int3 = classifyFeatures(cand3, set).filter((f) => f.kind === 'internal');
    ck(
      !measuredAllowance(cand3, set) && !drawnSeam(cand3, set) && int3.length === 3,
      'Codex N3: one fragment covering 34 % — not measured, so not suppressed either (stays on layer 8)',
      JSON.stringify({ m: measuredAllowance(cand3, set), internal: int3.length }),
    );
  }

  head("D3l N3 the cutting list's count of a piece (robe «69. Ærme, 4 gange»)");
  {
    const build = (
      docTexts: string[],
      texts = ['SLEEVE'],
      seedLabels: Record<number, string> = { 1: '69' },
      extraCard?: string,
    ) => {
      const F = fx();
      addFamily(
        F,
        1,
        bodice,
        0,
        [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }],
        texts,
      );
      const sm = proposeSizeMap(RUN3, CARD3);
      const sizeMap = extraCard
        ? {
            ...sm,
            unmapped: [...sm.unmapped, { sizeId: 99, name: extraCard, token: extraCard, rank: 3 }],
          }
        : sm;
      return buildPieceSpecsDetailed(input(F, CUT10, { docTexts, seedLabels, sizeMap })).output;
    };
    const qOf = (o: ReturnType<typeof build>) => o.unproven.find((u) => u.kind === 'quantity');
    const ids = (o: ReturnType<typeof build>) =>
      o.pieces.map((p) => `${p.identity}×${p.piecesPerGarment}`).join(' ');
    const a = build([
      'Klippevejledning:',
      'Mønsteret er inkl. 3 cm opsøm forneden i kjolen.',
      '67.',
      'Forstykke, 1 gang mod fold',
      '69.',
      'Ærme, 4 gange',
      '69.',
      'Erme, 4 ganger',
      '69. Ärm, 4 ggr',
    ]);
    ck(
      ids(a) === 'SL_L×2 SL_R×2' && !qOf(a),
      'bound by its printed number: «69. Ærme, 4 gange» → 2 pairs (4), no question',
      `${ids(a)} ${JSON.stringify(qOf(a))}`,
    );
    // Codex N3: three numbered steps with counts in a row, no cutting header → no section
    const run3 = build(['67. Forstykke, 1 gang', '68. Bagstykke, 2 gange', '69. Ærme, 4 gange']);
    ck(
      qOf(run3)?.shown === 'pair×2' && /not in a cutting list/.test(qOf(run3)?.detail ?? ''),
      'Codex N3: a run of 3 numbered lines with counts but no cutting header → shown ×4, asked',
      JSON.stringify(qOf(run3)),
    );
    // …and a header further up ends at the next header (a sewing section with its own title)
    const later = build([
      'Klippevejledning:',
      'Alle dele klippes med 1 cm sømrum.',
      'Syning:',
      'a',
      '69. Ærme, 4 gange',
    ]);
    ck(
      !!qOf(later),
      'Codex N3: a list line after another header than the cutting one → asked',
      JSON.stringify(qOf(later)),
    );
    // Codex N3: a section title ends the cutting run hard — on its own line, or leading a line
    const ownLine = build([
      'Klippevejledning:',
      '67. Forstykke, 1 gang',
      'Syning:',
      '69. Ærme, 4 gange',
    ]);
    ck(
      !!qOf(ownLine) && /not in a cutting list/.test(qOf(ownLine)?.detail ?? ''),
      'Codex N3: «Syning:» between two list lines → the line after it is asked',
      JSON.stringify(qOf(ownLine)),
    );
    const leading = build([
      'Klippevejledning:',
      '67. Forstykke, 1 gang',
      'Syning: 69. Ærme, 4 gange',
    ]);
    ck(
      !!qOf(leading) && !/cutting list/.test(qOf(leading)?.detail ?? ''),
      'Codex N3: «Syning: 69. Ærme, 4 gange» (title leading the line) → no count taken, asked',
      JSON.stringify(qOf(leading)),
    );
    const leadNext = build([
      'Klippevejledning:',
      '67. Forstykke, 1 gang',
      'Syning: brug tråd',
      '69. Ærme, 4 gange',
    ]);
    ck(
      !!qOf(leadNext) && /not in a cutting list/.test(qOf(leadNext)?.detail ?? ''),
      'Codex N3: «Syning: brug tråd» (title leading a line) ends the section → the next list line is asked',
      JSON.stringify(qOf(leadNext)),
    );
    // Codex N3: a heading without a colon («SYNING») and a sewing verb in the line: not the name
    const verb = build([
      'Klippevejledning:',
      '67. Forstykke, 1 gang',
      'SYNING',
      '69. Sy ærme 4 gange',
    ]);
    ck(
      qOf(verb)?.shown === 'pair×2' && /«sy ærme» is not this piece/.test(qOf(verb)?.detail ?? ''),
      'Codex N3: «SYNING» + «69. Sy ærme 4 gange» → «sy» is no name → shown ×4, asked',
      JSON.stringify(qOf(verb)),
    );
    const none = build([]);
    ck(
      ids(none) === 'SL_L×1 SL_R×1' && qOf(none)?.shown === 'pair×1',
      'no list → the pair default stays a question (pair×1)',
      `${ids(none)} ${JSON.stringify(qOf(none))}`,
    );
    const split = build(['69. Ærme, 4 gange', '69. Ærme (for), 2 gange']);
    ck(
      qOf(split)?.shown === 'pair×1',
      'copies of «69» that disagree (4 / 2) prove nothing → asked as before',
      JSON.stringify(qOf(split)),
    );
    const byName = build(['5 - Sleeve - 4 дет.'], ['SLEEVE'], {});
    ck(
      qOf(byName)?.shown === 'pair×2' && /title only/.test(qOf(byName)?.detail ?? ''),
      'bound by its name only → the list count is the answer shown, still asked',
      JSON.stringify(qOf(byName)),
    );
    const clash = build(['69. Ærme, 4 gange'], ['SLEEVE', 'Cut 2']);
    ck(
      !!qOf(clash) && /cutting list/.test(qOf(clash)?.detail ?? ''),
      'the piece prints «Cut 2», the list ×4 → asked, both quoted',
      JSON.stringify(qOf(clash)),
    );
    const byCode = build(['7 - Карман - 4 дет.', '8 - Обтачка - 2 дет.'], ['POCKET'], {});
    ck(
      qOf(byCode)?.shown === 'pair×2' && /read as a code/.test(qOf(byCode)?.detail ?? ''),
      'no label (number drawn as curves): «Карман» read as PCK → the one PCK piece, shown ×4, still asked',
      JSON.stringify(qOf(byCode)),
    );
    const twoPck = build(['7 - Карман - 4 дет.', '12 - Карман - 2 дет.'], ['POCKET'], {});
    ck(
      qOf(twoPck)?.shown === 'pair×1' && !/cutting list/.test(qOf(twoPck)?.detail ?? ''),
      'two entries read as PCK with different counts → no answer shown from the list',
      JSON.stringify(qOf(twoPck)),
    );
    // Codex N3: only a cutting-list line that names THIS piece answers by itself
    const step = build(['69. Pres sømmen 4 gange']);
    ck(
      qOf(step)?.shown === 'pair×2' && /not in a cutting list/.test(qOf(step)?.detail ?? ''),
      'Codex N3: «69. Pres sømmen 4 gange» (a numbered step, no list around it) → shown ×4, asked',
      JSON.stringify(qOf(step)),
    );
    const notNamed = build(['Klippevejledning:', '69. Pres sømmen 4 gange']);
    ck(
      qOf(notNamed)?.shown === 'pair×2' &&
        /is not this piece's name/.test(qOf(notNamed)?.detail ?? ''),
      'Codex N3: under a cutting header but its words do not name the sleeve → asked',
      JSON.stringify(qOf(notNamed)),
    );
    const scopes = build([
      'Klippevejledning:',
      '69. Ærme, 4 gange',
      'Cutting lining:',
      '69. Ærme, 2 gange',
    ]);
    ck(
      qOf(scopes)?.shown === 'pair×1' && /disagree/.test(qOf(scopes)?.detail ?? ''),
      'Codex N3: two lists (scopes) printing 4 and 2 for «69» → no count taken, both quoted',
      JSON.stringify(qOf(scopes)),
    );
    const lining = build(['Klippevejledning:', '69. Ærme lining, 4 gange']);
    ck(
      !!qOf(lining) && /not in a cutting list/.test(qOf(lining)?.detail ?? ''),
      'Codex N3: a list line naming a fabric of its own («lining») → asked',
      JSON.stringify(qOf(lining)),
    );
    const sized = build(['Klippevejledning:', '46. Ærme, 4 gange'], ['SLEEVE'], { 1: '46' }, '46');
    ck(
      qOf(sized)?.shown === 'pair×2' && /is a size/.test(qOf(sized)?.detail ?? ''),
      'Codex N3: the list number 46 is a card size → asked',
      JSON.stringify(qOf(sized)),
    );
    const headed = build(['Klippevejledning:', '69. Ærme, 4 gange']);
    ck(
      !qOf(headed),
      'Codex N3: one line under a cutting header, naming the sleeve, bound by 69 → answers by itself',
      JSON.stringify(qOf(headed)),
    );
    const steps = build(['69 Læg ærmerne sammen to og to og sy 2 x langs kanten forneden']);
    ck(
      qOf(steps)?.shown === 'pair×1',
      'a numbered sewing step with a count in it is not a list line',
      JSON.stringify(qOf(steps)),
    );
  }

  head('D3q what the drawing does not prove is asked (10.10): allowance, title vs note');
  {
    // title labels vs construction notes, on the corpus' own words
    const T = (text: string, x: number, y: number, f = 3.5) => ({
      text,
      fontSizeMm: f,
      anchor: { x, y },
      bbox: { minX: x, minY: y, maxX: x + text.length * f * 0.6, maxY: y + f },
    });
    const box = { minX: 0, minY: 0, maxX: 400, maxY: 600 };
    const title = (t: ReturnType<typeof T>, all: ReturnType<typeof T>[]) =>
      isTitleLabel(t, all, box);
    const front = [T('FRONT', 150, 300, 14)];
    ck(title(front[0], front), 'D3: «FRONT» alone in the piece → its title');
    const flounce = [T('FLOUNCE', 150, 300, 8), T('RIC AND LINING', 150, 280, 5)];
    ck(
      title(flounce[0], flounce) && !title(flounce[1], flounce),
      'D3: «FLOUNCE» is the title; tile-clipped «FABRIC AND LINING» is cut material, not LIN',
    );
    const dualMaterial = [flounce[1]];
    ck(
      !title(dualMaterial[0], dualMaterial),
      'D3: tile-clipped «FABRIC AND LINING» is a cut-material instruction, not piece LIN',
    );
    const palto = [
      T('Tascheneingriff', 50, 200),
      T('Besatz', 250, 100),
      T('Taschenbeutel', 60, 400),
    ];
    ck(
      !palto.some((t) => title(t, palto)),
      'D3: palto front — «Tascheneingriff» (note), «Besatz» vs «Taschenbeutel» (two pieces named) → no title',
    );
    const cb = [T('ЗАДНЯЯ', 100, 300, 3.3), T('СЕРЕДИНА СГИБ', 100, 304.5, 3.3)];
    ck(
      !title(cb[0], cb),
      'D3: «ЗАДНЯЯ» printed over «СЕРЕДИНА СГИБ» is one note (centre back), not «back»',
    );
    const fac = [T('Besatz Umbruch', 100, 100)];
    ck(!title(fac[0], fac), 'D3: «Besatz Umbruch» (facing fold line) → note');
    const back = [T('Спинка со сгибом', 100, 300, 5)];
    ck(title(back[0], back), 'D3: «Спинка со сгибом» → title (on fold is a cut instruction)');
    const wb = [T('Outer Waistband', 100, 100, 4.7), T('CENTRE BACK FOLD', 100, 200)];
    ck(title(wb[0], wb), 'D3: «Outer Waistband» stays the title next to «CENTRE BACK FOLD»');

    // allowance: nothing on the sheet → every written piece asks; the operator's answer closes it
    const F = fx();
    addFamily(
      F,
      1,
      bodice,
      0,
      [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }],
      ['Tascheneingriff'],
    );
    const DEFAULT: AllowanceDecision = { ...SEAM10, origin: 'default' };
    const d = buildPieceSpecsDetailed(input(F, DEFAULT));
    const kinds = d.output.unproven
      .map((u) => u.kind)
      .sort()
      .join(',');
    ck(
      kinds === 'allowance,name,quantity',
      'D3: no allowance evidence, a name off a note, no count → three questions on the piece',
      JSON.stringify(d.output.unproven),
    );
    const d2 = buildPieceSpecsDetailed(
      input(F, SEAM10, { pieceOverrides: { 1: { piecesPerGarment: 1, pairHand: null } } }),
    );
    ck(
      d2.output.unproven.map((u) => u.kind).join(',') === 'name',
      'D3: operator allowance + an operator count → only the note name still asks',
      JSON.stringify(d2.output.unproven),
    );
  }

  head('D4 grain: missing → blocked until two clicks; one per block');
  {
    const F = fx();
    addFamily(F, 1, bodice, 0, [], ['FRONT']);
    const inp = input(F, CUT10);
    const d = buildPieceSpecsDetailed(inp);
    ck(
      d.output.pieces.length === 0 && d.output.blocked[0]?.reason === 'no-grain',
      'no grain → blocked no-grain',
      JSON.stringify(d.output.blocked[0]),
    );
    const d2 = buildPieceSpecsDetailed({
      ...inp,
      pieceOverrides: { 1: { pairHand: null } },
      operatorGrain: { 1: { a: { x: 120, y: 100 }, b: { x: 120, y: 400 } } },
    });
    ck(
      d2.output.pieces.length === 1 &&
        d2.output.pieces[0].sizes.every((s) => s.grain?.origin === 'operator'),
      'operator two-click grain → every size has it',
    );
    const g = await gate(d2.output.pieces, inp.sizeMap, d2.wallsOf);
    ck(
      g.report.passed && !!checkOf(g.report, 'G5-features')?.ok,
      'gate passes, G5 grain exactly one per block',
      gateLine(g.report),
    );
  }

  head(
    'D5 PDF-style features: notches crossing the cut, drill, labelled grain, dart, seam-line measure',
  );
  {
    const F = fx();
    const notchAt = (p: PtMm, nx: number, ny: number) => [
      { x: p.x - nx * 3, y: p.y - ny * 3 },
      { x: p.x + nx * 5, y: p.y + ny * 5 },
    ];
    const extras = [
      // notches: across the side seam (x = 250 at S, M, L) and the hem — drawn across ALL sizes
      {
        pts: [
          { x: 235, y: 200 },
          { x: 265, y: 200 },
        ],
        closed: false,
        role: 'common' as const,
      },
      { pts: notchAt({ x: 125, y: 0 }, 0, 1).reverse(), closed: false, role: 'common' as const },
      // drill: a 4 mm circle
      { pts: arc(150, 300, 2, 2, 0, 350, 12), closed: true, role: 'internal' as const },
      // labelled grain (no grain class): a straight line + text «Fadenlauf» on it, arrowheads at
      // both ends — two evidences (A1), so it is found, not only proposed
      { pts: grainLine(90, 120, 420), closed: false, role: 'internal' as const },
      ...barbs(90, 120, 420),
      // dart
      {
        pts: [
          { x: 160, y: 0.5 },
          { x: 175, y: 120 },
          { x: 190, y: 0.5 },
        ],
        closed: false,
        role: 'internal' as const,
      },
    ];
    addFamily(F, 1, bodice, 0, extras, ['FRONT']);
    F.text('Fadenlauf', { x: 92, y: 250 });
    const inp = input(F, CUT10);
    // the notch across the side seam is 30 mm long (crosses all three nested sizes): too long for a
    // single notch chain → only the hem one (8 mm) counts; make the side one per-size short ones
    const d = buildPieceSpecsDetailed(inp);
    const s = d.output.pieces[0]?.sizes[1];
    ck(!!s, 'piece built', JSON.stringify(d.output.blocked));
    if (s) {
      ck(
        s.notches.length === 1 && Math.abs(s.notches[0].at.y) < 1e-6,
        'hem notch found on the cut line (the 30 mm line is not a notch)',
        `${s.notches.length} notch(es)`,
      );
      ck(s.drills.length === 1, 'drill found', `${s.drills.length}`);
      ck(
        s.grain?.origin === 'detected' && Math.abs(s.grain.a.x - 90) < 1e-6,
        'grain from the «Fadenlauf» label + arrowheads (detected, two evidences)',
        JSON.stringify(s.grain && [s.grain.a, s.grain.b]),
      );
      ck(
        s.internal.length === 1 && s.internal[0].pts.length === 3,
        'dart kept as an internal line',
        `${s.internal.length}`,
      );
    }
    const g = await gate(d.output.pieces, inp.sizeMap, d.wallsOf);
    ck(
      g.report.passed && !!checkOf(g.report, 'G5-features')?.ok,
      'gate passes, G5 counts equal',
      gateLine(g.report),
    );
    // nested seam line of the same size (Redcafe-style double contour) → measured 'both'
    const F2 = fx();
    const seamCls = F2.cls('seam');
    addFamily(
      F2,
      1,
      bodice,
      0,
      [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }],
      ['FRONT'],
      [1],
    );
    // re-run as a single-size run: the drawn outline is the CUT, a seam loop 8 mm inside
    const outer = F2.families[0].candidates[0].outer;
    const seamLoop = offsetContour(outer, -8).pts;
    const sid = F2.chain(seamLoop, true, seamCls);
    F2.families[0].candidates[0].inside.push(sid);
    const run1: SizeRun = {
      encoding: 'single',
      sizes: [{ label: 'M', rank: 1, classId: null, file: null }],
      evidence: [],
    };
    const inp2: SemanticsInput = {
      ...input(F2, CUT10),
      run: run1,
      sizeMap: proposeSizeMap(run1, CARD3),
    };
    const dec = detectAllowance(inp2.sheet, inp2.families, inp2.set);
    ck(
      dec.origin === 'measured' && dec.meaning === 'both' && Math.abs(dec.allowanceMm - 8) < 0.1,
      'detectAllowance measures the nested seam loop: both, 8 mm',
      JSON.stringify(dec),
    );
    const d2 = buildPieceSpecsDetailed({ ...inp2, fileAllowance: dec });
    const p2 = d2.output.pieces[0];
    ck(
      !!p2 && p2.allowance.meaning === 'both' && p2.sizes[0].offset == null,
      'drawn seam used as is (no offset)',
      JSON.stringify(d2.output.blocked),
    );
    const g2 = await gate(d2.output.pieces, inp2.sizeMap, d2.wallsOf);
    ck(g2.report.passed, 'gate passes (both drawn)', gateLine(g2.report));
  }

  head('D5b A1 grain: evidence → detected / proposed, lettering, geometric proposals, accept');
  {
    type Extra = { pts: PtMm[]; closed: boolean; role: LineClass['role'] };
    const line = (x: number, y0 = 120, y1 = 420): Extra => ({
      pts: grainLine(x, y0, y1),
      closed: false,
      role: 'internal',
    });
    const run1 = (
      extras: Extra[],
      texts: { t: string; at: PtMm; rot?: number }[] = [],
      /** per extra: its source layer / OCG (the extras are the first chains of the fixture) */
      layers?: (string | null)[],
    ) => {
      const F = fx();
      addFamily(F, 1, bodice, 0, extras, ['FRONT']);
      for (const t of texts) {
        const id = F.text(t.t, t.at);
        // turned 90°: the word runs up from its anchor (a 5 × 30 mm box)
        if (t.rot === 90)
          F.texts[id] = {
            ...F.texts[id],
            rotationDeg: 90,
            bbox: { minX: t.at.x - 5, minY: t.at.y, maxX: t.at.x, maxY: t.at.y + 30 },
          };
      }
      const inp = input(F, CUT10, { pieceOverrides: { 1: { pairHand: null } } });
      if (layers) {
        layers.forEach((_, i) => (F.chains[i].style = i + 1));
        inp.sheet = {
          ...inp.sheet,
          styles: layers.map((layer, i) => ({
            id: i + 1,
            strokeRgb: [0, 0, 0],
            widthMm: 0.2,
            dash: null,
            layer,
            fill: false,
            clip: null,
          })),
        };
      }
      return { inp, d: buildPieceSpecsDetailed(inp) };
    };
    const grainOf = (d: ReturnType<typeof buildPieceSpecsDetailed>) =>
      d.output.pieces[0]?.sizes[1]?.grain ?? null;
    const word = [{ t: 'Fadenlauf', at: { x: 92, y: 250 } }];

    // (b) a word alone: ONE evidence → proposed, blocked until accepted
    {
      const { inp, d } = run1([line(90)], word);
      const pr = d.output.grainProposals?.[0];
      ck(
        d.output.pieces.length === 0 &&
          d.output.blocked[0]?.reason === 'no-grain' &&
          pr?.why === 'line by a grain word' &&
          Math.abs(pr.a.x - 90) < 1e-6,
        'word alone → proposed (line by a grain word), not exported',
        JSON.stringify({ b: d.output.blocked, pr }),
      );
      // accept: the operator's word, with the proposal's evidence beside it; G18 is satisfied
      const d2 = buildPieceSpecsDetailed({
        ...inp,
        operatorGrain: { 1: { a: pr!.a, b: pr!.b, accepted: pr!.evidence } },
      });
      const g = grainOf(d2);
      ck(
        g?.origin === 'operator' &&
          (g.evidence ?? []).join('+') === 'operator+accepted+word' &&
          d2.output.pieces[0].sizes.every((s) => s.internal.length === 0),
        'accepted → origin operator, evidence operator+accepted+word, the line is not also internal',
        JSON.stringify(g?.evidence),
      );
      const gt = await gate(d2.output.pieces, inp.sizeMap, d2.wallsOf);
      ck(
        gt.report.passed && !!checkOf(gt.report, 'G18-grain-source')?.ok,
        'accepted proposal passes the gate (G18)',
        gateLine(gt.report),
      );
      // the operator draws ANOTHER line: the proposed one stays an internal line
      const d3 = buildPieceSpecsDetailed({
        ...inp,
        operatorGrain: { 1: { a: { x: 150, y: 100 }, b: { x: 150, y: 400 } } },
      });
      ck(
        d3.output.pieces[0]?.sizes.every((s) => s.internal.length === 1),
        'a proposal not taken stays an internal line',
        `${d3.output.pieces[0]?.sizes.map((s) => s.internal.length)}`,
      );
      // a word farther than 60 mm and not turned along the line: no evidence → geometry
      const far = run1([line(90)], [{ t: 'Fadenlauf', at: { x: 170, y: 250 } }]);
      ck(
        far.d.output.grainProposals?.[0]?.evidence.join() === 'geometry',
        'a grain word 80 mm away is not the line’s',
        JSON.stringify(far.d.output.grainProposals),
      );
    }
    // N3 + Codex (gerber «GRAIN»): a word written ALONG its line (turned to it, ≤ 10 mm) is still
    // ONE evidence — the direction is the same text's; 'detected' needs another source
    {
      const turned = (x: number) => [{ t: 'GRAIN', at: { x, y: 200 }, rot: 90 }];
      const on = run1([line(90)], turned(96));
      const pr = on.d.output.grainProposals?.[0];
      ck(
        !grainOf(on.d) && pr?.why === 'line by a grain word' && pr.evidence.join('+') === 'word',
        'Codex N3: «GRAIN» turned along the line 3.5 mm off → one evidence (word) → proposed',
        JSON.stringify({ g: grainOf(on.d)?.evidence, pr }),
      );
      const headed = run1([line(90), ...barbs(90, 120, 420)], turned(96));
      ck(
        grainOf(headed.d)?.origin === 'detected' &&
          (grainOf(headed.d)?.evidence ?? []).join('+') === 'arrowheads+word',
        'Codex N3: the same word + arrowheads (a separate source) → detected',
        JSON.stringify(grainOf(headed.d)?.evidence),
      );
      // A1: the word labels only the NEAREST line: a second line 3 mm the other side takes it
      const two = run1([line(90), line(103, 130, 400)], turned(101));
      const p2 = two.d.output.grainProposals?.[0];
      ck(
        !!p2 && Math.abs(p2.a.x - 103) < 1e-6 && p2.evidence.join('+') === 'word',
        'N3: two lines, the word nearer the second → only the second is labelled (A1)',
        JSON.stringify(two.d.output.grainProposals),
      );
    }
    // N3 (SVG smoke): a piece with no name yet gets its grain proposal in the SAME pass
    {
      const F = fx();
      addFamily(F, 1, bodice, 0, [line(90)], ['FRONT']);
      addFamily(F, 2, bodice, 600, [], []);
      F.text('Fadenlauf', { x: 92, y: 250 });
      const o = buildPieceSpecsDetailed(
        input(F, CUT10, { pieceOverrides: { 1: { pairHand: null }, 2: { pairHand: null } } }),
      ).output;
      const seeds = (o.grainProposals ?? []).map((g) => g.seed).sort();
      ck(
        seeds.join() === '1,2' &&
          o.blocked.some((b) => b.seed === 2 && b.reason === 'grammar') &&
          o.grainProposals!.find((g) => g.seed === 2)?.why !== undefined,
        'N3: the unnamed piece (blocked grammar) is proposed beside the named one — one review',
        JSON.stringify({
          props: o.grainProposals?.map((g) => [g.seed, g.why]),
          blocked: o.blocked,
        }),
      );
    }
    // (a) arrowheads + word → detected; one barb at one end → not arrowheads
    {
      const { d } = run1([line(90), ...barbs(90, 120, 420)], word);
      const g = grainOf(d);
      ck(
        g?.origin === 'detected' && (g.evidence ?? []).join('+') === 'arrowheads+word',
        'arrowheads at both ends + word → detected',
        JSON.stringify(g?.evidence),
      );
      const one = run1([line(90), barbs(90, 120, 420, 1)[0]], word);
      ck(
        one.d.output.grainProposals?.[0]?.why === 'line by a grain word',
        'a single barb at one end is not an arrowhead (word only → proposed)',
        JSON.stringify(one.d.output.grainProposals),
      );
      // perpendicular end caps (a T, a dimension line) are not barbs: 90° to the line
      const caps: Extra[] = [120, 420].map((y) => ({
        pts: [
          { x: 86, y },
          { x: 94, y },
        ],
        closed: false,
        role: 'internal',
      }));
      const capped = run1([line(90), ...caps], word);
      ck(
        capped.d.output.grainProposals?.[0]?.why === 'line by a grain word',
        'perpendicular end caps are not arrowheads',
        JSON.stringify(capped.d.output.grainProposals),
      );
      const pair = run1([line(90), ...barbs(90, 120, 420, 1)], word);
      ck(
        grainOf(pair.d)?.origin === 'detected',
        'a symmetric pair at one end counts as arrowheads',
        JSON.stringify(pair.d.output.blocked),
      );
      // N3 (wm M back): strokes at a line's end that do not mirror each other, or a crowd of them
      // (a tile label's corner), are no head
      const stroke = (side: number, deg: number, len: number): Extra => ({
        pts: [
          { x: 90, y: 120 },
          {
            x: 90 + side * len * Math.sin((deg * Math.PI) / 180),
            y: 120 + len * Math.cos((deg * Math.PI) / 180),
          },
        ],
        closed: false,
        role: 'internal',
      });
      const skew = run1([line(90), stroke(1, 20, 6), stroke(-1, 45, 6)], word);
      ck(
        skew.d.output.grainProposals?.[0]?.why === 'line by a grain word',
        'N3: a pair at one end at 20° / 45° is no head (angles differ)',
        JSON.stringify(skew.d.output.grainProposals),
      );
      const crowd = run1(
        [line(90), ...[25, 30, 35, 40].flatMap((a) => [stroke(1, a, 4), stroke(-1, a, 4)])],
        word,
      );
      ck(
        crowd.d.output.grainProposals?.[0]?.why === 'line by a grain word',
        'N3: 8 strokes at one end (a tile label the line runs into) are no head',
        JSON.stringify(crowd.d.output.grainProposals),
      );
      // palto: one head per size — the same V (barb → tip → barb, one polyline) drawn 3 times
      const vee = (): Extra => {
        const [l, r] = [stroke(-1, 28, 7), stroke(1, 28, 7)];
        return { pts: [l.pts[1], { x: 90, y: 120 }, r.pts[1]], closed: false, role: 'internal' };
      };
      const copies = run1([line(90), vee(), vee(), vee()], word);
      ck(
        grainOf(copies.d)?.origin === 'detected',
        'N3: a mirrored head drawn 3 times over (one per size, palto) is still a head',
        JSON.stringify(copies.d.output.grainProposals),
      );
      // the same arrow among lettering: 12 short strokes in the cell of its top end (wm, G18)
      const letters: Extra[] = Array.from({ length: 12 }, (_, i) => ({
        pts: [
          { x: 100 + (i % 4) * 6, y: 130 + Math.floor(i / 4) * 8 },
          { x: 103 + (i % 4) * 6, y: 136 + Math.floor(i / 4) * 8 },
        ],
        closed: false,
        role: 'internal',
      }));
      const lettered = run1([line(90), ...barbs(90, 120, 420), ...letters], word);
      ck(
        lettered.d.output.pieces.length === 0 &&
          !(lettered.d.output.grainProposals?.[0]?.evidence ?? []).includes('arrowheads'),
        'arrowheads among lettering are not evidence (no detected grain from letters)',
        JSON.stringify(lettered.d.output.grainProposals),
      );
    }
    // integral barbs: barb → tip → shaft → tip → barb in ONE polyline (blazer) + word → detected
    {
      const arrow: Extra = {
        pts: [
          { x: 86, y: 128 },
          { x: 90, y: 120 },
          { x: 90, y: 420 },
          { x: 94, y: 412 },
        ],
        closed: false,
        role: 'internal',
      };
      const { d } = run1([arrow], word);
      const g = grainOf(d);
      ck(
        g?.origin === 'detected' &&
          (g.evidence ?? []).includes('arrowheads') &&
          Math.abs(g.a.y - 120) < 1e-6,
        'a shaft with its barbs in one stroke: body = the shaft, arrowheads counted',
        JSON.stringify(g && [g.a, g.b, g.evidence]),
      );
    }
    // (d) dashes: 4 collinear 60 mm dashes, 15 mm gaps (+ word) → one line, detected
    {
      const dashes: Extra[] = [0, 1, 2, 3].map((i) => ({
        pts: [
          { x: 90, y: 110 + i * 75 },
          { x: 90, y: 170 + i * 75 },
        ],
        closed: false,
        role: 'internal',
      }));
      const { d } = run1(dashes, word);
      const g = grainOf(d);
      ck(
        g?.origin === 'detected' &&
          (g.evidence ?? []).join('+') === 'word+dashes' &&
          Math.abs(g.a.y - 110) + Math.abs(g.b.y - 395) < 1e-6,
        'dashed line read as one (110→395), word + dashes → detected',
        JSON.stringify(g && [g.a, g.b, g.evidence]),
      );
      // irregular "dashes" (letter strokes on one baseline: 60, 8, 60) are not a dashed line
      const odd = run1(
        [
          [110, 170],
          [180, 188],
          [195, 255],
        ].map(
          ([y0, y1]): Extra => ({
            pts: [
              { x: 90, y: y0 },
              { x: 90, y: y1 },
            ],
            closed: false,
            role: 'internal',
          }),
        ),
      );
      ck(
        odd.d.output.grainProposals?.[0]?.evidence.join() === 'geometry',
        'dashes of unlike lengths are not a dashed grainline (nor collinear strokes size copies)',
        JSON.stringify(odd.d.output.grainProposals),
      );
    }
    // (c) ungraded: the same line in every size copy (3 copies on the line, ±0.4 mm) → proposed;
    // + a word → detected. Copies must prove they are sizes: on the line, or one per size layer.
    {
      const copies = [line(90), line(90.3, 120.4, 420.4), line(89.8, 119.8, 419.8)];
      const alone = run1(copies);
      ck(
        alone.d.output.grainProposals?.[0]?.why === 'line in every size',
        'the same line in every size copy (on the line) → proposed (line in every size)',
        JSON.stringify(alone.d.output.grainProposals),
      );
      const beside = [line(90), line(96, 120.4, 420.4), line(102, 119.8, 419.8)];
      ck(
        run1(beside).d.output.grainProposals?.[0]?.evidence.join() === 'geometry',
        'equal lines beside each other, one layer: not proven size copies',
        JSON.stringify(run1(beside).d.output.grainProposals),
      );
      const perLayer = run1(beside, [], ['size S', 'size M', 'size L']);
      ck(
        perLayer.d.output.grainProposals?.[0]?.why === 'line in every size',
        'equal lines beside each other, one per size layer (OCG) → size copies',
        JSON.stringify(perLayer.d.output.grainProposals),
      );
      const twoOnLine = run1([line(90), line(90.3, 120.4, 420.4)]);
      ck(
        twoOnLine.d.output.grainProposals?.[0]?.evidence.join() === 'geometry',
        'two coincident strokes (a duplicate) are not size copies',
        JSON.stringify(twoOnLine.d.output.grainProposals),
      );
      const graded = run1([line(90), line(96, 120, 440), line(102, 120, 460)]);
      ck(
        graded.d.output.grainProposals?.[0]?.evidence.join() === 'geometry',
        'lines of graded lengths are not ungraded',
        JSON.stringify(graded.d.output.grainProposals),
      );
      const both = run1(copies, word);
      ck(
        grainOf(both.d)?.origin === 'detected' &&
          (grainOf(both.d)?.evidence ?? []).join('+') === 'word+ungraded',
        'ungraded + word → detected',
        JSON.stringify(grainOf(both.d)?.evidence),
      );
    }
    // a three-size front: a long CF / placket line equal in every size near the true arrowed
    // grain + a «grain» label beside the arrow → the arrowed line wins, the CF line is internal
    {
      const cf = [line(40, 60, 480), line(40.2, 60, 480), line(39.8, 60, 480)];
      const arrowed = [line(150, 150, 400), ...barbs(150, 150, 400)];
      const { d } = run1([...cf, ...arrowed], [{ t: 'grain', at: { x: 120, y: 260 } }]);
      const g = grainOf(d);
      ck(
        g?.origin === 'detected' &&
          Math.abs(g.a.x - 150) < 1e-6 &&
          (g.evidence ?? []).join('+') === 'arrowheads+word' &&
          d.output.pieces[0].sizes[1].internal.some((f) => Math.abs(f.pts[0].x - 40) < 1),
        'CF line equal in every size vs arrowed grain + label → the arrowed line, CF stays internal',
        JSON.stringify(g && [g.a, g.evidence]),
      );
      // no label: the shorter arrowed line still beats the longer ungraded CF (never length first)
      const noWord = run1([...cf, ...arrowed]);
      const pr = noWord.d.output.grainProposals?.[0];
      ck(
        !!pr && Math.abs(pr.a.x - 150) < 1e-6 && pr.evidence.join() === 'arrowheads',
        'arrowheads outrank a longer ungraded line',
        JSON.stringify(pr),
      );
      // the word labels ONE line: the nearest (CF 40 mm, grain 20 mm away — only the grain)
      const between = run1([line(40, 60, 480), line(100)], [{ t: 'grain', at: { x: 75, y: 260 } }]);
      ck(
        between.d.output.grainProposals?.[0]?.why === 'line by a grain word' &&
          Math.abs(between.d.output.grainProposals[0].a.x - 100) < 1e-6,
        'a grain word between two lines labels only the nearest',
        JSON.stringify(between.d.output.grainProposals),
      );
    }
    // per-size grains that disagree (S, L vertical; M horizontal from a placement line): never
    // exported mixed — the majority is proposed; with no majority, nothing is
    {
      const mixed = (dirs: ('v' | 'h' | 'd')[]) => {
        const F = fx();
        const grainCls = F.cls('grain');
        const lines = {
          v: F.chain(grainLine(120, 100, 400), false, grainCls),
          h: F.chain(
            [
              { x: 60, y: 250 },
              { x: 120, y: 250 },
              { x: 180, y: 250 },
            ],
            false,
            grainCls,
          ),
          d: F.chain(
            [
              { x: 60, y: 150 },
              { x: 180, y: 300 },
            ],
            false,
            grainCls,
          ),
        };
        addFamily(F, 1, bodice, 0, [], ['FRONT']);
        F.families[0].candidates.forEach((c, i) => (c.inside = [lines[dirs[i]]]));
        const inp = input(F, CUT10, { pieceOverrides: { 1: { pairHand: null } } });
        return buildPieceSpecsDetailed(inp).output;
      };
      const vhv = mixed(['v', 'h', 'v']);
      const pr = vhv.grainProposals?.[0];
      ck(
        vhv.pieces.length === 0 &&
          vhv.blocked[0]?.reason === 'no-grain' &&
          !!pr &&
          Math.abs(pr.a.x - pr.b.x) < 1e-6 &&
          pr.why === 'most sizes agree',
        'sizes disagree (S, L vertical, M horizontal) → not exported, the vertical majority proposed',
        JSON.stringify({ b: vhv.blocked, pr }),
      );
      const vhd = mixed(['v', 'h', 'd']);
      ck(
        vhd.pieces.length === 0 && !vhd.grainProposals?.length,
        'three directions, no majority → no grain, no proposal',
        JSON.stringify(vhd.blocked),
      );
      const vvv = mixed(['v', 'v', 'v']);
      ck(vvv.pieces.length === 1, 'sizes that agree → exported', JSON.stringify(vvv.blocked));
    }
    // geometric proposals: a strip (aspect ≥ 3) along its length; a straight CF edge
    {
      const F = fx();
      const strip = (k: number) => [
        { x: 0, y: 0 },
        { x: 60 * k, y: 0 },
        { x: 60 * k, y: 400 * k },
        { x: 0, y: 420 * k },
      ];
      addFamily(F, 1, strip, 0, [], ['WAISTBAND']);
      addFamily(F, 2, bodice, 600, [], ['FRONT']);
      // a back with a shaped CB and a straight hem (redcafe спинка): the hem is the longest
      // straight edge, the grain still runs along the length
      const back = (k: number) =>
        [
          { x: 0, y: 0 },
          { x: 250, y: 0 },
          { x: 238, y: 120 },
          { x: 230, y: 250 },
          { x: 240, y: 340 },
          { x: 205, y: 400 },
          { x: 190, y: 470 },
          { x: 60, y: 500 },
          { x: 14, y: 480 },
          { x: 9, y: 360 },
          { x: 12, y: 240 },
          { x: 8, y: 120 },
        ].map((p) => ({ x: p.x * k, y: p.y * k }));
      addFamily(F, 3, back, 1200, [], ['BACK']);
      const d = buildPieceSpecsDetailed(input(F, CUT10));
      const p1 = d.output.grainProposals?.find((g) => g.seed === 1);
      const p2 = d.output.grainProposals?.find((g) => g.seed === 2);
      const vertical = (g?: { a: PtMm; b: PtMm }) =>
        !!g && Math.abs(g.a.x - g.b.x) < 0.02 * Math.abs(g.a.y - g.b.y);
      ck(
        !!p1 && vertical(p1) && p1.evidence.join() === 'geometry',
        `strip → proposed along its length (${p1?.why})`,
        JSON.stringify(p1),
      );
      ck(
        !!p2 && vertical(p2),
        `bodice with a straight CF edge → proposed parallel to it (${p2?.why})`,
        JSON.stringify(p2),
      );
      const p3 = d.output.grainProposals?.find((g) => g.seed === 3);
      ck(
        !!p3 && vertical(p3),
        `a back with a shaped CB and a straight hem → along its length (${p3?.why})`,
        JSON.stringify(p3),
      );
      ck(
        d.output.pieces.length === 0,
        'geometric proposals are never applied without a click',
        `${d.output.pieces.length} pieces`,
      );
    }
  }

  head('D6 names: AI/operator overrides, size token, duplicates, UNI, lining');
  {
    const F = fx();
    addFamily(F, 1, bodice, 0, [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }]);
    addFamily(F, 2, bodice, 600, [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }]);
    const rect = (k: number) => [
      { x: 0, y: 0 },
      { x: 160 * k, y: 0 },
      { x: 160 * k, y: 180 * k },
      { x: 0, y: 180 * k },
    ];
    addFamily(
      F,
      3,
      () => rect(1),
      1200,
      [{ pts: grainLine(80, 30, 150), closed: false, role: 'grain' }],
      ['Tasche (Futter)'],
      [1],
    );
    const inp = input(F, CUT10, {
      pieceOverrides: {
        1: {
          code: 'SL',
          mods: ['M'],
          nameOrigin: 'ai-auto',
          aiConfidence: 0.91,
          displayName: 'sleeve M',
        },
        2: { code: 'SL', mods: [], nameOrigin: 'operator', pairHand: null },
      },
    });
    const d = buildPieceSpecsDetailed(inp);
    const b1 = d.output.blocked.find((b) => b.seed === 1);
    ck(b1?.reason === 'grammar', 'AI name ending in a size token (SL_M) → grammar', b1?.detail);
    const p3 = d.output.pieces.find((p) => p.seed === 3);
    ck(
      p3?.ungraded === true && p3.identity === 'LIN_PCK',
      'one contour in a 3-size run → ungraded; «Tasche (Futter)» → LIN_PCK',
      `${p3?.identity} ungraded=${p3?.ungraded}`,
    );
    const p2 = d.output.pieces.find((p) => p.seed === 2);
    ck(p2?.nameOrigin === 'operator' && p2.identity === 'SL', 'operator name taken as given');
    const g = await gate(d.output.pieces, inp.sizeMap, d.wallsOf);
    ck(
      g.report.passed && !!g.detail.plan.blocks.find((b) => b.name === 'LIN_PCK_UNI'),
      'gate passes, UNI written as LIN_PCK_UNI',
      `${gateLine(g.report)} · ${g.detail.plan.blocks.map((b) => b.name).join(',')}`,
    );
    const dd = buildPieceSpecsDetailed({
      ...inp,
      pieceOverrides: { 1: { code: 'SL' }, 2: { code: 'SL' } },
    });
    ck(
      dd.output.blocked.some((b) => b.reason === 'duplicate-identity'),
      'two pieces named SL → duplicate-identity',
    );
    // AI name with an unknown code → grammar (dictionary only for AI names)
    const da = buildPieceSpecsDetailed({
      ...inp,
      pieceOverrides: {
        1: { code: 'XYZ', nameOrigin: 'ai' },
        2: { code: 'XYZ2', nameOrigin: 'operator' },
      },
    });
    ck(
      da.output.blocked.some((b) => b.seed === 1 && b.reason === 'grammar') &&
        da.output.pieces.some((p) => p.seed === 2),
      'unknown code: AI blocked, operator allowed (D2: open list)',
    );
  }

  head('D6b drawn twins: one hand blocked → the other is not written alone');
  {
    const F = fx();
    addFamily(F, 1, bodice, 0, [{ pts: grainLine(120, 100, 450), closed: false, role: 'grain' }]);
    const mirrorBodice = (k: number) =>
      bodice(k)
        .map((q) => ({ x: -q.x, y: q.y }))
        .reverse();
    addFamily(F, 2, mirrorBodice, 900, []); // no grain on the right hand
    const inp = input(F, CUT10, {
      pieceOverrides: { 1: { code: 'FP', mods: ['L'] }, 2: { code: 'FP', mods: ['R'] } },
    });
    const d = buildPieceSpecsDetailed(inp);
    ck(
      d.output.pieces.length === 0 && d.output.blocked.length === 2,
      'FP_R has no grain → FP_L blocked too',
      d.output.blocked.map((b) => `${b.seed}:${b.reason}`).join(' '),
    );
    const d2 = buildPieceSpecsDetailed({
      ...inp,
      operatorGrain: { 2: { a: { x: 780, y: 100 }, b: { x: 780, y: 450 } } },
    });
    const g = await gate(d2.output.pieces, inp.sizeMap, d2.wallsOf);
    ck(
      d2.output.pieces.map((p) => `${p.identity}~${p.pairOf}`).join(',') ===
        'FP_L~FP_R,FP_R~FP_L' && g.report.passed,
      'with a grain click both hands pass (G12)',
      gateLine(g.report),
    );
  }

  head('D6c Codex N3: the two sides of a drawn pair agree on the count, or both are asked');
  {
    const F = fx();
    const g = (dx: number) => [
      { pts: grainLine(120 + dx, 100, 450), closed: false, role: 'grain' as const },
    ];
    const mirrorBodice = (k: number) =>
      bodice(k)
        .map((q) => ({ x: -q.x, y: q.y }))
        .reverse();
    addFamily(F, 1, bodice, 0, g(0), ['Cut 4']);
    addFamily(
      F,
      2,
      mirrorBodice,
      900,
      [{ pts: grainLine(-120, 100, 450), closed: false, role: 'grain' }],
      ['Cut 2'],
    );
    const d = buildPieceSpecsDetailed(
      input(F, CUT10, {
        pieceOverrides: { 1: { code: 'FP', mods: ['L'] }, 2: { code: 'FP', mods: ['R'] } },
      }),
    );
    const qs = d.output.unproven.filter((u) => u.kind === 'quantity');
    ck(
      qs.length === 2 && qs.every((u) => /drawn pair disagrees/.test(u.detail)),
      'FP_L ×2 / FP_R ×1 (cut 4 vs cut 2) → both sides asked, not exported silently',
      JSON.stringify({
        pieces: d.output.pieces.map((p) => `${p.identity}×${p.piecesPerGarment}`),
        qs,
      }),
    );
  }

  head('D7 offset failure blocks the piece (topology)');
  {
    const F = fx();
    const waist = (k: number) =>
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 100 },
        { x: 110, y: 100 },
        { x: 110, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 250 },
        { x: 0, y: 250 },
        { x: 0, y: 150 },
        { x: 90, y: 150 },
        { x: 90, y: 100 },
        { x: 0, y: 100 },
      ].map((p) => ({ x: p.x * k, y: p.y * k }));
    addFamily(
      F,
      1,
      waist,
      0,
      [{ pts: grainLine(50, 20, 230), closed: false, role: 'grain' }],
      ['FRONT'],
    );
    const d = buildPieceSpecsDetailed(input(F, { ...CUT10, allowanceMm: 15 }));
    ck(
      d.output.blocked[0]?.reason === 'offset-topology',
      'seam = cut − 15 through a 20 mm neck → offset-topology',
      d.output.blocked[0]?.detail,
    );
  }

  // ── D8 ─────────────────────────────────────────────────────────────────────────────────
  head('D8 area reversals: tolerance, broken grade, exact fusing geometry');
  {
    const buildBand = (
      widths: readonly [number, number, number],
      source?: { name: string; generatedFusing?: boolean },
    ) => {
      const F = fx();
      addFamily(
        F,
        1,
        (k) => {
          const width = widths[SCALE3.indexOf(k)];
          return [
            { x: 0, y: 0 },
            { x: width, y: 0 },
            { x: width, y: 40 },
            { x: 0, y: 40 },
          ];
        },
        0,
      );
      if (source) {
        for (const candidate of F.families[0].candidates) {
          (
            candidate as PieceCandidate & {
              dxf: { identity: string; sizeSource: 'label'; generatedFusing?: boolean };
            }
          ).dxf = {
            identity: 'SLV',
            sizeSource: 'label',
            ...(source.generatedFusing ? { generatedFusing: true } : {}),
          };
        }
      }
      const inp = input(F, source ? { ...CUT10, allowanceMm: 0 } : CUT10, {
        pieceOverrides: { 1: { code: 'SLV' } },
        operatorGrain: { 1: { a: { x: 20, y: 5 }, b: { x: 20, y: 35 } } },
      });
      return { inp, built: buildPieceSpecsDetailed(inp) };
    };

    // #470's rule (owner 24 Nov): within 0.5 % of the largest smaller size is a plateau; past it
    // blocks, a slow slide included — beta's 1 % per step no longer lets it through.
    const plateau = buildBand([100, 99.8, 99.6]);
    ck(
      plateau.built.output.pieces.length === 1 &&
        plateau.built.output.blocked.length === 0 &&
        !plateau.built.output.warnings.some((warning) => /grow/.test(warning)),
      'a plateau within 0.5 % of the peak passes without a warning',
      plateau.built.output.warnings.join('; '),
    );

    const slide = buildBand([100, 99.7, 99.4]);
    ck(
      slide.built.output.blocked.some((row) => row.reason === 'non-monotone'),
      'a slow slide past 0.5 % of the peak blocks (each step −0.3 %)',
      slide.built.output.blocked.map((row) => row.reason).join(', ') || 'not blocked',
    );

    const broken = buildBand([100, 70, 110]);
    ck(
      broken.built.output.blocked.some((row) => row.reason === 'non-monotone'),
      'a materially broken three-size grade still blocks',
      broken.built.output.blocked.map((row) => row.reason).join(', '),
    );

    const builtDraft = buildPieceSpecsDetailed({ ...broken.inp, automaticDraft: true });
    const draft = builtDraft.output;
    const draftGate = await gate(
      draft.pieces,
      broken.inp.sizeMap,
      builtDraft.wallsOf,
      SOURCE,
      'r2000',
      undefined,
      true,
    );
    ck(
      !draft.blocked.length &&
        draft.pieces[0]?.sizes.map((s) => s.areaMm2).join(',') === '4000,2800,4400' &&
        draft.warnings.some((w) => w.includes('Both outlines kept')) &&
        draftGate.report.passed &&
        checkOf(draftGate.report, 'G8-monotone')?.severity === 'warn',
      'automatic draft retains the original sizes and reports a decrease without a Pieces detour',
      draft.warnings.join('; ') + ' ' + gateLine(draftGate.report),
    );
    const sourceName = 'probe-fusing-interlining.dxf';
    const owner = buildBand([100, 70, 110], { name: sourceName });
    ck(
      owner.built.output.blocked.some((row) => row.reason === 'non-monotone'),
      'an owner DXF named fusing still blocks a materially broken grade',
      owner.built.output.blocked.map((row) => row.reason).join(', '),
    );

    const fusing = buildBand([100, 70, 110], { name: sourceName, generatedFusing: true });
    const fusingSource: ManifestSource = {
      ...SOURCE,
      files: [{ ...SOURCE.files[0], name: sourceName, kind: 'dxf' }],
      sizeEncoding: 'dxf-block',
      generatedFusing: true,
      presegmentedIdentities: ['SLV'],
    };
    const fusingGate = await gate(
      fusing.built.output.pieces,
      fusing.inp.sizeMap,
      fusing.built.wallsOf,
      fusingSource,
    );
    ck(
      fusing.built.output.blocked.length === 0 &&
        fusing.built.output.pieces[0]?.sizes.every(
          (size) => size.seam != null && Math.abs(areaOf(size.cut) - areaOf(size.seam)) < 0.01,
        ) &&
        fusingGate.report.passed &&
        checkOf(fusingGate.report, 'G8-monotone')?.severity === 'warn',
      'generated fusing zones preserve zero allowance and warn on source area order',
      gateLine(fusingGate.report),
    );
  }

  // ── E ─────────────────────────────────────────────────────────────────────────────────
  if (synthetic) {
    const failures = rows.filter((row) => !row.ok);
    console.log(`Synthetic checks: ${rows.length}, failed: ${failures.length}`);
    return failures.length ? 1 : 0;
  }
  head('E  CLO DXF corpus: fast path → semantics → writeAndGate G1–G13');
  const eRows: unknown[] = [];
  {
    const dir = path.join(CORPUS, 'dxf-clo');
    const CARD5: CardSize[] = ['xs', 's', 'm', 'l', 'xl'].map((n, rank) => ({
      sizeId: 500 + rank,
      name: `${n}_${44 + rank * 2}ta_m`,
      token: n.toUpperCase(),
      rank,
    }));
    for (const f of fs
      .readdirSync(dir)
      .filter((x) => x.toLowerCase().endsWith('.dxf'))
      .sort()) {
      const read = await readDxf(
        { id: '0', name: f, bytes: ab(path.join(dir, f)) },
        { sagittaMm: 0.05, keepFills: true },
      );
      const seg = segmentDxf(read);
      if (!seg.presegmented) {
        ck(true, `${f}: not a garment DXF (no piece blocks) — the fast path is not used`);
        eRows.push({ file: f, presegmented: false });
        continue;
      }
      const fp = dxfFastPath(read, seg);
      // The corpus exercise is a re-import: these are the exact identities the card already holds.
      // A fresh block-name-only identity is covered by the G11 negative probe in f6-entry.
      const cardIdentities = [
        ...new Set([
          ...fp.families.flatMap((family) =>
            family.candidates.map((candidate) => (candidate as DxfPieceCandidate).dxf.identity),
          ),
          // This legacy card already stores PCK_L. Its source blocks are numbered, so the card
          // identity (not the fresh DXF block name) is the evidence under test.
          ...(f === 'blazer.dxf' ? ['PCK_L'] : []),
        ]),
      ];
      const sizeMap = proposeSizeMap(fp.run, CARD5);
      const fileAllowance = fp.allowance ?? detectAllowance(fp.sheet, fp.families, fp.chains);
      const inp: SemanticsInput = {
        sheet: fp.sheet,
        set: fp.chains,
        run: fp.run,
        sizeMap,
        families: fp.families,
        presegmentedIdentities: cardIdentities,
        fileAllowance,
        pieceOverrides: {},
        operatorGrain: {},
      };
      const t0 = Date.now();
      const d = buildPieceSpecsDetailed(inp);
      const ms = Date.now() - t0;
      const src: ManifestSource = {
        ...SOURCE,
        files: [{ name: f, sha256: '0'.repeat(64), bytes: 0, kind: 'dxf', pages: 1 }],
        sizeEncoding: fp.run.encoding,
        presegmentedIdentities: [
          ...new Set([...dxfPresegmentedIdentities(fp.families), ...cardIdentities]),
        ],
      };
      let report: GateReport | null = null;
      let blocks: string[] = [];
      let err = '';
      if (d.output.pieces.length) {
        try {
          const g = await gate(d.output.pieces, sizeMap, d.wallsOf, src);
          report = g.report;
          blocks = g.detail.plan.blocks.map((b) => b.name);
        } catch (e) {
          err = e instanceof Error ? e.message : String(e);
        }
      }
      const reasons = d.output.blocked.map(
        (b) =>
          `${fp.families.find((x) => x.seed === b.seed)?.candidates[0] ? (fp.families.find((x) => x.seed === b.seed)!.candidates[0] as DxfPieceCandidate).dxf.identity : b.seed}:${b.reason}`,
      );
      // derived cut vs CLO's own cut line at the sample size (mode A: layer 1 is the sample's cut)
      let cloCut: { p95: number; max: number; n: number } | null = null;
      if (seg.mode === 'A' && seg.sampleSize) {
        const dev: number[] = [];
        let n = 0;
        for (const p of d.output.pieces) {
          const fam = fp.families.find((x) => x.seed === p.seed)!;
          const c = fam.candidates.find(
            (x) => (x as DxfPieceCandidate).dxf.size === seg.sampleSize!.token,
          ) as DxfPieceCandidate | undefined;
          const s = p.sizes.find((z) => z.rank === c?.rank);
          const clo = c?.dxf.features.find((x) => x.kind === 'cut');
          if (!c || !s || !clo || clo.kind !== 'cut' || (p.pairHand === 'R' && p.pairOf && false))
            continue;
          if (p.allowance.meaning !== 'seam') continue;
          n++;
          const idx = new SegIndex([{ pts: clo.pts, closed: true }], 5);
          for (const q of sampleAlong(s.cut, true, 2)) dev.push(idx.nearest(q, 30));
        }
        dev.sort((a, b) => a - b);
        if (dev.length)
          cloCut = { p95: dev[Math.floor(dev.length * 0.95)], max: dev[dev.length - 1], n };
      }
      const passed = !!report?.passed;
      const failed = report ? failing(report) : [];
      // acceptance: the written scope passes the gate; whatever semantics blocked has a reason
      const ok =
        (report ? passed : d.output.pieces.length === 0) &&
        !err &&
        d.output.blocked.every((b) => !!b.detail);
      ck(
        ok,
        `${f}: ${d.output.pieces.length} specs → ${blocks.length} blocks, ${d.output.blocked.length} blocked`,
        `${report ? gateLine(report) : err || 'nothing to write'} · ${ms} ms${reasons.length ? ` · blocked ${reasons.join(', ')}` : ''}${cloCut ? ` · derived cut vs CLO L1 at ${seg.sampleSize?.token}: p95 ${cloCut.p95.toFixed(3)} max ${cloCut.max.toFixed(3)} mm (${cloCut.n} pieces)` : ''}`,
      );
      if (report && !passed)
        for (const c of report.checks.filter((x) => !x.ok && x.severity === 'block'))
          console.log(`        ${c.id}: ${c.note.slice(0, 300)}`);
      eRows.push({
        file: f,
        mode: seg.mode,
        sizes: fp.run.sizes.map((s) => s.label),
        allowance: fileAllowance,
        specs: d.output.pieces.map((p) => ({
          identity: p.identity,
          pairOf: p.pairOf,
          ungraded: p.ungraded,
          ppg: p.piecesPerGarment,
          meaning: p.allowance.meaning,
          sizes: p.sizes.length,
          offsetMaxDev: Math.max(0, ...p.sizes.map((s) => s.offset?.maxDeviationMm ?? 0)),
        })),
        blocked: d.output.blocked,
        blocks,
        gate: report?.checks.map((c) => ({
          id: c.id,
          ok: c.ok,
          severity: c.severity,
          value: c.value,
          note: c.ok ? '' : c.note.slice(0, 400),
        })),
        passed,
        failed,
        cloCut,
        ms,
      });
    }
  }
  json.corpus = eRows;

  head('E2 blazer named by the operator (all 46 pieces) · summer men in the R12 dialect');
  {
    const CARD5: CardSize[] = ['xs', 's', 'm', 'l', 'xl'].map((n, rank) => ({
      sizeId: 500 + rank,
      name: `${n}_${44 + rank * 2}ta_m`,
      token: n.toUpperCase(),
      rank,
    }));
    const load = async (f: string) => {
      const read = await readDxf(
        { id: '0', name: f, bytes: ab(path.join(CORPUS, 'dxf-clo', f)) },
        { sagittaMm: 0.05, keepFills: true },
      );
      return dxfFastPath(read, segmentDxf(read));
    };
    const fp = await load('blazer.dxf');
    const sizeMap = proposeSizeMap(fp.run, CARD5);
    const overrides: SemanticsInput['pieceOverrides'] = {};
    fp.families.forEach((f, i) => {
      overrides[f.seed] = {
        code: 'TAB',
        mods: [String(i + 1)],
        nameOrigin: 'operator',
        pairHand: null,
      };
    });
    const d = buildPieceSpecsDetailed({
      sheet: fp.sheet,
      set: fp.chains,
      run: fp.run,
      sizeMap,
      families: fp.families,
      fileAllowance: fp.allowance!,
      pieceOverrides: overrides,
      operatorGrain: {},
    });
    const g = await gate(d.output.pieces, sizeMap, d.wallsOf);
    ck(
      d.output.blocked.length === 0 && g.detail.plan.blocks.length === 46 && g.report.passed,
      'blazer: 46 operator-named pieces → 46 blocks, gate passes',
      `${gateLine(g.report)} · blocked ${d.output.blocked.length}`,
    );
    const fs2 = await load('summer men.dxf');
    const sm = proposeSizeMap(fs2.run, CARD5);
    const d2 = buildPieceSpecsDetailed({
      sheet: fs2.sheet,
      set: fs2.chains,
      run: fs2.run,
      sizeMap: sm,
      families: fs2.families,
      fileAllowance: fs2.allowance!,
      pieceOverrides: {},
      operatorGrain: {},
    });
    const g2 = await gate(d2.output.pieces, sm, d2.wallsOf, SOURCE, 'r12');
    ck(g2.report.passed, 'summer men → R12 (AAMA) dialect, gate passes', gateLine(g2.report));
    json.e2 = {
      blazer: g.report.checks.map((c) => [c.id, c.ok, c.value]),
      summerR12: g2.report.checks.map((c) => [c.id, c.ok, c.value]),
    };
  }

  // ── report ────────────────────────────────────────────────────────────────────────────
  const bad = rows.filter((r) => !r.ok);
  console.log(`\n${rows.length - bad.length}/${rows.length} ok`);
  const stamp = '20261009';
  fs.mkdirSync(REPORTS, { recursive: true });
  fs.writeFileSync(
    path.join(REPORTS, `F5-${stamp}.json`),
    JSON.stringify({ rows, ...json }, null, 2),
  );
  return bad.length ? 1 : 0;
}
