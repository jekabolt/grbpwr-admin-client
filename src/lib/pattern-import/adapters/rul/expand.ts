// RUL · READ: a base-size DXF + its grade rule table → ONE per-size DXF (a block per piece × size,
// `SIZE:` per block), the very shape a graded CLO / AAMA export has. The importer then reads that
// drawing through the ordinary DXF path (readDxf → segmentDxf → fast path), so the gates, the card
// sizes and the writer see nothing new.
//
// How a point gets its grade (RUL-SPEC.md §3):
//   1. a `# n` text at a point (same layer first, any layer second) binds rule n to every coordinate
//      of the block at that place; `# -1` is a point explicitly without a rule;
//   2. the other points of a line that has graded points move by the arc-length interpolation of
//      the two graded points around them (closed lines wrap; open lines hold the end's grade);
//   3. a line without a rule of its own follows the graded lines its points lie on; an internal
//      coordinate on no line takes the mean-value (Floater) grade of its place in the layer-1
//      outline; an isolated point (drill, notch, turn/curve marker) follows its rule, else the
//      graded line it lies on; a button / drill MARK (a small closed shape and what is drawn inside
//      it) moves as one thing by the grade of its centre — its rule, the graded line it lies on,
//      else its proportional place inside the graded outline;
//   4. everything else stays as drawn in every size (an ungraded line, a label) — said in a note.
// Refused, never partially graded: a malformed table, a rule number the table lacks, a rule text
// that sits on no point, two rules at one place, a DXF that already holds several sizes or is drawn
// in another size than the table's sample, a pair where no piece carries a rule.

import type { PtMm } from '../../types';
import { buildAst, str, type RawDxf, type RawEntity } from '../dxf/ast';
import { bareSize } from '../dxf/segment';
import { loadDxf, type Tag } from '../dxf/tags';
import { modelLabelsOf, unitsOf } from '../dxf/extract';
import { UnsupportedFormat } from '../sniff/errors';
import { type ModelEntity, type PieceBlock, PointIndex, labelOf, pieceBlocks } from './model';
import type { RulTable } from './types';

/** Two coordinates closer than this (mm) are one place (a rule text sits ON its point). */
export const RUL_SAME_PLACE_MM = 0.01;
/**
 * A closed internal shape up to this across (mm) is a button / drill MARK (CLO's 20-gon circle of
 * 10–15 mm, our 10 mm square), graded as one rigid thing — the drill ceiling of the DXF reader.
 */
export const RUL_MARK_MAX_MM = 15;
/**
 * A rule text this close (mm) to exactly ONE point without a rule is that point's text, written a
 * hair off (a CAD that rounds the text's place and the vertex differently). Said in a warning.
 */
export const RUL_SNAP_MM = 0.5;

/** One weighted rule term: the point moves by `w` × that rule's delta. */
type Term = { rule: number; w: number };
/** A point's grade: a weighted sum of rules (empty = stays as drawn). */
type Grade = Term[];

export type RulExpandStats = {
  pieces: number;
  sizes: number;
  /** Coordinates graded by their own rule text. */
  ruled: number;
  /** Coordinates graded by interpolation along their line (curve points). */
  interpolated: number;
  /** Coordinates that follow the graded line they lie on (notches, line ends on the boundary). */
  following: number;
  /** Rule-less internal coordinates graded by their mean-value place inside the layer-1 outline. */
  interior: number;
  /** Coordinates of pieces with rules that stay as drawn (no rule, on no graded line). */
  still: number;
  /** Pieces with no rule at all (identical in every size). */
  ungradedPieces: string[];
  /** Rule numbers the drawing uses. */
  rulesUsed: number;
};

/**
 * How one coordinate got its grade: its own rule text (`rule`), the rule of the rigid mark it belongs
 * to (`mark`), the graded line it lies on (`follow`), its mean-value place in the outline
 * (`interior`), arc-length interpolation between graded points of its line (`interpolated`), or none
 * (`still`, drawn the same in every size).
 */
export type RulSlotHow = 'rule' | 'mark' | 'follow' | 'interior' | 'interpolated' | 'still';

/** One graded entity of a piece: every coordinate in every size. */
export type RulGradedEntity = {
  layer: string;
  kind: 'chain' | 'point';
  closed: boolean;
  /** Per coordinate, in the entity's own order. */
  how: RulSlotHow[];
  /** Source rule for directly tagged coordinates only, never interpolated weights. */
  ruleIds?: (number | null)[];
  /**
   * Per coordinate, per size (`RulExpansion.sizes` order): the place written in that size's block,
   * block-local, in mm. `rule` coordinates are the exact grade points (trust `exact`).
   */
  at: PtMm[][];
};

/** The grade of one piece as the expansion applied it (GRADEMAP-DESIGN §2, source «.rul»). */
export type RulPieceGrade = {
  /** Piece name (block name without the sample size). */
  piece: string;
  /** The block written for each size (`RulExpansion.sizes` order). */
  blocks: string[];
  entities: RulGradedEntity[];
};

export type RulExpansion = {
  /** The per-size drawing (ASCII DXF text; values keep their decoded characters). */
  text: string;
  sizes: string[];
  sample: string;
  /** Piece name (block name without the sample size) per base block name. */
  pieces: Record<string, string>;
  /** Every piece × size block name of `text`. */
  blocks: string[];
  stats: RulExpandStats;
  warnings: string[];
  /** Per piece: where every graded coordinate went in each size and how it was graded. */
  grades: RulPieceGrade[];
};

const refuse = (detail: string) => new UnsupportedFormat('rul-invalid', detail);
/** The DXF holds its sizes itself: not a failure — the session reads the DXF alone. */
const sized = (detail: string) => new UnsupportedFormat('rul-dxf-sized', detail);
/** A well-formed pair we do not grade yet: the wording must not blame the export. */
const limit = (detail: string) => new UnsupportedFormat('rul-limit', detail);

const add = (g: Grade, t: Grade, w: number) => {
  if (w === 0) return;
  for (const x of t) {
    const k = g.find((y) => y.rule === x.rule);
    if (k) k.w += x.w * w;
    else g.push({ rule: x.rule, w: x.w * w });
  }
};
const blend = (a: Grade, b: Grade, s: number): Grade => {
  const g: Grade = [];
  add(g, a, 1 - s);
  add(g, b, s);
  return g.filter((t) => Math.abs(t.w) > 1e-12);
};

/** Cumulative arc length along a chain (closed chains: the closing edge at the end). */
function arcLengths(pts: readonly PtMm[], closed: boolean): { at: number[]; total: number } {
  const at = [0];
  for (let i = 1; i < pts.length; i++)
    at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const n = pts.length;
  const total =
    at[n - 1] +
    (closed && n > 1 ? Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y) : 0);
  return { at, total };
}

/**
 * Fills the unknown grades of one chain from its known ones (`known[i]` set): arc-length
 * interpolation between the neighbouring known points; an open chain holds its end grades.
 * Returns how many points it filled.
 */
function interpolateChain(pts: readonly PtMm[], closed: boolean, grades: (Grade | null)[]): number {
  const n = pts.length;
  const known = grades.map((g, i) => (g ? i : -1)).filter((i) => i >= 0);
  if (!known.length) return 0;
  const { at, total } = arcLengths(pts, closed);
  let filled = 0;
  const fwd = (a: number, b: number) => (b >= a ? at[b] - at[a] : total - at[a] + at[b]);
  for (let i = 0; i < n; i++) {
    if (grades[i]) continue;
    let p = -1;
    let q = -1;
    for (const k of known) {
      if (k < i) p = k;
      if (k > i && q < 0) q = k;
    }
    let g: Grade;
    if (closed) {
      if (p < 0) p = known[known.length - 1];
      if (q < 0) q = known[0];
      const span = fwd(p, q);
      g = p === q || span <= 0 ? [...grades[p]!] : blend(grades[p]!, grades[q]!, fwd(p, i) / span);
    } else if (p < 0) g = [...grades[q]!];
    else if (q < 0) g = [...grades[p]!];
    else {
      const span = at[q] - at[p];
      g = span <= 0 ? [...grades[p]!] : blend(grades[p]!, grades[q]!, (at[i] - at[p]) / span);
    }
    grades[i] = g;
    filled++;
  }
  return filled;
}

/** Nearest point of a chain to p within eps: the segment and the parameter along it. */
function onChain(
  p: PtMm,
  pts: readonly PtMm[],
  closed: boolean,
  eps: number,
): { seg: number; t: number } | null {
  const n = pts.length;
  let best: { seg: number; t: number; d: number } | null = null;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const L = vx * vx + vy * vy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L)) : 0;
    const d = Math.hypot(a.x + t * vx - p.x, a.y + t * vy - p.y);
    if (d <= eps && (!best || d < best.d)) best = { seg: i, t, d };
  }
  if (n === 1 && Math.hypot(pts[0].x - p.x, pts[0].y - p.y) <= eps) return { seg: 0, t: 0 };
  return best ? { seg: best.seg, t: best.t } : null;
}

/** The grade of every coordinate slot of one piece block. */
type PieceGrades = {
  /** Per entity (index into piece.entities): one grade per slot; null = not graded (labels…). */
  of: (Grade | null)[][];
  /** Per entity, per slot: how the grade was found (null until found; labels stay null). */
  how: (RulSlotHow | null)[][];
  ruled: number;
  interpolated: number;
  following: number;
  interior: number;
  still: number;
  rules: Set<number>;
  /** Rule texts bound to the nearest point (`RUL_SNAP_MM`), in the operator's words. */
  snapped: string[];
};

/** ASTM quality-validation layers (84–87) copy a line: their points take that line's rules. */
const QV_PARTNER: Record<string, string[]> = {
  '84': ['1'],
  '85': ['8'],
  '86': ['8'],
  '87': ['14'],
};

/** Layer priority for a point that follows a graded line: its own layer, then cut, sew, others. */
const layerRank = (own: string, l: string) => (l === own ? 0 : l === '1' ? 1 : l === '14' ? 2 : 3);

/** AAMA layers a button / drill mark is drawn on: internal lines, drill holes. */
const MARK_LAYERS = new Set(['8', '13']);

/** Ray casting: is c strictly inside the closed polygon? */
function contains(pts: readonly PtMm[], c: PtMm): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > c.y !== b.y > c.y && c.x < ((b.x - a.x) * (c.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/**
 * The grade of a point inside a graded closed outline: the mean value coordinates (Floater) of
 * the outline's vertices — a proportional place, exact for an affine grade, smooth otherwise.
 * Null when c sits on the outline (that is `follow`'s case) or the weights do not resolve.
 */
function meanValueGrade(pts: readonly PtMm[], g: readonly Grade[], c: PtMm): Grade | null {
  const n = pts.length;
  const d: number[] = [];
  for (let i = 0; i < n; i++) {
    d.push(Math.hypot(pts[i].x - c.x, pts[i].y - c.y));
    if (d[i] < 1e-9) return [...g[i]];
  }
  // tan(α/2) = sin α / (1 + cos α) of the angle at c between consecutive vertices, signed, so the
  // outline's winding cancels out of the normalised weights
  const t: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ux = (pts[i].x - c.x) / d[i];
    const uy = (pts[i].y - c.y) / d[i];
    const vx = (pts[j].x - c.x) / d[j];
    const vy = (pts[j].y - c.y) / d[j];
    const cos = Math.max(-1, Math.min(1, ux * vx + uy * vy));
    if (1 + cos < 1e-12) return null;
    t.push((ux * vy - uy * vx) / (1 + cos));
  }
  const w: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    w.push((t[(i - 1 + n) % n] + t[i]) / d[i]);
    sum += w[i];
  }
  if (!(Math.abs(sum) > 1e-12)) return null;
  const out: Grade = [];
  for (let i = 0; i < n; i++) add(out, g[i], w[i] / sum);
  return out.filter((x) => Math.abs(x.w) > 1e-12);
}

function gradePiece(
  piece: PieceBlock,
  eps: number,
  markMax: number,
  snap: number,
  label: string,
  sameRow: (a: number, b: number) => boolean,
  sameMove: (a: Grade, b: Grade) => boolean,
): PieceGrades {
  const ents = piece.entities;
  // AAMA turn / curve POINTs (layers 2 / 3) describe the chain immediately before them. At an
  // internal-line crossing the same coordinate may lie on a later chain too, but that later line
  // does not own the marker and may legitimately carry another grade. Remember the source chain
  // so the marker follows that chain only.
  const pointOwner = new Map<number, number>();
  let precedingChain = -1;
  ents.forEach((m, e) => {
    if (m.kind === 'chain') precedingChain = e;
    else if (m.kind === 'point' && (m.layer === '2' || m.layer === '3') && precedingChain >= 0)
      pointOwner.set(e, precedingChain);
  });
  const odd = ents.find((m) => m.kind === 'rule' && Number.isNaN(m.rule));
  if (odd)
    throw refuse(`${label}: the grade-rule text "${odd.text}" does not name an integer rule`);
  // `# -1` is CLO's "no rule here" (a curve point); every other id is a rule the table must define
  const real = (r: number) => r !== -1;
  // 1 · rule texts → bindings by place
  const anyLayer = new PointIndex<{
    rule: number;
    layer: string;
    e: number;
    owner: number;
    x: number;
    y: number;
  }>(eps);
  const bindings: { rule: number; layer: string; x: number; y: number; used: boolean }[] = [];
  // AAMA writers put an entity's rule texts right after it (CLO: POLYLINE, its `# n` texts in
  // vertex order, its turn POINTs; a notch POINT, its text). A text therefore belongs to the line or
  // point before it when that one has a coordinate at the text's place — which settles the case of
  // several lines that END at one point and each carry their own rule there (a pleat fan, darts
  // from one apex): every line is graded by its own text. The order is trusted only when the whole
  // block is written that way — every rule text lies on the entity before it; in any other block
  // (texts gathered at the end, written before their line) no text has an owner and all bind by
  // place alone.
  let before = -1;
  let ownedAll = true;
  ents.forEach((m, e) => {
    // a turn / curve marker (layers 2 / 3) describes its line; it never carries a text of its own
    if (m.kind === 'chain' || (m.kind === 'point' && m.layer !== '2' && m.layer !== '3'))
      before = e;
    if (m.kind !== 'rule' || !m.slots.length) return;
    const s = m.slots[0];
    const owner =
      before >= 0 &&
      ents[before].slots.some((c) => Math.abs(c.x - s.x) <= eps && Math.abs(c.y - s.y) <= eps)
        ? before
        : -1;
    if (owner < 0) ownedAll = false;
    bindings.push({ rule: m.rule!, layer: m.layer, x: s.x, y: s.y, used: false });
    anyLayer.add(s.x, s.y, { rule: m.rule!, layer: m.layer, e, owner, x: s.x, y: s.y });
  });
  const ruleAt = (
    m: ModelEntity,
    self: number,
    x: number,
    y: number,
  ): number | null | undefined => {
    // undefined = no text here; null = `# -1` (explicitly none); number = the rule.
    // The text of the entity's own layer wins, then its partner line's (a quality-validation copy
    // follows the line it copies), then the boundary, the sew line, the internal lines, any other.
    const near = anyLayer.near(x, y);
    const nearest = Math.min(...near.map((b) => Math.hypot(b.x - x, b.y - y)));
    // A point and its rule text normally coincide exactly. Prefer that nearest text when another
    // ruled point is also inside the legacy 0.01 mm vendor tolerance (our writer may separate two
    // formerly coincident points by up to 0.02 mm).
    const here = near.filter((b) => Math.hypot(b.x - x, b.y - y) <= nearest + 1e-7);
    if (!here.length) return undefined;
    const rank = (l: string) => {
      if (l === m.layer) return 0;
      const p = (QV_PARTNER[m.layer] ?? []).indexOf(l);
      if (p >= 0) return 1 + p;
      const g = ['1', '14', '8'].indexOf(l);
      return g >= 0 ? 10 + g : 100;
    };
    const best = Math.min(...here.map((b) => rank(b.layer)));
    const ranked = here.filter((b) => rank(b.layer) === best);
    // the entity's own texts (a turn / curve POINT: those of the chain it marks) say it exactly
    const mine = ownedAll ? ranked.filter((b) => b.owner === self) : [];
    const marked = pointOwner.get(self);
    const own =
      mine.length || marked === undefined || !ownedAll
        ? mine
        : ranked.filter((b) => b.owner === marked);
    const pick = own.length ? own : ranked;
    const found = [...new Set(pick.map((b) => b.rule).filter(real))];
    if (found.length && pick.some((b) => !real(b.rule)))
      throw refuse(
        `${label}: "# -1" (no rule) and rule #${found[0]} sit at one point (${x.toFixed(3)}, ${y.toFixed(3)}) for a point on layer ${m.layer} — whether it is graded is not defined`,
      );
    // two lines that meet at a point may each carry their own rule there (Richpeace writes one
    // text per line end): harmless when the table moves both alike (to within "one place": CLO
    // derives a rule per line end, and they differ in the 4th decimal), undefined otherwise
    if (found.length > 1 && found.every((r) => sameRow(r, found[0])))
      return mark(pick, x, y, found[0]);
    if (found.length > 1)
      throw refuse(
        `${label}: rules ${found.map((r) => `#${r}`).join(' and ')} sit at one point (${x.toFixed(3)}, ${y.toFixed(3)}) for a point on layer ${m.layer} — which one grades it is not defined`,
      );
    return mark(pick, x, y, found.length ? found[0] : null);
  };
  function mark<T extends number | null>(pick: { rule: number }[], x: number, y: number, r: T): T {
    for (const b of bindings)
      if (
        Math.abs(b.x - x) <= eps &&
        Math.abs(b.y - y) <= eps &&
        pick.some((p) => p.rule === b.rule)
      )
        b.used = true;
    return r;
  }

  const out: PieceGrades = {
    of: ents.map((m) => m.slots.map(() => null)),
    how: ents.map((m) => m.slots.map(() => null)),
    ruled: 0,
    interpolated: 0,
    following: 0,
    interior: 0,
    still: 0,
    rules: new Set(),
    snapped: [],
  };
  const gradable = (m: ModelEntity) => m.kind === 'chain' || m.kind === 'point';
  // Keep absent rule text distinct from CLO's explicit `# -1`: only the former may use the
  // proportional interior fallback below. Both continue to interpolate/follow exactly as before.
  const sourceRule: (number | null | undefined)[][] = ents.map((m) => m.slots.map(() => undefined));
  ents.forEach((m, e) => {
    if (!gradable(m)) return;
    m.slots.forEach((s, k) => {
      const r = ruleAt(m, e, s.x, s.y);
      sourceRule[e][k] = r;
      if (typeof r === 'number') {
        out.of[e][k] = [{ rule: r, w: 1 }];
        out.how[e][k] = 'rule';
        out.rules.add(r);
        out.ruled++;
      }
    });
  });
  // a rule text a hair off its point: bound to the ONE nearest point that has no rule of its own
  for (const b of bindings) {
    if (b.used || !real(b.rule)) continue;
    const free: { e: number; k: number; d: number; x: number; y: number }[] = [];
    ents.forEach((m, e) => {
      if (!gradable(m)) return;
      m.slots.forEach((s, k) => {
        const d = Math.hypot(s.x - b.x, s.y - b.y);
        if (d <= snap && sourceRule[e][k] === undefined) free.push({ e, k, d, x: s.x, y: s.y });
      });
    });
    if (!free.length) continue;
    const at = free.reduce((a, c) => (c.d < a.d ? c : a));
    const one = (c: { x: number; y: number }) =>
      Math.abs(c.x - at.x) <= eps && Math.abs(c.y - at.y) <= eps;
    // two different points in reach: which one the text means is not defined — refused below
    if (!free.every(one)) continue;
    for (const c of free) {
      sourceRule[c.e][c.k] = b.rule;
      out.of[c.e][c.k] = [{ rule: b.rule, w: 1 }];
      out.how[c.e][c.k] = 'rule';
      out.ruled++;
    }
    out.rules.add(b.rule);
    b.used = true;
    out.snapped.push(
      `${label}: the rule text "# ${b.rule}" at (${b.x.toFixed(3)}, ${b.y.toFixed(3)}) is at no point — bound to the nearest one at (${at.x.toFixed(3)}, ${at.y.toFixed(3)})`,
    );
  }
  const orphan = bindings.find((b) => !b.used && real(b.rule));
  if (orphan)
    throw refuse(
      `${label}: the rule text "# ${orphan.rule}" on layer ${orphan.layer} at (${orphan.x.toFixed(3)}, ${orphan.y.toFixed(3)}) is at no point of the piece — the point it grades is unknown`,
    );

  // a bulge (arc segment) would be graded as its chord: refused rather than guessed
  if (out.rules.size) {
    const arc = ents.find(
      (m) =>
        m.kind === 'chain' &&
        (m.raw.type === 'SPLINE' ||
          [m.raw, ...m.raw.children].some((r) =>
            r.tags.some((t) => t.code === 42 && Math.abs(Number(t.value)) > 1e-9),
          )),
    );
    if (arc)
      throw limit(
        `${label}: a ${arc.raw.type} on layer ${arc.layer} is curved between its points (bulges / spline); grading such a curve is not built yet`,
      );
  }

  // 2 · chains with graded points: the rest interpolates along the chain
  const ptsOf = (m: ModelEntity) => m.slots.map((s) => ({ x: s.x, y: s.y }));
  const graded = new Set<number>();
  ents.forEach((m, e) => {
    if (m.kind !== 'chain' || !out.of[e].some(Boolean)) return;
    out.interpolated += interpolateChain(ptsOf(m), m.closed, out.of[e]);
    graded.add(e);
  });
  // 3 · lines without a rule of their own / isolated points: follow the graded line they lie on
  const follow = (m: ModelEntity, source: number, s: { x: number; y: number }): Grade | null => {
    const owner = pointOwner.get(source);
    if (owner !== undefined && graded.has(owner)) {
      const c = ents[owner];
      const hit = onChain(s, ptsOf(c), c.closed, eps);
      if (hit) {
        const g = out.of[owner];
        return blend(g[hit.seg]!, g[(hit.seg + 1) % c.slots.length] ?? g[hit.seg]!, hit.t);
      }
    }
    // every graded line the point lies on, best layer first; lines of one rank must agree
    const hits: { rank: number; g: Grade; layer: string }[] = [];
    for (const e of graded) {
      const c = ents[e];
      if (c === m) continue;
      const hit = onChain(s, ptsOf(c), c.closed, eps);
      if (!hit) continue;
      const g = out.of[e];
      const n = c.slots.length;
      hits.push({
        rank: layerRank(m.layer, c.layer),
        g: blend(g[hit.seg]!, g[(hit.seg + 1) % n] ?? g[hit.seg]!, hit.t),
        layer: c.layer,
      });
    }
    if (!hits.length) return null;
    const best = Math.min(...hits.map((h) => h.rank));
    const top = hits.filter((h) => h.rank === best);
    if (top.some((h) => !sameMove(h.g, top[0].g)))
      throw refuse(
        `${label}: a point on layer ${m.layer} at (${s.x.toFixed(3)}, ${s.y.toFixed(3)}) has no rule and lies on graded lines (layers ${[...new Set(top.map((h) => h.layer))].join(', ')}) that move it differently — which one it follows is not defined`,
      );
    return top[0].g;
  };
  // 2b · button / drill / buttonhole MARKS move as one rigid thing. A mark is a cluster of small
  // ungraded internal entities (each within RUL_MARK_MAX_MM, centres closer than half of it): CLO's
  // 20-gon circle with its cross lines, our square with its centre point, a 12 mm buttonhole slit
  // with its ticks, a bare drill point. Every coordinate of the cluster takes the grade of the
  // cluster's CENTRE — its rule text, else the graded line it lies on, else its proportional place
  // inside the graded outline. Graded vertex by vertex a circle would be a different ellipse in
  // every size; left still, every size's button would stay at the sample's place. A member that
  // itself touches a graded line is not claimed: it follows that line (step 3).
  const inside = (c: PtMm): Grade | null => {
    for (const layer of ['1', '14'])
      for (const e of graded) {
        const b = ents[e];
        if (b.layer !== layer || !b.closed || b.slots.length < 3) continue;
        const pts = ptsOf(b);
        if (!contains(pts, c)) continue;
        return meanValueGrade(pts, out.of[e] as Grade[], c);
      }
    return null;
  };
  type Box = { minX: number; maxX: number; minY: number; maxY: number };
  const boxOf = (m: ModelEntity): Box => ({
    minX: Math.min(...m.slots.map((s) => s.x)),
    maxX: Math.max(...m.slots.map((s) => s.x)),
    minY: Math.min(...m.slots.map((s) => s.y)),
    maxY: Math.max(...m.slots.map((s) => s.y)),
  });
  const members: { e: number; b: Box }[] = [];
  ents.forEach((m, e) => {
    if (!m.slots.length || graded.has(e) || out.of[e].some(Boolean)) return;
    if (m.kind === 'chain' ? !MARK_LAYERS.has(m.layer) : m.kind !== 'point' || m.layer !== '13')
      return;
    const b = boxOf(m);
    if (b.maxX - b.minX <= markMax && b.maxY - b.minY <= markMax) members.push({ e, b });
  });
  const root = members.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const mid = (b: Box): PtMm => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
  for (let i = 0; i < members.length; i++)
    for (let j = i + 1; j < members.length; j++) {
      const a = mid(members[i].b);
      const b = mid(members[j].b);
      if (Math.hypot(a.x - b.x, a.y - b.y) <= markMax / 2) root[find(i)] = find(j);
    }
  const clusters = new Map<number, number[]>();
  members.forEach((_, i) => {
    const r = find(i);
    (clusters.get(r) ?? clusters.set(r, []).get(r)!).push(i);
  });
  for (const idx of clusters.values()) {
    const box: Box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const i of idx) {
      const b = members[i].b;
      box.minX = Math.min(box.minX, b.minX);
      box.maxX = Math.max(box.maxX, b.maxX);
      box.minY = Math.min(box.minY, b.minY);
      box.maxY = Math.max(box.maxY, b.maxY);
    }
    // a chain of small things is not one mark
    if (box.maxX - box.minX > 2 * markMax || box.maxY - box.minY > 2 * markMax) continue;
    const c = mid(box);
    const m0 = ents[members[idx[0]].e];
    const r = ruleAt(m0, members[idx[0]].e, c.x, c.y);
    let g: Grade | null = null;
    if (typeof r === 'number') {
      g = [{ rule: r, w: 1 }];
      out.rules.add(r);
    }
    g ??= follow(m0, members[idx[0]].e, c) ?? inside(c);
    if (!g) continue;
    for (const i of idx) {
      const e = members[i].e;
      const m = ents[e];
      if (m.slots.some((s) => follow(m, e, s))) continue;
      out.of[e] = m.slots.map(() => [...g!]);
      out.how[e] = m.slots.map(() => 'mark');
      out.following += m.slots.length;
      if (m.kind === 'chain') graded.add(e);
    }
  }

  // 3a · genuinely rule-less internal geometry follows the piece rather than staying at the
  // sample coordinates. Boundary endpoints take the exact grade of that edge; every other vertex
  // takes the mean-value (Floater) grade of its place in the layer-1 outline. Run this after rigid
  // marks so a circle/buttonhole keeps its shape, and only for coordinates with no source rule
  // text: an explicit rule was handled above, while `# -1` keeps its existing interpolation/follow
  // semantics.
  ents.forEach((m, e) => {
    if (!gradable(m) || graded.has(e) || (m.layer !== '8' && m.layer !== '14')) return;
    m.slots.forEach((s, k) => {
      if (out.of[e][k] || sourceRule[e][k] !== undefined) return;
      const edge = follow(m, e, s);
      const g = edge ?? inside(s);
      if (!g) return;
      out.of[e][k] = g;
      out.how[e][k] = edge ? 'follow' : 'interior';
      if (edge) out.following++;
      else out.interior++;
    });
    if (m.kind === 'chain' && out.of[e].every(Boolean)) graded.add(e);
  });

  // to a fixed point: a line graded by following can carry the points that lie on it in turn
  for (let grew = true; grew; ) {
    grew = false;
    ents.forEach((m, e) => {
      // Layer 7 is the grain line (reference geometry consumed downstream), not a mark that
      // follows a boundary it happens to touch: without rules of its own it stays as drawn.
      if (!gradable(m) || graded.has(e) || m.layer === '7') return;
      let got = false;
      m.slots.forEach((s, k) => {
        if (out.of[e][k]) return;
        const g = follow(m, e, s);
        if (g) {
          out.of[e][k] = g;
          out.how[e][k] = 'follow';
          out.following++;
          got = true;
        }
      });
      if (!got) return;
      grew = true;
      if (m.kind === 'chain') {
        out.interpolated += interpolateChain(ptsOf(m), m.closed, out.of[e]);
        graded.add(e);
      }
    });
  }
  // 4 · whatever is left stays as drawn; a grade found by none of the named steps came from
  // interpolateChain
  ents.forEach((m, e) => {
    if (!gradable(m)) return;
    out.of[e] = out.of[e].map((g, k) => {
      if (g) {
        out.how[e][k] ??= 'interpolated';
        return g;
      }
      out.how[e][k] = 'still';
      out.still++;
      return [];
    });
  });
  return out;
}

/**
 * The piece's grade axes: D6673 measures the deltas along the grade reference line (layer 5) when
 * the piece has one, else along the drawing's x / y. Two reference lines that disagree → refused.
 * The grain line (layer 7) is NOT the grade reference: CLO exports no layer 5 and its rules are in
 * the drawing's x / y — the golden shirt's pocket bottoms (grain 90°, mirrored hands) only expand to
 * exact mirrors with growing areas in world axes; along the grain they drift apart by size.
 */
function gradeAxes(p: PieceBlock, label: string): { cos: number; sin: number } {
  const angles: number[] = [];
  for (const m of p.entities) {
    if (m.layer !== '5' || m.kind !== 'chain' || m.slots.length < 2) continue;
    const a = m.slots[0];
    const b = m.slots[m.slots.length - 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) <= 0) continue;
    angles.push(Math.atan2(b.y - a.y, b.x - a.x));
  }
  if (!angles.length) return { cos: 1, sin: 0 };
  const t = angles[0];
  // parallel to within what coordinates written in single precision can say (a 100 mm line at
  // x ≈ 2000 mm is only known to ~2e-6 rad); 1e-4 rad turns a 100 mm delta by 0.01 mm — one place
  if (angles.some((a) => Math.abs(Math.atan2(Math.sin(a - t), Math.cos(a - t))) > 1e-4))
    throw refuse(
      `${label}: its grade reference lines (layer 5) point different ways — the grade axes are not defined`,
    );
  return { cos: Math.cos(t), sin: Math.sin(t) };
}

// ── emit ──────────────────────────────────────────────────────────────────────────────────────

const fmt = (v: number) => {
  if (!Number.isFinite(v)) throw refuse(`a graded coordinate is not a number (${v})`);
  const s = v.toFixed(6);
  return s === '-0.000000' ? '0.000000' : s;
};

/** Handles and owner links are dropped from copies: one source handle must not name N blocks. */
const HANDLE_CODES = new Set([5, 105, 330, 360]);

function tagsOut(tags: readonly Tag[], keepHandles: boolean): [number, string][] {
  const out: [number, string][] = [];
  let inGroup = false;
  for (const t of tags) {
    // 102 {ACAD_REACTORS … 102 } application groups reference handles: dropped with them
    if (!keepHandles && t.code === 102) {
      inGroup = t.value.trim().startsWith('{');
      continue;
    }
    if (inGroup) continue;
    if (!keepHandles && HANDLE_CODES.has(t.code)) continue;
    out.push([t.code, t.value]);
  }
  return out;
}

/** Size token as a block-name tail: no spaces, no underscores (the name grammar splits on `_`). */
export const sizeNameToken = (s: string) => s.trim().replace(/[\s_]+/g, '-');

function sectionTags(tags: readonly Tag[], name: string): Tag[] | null {
  for (let i = 0; i + 1 < tags.length; i++) {
    if (tags[i].code === 0 && tags[i].value.trim() === 'SECTION' && tags[i + 1].code === 2) {
      if (tags[i + 1].value.trim().toUpperCase() !== name) continue;
      let j = i + 2;
      while (j < tags.length && !(tags[j].code === 0 && tags[j].value.trim() === 'ENDSEC')) j++;
      return tags.slice(i + 2, j);
    }
  }
  return null;
}

export type ExpandInput = {
  /** The base-size DXF bytes (ASCII or binary DXF). */
  dxf: ArrayBuffer;
  dxfName: string;
  rul: RulTable;
  rulName: string;
};

/**
 * Base DXF + RUL → the per-size drawing, or a thrown `UnsupportedFormat('rul-invalid', why)`.
 */
export function expandRul(input: ExpandInput): RulExpansion {
  const { rul } = input;
  const dec = loadDxf(input.dxf);
  const raw: RawDxf = buildAst(dec.tok.tags);
  const read = unitsOf(raw, modelLabelsOf(raw));
  // A DXF that does not say its units is measured in the RUL's (the pair comes from one export,
  // and AAMA files often carry no $INSUNITS); the per-size drawing then says so in its header.
  const guessed = read.source === 'guess';
  const units = guessed ? { ...read, mmPerUnit: rul.mmPerUnit } : read;
  const pieces = pieceBlocks(raw);
  if (!pieces.length)
    throw refuse(
      `${input.dxfName} has no piece blocks (no inserted BLOCK) — an AAMA/ASTM base DXF draws each piece as a block`,
    );
  const sample = bareSize(rul.sample);
  // the DXF must be the sample size, and only that
  const drawn = [...new Set(pieces.map((p) => p.sizeLabel).filter((s): s is string => !!s))];
  if (drawn.length > 1)
    throw sized(
      `${input.dxfName} already holds ${drawn.length} sizes (${drawn.slice(0, 6).join(', ')}); a RUL grades ONE base size`,
    );
  if (drawn.length === 1 && bareSize(drawn[0]) !== sample)
    throw refuse(
      `${input.dxfName} is drawn in size ${drawn[0]}, but the RUL's sample size is ${rul.sample}`,
    );
  // a DXF without SIZE labels can still hold sizes in its block names (FRONT_S, FRONT_M)
  const listed = new Set(rul.sizes.map(bareSize));
  const tails = new Map<string, Set<string>>();
  for (const p of pieces) {
    const parts = p.block.name.split('_');
    if (parts.length < 2) continue;
    const t = bareSize(parts[parts.length - 1]);
    if (!listed.has(t)) continue;
    const stem = parts.slice(0, -1).join('_');
    (tails.get(stem) ?? tails.set(stem, new Set()).get(stem)!).add(t);
  }
  const named = new Set([...tails.values()].flatMap((v) => [...v]));
  // one stem in two sizes, or every block ending in one size that is not the sample (a lone
  // `SLEEVE_L` may be the left hand, so it alone says nothing)
  const allOther =
    !drawn.length &&
    named.size === 1 &&
    !named.has(sample) &&
    [...tails.values()].length === pieces.length &&
    pieces.length > 1;
  if (named.size > 1 || allOther)
    throw named.size > 1
      ? sized(
          `${input.dxfName} names sizes ${[...named].join(', ')} in its block names; a RUL grades ONE base size (${rul.sample})`,
        )
      : refuse(
          `${input.dxfName} names size ${[...named].join(', ')} in its block names, but the RUL's sample size is ${rul.sample}`,
        );
  const declared = modelLabelsOf(raw).find((l) => l.key === 'sampleSize')?.value;
  if (declared && bareSize(declared) !== sample)
    throw refuse(
      `${input.dxfName} says SAMPLE SIZE: ${declared}, but the RUL's sample size is ${rul.sample}`,
    );
  const declaredTable = modelLabelsOf(raw)
    .find((l) => l.key === 'gradeRuleTable')
    ?.value?.trim();
  const warnings: string[] = [];
  // compared on their ASCII letters and digits: the two files of one export may use different
  // codepages, and CLO writes "Size Group 1" in the RUL but "Size_Group_1" in the DXF
  const ascii = (v: string) => v.replace(/[^0-9A-Za-z]+/g, '').toUpperCase();
  const key = (v: string) => ascii(v) || v.trim().toUpperCase();
  // CLO writes the EXPORT FILE's name as the DXF's grade rule table and the size group's name in
  // the RUL: the two never match by design, and the DXF's stops matching its own file the moment
  // the operator renames the pair. For a CLO table the name says nothing about the pairing; the
  // sample size, the size list and every used rule being defined (all checked here) do.
  const cloTable = /CLO/i.test(rul.author ?? '');
  if (declaredTable && key(declaredTable) !== key(rul.name) && !cloTable)
    throw refuse(
      `${input.dxfName} names grade rule table "${declaredTable}", but ${input.rulName} is "${rul.name}" — they are not one export`,
    );

  if (rul.rules.has(-1))
    throw refuse(
      `${input.rulName} defines rule -1, which DXF exporters write as "no rule" ("# -1") — which one is meant is not defined`,
    );

  // grades, piece by piece (all or nothing)
  const eps = RUL_SAME_PLACE_MM / units.mmPerUnit;
  // Two grades that land a point within "one place" of each other in every size are one grade:
  // which of them is taken cannot be seen in the result (RUL units).
  const alike = RUL_SAME_PLACE_MM / rul.mmPerUnit;
  const moveOf = (g: Grade): { dx: number; dy: number }[] | null => {
    const out: { dx: number; dy: number }[] = [];
    for (let si = 0; si < rul.sizes.length; si++) {
      let dx = 0;
      let dy = 0;
      for (const t of g) {
        const d = rul.rules.get(t.rule)?.[si];
        if (!d) return null;
        dx += t.w * d.dx;
        dy += t.w * d.dy;
      }
      out.push({ dx, dy });
    }
    return out;
  };
  const grades = pieces.map((p) =>
    gradePiece(
      p,
      eps,
      RUL_MARK_MAX_MM / units.mmPerUnit,
      RUL_SNAP_MM / units.mmPerUnit,
      `${input.dxfName} · ${p.block.name}`,
      (a, b) => {
        const A = rul.rules.get(a);
        const B = rul.rules.get(b);
        return (
          !!A &&
          !!B &&
          A.every((d, i) => Math.abs(d.dx - B[i].dx) <= alike && Math.abs(d.dy - B[i].dy) <= alike)
        );
      },
      (a, b) => {
        const A = moveOf(a);
        const B = moveOf(b);
        if (!A || !B) return A === B && a.map((t) => t.rule).join() === b.map((t) => t.rule).join();
        return A.every(
          (d, i) => Math.abs(d.dx - B[i].dx) <= alike && Math.abs(d.dy - B[i].dy) <= alike,
        );
      },
    ),
  );
  const used = new Set<number>();
  grades.forEach((g) => g.rules.forEach((r) => used.add(r)));
  if (!used.size)
    throw refuse(
      `${input.dxfName} carries no grade-rule numbers ("# n" texts at its points), so ${input.rulName} grades nothing`,
    );
  const missing = [...used].filter((r) => !rul.rules.has(r)).sort((a, b) => a - b);
  if (missing.length)
    throw refuse(
      `${input.dxfName} uses rule${missing.length > 1 ? 's' : ''} ${missing
        .slice(0, 8)
        .map((r) => `#${r}`)
        .join(
          ', ',
        )}${missing.length > 8 ? ` and ${missing.length - 8} more` : ''} that ${input.rulName} does not define`,
    );

  // RUL units → drawing units
  const k = rul.mmPerUnit / units.mmPerUnit;
  const rulUnits = rul.units === 'metric' ? 'METRIC (mm)' : 'ENGLISH (inch)';
  if (guessed) warnings.push(`the DXF does not say its units: read in the RUL's ${rulUnits}`);
  else if (Math.abs(k - 1) > 1e-9)
    warnings.push(
      `the DXF is in ${units.mmPerUnit} mm units (${units.evidence}), the RUL in ${rulUnits}: deltas converted`,
    );

  // piece names: the block name without the sample size tail
  const pieceName: Record<string, string> = {};
  const taken = new Set<string>();
  for (const p of pieces) {
    const parts = p.block.name.split('_');
    const stem =
      parts.length > 1 && bareSize(parts[parts.length - 1]) === sample
        ? parts.slice(0, -1).join('_')
        : p.block.name;
    if (taken.has(stem))
      throw refuse(
        `two blocks of ${input.dxfName} are the piece "${stem}" once the size is dropped`,
      );
    taken.add(stem);
    pieceName[p.block.name] = stem;
  }

  const generated = new Set(
    pieces.flatMap((p) => rul.sizes.map((z) => `${pieceName[p.block.name]}_${sizeNameToken(z)}`)),
  );
  const clash = raw.blockOrder.find(
    (b) => generated.has(b.name) && !pieces.some((p) => p.block.name === b.name),
  );
  if (clash)
    throw refuse(
      `${input.dxfName} already has a block "${clash.name}", the name a graded size would take`,
    );

  // ── the per-size drawing ──
  const T: [number, string][] = [];
  const E = (c: number, v: string) => T.push([c, v]);
  E(0, 'SECTION');
  E(2, 'HEADER');
  for (const [name, tags] of Object.entries(raw.header)) {
    if (guessed && name === '$INSUNITS') continue;
    E(9, name);
    for (const t of tags) E(t.code, t.value);
  }
  if (guessed) {
    E(9, '$INSUNITS');
    E(70, rul.units === 'metric' ? '4' : '1');
  }
  E(0, 'ENDSEC');
  const tables = sectionTags(dec.tok.tags, 'TABLES');
  if (tables) {
    E(0, 'SECTION');
    E(2, 'TABLES');
    // BLOCK_RECORD entries name the base blocks only: the copies do not need them to be read
    let skip = false;
    for (let i = 0; i < tables.length; i++) {
      const t = tables[i];
      if (t.code === 0 && t.value.trim() === 'TABLE') {
        const nm = tables[i + 1]?.code === 2 ? tables[i + 1].value.trim().toUpperCase() : '';
        skip = nm === 'BLOCK_RECORD';
      }
      if (!skip) E(t.code, t.value);
      if (t.code === 0 && t.value.trim() === 'ENDTAB') skip = false;
    }
    E(0, 'ENDSEC');
  }

  const sizes = rul.sizes;
  const pieceSet = new Set(pieces.map((p) => p.block.name));
  const emitEntity = (e: RawEntity, tags: [number, string][]) => {
    E(0, e.type);
    for (const [c, v] of tags) E(c, v);
  };
  E(0, 'SECTION');
  E(2, 'BLOCKS');
  // blocks that are not pieces (nested, anonymous) are copied once, as they are
  for (const b of raw.blockOrder) {
    if (pieceSet.has(b.name)) continue;
    E(0, 'BLOCK');
    E(8, b.layer);
    E(2, b.name);
    E(70, String(b.flags));
    E(10, fmt(b.base.x));
    E(20, fmt(b.base.y));
    E(30, '0.0');
    E(3, b.name);
    for (const e of b.entities) {
      emitEntity(e, tagsOut(e.tags, true));
      for (const c of e.children) emitEntity(c, tagsOut(c.tags, true));
      if (e.type === 'POLYLINE' || e.seqend) {
        E(0, 'SEQEND');
        E(8, e.layer);
      }
    }
    E(0, 'ENDBLK');
    E(8, b.layer);
  }
  let stillPieces = 0;
  const ungradedPieces: string[] = [];
  const pieceGrades: RulPieceGrade[] = [];
  pieces.forEach((p, pi) => {
    const g = grades[pi];
    const { cos, sin } = gradeAxes(p, `${input.dxfName} · ${p.block.name}`);
    // where each graded coordinate lands in each size, in mm (the same sum the block rewrite uses)
    const mm = units.mmPerUnit;
    const graded: RulGradedEntity[] = [];
    p.entities.forEach((m, e) => {
      if (m.kind !== 'chain' && m.kind !== 'point') return;
      graded.push({
        layer: m.layer,
        kind: m.kind,
        closed: m.closed,
        how: m.slots.map((_, k2) => g.how[e][k2] ?? 'still'),
        ruleIds: m.slots.map((_, k2) =>
          g.how[e][k2] === 'rule' ? g.of[e][k2]?.[0]?.rule ?? null : null,
        ),
        at: m.slots.map((s, k2) =>
          sizes.map((_, si) => {
            let dx = 0;
            let dy = 0;
            for (const t of g.of[e][k2] ?? []) {
              const d = rul.rules.get(t.rule)![si];
              dx += t.w * (d.dx * cos - d.dy * sin) * k;
              dy += t.w * (d.dx * sin + d.dy * cos) * k;
            }
            return { x: (s.x + dx) * mm, y: (s.y + dy) * mm };
          }),
        ),
      });
    });
    pieceGrades.push({
      piece: pieceName[p.block.name],
      blocks: sizes.map((z) => `${pieceName[p.block.name]}_${sizeNameToken(z)}`),
      entities: graded,
    });
    if (!g.rules.size) ungradedPieces.push(pieceName[p.block.name]);
    else if (g.still) stillPieces++;
    sizes.forEach((size, si) => {
      const tok = sizeNameToken(size);
      const name = `${pieceName[p.block.name]}_${tok}`;
      E(0, 'BLOCK');
      E(8, p.block.layer);
      E(2, name);
      E(70, String(p.block.flags & ~1)); // never anonymous
      E(10, fmt(p.block.base.x));
      E(20, fmt(p.block.base.y));
      E(30, '0.0');
      E(3, name);
      let wroteSize = false;
      p.entities.forEach((m, e) => {
        if (m.kind === 'rule') return; // the grade lives in the geometry now
        // the slots of this entity, per child (-1 = the entity's own tags)
        const move = new Map<string, number>();
        if (m.kind === 'chain' || m.kind === 'point')
          m.slots.forEach((s, k2) => {
            let dx = 0;
            let dy = 0;
            for (const t of g.of[e][k2] ?? []) {
              const d = rul.rules.get(t.rule)![si];
              dx += t.w * (d.dx * cos - d.dy * sin) * k;
              dy += t.w * (d.dx * sin + d.dy * cos) * k;
            }
            if (dx) move.set(`${s.child}:${s.xi}`, dx);
            if (dy) move.set(`${s.child}:${s.yi}`, dy);
          });
        const rewrite = (tags: Tag[], child: number): [number, string][] => {
          const out: [number, string][] = [];
          let inGroup = false;
          tags.forEach((t, ti) => {
            if (t.code === 102) {
              inGroup = t.value.trim().startsWith('{');
              return;
            }
            if (inGroup || HANDLE_CODES.has(t.code)) return;
            const mv = move.get(`${child}:${ti}`);
            if (mv !== undefined) {
              out.push([t.code, fmt(Number(t.value.trim()) + mv)]);
              return;
            }
            if (m.kind === 'label' && t.code === 1) {
              const l = labelOf(m.text ?? '');
              if (l && (l.key === 'SIZE' || l.key === 'SIZE NAME')) {
                wroteSize = true;
                out.push([1, `${t.value.slice(0, t.value.indexOf(':') + 1)} ${size}`]);
                return;
              }
            }
            out.push([t.code, t.value]);
          });
          return out;
        };
        emitEntity(m.raw, rewrite(m.raw.tags, -1));
        m.raw.children.forEach((c, ci) => emitEntity(c, rewrite(c.tags, ci)));
        if (m.raw.type === 'POLYLINE' || m.raw.seqend) {
          E(0, 'SEQEND');
          E(8, m.layer);
        }
      });
      if (!wroteSize) {
        // a block without a SIZE label: say the size where AAMA does (layer 1 text)
        const at = p.entities.find((m) => m.slots.length)?.slots[0] ?? { x: 0, y: 0 };
        E(0, 'TEXT');
        E(8, '1');
        E(10, fmt(at.x));
        E(20, fmt(at.y));
        E(30, '0.0');
        E(40, '0.25');
        E(1, `SIZE: ${size}`);
      }
      E(0, 'ENDBLK');
      E(8, p.block.layer);
    });
  });
  E(0, 'ENDSEC');

  E(0, 'SECTION');
  E(2, 'ENTITIES');
  for (const e of raw.entities) {
    const nm = e.type === 'INSERT' ? str(e.tags, 2) ?? '' : '';
    if (e.type === 'INSERT' && pieceSet.has(nm)) {
      for (const size of sizes) {
        const tags = tagsOut(e.tags, false).map(([c, v]): [number, string] =>
          c === 2 ? [2, `${pieceName[nm]}_${sizeNameToken(size)}`] : [c, v],
        );
        emitEntity(e, tags);
        for (const c of e.children) emitEntity(c, tagsOut(c.tags, false));
        if (e.seqend) {
          E(0, 'SEQEND');
          E(8, e.layer);
        }
      }
      continue;
    }
    // model-space text and loose entities stay; a grade-rule text there is meaningless now
    emitEntity(e, tagsOut(e.tags, false));
    for (const c of e.children) emitEntity(c, tagsOut(c.tags, false));
    if (e.type === 'POLYLINE' || e.seqend) {
      E(0, 'SEQEND');
      E(8, e.layer);
    }
  }
  E(0, 'ENDSEC');
  E(0, 'EOF');
  let text = '';
  for (const [c, v] of T) text += `${String(c).padStart(3)}\r\n${v}\r\n`;

  const tot = grades.reduce(
    (a, g) => ({
      ruled: a.ruled + g.ruled,
      interpolated: a.interpolated + g.interpolated,
      following: a.following + g.following,
      interior: a.interior + g.interior,
      still: a.still + (g.rules.size ? g.still : 0),
    }),
    { ruled: 0, interpolated: 0, following: 0, interior: 0, still: 0 },
  );
  if (ungradedPieces.length)
    warnings.push(
      `${ungradedPieces.length} piece${ungradedPieces.length > 1 ? 's' : ''} carr${ungradedPieces.length > 1 ? 'y' : 'ies'} no grade rule and ${ungradedPieces.length > 1 ? 'are' : 'is'} the same in every size: ${ungradedPieces.slice(0, 8).join(', ')}`,
    );
  if (tot.interpolated)
    warnings.push(
      `${tot.interpolated} curve point${tot.interpolated > 1 ? 's' : ''} without a rule graded by arc-length interpolation between the graded points around them — the source CAD may smooth a graded curve differently`,
    );
  if (tot.interior)
    warnings.push(
      `${tot.interior} internal point${tot.interior > 1 ? 's' : ''} without a source rule graded by mean-value position inside the layer-1 outline`,
    );
  if (tot.still)
    warnings.push(
      `${tot.still} point${tot.still > 1 ? 's' : ''} in ${stillPieces} graded piece${stillPieces > 1 ? 's' : ''} carry no rule and lie on no graded line: they stay as drawn in every size`,
    );
  for (const g of grades) warnings.push(...g.snapped);
  for (const w of rul.warnings) warnings.push(`${input.rulName}: ${w}`);
  return {
    text,
    sizes: [...sizes],
    sample: rul.sample,
    pieces: pieceName,
    blocks: pieces.flatMap((p) =>
      sizes.map((z) => `${pieceName[p.block.name]}_${sizeNameToken(z)}`),
    ),
    stats: {
      pieces: pieces.length,
      sizes: sizes.length,
      ...tot,
      ungradedPieces,
      rulesUsed: used.size,
    },
    warnings,
    grades: pieceGrades,
  };
}
