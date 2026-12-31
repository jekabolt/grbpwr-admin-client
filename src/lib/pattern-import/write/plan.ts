import { num } from './format';
import {
  authoredAllowanceCornerMarker,
  decodeAuthoredAllowanceCorner,
  mapAuthoredAllowanceCorner,
  matchesAuthoredAllowanceCorner,
} from '../manifest/authored-allowance-corner';
import {
  mapAuthoredTurnAllowance,
  turnAllowanceMarker,
  verifyTurnAllowanceGeometry,
} from '../manifest/authored-turn-allowance';
import { readPairedAuthoredOutlineCorner } from '../manifest/authored-outline-corner';
// PieceSpec[] (source frame) → PlannedBlock[] (written frame): everything the emitters need,
// with every garment decision already taken. The emitters only serialise.
//
// Decisions taken here (10-CLO-DXF-FORMAT §1.5–1.8, 09-CARD-CONTRACT obligations 12–14, 07-TASKS D1'):
//   • block name = `<IDENTITY>_<SIZE>`; an ungraded piece is ONE block `<IDENTITY>_UNI` (K1 case g:
//     the card reads `PCK_UNI` as one ungraded piece; `PCK_UNI_M` would leak the base size into the
//     card's identity, see block-code.ts splitBlockSize);
//   • pairs are two blocks (owner decision 9) of ONE card piece cut IDENTICAL — both hands drawn
//     (D1', F6b: card markers never lay a mirrored copy); a hand whose sibling spec is missing is
//     DERIVED as the explicit mirror across that size's grain line (never an INSERT with negative
//     scale) — a geometric mirror, not MIRRORED cut symmetry;
//   • every identity (all its sizes together, keeping their shared grade nest) is translated onto a
//     shelf so different pieces never overlap in world space — the source sheet placement is not
//     kept: a derived mirror lands on top of its sibling, and an unfolded piece on its neighbour;
//   • grain = CLO 3-vertex arrow, 180 mm shaft centred on the source grain's midpoint when that
//     midpoint is on the cut, otherwise on the same axis fitted through the cut;
//   • notch = one LINE per logical notch, start projected ONTO the written cut line, inward, depth
//     clamped to [1, 8] mm (< 1 cm, so the card never takes it for a grain candidate);
//   • every open 2-point L8 line (internal or fold) gets a midpoint: the card's parser takes any
//     2-point open chain ≥ 1 cm as a grain candidate (pieces.ts), and a fold line won that way (K1 d).

import {
  authoredQuadraticGrid,
  decodeAuthoredQuadratic,
  isAuthoredInternalLabel,
  mapAuthoredQuadratic,
  sampleAuthoredQuadratic,
} from '../manifest/authored-internal';
import type {
  AuthoredInternalLabel,
  AuthoredQuadraticGrid,
  Affine,
  DraftScopeTarget,
  DrillFeature,
  FoldFeature,
  GrainFeature,
  InternalFeature,
  ManifestAuthoredInsetOutlineCorner,
  ManifestAuthoredTurnAllowance,
  ManifestProtectedLineSplit,
  NotchFeature,
  PieceSizeSpec,
  PieceSpec,
  PtMm,
} from '../types';
import { drillMarkOf } from '../gate/drill-mark';
import { PATIMPORT } from '../types';
import { stripSpikes } from '../spikes';
import { transformCutLoops } from '../semantics/geom';
import { fitGrainInside, grainOutsideMm, pointOnRings } from '../semantics/grain-inside';
import {
  IDENTITY,
  DRILL_SQUARE_MM,
  DRILL_CIRCLE_SEGMENTS,
  WRITE_SIMPLIFY_MM,
  applyAffine,
  areaOf,
  bboxOf,
  closestOnPolyline,
  compose,
  dist,
  reflection,
  signedArea,
  simplify,
  translation,
  unionBox,
} from './geom';
import { drawnText, SEAM_UNVERIFIED_WORD, unconfirmedText } from './drawn';

/** L14: the annotation of a half on fold — what the drawing is, and how many units it cuts. */
export function halfOnFoldText(piecesPerGarment: number): string {
  return `HALF - CUT ${Math.max(1, Math.round(piecesPerGarment || 1))} ON FOLD`;
}

export { WRITE_SIMPLIFY_MM } from './geom';
export const DEFAULT_NOTCH_DEPTH_MM = 5;
/** A notch start this close to a cut vertex is on it (covers the written 6-decimal rounding). */
const NOTCH_VERTEX_MM = 1e-4;
/** A notch farther than this from the cut line was not drawn on it (semantics keeps ≤ 1.5 mm). */
const NOTCH_SNAP_WARN_MM = 1.5;
export const GRAIN_SHAFT_MM = 180;
export const GRAIN_BARB_BACK_MM = 27;
export const GRAIN_BARB_SIDE_MM = 13.5;
export { DRILL_SQUARE_MM, DRILL_CIRCLE_SEGMENTS } from './geom';
export const LAYOUT_GAP_MM = 50;
export const LAYOUT_ROW_MAX_MM = 4000;

/** A coordinate as the writer prints it (6 decimals), read back. */
const onGrid = (v: number) => Number(num(v));
// On layer 8 the vertex count is part of the drill symbol. Split one
// straight segment without changing the locus, winding or first point of
// an internal line that would otherwise be an exact drill after rounding.
// Never do this to a drill, to a mirror axis or to an open construction line.
function closedInternal(pts: PtMm[]) {
  if (pts.length !== 4 && pts.length !== DRILL_CIRCLE_SEGMENTS) return pts;
  const written = pts.map(({ x, y }) => ({ x: onGrid(x), y: onGrid(y) }));
  if (!drillMarkOf({ closed: true, pts: written })) return pts;
  let index = 0,
    longest = 0;
  for (const [i, a] of written.entries()) {
    const b = written[(i + 1) % written.length]!;
    const size = Math.hypot(b.x - a.x, b.y - a.y);
    if (size > longest) {
      longest = size;
      index = i;
    }
  }
  const a = pts[index]!,
    b = pts[(index + 1) % pts.length]!;
  return [
    ...pts.slice(0, index + 1),
    { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    ...pts.slice(index + 1),
  ];
}

export const UNI_TOKEN = 'UNI';

export type PlannedNotch = {
  a: PtMm;
  b: PtMm;
  depthMm: number;
  angleDeg: number;
  authoredGroup?: NotchFeature['authoredGroup'];
};
/** A drill / button mark: a circle keeps the diameter it was drawn with; anything else is the square. */
export type PlannedDrill = { at: PtMm; form: 'square' | 'circle' | 'point'; sizeMm: number };
export type PlannedGrain = { tail: PtMm; tip: PtMm; barb: PtMm; u: PtMm };

export type PlannedBlock = {
  protectedLineSplit?: ManifestProtectedLineSplit;
  authoredInsetOutlineCorner?: ManifestAuthoredInsetOutlineCorner;
  name: string;
  identity: string;
  /** Card token, or 'UNI' for an ungraded piece. */
  sizeToken: string;
  /** What the `SIZE:` label says: the card token (the base token for UNI). */
  labelSize: string;
  sizeId: number;
  rank: number;
  quantity: number;
  /** W3: the fabric as people read it (scope label, e.g. "Loden 450"), never a BOM line ULID. */
  material: string;
  /** W3: the fabric's role ("main fabric", "lining") — AAMA `Category:`; '' when unknown. */
  category: string;
  /** The piece's human name ("front neckline facing") — AAMA annotation text (layer 15). */
  displayName: string;
  annotation: string[];
  cut: PtMm[];
  /** Additional layer-1 islands/holes; winding is preserved. */
  cutLoops: PtMm[][];
  seam: PtMm[] | null;
  /** L8 lines: internal features, then the fold line. Open 2-pt lines already densified. */
  internal: {
    pts: PtMm[];
    closed: boolean;
    authoredLabel?: AuthoredInternalLabel;
    quadratic?: AuthoredQuadraticGrid;
    turnAllowance?: ManifestAuthoredTurnAllowance;
  }[];
  /** How many of `internal` are the fold line (0/1) — the manifest counts both as internal. */
  foldLines: number;
  /**
   * W3: the fold line is a MIRROR line — the piece is written as the half (not unfolded): AAMA
   * layer 6, the importer mirrors the half across it. False for an unfolded piece, whose fold line
   * is only a reference (layer 8): a mirror line there would double the piece.
   */
  foldIsMirror: boolean;
  /** A written mirror axis on a confirmed half. Older unresolved folds also set foldIsMirror. */
  confirmedHalfFold?: true;
  drills: PlannedDrill[];
  grain: PlannedGrain | null;
  notches: PlannedNotch[];
  /** Source frame → written frame (translation, possibly after a derived mirror). */
  transform: Affine;
  /** Identity this block was mirrored from when the writer derived the pair hand; else null. */
  derivedFrom: string | null;
  /**
   * Stretches of `cut` drawn from the grade, not read (write/drawn.ts) — open polylines ON the cut
   * line, copied to layer GRADE_DRAWN. Filled by `writeDxfDetailed` when it is given `derivedOf`.
   */
  drawn: PtMm[][];
  /** The written-frame size spec (what the gate compares the file with). */
  size: PieceSizeSpec;
};

export type Plan = {
  blocks: PlannedBlock[];
  /** Written-frame specs, derived mirrors included — `GateExpectation.pieces` must be these. */
  specs: PieceSpec[];
  /** identity → translation applied to that identity (written = T · sourceFrame[·mirror]). */
  offsets: Record<string, { dx: number; dy: number }>;
  warnings: string[];
};

// ── names ──────────────────────────────────────────────────────────────────────────────────

export function blockNameOf(spec: PieceSpec, size: PieceSizeSpec): string {
  return spec.ungraded ? `${spec.identity}_${UNI_TOKEN}` : `${spec.identity}_${size.sizeToken}`;
}

/** Does this piece belong to the scope? Matches purpose, BOM line or scope key. */
export function pieceInScope(spec: PieceSpec, scope: DraftScopeTarget): boolean {
  const keys = new Set([scope.scopeKey, scope.fabricPurpose, scope.bomLineKey].filter(Boolean));
  return spec.fabrics.some((f) => keys.has(f));
}

// ── transforms of typed features ───────────────────────────────────────────────────────────

const mapPts = (t: Affine, pts: readonly PtMm[]) => pts.map((p) => applyAffine(t, p));

function transformSize(s: PieceSizeSpec, t: Affine): PieceSizeSpec {
  const P = (p: PtMm) => applyAffine(t, p);
  const grain: GrainFeature | null = s.grain
    ? (() => {
        const a = P(s.grain.a);
        const b = P(s.grain.b);
        return { ...s.grain, a, b, angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
      })()
    : null;
  const notches: NotchFeature[] = s.notches.map((n) => ({
    ...n,
    at: P(n.at),
    seg: [P(n.seg[0]), P(n.seg[1])],
  }));
  const drills: DrillFeature[] = s.drills.map((d) => ({ ...d, at: P(d.at) }));
  const internal: InternalFeature[] = s.internal.map((f) => ({
    ...f,
    pts: mapPts(t, f.pts),
    ...(f.authoredQuadratic
      ? { authoredQuadratic: mapAuthoredQuadratic(f.authoredQuadratic, P) }
      : {}),
    ...(f.authoredTurnAllowance
      ? { authoredTurnAllowance: mapAuthoredTurnAllowance(f.authoredTurnAllowance, P) }
      : {}),
  }));
  const fold: FoldFeature | null = s.fold ? { ...s.fold, a: P(s.fold.a), b: P(s.fold.b) } : null;
  const cut = mapPts(t, s.cut);
  return {
    ...s,
    ...(s.authoredAllowanceCorner
      ? { authoredAllowanceCorner: mapAuthoredAllowanceCorner(s.authoredAllowanceCorner, P) }
      : {}),
    ...(s.authoredOutlineCorner
      ? { authoredOutlineCorner: mapAuthoredQuadratic(s.authoredOutlineCorner, P) }
      : {}),
    cut,
    cutLoops: transformCutLoops(t, s.cutLoops),
    seam: s.seam ? mapPts(t, s.seam) : null,
    grain,
    notches,
    drills,
    internal,
    ...(s.textMarks?.length
      ? {
          textMarks: s.textMarks.map((mark) => ({ ...mark, at: P(mark.at) })),
        }
      : {}),
    ...(s.pointMarks?.length
      ? { pointMarks: s.pointMarks.map((mark) => ({ ...mark, at: P(mark.at) })) }
      : {}),
    fold,
    bbox: bboxOf(cut),
    areaMm2: areaOf(cut),
  };
}

const ccw = (pts: PtMm[]) => (signedArea(pts) < 0 ? [...pts].reverse() : pts);
const preserveWinding = (before: readonly PtMm[], after: PtMm[]) =>
  signedArea(before) < 0 === signedArea(after) < 0 ? after : [...after].reverse();

export const pieceSizeCutBounds = (s: PieceSizeSpec) => {
  let box = bboxOf(s.cut);
  for (const loop of s.cutLoops ?? []) box = unionBox(box, bboxOf(loop));
  return box;
};

const cutArea = (cut: readonly PtMm[], loops: readonly PtMm[][]) =>
  areaOf(cut) +
  loops.reduce((sum, loop) => sum + (signedArea(loop) < 0 ? -areaOf(loop) : areaOf(loop)), 0);

// ── pairs ──────────────────────────────────────────────────────────────────────────────────

const otherHand = (h: 'L' | 'R') => (h === 'L' ? 'R' : 'L');

/**
 * The sibling of a pair hand, as the explicit mirror across each size's grain line.
 * Returns null (with a warning) when a size has no grain: there is no axis to mirror across.
 */
function deriveSibling(
  spec: PieceSpec,
  warnings: string[],
): { spec: PieceSpec; axisBySize: Map<number, Affine> } | null {
  const hand = spec.pairHand;
  if (!hand || !spec.pairOf) return null;
  const axisBySize = new Map<number, Affine>();
  for (const s of spec.sizes) {
    if (!s.grain || dist(s.grain.a, s.grain.b) <= 0) {
      warnings.push(
        `${spec.identity}: cannot derive the ${otherHand(hand)} hand ${spec.pairOf} — size ${s.sizeToken} has no grain line to mirror across`,
      );
      return null;
    }
    axisBySize.set(s.rank, reflection(s.grain.a, s.grain.b));
  }
  const mods = spec.mods.map((m) => (m === hand ? otherHand(hand) : m));
  const sib: PieceSpec = {
    ...spec,
    identity: spec.pairOf,
    mods,
    pairHand: otherHand(hand),
    pairOf: spec.identity,
    sizes: spec.sizes.map((s) => transformSize(s, axisBySize.get(s.rank)!)),
  };
  return { spec: sib, axisBySize };
}

// ── written primitives ─────────────────────────────────────────────────────────────────────

function grainArrow(
  g: GrainFeature,
  cut: readonly PtMm[],
  keepOriginalAnchor: boolean,
): PlannedGrain | null {
  const L = dist(g.a, g.b);
  if (!(L > 0)) return null;
  const u = { x: (g.b.x - g.a.x) / L, y: (g.b.y - g.a.y) / L };
  const n = { x: -u.y, y: u.x };
  const originalMid = { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 };
  const fitted =
    keepOriginalAnchor || pointOnRings(originalMid, [cut])
      ? ([g.a, g.b] as const)
      : fitGrainInside(g.a, g.b, [cut], { minMm: 1 });
  if (!fitted) return null;
  const mid = { x: (fitted[0].x + fitted[1].x) / 2, y: (fitted[0].y + fitted[1].y) / 2 };
  const tail = { x: mid.x - (GRAIN_SHAFT_MM / 2) * u.x, y: mid.y - (GRAIN_SHAFT_MM / 2) * u.y };
  const tip = { x: tail.x + GRAIN_SHAFT_MM * u.x, y: tail.y + GRAIN_SHAFT_MM * u.y };
  const barb = {
    x: tip.x - GRAIN_BARB_BACK_MM * u.x + GRAIN_BARB_SIDE_MM * n.x,
    y: tip.y - GRAIN_BARB_BACK_MM * u.y + GRAIN_BARB_SIDE_MM * n.y,
  };
  return { tail, tip, barb, u };
}

export function plannedNotch(
  cut: PtMm[],
  n: NotchFeature,
  warnings: string[],
  who: string,
  retainDirection = false,
): PlannedNotch {
  const nearest = closestOnPolyline(n.at, cut, true);
  const { seg } = nearest;
  let { q } = nearest;
  // A notch is written on the cut line; semantics keeps one within 1.5 mm of the cut or seam ring
  // (build.ts). One farther off was drawn on another line (a seam-line copy the adapter did not
  // fold) and lands on top of its twin — the written count still matches, so say so here.
  const moved = dist(n.at, q);
  if (n.authoredGroup) {
    const {
      seg: [a, b],
      authoredGroup,
    } = n;
    const depthMm = dist(a, b);
    if (
      moved > 0.001 ||
      dist(n.at, a) > 0.001 ||
      !(depthMm >= 1 - 1e-5 && depthMm <= PATIMPORT.notchMaxMm + 1e-5)
    )
      throw new Error(`${who}: the authored notch stroke moved off its exact cut edge.`);
    return {
      a,
      b,
      depthMm,
      authoredGroup,
      angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  }
  if (moved > NOTCH_SNAP_WARN_MM)
    warnings.push(`${who}: notch snapped ${moved.toFixed(1)} mm onto the cut line`);
  // cut is CCW → the left normal points inside.
  const normalOf = (i: number) => {
    const a = cut[i];
    const b = cut[(i + 1) % cut.length];
    const L = dist(a, b) || 1;
    return { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
  };
  let { x: nx, y: ny } = normalOf(seg);
  // On a cut vertex both segments are equally close, and a read-back of this file lands exactly
  // there: take the vertex and the bisector of both normals, so every pass draws the same stroke.
  const vertex = [seg, (seg + 1) % cut.length].find((i) => dist(cut[i], q) <= NOTCH_VERTEX_MM);
  if (vertex !== undefined && cut.length > 2) {
    const before = normalOf((vertex + cut.length - 1) % cut.length);
    const after = normalOf(vertex);
    const L = Math.hypot(before.x + after.x, before.y + after.y);
    if (L > 1e-9) {
      q = cut[vertex];
      nx = (before.x + after.x) / L;
      ny = (before.y + after.y) / L;
    }
  }
  let depth = n.depthMm > 0 ? n.depthMm : DEFAULT_NOTCH_DEPTH_MM;
  const clamped = Math.min(PATIMPORT.notchMaxMm, Math.max(1, depth));
  if (clamped !== depth && (!retainDirection || Math.round(depth * 1e3) / 1e3 !== clamped)) {
    warnings.push(`${who}: notch depth ${depth.toFixed(2)} mm clamped to ${clamped} mm`);
    depth = clamped;
  }
  // Depth to 0.001 mm and the end from the printed start: read back, both come out the same.
  depth = Math.round(depth * 1e3) / 1e3;
  // The start as printed, chosen so that a read-back — which projects it onto the printed cut —
  // prints the same 6 decimals again.
  const gridCut = cut.map((p) => ({ x: onGrid(p.x), y: onGrid(p.y) }));
  let start = { x: onGrid(q.x), y: onGrid(q.y) };
  if (vertex === undefined)
    for (let i = 0; i < 4; i++) {
      const back = closestOnPolyline(start, gridCut, true).q;
      const next = { x: onGrid(back.x), y: onGrid(back.y) };
      if (next.x === start.x && next.y === start.y) break;
      start = next;
    }
  // A graded notch may be oblique to its new cut. Preserve that direction
  // only for an on-edge stroke, using the same projected start and legal depth.
  // Leave unsupported strokes to the normal planner and the read-back guard.
  if (retainDirection && moved <= 0.001 && dist(n.at, n.seg[0]) <= 0.001) {
    const [a, b] = n.seg;
    const length = dist(a, b);
    if (length > 0 && Math.abs(length - n.depthMm) <= 0.001) {
      const x = (b.x - a.x) / length,
        y = (b.y - a.y) / length;
      const tip = { x: start.x + x * depth, y: start.y + y * depth };
      if (grainOutsideMm(start, tip, [cut], 0.001) === 0) {
        nx = x;
        ny = y;
      }
    }
  }
  return {
    a: start,
    b: { x: start.x + nx * depth, y: start.y + ny * depth },
    depthMm: depth,
    angleDeg: (Math.atan2(ny, nx) * 180) / Math.PI,
  };
}

function densifyOpen2(pts: PtMm[]): PtMm[] {
  if (pts.length !== 2) return pts;
  const [a, b] = pts;
  // From the printed ends: a read-back of this file (simplified to 2 points again) gets the
  // same midpoint, also when the exact one falls on a 7th-decimal tie.
  return [a, { x: (onGrid(a.x) + onGrid(b.x)) / 2, y: (onGrid(a.y) + onGrid(b.y)) / 2 }, b];
}

/**
 * W3 (ULMUS-DIAG §5.7, A9): what the cutter reads as `Material:` and `Category:`. The scope label is
 * "<role> · <fabric names>" (nesting/scope-label.ts: "main fabric · Loden 450", "lining · Cupro"):
 * the names are the material, the role the category. A label without names is both. The BOM
 * line key / purpose enum is the last resort, never the first (a ULID means nothing on the floor).
 */
export function fabricWords(scope: DraftScopeTarget): { material: string; category: string } {
  const label = (scope.label ?? '').trim();
  const purpose = (scope.fabricPurpose ?? '').replace(/^TECH_CARD_BOM_PURPOSE_/, '');
  const section = (scope.sections ?? [])
    .map((x) => x.replace(/^TECH_CARD_BOM_SECTION_/, ''))
    .find(Boolean);
  const words = (x: string) => x.toLowerCase().replace(/_/g, ' ').trim();
  const cut = label.indexOf(' · ');
  if (cut > 0)
    return { material: label.slice(cut + 3).trim(), category: label.slice(0, cut).trim() };
  if (label) return { material: label, category: label };
  const role = purpose ? words(purpose) : section ? words(section) : '';
  return {
    material: role || scope.bomLineKey || scope.scopeKey,
    category: role,
  };
}

// ── the plan ───────────────────────────────────────────────────────────────────────────────

export function planBlocks(
  input: PieceSpec[],
  scope: DraftScopeTarget,
  warnings: string[] = [],
  options: {
    keepOriginalGrainAnchor?: true;
    preserveNativeLayout?: true;
    retainCutVertices?: true;
    retainSewingVertices?: true;
    retainNotchDirection?: true;
  } = {},
): Plan {
  const { keepOriginalGrainAnchor = false, preserveNativeLayout } = options;
  // 1. scope membership
  const inScope: PieceSpec[] = [];
  for (const p of input) {
    if (pieceInScope(p, scope)) inScope.push(p);
    else warnings.push(`${p.identity}: not cut from ${scope.label || scope.scopeKey} — skipped`);
  }

  // 2. pair siblings (`_L` + its explicit mirror `_R`, two blocks — D1', cut IDENTICAL)
  const byId = new Map(inScope.map((p) => [p.identity, p]));
  type Entry = { spec: PieceSpec; srcT: Map<number, Affine>; derivedFrom: string | null };
  const entries: Entry[] = [];
  for (const p of inScope) {
    entries.push({
      spec: p,
      srcT: new Map(p.sizes.map((s) => [s.rank, IDENTITY])),
      derivedFrom: null,
    });
    if (p.pairHand && p.pairOf && !byId.has(p.pairOf)) {
      const d = deriveSibling(p, warnings);
      if (d) {
        warnings.push(
          `${d.spec.identity}: derived as the mirror of ${p.identity} across its grain`,
        );
        byId.set(d.spec.identity, d.spec);
        entries.push({ spec: d.spec, srcT: d.axisBySize, derivedFrom: p.identity });
      }
    }
  }

  // 3. which sizes get a block
  const written = entries.map((e) => {
    let sizes = [...e.spec.sizes].sort((a, b) => a.rank - b.rank);
    if (e.spec.ungraded && sizes.length > 1) {
      warnings.push(
        `${e.spec.identity}: ungraded — only the ${sizes[0].sizeToken} contour is written (${sizes.length - 1} more ignored)`,
      );
      sizes = sizes.slice(0, 1);
    }
    if (!sizes.length) warnings.push(`${e.spec.identity}: no sizes — nothing written`);
    return { ...e, sizes };
  });

  // 4. shelf layout per identity (all sizes share one translation → the grade nest survives)
  const offsets: Plan['offsets'] = {};
  let cx = 0;
  let rowY = 0;
  let rowH = 0;
  for (const w of written) {
    if (!w.sizes.length) continue;
    if (preserveNativeLayout) {
      if (w.derivedFrom) {
        throw new Error('A derived mirror needs its own layout before keeping native coordinates.');
      }
      offsets[w.spec.identity] = { dx: 0, dy: 0 };
      continue;
    }
    let box = bboxOf(w.sizes[0].cut);
    for (const s of w.sizes) box = unionBox(box, pieceSizeCutBounds(s)); // srcT already applied in derived sizes
    for (const ref of [...(w.spec.gradeReferences ?? []), ...(w.spec.operatorReferences ?? [])])
      if (ref.points.length) box = unionBox(box, bboxOf(ref.points));
    const W = Math.ceil(box.maxX - box.minX);
    const H = Math.ceil(box.maxY - box.minY);
    if (cx > 0 && cx + W > LAYOUT_ROW_MAX_MM) {
      rowY += rowH + LAYOUT_GAP_MM;
      cx = 0;
      rowH = 0;
    }
    offsets[w.spec.identity] = {
      dx: Math.ceil(cx - box.minX),
      dy: Math.ceil(rowY - box.minY),
    };
    cx += W + LAYOUT_GAP_MM;
    rowH = Math.max(rowH, H);
  }

  // 5. blocks
  const blocks: PlannedBlock[] = [];
  const specs: PieceSpec[] = [];
  const { material, category } = fabricWords(scope);
  for (const w of written) {
    const off = offsets[w.spec.identity];
    if (!off) continue;
    const T = translation(off.dx, off.dy);
    const outSizes: PieceSizeSpec[] = [];
    for (const s0 of w.sizes) {
      const s = transformSize(s0, T);
      const name = blockNameOf(w.spec, s);
      const who = name;
      const insetWidth =
        s.authoredOutlineCorner && !w.spec.ungraded && w.spec.allowance.allowanceMm > 0
          ? w.spec.allowance.allowanceMm
          : undefined;
      const outline = (ring: readonly PtMm[], retainVertices = false) =>
        stripSpikes(
          insetWidth === undefined && !retainVertices
            ? simplify(ring, true, WRITE_SIMPLIFY_MM)
            : ring.map(({ x, y }) => ({ x: Number(num(x)), y: Number(num(y)) })),
        );
      // Preserve signed curve samples and the independently verified inset. A zero-width
      // out-and-back spike is still never written.
      const cutS = outline(s.cut, options.retainCutVertices);
      const seamS = s.seam ? outline(s.seam, options.retainSewingVertices) : null;
      const cut = ccw(cutS.ring);
      const cutLoops = (s.cutLoops ?? []).map((loop) =>
        preserveWinding(loop, stripSpikes(simplify(loop, true, WRITE_SIMPLIFY_MM)).ring),
      );
      const seam = seamS ? ccw(seamS.ring) : null;
      let authoredAllowanceCorner;
      if (s.authoredAllowanceCorner) {
        const marker = authoredAllowanceCornerMarker(s.authoredAllowanceCorner);
        const anchor = marker && decodeAuthoredAllowanceCorner(marker);
        if (
          !anchor ||
          !seam ||
          cutLoops.length ||
          w.spec.pairOf ||
          w.derivedFrom ||
          s.fold ||
          s.authoredOutlineCorner ||
          s.internal.some((path) => path.authoredTurnAllowance) ||
          anchor.widthMm !== w.spec.allowance.allowanceMm ||
          !matchesAuthoredAllowanceCorner(cut, seam, anchor, false)
        )
          throw new Error(
            `${who}: the allowance corner no longer matches its exact cut and sewing supports.`,
          );
        authoredAllowanceCorner = anchor;
      }
      const corner = s.authoredOutlineCorner;
      let authoredOutlineCorner;
      let authoredInsetOutlineCorner;
      if (corner) {
        const allowance = w.spec.allowance.allowanceMm;
        const ordered = authoredQuadraticGrid(corner);
        const reverse = authoredQuadraticGrid([corner[2], corner[1], corner[0]]);
        const grid =
          seam &&
          [ordered, reverse].find(
            (value) => value && readPairedAuthoredOutlineCorner(cut, seam, value, insetWidth),
          );
        if (
          (insetWidth === undefined
            ? !w.spec.ungraded || w.sizes.length !== 1 || allowance !== 0
            : s.fold ||
              s.authoredAllowanceCorner ||
              s.internal.some((p) => p.authoredTurnAllowance)) ||
          cutLoops.length ||
          w.spec.pairOf ||
          w.derivedFrom ||
          !grid
        )
          throw new Error(
            `${who}: rounded corner no longer matches the exact cut and sewing outlines.`,
          );
        authoredOutlineCorner = decodeAuthoredQuadratic(grid);
        if (insetWidth !== undefined)
          authoredInsetOutlineCorner = { controls: grid, widthMm: insetWidth };
      }
      // …and never silently dropped (Codex, r5a): what semantics did not already turn into a notch
      // and still goes in and out of the cut line ≥ notchMinMm is written as a notch there, warned
      const slits: NotchFeature[] = cutS.excursions
        .filter(
          (e) =>
            e.depthMm >= PATIMPORT.notchMinMm &&
            !s.notches.some((n) => Math.hypot(n.at.x - e.base.x, n.at.y - e.base.y) < 0.5),
        )
        .map((e) => ({
          kind: 'notch' as const,
          origin: 'derived' as const,
          ranges: [],
          confidence: 1,
          at: e.base,
          seg: [e.base, e.tip] as [PtMm, PtMm],
          depthMm: e.depthMm,
        }));
      if (cutS.spikes || seamS?.spikes)
        warnings.push(
          `${who}: removed ${cutS.spikes + (seamS?.spikes ?? 0)} zero-width spike(s) from the ${cutS.spikes ? 'cut' : 'seam'} line${slits.length ? ` — ${slits.length} written as notch(es) (${slits.map((e) => `${e.depthMm.toFixed(1)} mm at ${e.at.x.toFixed(1)}, ${e.at.y.toFixed(1)}`).join('; ')})` : ''}`,
        );
      const sNotches = s.notches.some(({ authoredGroup }) => authoredGroup)
        ? [
            ...s.notches.filter(({ authoredGroup }) => !authoredGroup),
            ...slits,
            ...s.notches.filter(({ authoredGroup }) => authoredGroup),
          ]
        : slits.length
          ? [...s.notches, ...slits]
          : s.notches;
      if (!seam) warnings.push(`${who}: no seam line — layer 14 omitted (the gate will block)`);
      const internal: PlannedBlock['internal'] = s.internal.map((f) => {
        if (f.authoredTurnAllowance) {
          const marker = turnAllowanceMarker(f.authoredTurnAllowance);
          const pts = densifyOpen2(f.pts);
          if (
            f.label !== 'draft-cad:pattern-line' ||
            f.closed ||
            !marker ||
            !seam ||
            cutLoops.length ||
            w.spec.pairOf ||
            w.derivedFrom ||
            !verifyTurnAllowanceGeometry(marker, cut, seam, pts, false)
          )
            throw new Error(
              `${who}: the authored turn no longer matches its native crease and paired outline edges.`,
            );
          return { pts, closed: false, authoredLabel: f.label, turnAllowance: marker };
        }
        if (f.authoredQuadratic) {
          const quadratic = authoredQuadraticGrid(f.authoredQuadratic);
          const pts = quadratic && sampleAuthoredQuadratic(quadratic);
          if (f.label !== 'draft-cad:french-curve' || f.closed || !quadratic || !pts)
            throw new Error(
              `${who}: exact French curve cannot be represented as an open native path.`,
            );
          return { pts, closed: false, authoredLabel: f.label, quadratic };
        }
        return {
          pts:
            f.label === 'draft-cad:dart' || f.label === 'draft-cad:fish-eye'
              ? f.pts
              : f.closed
                ? closedInternal(simplify(f.pts, true, WRITE_SIMPLIFY_MM))
                : densifyOpen2(simplify(f.pts, false, WRITE_SIMPLIFY_MM)),
          closed: f.closed,
          ...(isAuthoredInternalLabel(f.label) ? { authoredLabel: f.label } : {}),
        };
      });
      let foldLines = 0;
      if (s.fold) {
        // L13: a half on fold (owner decision 19.10 a) is meant so — its fold line IS the mirror line
        if (!w.spec.unfoldedFold && !w.spec.halfFold)
          warnings.push(
            `${who}: fold line on a piece that is not unfolded — written as a mirror line`,
          );
        internal.push({ pts: densifyOpen2([s.fold.a, s.fold.b]), closed: false });
        foldLines = 1;
      }
      const foldIsMirror = foldLines === 1 && !w.spec.unfoldedFold;
      const grain = s.grain ? grainArrow(s.grain, cut, keepOriginalGrainAnchor) : null;
      if (!grain) warnings.push(`${who}: no grain line`);
      const notches = sNotches.map((n) =>
        plannedNotch(cut, n, warnings, who, !!options.retainNotchDirection),
      );
      const annotation: string[] = [];
      if (w.spec.fused) annotation.push('FUSED');
      if (w.spec.unfoldedFold) annotation.push('UNFOLDED');
      // L14: the drawing is the HALF — said in words, with the count (one unit per garment)
      if (foldIsMirror) annotation.push(halfOnFoldText(w.spec.piecesPerGarment));
      // the owner's marking requirement: a line drawn from the grade is said on the piece (write/drawn.ts)
      const drawnWord = drawnText(s);
      if (drawnWord) annotation.push(drawnWord);
      const unconfirmedWord = unconfirmedText(s);
      if (unconfirmedWord) annotation.push(unconfirmedWord);
      // stage 2 item 4: a derived seam written off its parallel — said on the piece
      if (s.seamUnverified) annotation.push(SEAM_UNVERIFIED_WORD);
      const srcT = w.srcT.get(s0.rank) ?? IDENTITY;
      const size: PieceSizeSpec = {
        ...s,
        ...(authoredAllowanceCorner ? { authoredAllowanceCorner } : {}),
        ...(authoredOutlineCorner ? { authoredOutlineCorner } : {}),
        cut,
        cutLoops,
        seam,
        notches: sNotches,
        internal: s.internal.map((feature, index) => {
          const line = internal[index]!;
          return line.quadratic
            ? {
                ...feature,
                pts: line.pts,
                authoredQuadratic: decodeAuthoredQuadratic(line.quadratic),
              }
            : feature;
        }),
        bbox: pieceSizeCutBounds({ ...s, cut, cutLoops }),
        areaMm2: cutArea(cut, cutLoops),
      };
      outSizes.push(size);
      blocks.push({
        name,
        ...(authoredInsetOutlineCorner ? { authoredInsetOutlineCorner } : {}),
        identity: w.spec.identity,
        sizeToken: w.spec.ungraded ? UNI_TOKEN : s.sizeToken,
        labelSize: s.sizeToken,
        sizeId: s.sizeId,
        rank: s.rank,
        quantity: w.spec.piecesPerGarment,
        material,
        category,
        displayName: w.spec.displayName,
        annotation,
        cut,
        cutLoops,
        seam,
        internal,
        foldLines,
        foldIsMirror,
        ...(foldIsMirror && w.spec.halfFold ? { confirmedHalfFold: true as const } : {}),
        // Centre on the written 6-decimal grid and the diameter to 0.001 mm: a read-back of this
        // file recovers both exactly, so the mark it draws again is byte-identical.
        drills: s.drills.map((d) => ({
          at: { x: onGrid(d.at.x), y: onGrid(d.at.y) },
          form: d.form ?? 'square',
          sizeMm:
            d.form === 'circle' && d.sizeMm ? Math.round(d.sizeMm * 1e3) / 1e3 : DRILL_SQUARE_MM,
        })),
        grain,
        notches,
        transform: compose(T, srcT),
        derivedFrom: w.derivedFrom,
        drawn: [],
        size,
      });
    }
    specs.push({ ...w.spec, sizes: outSizes });
  }

  // Size-major block order (every piece of the smallest size first), as CLO's per-size export and
  // K2's golden file: stable within a size, so identities keep their input order.
  blocks.sort((a, b) => a.rank - b.rank);

  // 6. names must be unique (ci) — the card's alias index is case-insensitive
  const seen = new Map<string, string>();
  for (const b of blocks) {
    const k = b.name.toLowerCase();
    if (seen.has(k)) warnings.push(`block name ${b.name} written twice (also ${seen.get(k)})`);
    else seen.set(k, b.name);
  }
  return { blocks, specs, offsets, warnings };
}
