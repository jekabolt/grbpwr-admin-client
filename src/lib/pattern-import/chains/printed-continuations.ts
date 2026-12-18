import { apply } from '../adapters/raster/affine';
import { srcKey } from '../clean';
import type { GuardPage } from '../pieces/guard/pdf-ink';
import { visibleEdges } from '../pieces/source-visibility';
import type { Chain, ChainSet, IRPath, PtMm, Sheet } from '../types';
import { dist, polyLen, PtGrid } from './geom';
import { styleKey } from './link';

// Source coordinates on neighbouring tiles can differ by a few hundredths of a millimetre.
const SNAP = 0.025;
function endpointIndex<T>() {
  const grid = new PtGrid(SNAP);
  const items: { at: PtMm; value: T }[] = [];
  return {
    add(at: PtMm, value: T) {
      grid.add(items.length, at);
      items.push({ at, value });
    },
    near(at: PtMm) {
      const result: T[] = [];
      grid.near(at, SNAP, (id) => {
        if (dist(items[id].at, at) <= SNAP) result.push(items[id].value);
      });
      return result;
    },
  };
}

function aligned(a: PtMm, b: PtMm, c: PtMm) {
  return (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0.96 * dist(a, b) * dist(b, c);
}

/** Restore an unbranched printed run between two ends already assigned to the same size.
 * The search follows visible PDF edges. PDF paint-operation numbers never establish ownership. */
export function printedContinuations(
  set: ChainSet,
  sheet: Sheet,
  pages: GuardPage[],
  excludedRows: ReadonlySet<number> = new Set(),
  answers: NonNullable<ChainSet['assigned']> = [],
): ChainSet {
  const rows = set.classes.filter((c) => c.role === 'size' && c.chains.length);
  if (!pages.length || !rows.length) return set;
  const paths = new Map(sheet.paths.map((p) => [p.id, p]));
  const pens = sheet.styles.map(styleKey);
  const claims = new Map<number, Set<number>>();
  const assigned = new Map(answers.map(({ chain, classes }) => [chain, classes]));
  for (const { chain, classes } of answers) {
    for (const r of set.chains[chain]?.ranges ?? []) {
      const owners = claims.get(r.path) ?? new Set<number>();
      for (const owner of classes) owners.add(owner);
      claims.set(r.path, owners);
    }
  }
  for (const row of set.classes) {
    if (row.role === 'ignore' && !excludedRows.has(row.id)) continue;
    for (const id of row.chains)
      for (const r of set.chains[id]?.ranges ?? []) {
        const owners = claims.get(r.path);
        if (owners) owners.add(row.id);
        else claims.set(r.path, new Set([row.id]));
      }
  }
  type End = {
    chain: Chain;
    row: number;
    at: PtMm;
    inside: PtMm;
    pen: string;
    file: string;
    lengths: number[];
  };
  const anchors = endpointIndex<End>();
  const ends: End[] = [];
  for (const row of rows)
    for (const id of row.chains) {
      const chain = set.chains[id];
      if (!chain || chain.closed || chain.pts.length < 2) continue;
      const answer = assigned.get(id);
      if (answer && !answer.includes(row.id)) continue;
      const source = chain.ranges.map((r) => paths.get(r.path)).filter((p): p is IRPath => !!p);
      const pen = pens[chain.style],
        file = source[0]?.src.file;
      if (file === undefined || !pen || source.some((p) => p.src.file !== file)) continue;
      const lengths = source
        .filter((p) => p.pts.length === 2 && pens[p.style] === pen)
        .map((p) => dist(p.pts[0], p.pts[1]));
      if (!lengths.length) continue;
      for (const [at, inside] of [
        [chain.pts[0], chain.pts[1]],
        [chain.pts.at(-1)!, chain.pts.at(-2)!],
      ]) {
        const end = { chain, row: row.id, at, inside, pen, file, lengths };
        ends.push(end);
        anchors.add(at, end);
      }
    }
  if (!ends.length) return set;
  const index = endpointIndex<{ p: IRPath; next: PtMm }>();
  const candidates = sheet.paths.filter(
    (p) =>
      p.pts.length === 2 &&
      !p.closed &&
      !p.background &&
      !p.unknownPaint &&
      !p.unknownFill &&
      sheet.styles[p.style]?.strokeRgb &&
      !sheet.styles[p.style].fill &&
      !sheet.styles[p.style].dash?.length,
  );
  const visible = new Set<string>();
  type Partial = { a: PtMm; b: PtMm; lo: number; hi: number; pen: string; file: string };
  const partial = endpointIndex<Partial>();
  for (const pg of pages)
    for (const st of pg.strokes) {
      if (st.pts.length !== 2 || st.background || st.masks?.length || !st.clip) continue;
      const span = visibleEdges(st.pts, st.clip, false);
      if (span === true) visible.add(srcKey(st.src));
      else if (span?.length) {
        const [a, b] = st.pts.map((p) => apply(pg.pose.toSheet, p.x, p.y));
        const [lo, hi] = span[0],
          style = pg.styles[st.style];
        if (!style) continue;
        partial.add(a, { a, b, lo, hi, pen: styleKey(style), file: st.src.file });
        partial.add(b, {
          a: b,
          b: a,
          lo: 1 - hi,
          hi: 1 - lo,
          pen: styleKey(style),
          file: st.src.file,
        });
      }
    }
  for (const p of candidates) {
    const [a, b] = p.pts;
    if (!visible.has(srcKey(p.src))) {
      // A crossing stroke can be clipped on both tiles. Require full coverage by copies.
      const copy = partial
        .near(a)
        .filter((s) => s.file === p.src.file && s.pen === pens[p.style] && dist(s.b, b) <= SNAP);
      let end = 0;
      for (const s of copy.sort((u, v) => u.lo - v.lo))
        if (s.lo <= end + 1e-8) end = Math.max(end, s.hi);
      if (end < 1 - 1e-8) continue;
    }
    index.add(a, { p, next: b });
    index.add(b, { p, next: a });
  }
  const additions = new Map<number, Chain[]>();
  let count = 0;
  for (const start of ends) {
    if (anchors.near(start.at).filter((e) => e.file === start.file).length !== 1) continue;
    const pts = [start.at],
      ranges: Chain['ranges'] = [];
    const seen = new Set<number>();
    let prior = start.inside,
      at = start.at;
    while (true) {
      const choices = index
        .near(at)
        .filter((e) => e.p.src.file === start.file && aligned(prior, at, e.next));
      if (choices.length !== 1) break;
      const { p, next } = choices[0];
      if (
        index
          .near(next)
          .filter(
            (e) =>
              e.p.src.file === start.file &&
              aligned(e.next, next, { x: next.x + (next.x - at.x), y: next.y + (next.y - at.y) }),
          ).length !== 1
      )
        break;
      if (
        seen.has(p.id) ||
        pens[p.style] !== start.pen ||
        (p.printedSize && p.printedSize !== rows.find((r) => r.id === start.row)?.sizeLabel)
      )
        break;
      const owners = claims.get(p.id);
      if (owners && (owners.size !== 1 || !owners.has(start.row))) break;
      const length = dist(p.pts[0], p.pts[1]);
      if (!start.lengths.some((n) => Math.abs(n - length) <= SNAP + 0.02 * length)) break;
      seen.add(p.id);
      ranges.push({ path: p.id, from: 0, to: 1 });
      pts.push(next);
      prior = at;
      at = next;
      const found = anchors.near(at).filter((e) => e.file === start.file);
      if (!found.length) continue;
      const dest = found[0];
      if (
        found.length === 1 &&
        dest.row === start.row &&
        dest.pen === start.pen &&
        dest.chain.id > start.chain.id &&
        aligned(prior, at, dest.inside) &&
        ranges.every((r) => {
          const p = paths.get(r.path)!;
          const n = dist(p.pts[0], p.pts[1]);
          return dest.lengths.some((m) => Math.abs(m - n) <= SNAP + 0.02 * n);
        })
      ) {
        const extra: Chain = {
          id: set.chains.length + count++,
          pts,
          ranges,
          style: start.chain.style,
          closed: false,
          motif: null,
          lengthMm: polyLen(pts),
        };
        const list = additions.get(start.row);
        if (list) list.push(extra);
        else additions.set(start.row, [extra]);
      }
      break;
    }
  }
  if (!count) return set;
  return {
    ...set,
    chains: [...set.chains, ...[...additions.values()].flat().sort((a, b) => a.id - b.id)],
    classes: set.classes.map((c) => {
      const extra = additions.get(c.id);
      return extra
        ? {
            ...c,
            chains: [...c.chains, ...extra.map((ch) => ch.id)],
            totalLengthMm: c.totalLengthMm + extra.reduce((s, ch) => s + ch.lengthMm, 0),
          }
        : c;
    }),
  };
}
