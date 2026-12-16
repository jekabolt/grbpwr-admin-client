// sizes/ — size-class recovery for every encoding, one output shape (F3; detection shared with F5).
//
//   encoding        identity of a size line           order (rank 0 = smallest)
//   file-per-size   source file                       label order (file name) else nesting
//   ocg             optional-content group name       label order
//   declared-dash   declared dash pattern (3 % tol.)  nesting order in bundles + inside vote
//   text-label      nearest size token ("44") text     label order
//   subpath-dash /  look (rhythm, decorations,        nesting order in bundles + inside vote
//   separate-dash   stroke) aligned across bundles
//
// Every encoding ends the same way: chains → rank, the SHARED parts of size lines (a stretch drawn
// once in the style of one size where the other sizes have landed on it) split off as common,
// bundles cut to ≤ n and written rank-ordered, evidence + confidence per class, ambiguities for the
// operator. Labels come from the encoding itself (OCG, file, text near lines) or from a size run
// found in the text with the same count.
import type {
  Bundle,
  Chain,
  ChainAmbiguity,
  ClassEvidence,
  IRText,
  PtMm,
  Sheet,
  SizeEncoding,
  Style,
} from 'lib/pattern-import/types';

import { BUNDLE, crossSections, splitSection, type CrossSection } from '../chains/bundles';
import { clusterLooks, dashCluster } from '../chains/classify';
import { normDash } from '../chains/link';
import { dist, endTangent, PtGrid, resample, SegGrid, segNearest } from '../chains/geom';
import { cosine, describeSig, type Signature } from '../chains/motif';
import { type Group } from './align';
import { ranksFromCoords, seriate } from './seriate';
import { CORNER, closeCorners, type CornerMark, type CornerWall } from './corners';
import { overlayShare, type OverlayLines } from './overlay';
import { rankAlikeNests } from './alike-nests';
import { sharedCutOutlines } from './shared-cut';
import { adoptDashTrains, rankRhythms } from './dash-train';
import { bridgeSameRank, landEnds, type Landing } from './land';
import { legendIdentity, type LegendIdentity } from './legend-id';
import { bracketedPenRanks } from './bracketed-pen';
import { LABEL_FRAME_WHY, labelFrames } from './label-frame';
import { textLabelLookOrder } from './look-order';
import { ladderMarkMoves, ocgLookMoves, type OcgLookMove } from './ocg-ladder';
import { parseSizeToken, runsInText, runsInTokens, type TextRun } from './tokens';

export type RecoverInput = {
  previousPenRead?: boolean;
  sheet: Sheet;
  chains: Chain[];
  sigs: Signature[];
  furniture: (string | null)[];
  /** Op-linked chains (≥ 2 subpaths of one operation): tells subpath-dash from separate-dash. */
  opLinked: boolean[];
  /** Known size count (operator / previous stage). */
  sizeCount?: number;
  /** Texts outside the sheet (instruction pages) — size runs live there. */
  extraTexts?: string[];
  /** File names by FileId (file-per-size labels). */
  fileNames?: Map<string, string>;
};

export type SizeClassOut = {
  rank: number;
  label: string | null;
  chains: number[];
  evidence: ClassEvidence[];
  confidence: number;
  looks: string[];
};

export type RecoverOut = {
  encoding: SizeEncoding;
  n: number;
  sizes: SizeClassOut[];
  /** Chain id → rank for size chains. */
  rankOf: Map<number, number>;
  common: number[];
  /** Common pieces split off size chains: new chain id → rank whose style drew it. */
  sharedFrom: Map<number, number>;
  internal: number[];
  notches: number[];
  ignore: { id: number; why: string }[];
  orphans: number[];
  bundles: Bundle[];
  ambiguities: ChainAmbiguity[];
  /** Chains, possibly extended by splits (ids = indices). */
  chains: Chain[];
  runEvidence: string[];
  diag: Record<string, unknown>;
  /** MOOD Ф2: corners closed by a size's own stub / ramps / extended edges, as derived walls. */
  cornerWalls: CornerWall[];
  bracketedOutlines?: { chain: number; label: string }[];
};

/** Keyed fragments form a loop when their ends pair uniquely at the
 * spacing of the printed motif. Every other fragment must retain its own key rank. */
export function keyedFragmentLoop(chain: number, peers: readonly Chain[], gap: number): boolean {
  const start = peers.find((c) => c.id === chain);
  if (!start || start.closed || !(gap > 0)) return false;
  const ends = peers
    .filter((c) => !c.closed)
    .flatMap((c) => [
      { id: c.id, side: 0, p: c.pts[0] },
      { id: c.id, side: 1, p: c.pts[c.pts.length - 1] },
    ]);
  const mate = (a: (typeof ends)[number]) => {
    const hits = ends.filter(
      (b) => b.id !== a.id && Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) <= gap,
    );
    return hits.length === 1 ? hits[0] : undefined;
  };
  const first = ends.find((e) => e.id === chain)!;
  const visited = new Set<number>();
  let at = first;
  while (!visited.has(at.id)) {
    visited.add(at.id);
    const next = mate(at);
    if (!next || mate(next) !== at) return false;
    at = ends.find((o) => o.id === next.id && o.side !== next.side)!;
  }
  return at === first && visited.size >= 3;
}

/** A PDF key may paint a long dash row as a patterned centre between equal solid caps.
 * The cap under the label locates the row; the middle stroke declares its rhythm. */
export function cappedLegendSample(
  cap: Chain,
  chains: Chain[],
  styles: ReadonlyMap<number, Style>,
): Chain | undefined {
  const paint = styles.get(cap.style);
  if (!paint || paint.dash?.some((x) => x > 0) || cap.pts.length !== 2 || cap.closed) return;
  const [a, b] = cap.pts;
  const length = dist(a, b);
  if (!length) return;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const along = (p: PtMm) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  const across = (p: PtMm) => Math.abs((p.y - a.y) * ux - (p.x - a.x) * uy);
  const row = chains.filter((c) => {
    if (c === cap || c.closed || c.pts.length !== 2) return false;
    const style = styles.get(c.style);
    return (
      style !== undefined &&
      style.clip === paint.clip &&
      style.widthMm === paint.widthMm &&
      style.layer === paint.layer &&
      String(style.strokeRgb) === String(paint.strokeRgb) &&
      c.pts.every((p) => across(p) <= 0.02)
    );
  });
  const matches = row.filter((c) => {
    const dash = styles.get(c.style)?.dash;
    if (!dash?.some((x) => x > 0) || c.lengthMm < 2 * length) return false;
    const [start, end] = c.pts.map(along).sort((x, y) => x - y);
    if (start < length - 0.02 || start - length > length / 2) return false;
    return row.some((tail) => {
      if (tail.style !== cap.style || Math.abs(tail.lengthMm - length) > 0.02) return false;
      const gap = Math.min(...tail.pts.map(along)) - end;
      return gap >= -0.02 && gap <= length / 2;
    });
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function lenOf(chains: Chain[], ids: Iterable<number>) {
  let L = 0;
  for (const i of ids) L += chains[i].lengthMm;
  return L;
}

/** Signed total turning (rad) of a polyline — > 0 turns left (counter-clockwise). */
function turning(pts: PtMm[]): number {
  let t = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const ax = pts[i].x - pts[i - 1].x;
    const ay = pts[i].y - pts[i - 1].y;
    const bx = pts[i + 1].x - pts[i].x;
    const by = pts[i + 1].y - pts[i].y;
    t += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  }
  return t;
}

/** Texts that are size tokens, with the nearest chain within `maxMm`. */
function tokenHits(texts: IRText[], chains: Chain[], ok: boolean[], maxMm: number) {
  const grid = new SegGrid(8);
  chains.forEach((c, i) => {
    if (ok[i]) grid.addPolyline(i, c.pts);
  });
  const out: { text: IRText; label: string; value: number; chain: number; d: number }[] = [];
  for (const t of texts) {
    const tok = parseSizeToken(t.text, true);
    if (!tok) continue;
    const c = { x: (t.bbox.minX + t.bbox.maxX) / 2, y: (t.bbox.minY + t.bbox.maxY) / 2 };
    let best = maxMm;
    let bi = -1;
    grid.near(c, maxMm, (ci, si) => {
      const r = segNearest(c, chains[ci].pts[si], chains[ci].pts[si + 1]);
      if (r.d < best) {
        best = r.d;
        bi = ci;
      }
    });
    if (bi >= 0) out.push({ text: t, label: tok.label, value: tok.value, chain: bi, d: best });
  }
  return out;
}

export function recoverSizes(inp: RecoverInput): RecoverOut {
  const { sheet, sigs, furniture } = inp;
  const chains = inp.chains.slice();
  const styles = new Map<number, Style>(sheet.styles.map((s) => [s.id, s]));
  const ambiguities: ChainAmbiguity[] = [];
  const diag: Record<string, unknown> = {};
  const N0 = chains.length;
  const cand = chains.map((c, i) => !furniture[i] && c.lengthMm >= 8);
  const blockers = chains.map((_, i) => !furniture[i]);
  const totalCand = lenOf(
    chains,
    chains.map((_, i) => i).filter((i) => cand[i]),
  );

  // ── looks and a first bundle pass over every line ───────────────────────────────────────────
  const looks = clusterLooks(chains, sigs, cand);
  const nLooks = looks.centroids.length;
  const xsA = crossSections(chains, cand, cand);
  const wideShare = chains.map((_, i) => (xsA.samples[i] ? xsA.wide[i] / xsA.samples[i] : 0));
  const lookLen = new Array(nLooks).fill(0);
  const lookBundled = new Array(nLooks).fill(0);
  chains.forEach((c, i) => {
    const l = looks.look[i];
    if (l < 0) return;
    lookLen[l] += c.lengthMm;
    lookBundled[l] += c.lengthMm * wideShare[i];
  });
  const inBigLen = (i: number) => chains[i].lengthMm * wideShare[i];
  const lookDesc = (l: number) => {
    let best = -1;
    let bl = 0;
    chains.forEach((c, i) => {
      if (looks.look[i] === l && c.lengthMm > bl) {
        bl = c.lengthMm;
        best = i;
      }
    });
    return best >= 0 ? describeSig(sigs[best]) : '?';
  };

  // ── encoding ────────────────────────────────────────────────────────────────────────────────
  const fileLen = new Map<string, number>();
  const layerLen = new Map<string, number>();
  const pathFile = new Map(sheet.paths.map((p) => [p.id, p.src.file]));
  chains.forEach((c, i) => {
    if (!cand[i]) return;
    const f = pathFile.get(c.ranges[0]?.path ?? -1) ?? '';
    fileLen.set(f, (fileLen.get(f) ?? 0) + c.lengthMm);
    const layer = styles.get(c.style)?.layer;
    if (layer) layerLen.set(layer, (layerLen.get(layer) ?? 0) + c.lengthMm);
  });
  const sizeLayers = [...layerLen.entries()].filter(
    ([name, L]) => parseSizeToken(name, true) && L >= 0.02 * totalCand,
  );
  const bigFiles = [...fileLen.entries()].filter(([, L]) => L >= 0.05 * totalCand);
  // declared dashes among candidates
  const dashed = chains
    .map((c, i) => ({ i, st: styles.get(c.style) }))
    .filter(({ i, st }) => cand[i] && st?.dash && st.dash.some((v) => v > 0.01));
  const dclAll = dashCluster(
    dashed.map(({ i, st }) => ({ dash: st!.dash!, len: chains[i].lengthMm })),
  );
  diag.dashClusters = dclAll.map(
    (c) => `${c.rep.map((v) => v.toFixed(2)).join('/')}:${(c.len / 1000).toFixed(2)}m`,
  );
  const dclusters = dclAll.filter((c) => c.len >= Math.max(600, 0.015 * totalCand));
  const allTexts = sheet.texts;
  const hits0 = tokenHits(allTexts, chains, cand, 6);
  // labels ALONG long lines (r4454) vs labels next to short sample strokes (a legend: viola p29)
  const onLine = hits0.filter((h) => chains[h.chain].lengthMm >= 150);
  const rawLegend = alignedLegend(legendEndHits(allTexts, chains, cand), chains);
  const legendHits0 = rawLegend.map((hit) => {
    const sample = cappedLegendSample(chains[hit.chain], chains, styles);
    return sample ? { ...hit, chain: sample.id } : hit;
  });
  const hitRun = labelRun(onLine, 2);
  let hits = onLine.filter((h) => hitRun.has(h.label));
  {
    // labels along lines are spread over the sheet; a cluster in one corner is a table or legend
    const cells = new Set(
      hits.map((h) => `${Math.floor(h.text.anchor.x / 150)},${Math.floor(h.text.anchor.y / 150)}`),
    );
    if (cells.size < 3) hits = [];
  }
  const texts = [...allTexts.map((t) => t.text), ...(inp.extraTexts ?? [])];
  const runs: TextRun[] = [...runsInText(texts), ...runsInTokens(allTexts.map((t) => t.text))];
  /** The sheet's printed run whose labels sit next to its lines (≥ 3): a size count to keep. */
  let linesRun: TextRun | null = null;
  {
    // an even step among PIECE NUMBERS is not a size run (polupalto: pieces 1, 7 and 13 print their
    // number on their own outline; the lines are labelled 44 … 54 and the sheet says «44−54»): a
    // run along lines loses to the printed run whose labels the lines carry best (≥ 3 of them
    // next to lines) when the two share no label
    const near = new Set(hits0.map((h) => h.label));
    const support = (r: TextRun) => r.labels.filter((l) => near.has(l)).length;
    // the SHEET's own runs: instruction pages count sewing steps too («3 bis 10»)
    const best = runsInText(allTexts.map((t) => t.text))
      .filter((r) => r.labels.length >= 3)
      // fully carried runs first («44−54» by 2: every label next to a line), then the most labels
      .sort(
        (a, b) =>
          support(b) / b.labels.length - support(a) / a.labels.length || support(b) - support(a),
      )[0];
    if (best && support(best) >= 3) linesRun = best;
    if (
      hits.length &&
      best &&
      support(best) >= 3 &&
      ![...hitRun].some((l) => best.labels.includes(l))
    ) {
      diag.labelRunDropped = [...hitRun];
      hits = hits0.filter((h) => best.labels.includes(h.label));
    }
  }
  // the legend's labels: a run among the sample labels — or, when some samples are not chains
  // (reef draws S and 3XL as loose marks), the size run the file states that holds them all
  let legendRun = labelRun(legendHits0, 1, 2);
  {
    // compare by value: the key spells "2XL", the run "XS to 5XL" expands to "XXL" — a paired
    // size («4/6», value 4) is never the single size of its lower half («4»)
    const keyOf = (l: string) => {
      const t = parseSizeToken(l, true);
      return t ? `${t.kind}${t.value}${t.paired ? 'p' : ''}` : l;
    };
    const spelling = new Map<string, string>();
    for (const h of legendHits0) spelling.set(keyOf(h.label), h.label);
    const stated = runs
      .filter((r) => r.labels.length >= 3 && (r.keyword || r.kind === 'legend'))
      .filter((r) => {
        const inRun = r.labels.filter((l) => spelling.has(keyOf(l))).length;
        // a hole of the run (a key entry with no sample) is no sample: count the labels that have one
        const sampled = [...legendRun].filter((l) => spelling.has(keyOf(l))).length;
        return inRun >= 3 && inRun > sampled && inRun >= spelling.size - 2;
      })
      .sort((a, b) => b.labels.length - a.labels.length)[0];
    if (stated) legendRun = new Set(stated.labels.map((l) => spelling.get(keyOf(l)) ?? l));
  }
  const legendHits = legendHits0.filter((h) => legendRun.has(h.label));
  // the key as read: one sample per label (probe / legend UI: where it is, how far from its label)
  diag.legendSamples = legendHits.map((h) => ({
    label: h.label,
    chain: h.chain,
    d: +h.d.toFixed(2),
    at: h.text.anchor,
    look: sigs[h.chain] ? describeSig(sigs[h.chain]) : '?',
    period: sigs[h.chain]?.period ?? null,
    beads: beadModes(sigs[h.chain]?.beadHist ?? null),
  }));
  const hitLabels = new Map<string, number>();
  for (const h of hits) hitLabels.set(h.label, (hitLabels.get(h.label) ?? 0) + 1);

  // colour groups among line work: saturated colours (and at most one dark ink) each carrying
  // ≥ 3 % of the candidate length
  const colourLen = new Map<string, { rgb: [number, number, number]; len: number }>();
  chains.forEach((c, i) => {
    if (!cand[i]) return;
    const rgb = styles.get(c.style)?.strokeRgb;
    if (!rgb) return;
    const k = colourKey(rgb);
    const e = colourLen.get(k) ?? { rgb: rgb as [number, number, number], len: 0 };
    e.len += c.lengthMm;
    colourLen.set(k, e);
  });
  const colourGroups: { rgb: [number, number, number]; members: Set<string>; len: number }[] = [];
  for (const [k, e] of [...colourLen].sort((a, b) => b[1].len - a[1].len)) {
    const g = colourGroups.find((x) => rgbDist(x.rgb, e.rgb) < 36);
    if (g) {
      g.members.add(k);
      g.len += e.len;
    } else colourGroups.push({ rgb: e.rgb, members: new Set([k]), len: e.len });
  }
  {
    const big = colourGroups.filter((g) => g.len >= 0.03 * totalCand);
    const saturated = big.filter((g) => Math.max(...g.rgb) - Math.min(...g.rgb) >= 60);
    colourGroups.length = 0;
    if (saturated.length >= 2)
      colourGroups.push(...big.filter((g) => saturated.includes(g) || Math.max(...g.rgb) < 110));
  }
  diag.colours = colourGroups.map((g) => `${g.rgb.join(',')}:${(g.len / 1000).toFixed(1)}m`);

  let encoding: SizeEncoding;
  // unit per chain: the identity hint the alignment works with
  const unit = new Array(chains.length).fill(-1);
  let unitNames: string[] = [];
  let unitEvidence: ClassEvidence[][] = [];
  let labelOrderKnown = false;
  if (bigFiles.length >= 2) {
    encoding = 'file-per-size';
    unitNames = bigFiles.map(([f]) => f);
    unitEvidence = bigFiles.map(([f]) => [
      { kind: 'file', file: f, label: inp.fileNames?.get(f) ?? f },
    ]);
    chains.forEach((c, i) => {
      if (!cand[i]) return;
      unit[i] = unitNames.indexOf(pathFile.get(c.ranges[0]?.path ?? -1) ?? '');
    });
    labelOrderKnown = bigFiles.every(([f]) => !!fileSizeLabel(inp.fileNames?.get(f) ?? ''));
  } else if (sizeLayers.length >= 3) {
    encoding = 'ocg';
    unitNames = sizeLayers.map(([n]) => n);
    unitEvidence = unitNames.map((name) => [{ kind: 'ocg', name }]);
    chains.forEach((c, i) => {
      if (!cand[i]) return;
      unit[i] = unitNames.indexOf(styles.get(c.style)?.layer ?? '');
    });
    labelOrderKnown = true;
  } else if (colourGroups.length >= 3) {
    // line colour per size (leonie). Colour is NOT identity: one size may borrow another's colour
    // on some tiles and black carries text too — ranks still come from nesting, colour is the hint.
    encoding = 'color';
    unitNames = colourGroups.map((g) => `rgb(${g.rgb.join(',')})`);
    unitEvidence = colourGroups.map((g) => [{ kind: 'color', rgb: g.rgb }]);
    chains.forEach((c, i) => {
      if (!cand[i]) return;
      const rgb = styles.get(c.style)?.strokeRgb;
      if (!rgb) return;
      unit[i] = colourGroups.findIndex((g) => g.members.has(colourKey(rgb)));
    });
  } else if (dclusters.length >= 2) {
    encoding = 'declared-dash';
    unitNames = dclusters.map((c) => `dash ${c.rep.map((v) => v.toFixed(2)).join('/')}`);
    unitEvidence = dclusters.map((c) => [{ kind: 'declared-dash', dash: c.rep }]);
    dclusters.forEach((c, u) => {
      for (const m of c.members) unit[dashed[m].i] = u;
    });
  } else if (hitLabels.size >= 3 && hits.length >= 3 * hitLabels.size) {
    encoding = 'text-label';
  } else {
    // rhythm: which looks are size lines = the ones that live in bundles
    let opL = 0;
    let allL = 0;
    chains.forEach((_, i) => {
      if (!cand[i]) return;
      allL += inBigLen(i);
      if (inp.opLinked[i]) opL += inBigLen(i);
    });
    const opShare = opL / Math.max(1, allL);
    encoding = opShare >= 0.5 ? 'subpath-dash' : 'separate-dash';
  }
  diag.encoding = encoding;

  // size-coded looks (for rhythm / text-label, and to admit an undeclared solid size in declared)
  const sizeLook = new Array(nLooks).fill(false);
  const notSize = new Set<number>();
  for (let l = 0; l < nLooks; l++)
    sizeLook[l] = lookLen[l] >= 300 && lookBundled[l] / lookLen[l] >= 0.35;
  if (encoding === 'subpath-dash' || encoding === 'separate-dash' || encoding === 'text-label') {
    unitNames = [];
    unitEvidence = [];
    const map = new Map<number, number>();
    for (let l = 0; l < nLooks; l++)
      if (sizeLook[l]) {
        map.set(l, unitNames.length);
        unitNames.push(lookDesc(l));
        let motif: number[] | null = null;
        chains.forEach((c, i) => {
          if (!motif && looks.look[i] === l && c.motif) motif = c.motif;
        });
        unitEvidence.push(motif ? [{ kind: 'recovered-motif', motif }] : []);
      }
    chains.forEach((_, i) => {
      const l = looks.look[i];
      if (cand[i] && l >= 0 && map.has(l)) unit[i] = map.get(l)!;
    });
  } else if (encoding === 'declared-dash') {
    // a look that is not a declared dash but runs beside declared size lines is one more size
    // (robe: 5 dashes + 1 solid; reef: 4 dashes + chevrons, zigzag-with-rings, dots … drawn as geometry)
    const declaredSet = new Set(chains.map((_, i) => i).filter((i) => unit[i] >= 0));
    const declaredWidths = [
      ...new Set(
        [...declaredSet].map((i) => +(styles.get(chains[i].style)?.widthMm ?? 0).toFixed(2)),
      ),
    ];
    const share: string[] = [];
    for (let l = 0; l < nLooks; l++) {
      const members = chains.map((_, i) => i).filter((i) => looks.look[i] === l && unit[i] < 0);
      const memberLen = lenOf(chains, members);
      if (memberLen < 800 || memberLen < 0.5 * lookLen[l]) continue;
      const memberSet = new Set(members);
      let declaredNeighbours = 0;
      let samples = 0;
      for (const x of xsA.sections) {
        if (!memberSet.has(x.from)) continue;
        samples++;
        const k = x.lanes.findIndex((ln) => ln.includes(x.from));
        const nb = [x.lanes[k - 1], x.lanes[k + 1]].filter(Boolean).flat();
        if (nb.some((c) => declaredSet.has(c))) declaredNeighbours++;
      }
      const sh = samples ? declaredNeighbours / samples : 0;
      share.push(`${lookDesc(l)}:${sh.toFixed(2)}/${samples}`);
      if (declaredNeighbours < 10 || sh < 0.2) continue;
      // a plain solid beside the sizes is a size only when drawn with the size lines' pen (robe:
      // 46 = solid 0.42 like the dashes; the 0.35 outline next to it is the common edge)
      const sig0 = sigs[members[0]];
      if (sig0?.solid && !Object.values(sig0.decorPer10).some((v) => v > 0.3)) {
        const w = sig0.backbone?.widthMm ?? 0;
        if (!declaredWidths.some((dw) => Math.abs(dw - w) <= 0.03)) continue;
      }
      const u = unitNames.length;
      unitNames.push(lookDesc(l));
      unitEvidence.push(
        sigs[members[0]]?.motif
          ? [{ kind: 'recovered-motif', motif: sigs[members[0]].motif! }]
          : [],
      );
      for (const i of members) if (cand[i]) unit[i] = u;
    }
    diag.besideDeclared = share;
  }
  if (encoding === 'subpath-dash' || encoding === 'separate-dash') {
    // a look that sits right beside ITSELF wherever it is bundled is not a size: grain arrows
    // (shaft + barbs), quilting / topstitch rows, double fold marks (palto, zhaket: w0.25)
    const pre = crossSections(
      chains,
      chains.map((_, i) => cand[i] && unit[i] >= 0),
      blockers,
    ).sections;
    const selfAdj = new Array(unitNames.length).fill(0);
    const otherAdj = new Array(unitNames.length).fill(0);
    const seen = new Array(unitNames.length).fill(0);
    for (const x of pre) {
      const u = unit[x.from];
      if (u < 0) continue;
      const k = x.lanes.findIndex((ln) => ln.includes(x.from));
      seen[u]++;
      const nb = [x.lanes[k - 1], x.lanes[k + 1]].filter(Boolean);
      const nu = nb.map((ln) => majorityUnit(ln, unit, chains));
      if (nu.includes(u)) selfAdj[u]++;
      if (nu.some((v) => v >= 0 && v !== u)) otherAdj[u]++;
    }
    // …and never beside another size look (two sizes drawn alike still meet the others)
    const keep = unitNames.map(
      (_, u) => !(seen[u] >= 20 && selfAdj[u] / seen[u] >= 0.8 && otherAdj[u] / seen[u] < 0.1),
    );
    diag.selfAdjacency = unitNames.map(
      (nm, u) =>
        `${nm}:${(selfAdj[u] / Math.max(1, seen[u])).toFixed(2)}/${(otherAdj[u] / Math.max(1, seen[u])).toFixed(2)}/${seen[u]}`,
    );
    if (keep.some((k) => !k)) {
      diag.selfBundledLooks = unitNames
        .map((nm, u) => (keep[u] ? '' : `${nm}:${(selfAdj[u] / seen[u]).toFixed(2)}`))
        .filter(Boolean);
      const remap = new Map<number, number>();
      const names: string[] = [];
      const evs: ClassEvidence[][] = [];
      unitNames.forEach((nm, u) => {
        if (!keep[u]) return;
        remap.set(u, names.length);
        names.push(nm);
        evs.push(unitEvidence[u]);
      });
      for (let i = 0; i < unit.length; i++)
        if (unit[i] >= 0) {
          const v = remap.get(unit[i]);
          unit[i] = v === undefined ? -1 : v;
          if (v === undefined) notSize.add(i);
        }
      unitNames = names;
      unitEvidence = evs;
    }
  }
  // ── legend identity: the drawing's own key names the line groups ─────────────────────────────
  const legendKey = [...legendRun]
    .map((l) => parseSizeToken(l, true)!)
    .sort((a, b) => a.value - b.value)
    .map((t) => t.label);
  let legendId: LegendIdentity | null = null;
  const unranked = new Set<number>(); // size lines the key does not name: ranked by neighbours
  if (
    (encoding === 'declared-dash' || encoding === 'subpath-dash' || encoding === 'separate-dash') &&
    legendKey.length >= 3 &&
    legendHits.length >= 3
  ) {
    // only lines that could be size lines: the units found so far, declared dashes, bundled looks
    const eligible = chains.map(
      (c, i) =>
        cand[i] &&
        !notSize.has(i) &&
        (unit[i] >= 0 ||
          !!styles.get(c.style)?.dash?.some((v) => v > 0.01) ||
          (looks.look[i] >= 0 && sizeLook[looks.look[i]])),
    );
    const lid = legendIdentity(
      chains,
      sigs,
      eligible,
      styles,
      looks.look,
      (i) => describeSig(sigs[i]),
      legendHits,
      legendKey,
    );
    const before = lenOf(
      chains,
      chains.map((_, i) => i).filter((i) => cand[i] && unit[i] >= 0),
    );
    const got = lid ? lid.label.reduce((a, k, i) => a + (k >= 0 ? chains[i].lengthMm : 0), 0) : 0;
    const distinct = lid ? lid.matched.filter((m) => m.length).length : 0;
    diag.legendIdentity = lid
      ? {
          matched: lid.matched.map(
            (m, k) =>
              `${legendKey[k]}=${m.map((x) => `${x.group}(${(x.lengthMm / 1000).toFixed(1)}m ${x.score})`).join('+') || '∅'}`,
          ),
          unmatched: lid.unmatched.map(
            (u) => `${u.group} ${(u.lengthMm / 1000).toFixed(1)}m best ${u.best} ${u.score}`,
          ),
          coverage: +(got / Math.max(1, before)).toFixed(2),
        }
      : null;
    if (lid && distinct >= Math.max(3, Math.ceil(legendKey.length / 2)) && got >= 0.4 * before) {
      legendId = lid;
      for (let i = 0; i < chains.length; i++) {
        if (!cand[i]) continue;
        if (lid.label[i] >= 0) unit[i] = lid.label[i];
        else {
          if (unit[i] >= 0 && !notSize.has(i)) unranked.add(i);
          unit[i] = -1;
        }
      }
      unitNames = legendKey.slice();
      unitEvidence = legendKey.map((_, k) => {
        const ev: ClassEvidence[] = [];
        const ch = chains.findIndex((_, i) => lid.label[i] === k);
        const d = ch >= 0 ? styles.get(chains[ch].style)?.dash : null;
        if (ch >= 0 && d && d.some((v) => v > 0.01))
          ev.push({ kind: 'declared-dash', dash: normDash(d) });
        else if (ch >= 0 && sigs[ch]?.motif)
          ev.push({ kind: 'recovered-motif', motif: sigs[ch].motif! });
        return ev;
      });
      // R7: keys whose samples agree in rhythm, element order AND dot size: only nesting tells
      // their lines apart — one evidence, so the operator is asked (D3)
      const askedPair = new Set<string>();
      lid.perKey.forEach((pk, k) => {
        if (!pk.nestingOnly || !lid.matched[k].length) return;
        for (const t of pk.alike) {
          const pair = [Math.min(k, t), Math.max(k, t)].join(',');
          if (askedPair.has(pair)) continue;
          askedPair.add(pair);
          const [a, b] = [Math.min(k, t), Math.max(k, t)];
          ambiguities.push({
            kind: 'class-merge',
            message: `${legendKey[a]} and ${legendKey[b]} are drawn alike in the key (same rhythm, same element order and dot size): their lines are told apart by nesting only — check which is which`,
            classes: [],
            chains: chains
              .map((_, i) => i)
              .filter((i) => lid.label[i] === a || lid.label[i] === b)
              .slice(0, 200),
            at: legendHits.find((x) => x.label === legendKey[a])?.text.anchor ?? null,
          });
        }
      });
      for (const k of lid.absent)
        ambiguities.push({
          kind: 'size-empty',
          message: `the legend's sample for ${legendKey[k]} matches no line on the sheet: ${legendKey[k]} is drawn on another size's line or not at all`,
          classes: [],
          chains: [],
          at: legendHits.find((h) => h.label === legendKey[k])?.text.anchor ?? null,
        });
      for (const u of lid.unmatched)
        ambiguities.push({
          kind: 'class-split',
          message: `${(u.lengthMm / 1000).toFixed(1)} m drawn as "${u.group}" match no legend sample (closest ${u.best}, ${u.score}): ranked by their neighbours`,
          classes: [],
          chains: [],
          at: null,
        });
    }
  }
  const nUnits = unitNames.length;
  if (debugFlag('F3_DEBUG'))
    diag.allLooks = Array.from({ length: nLooks }, (_, l) => l)
      .filter((l) => lookLen[l] > 200)
      .map(
        (l) =>
          `${lookDesc(l)} L=${(lookLen[l] / 1000).toFixed(1)} b=${(lookBundled[l] / Math.max(1, lookLen[l])).toFixed(2)}${sizeLook[l] ? ' SIZE' : ''}`,
      );

  // ── cross-sections over size candidates; every other line blocks ────────────────────────────
  const sizeCand = chains.map((_, i) => cand[i] && (unit[i] >= 0 || unranked.has(i)));
  if (encoding === 'text-label')
    for (let i = 0; i < chains.length; i++)
      if (cand[i] && looks.look[i] >= 0 && sizeLook[looks.look[i]] && !notSize.has(i))
        sizeCand[i] = true;
  // lane spacing: plus-size runs (reef XS–5XL) grade 10–25 mm per size on long seams; a fixed
  // 12 mm reach leaves those lines alone and they read as shared. Measure the spacing between
  // neighbouring lanes of different identity and reach 1.5× its upper quartile (12…30 mm).
  let sepMm = BUNDLE.maxSepMm;
  {
    const wide = crossSections(chains, sizeCand, blockers, 40).sections;
    const gaps: number[] = [];
    for (const x of wide)
      for (let k = 1; k < x.lanes.length; k++) {
        const a = majorityUnit(x.lanes[k - 1], unit, chains);
        const b = majorityUnit(x.lanes[k], unit, chains);
        if (a >= 0 && b >= 0 && a !== b) gaps.push(x.offsets[k] - x.offsets[k - 1]);
      }
    gaps.sort((a, b) => a - b);
    if (gaps.length >= 50) {
      const q75 = gaps[Math.floor(0.75 * (gaps.length - 1))];
      sepMm = Math.min(30, Math.max(BUNDLE.maxSepMm, 1.5 * q75));
    }
    diag.laneSpacing = {
      n: gaps.length,
      median: gaps.length ? +gaps[gaps.length >> 1].toFixed(1) : null,
      q75: gaps.length ? +gaps[Math.floor(0.75 * (gaps.length - 1))].toFixed(1) : null,
      reachMm: +sepMm.toFixed(1),
    };
  }
  const xsB = crossSections(chains, sizeCand, blockers, sepMm).sections;
  const laneUnit = (lane: number[]) => majorityUnit(lane, unit, chains);
  const laneHist = new Map<number, number>();
  for (const x of xsB) laneHist.set(x.lanes.length, (laneHist.get(x.lanes.length) ?? 0) + 1);
  diag.sectionLanes = Object.fromEntries([...laneHist].sort((a, b) => a[0] - b[0]));

  // ── size count n ────────────────────────────────────────────────────────────────────────────
  const coverage = (nn: number) => {
    let cov = 0;
    for (const x of xsB) {
      if (x.lanes.length < nn) continue;
      for (const g of x.lanes.length > nn
        ? splitSection(x, nn, laneUnit)
        : [x.lanes.map((_, k) => k)]) {
        if (g.length !== nn) continue;
        const us = g.map((k) => laneUnit(x.lanes[k])).filter((u) => u >= 0);
        if (new Set(us).size === us.length) cov += nn;
      }
    }
    return cov;
  };
  let n: number;
  let nWhy: string;
  if (inp.sizeCount) {
    n = inp.sizeCount;
    nWhy = 'given';
  } else if (
    encoding === 'ocg' ||
    encoding === 'file-per-size' ||
    encoding === 'declared-dash' ||
    encoding === 'color'
  ) {
    n = nUnits;
    nWhy = `${nUnits} ${encoding} classes`;
  } else if (encoding === 'text-label') {
    n = hitLabels.size;
    nWhy = `${hitLabels.size} size labels near lines`;
  } else {
    // widest window of lanes without a repeated look, per section: sizes side by side
    const distinctHist = new Map<number, number>();
    for (const x of xsB) {
      const us = x.lanes.map(laneUnit);
      let best = 0;
      for (let a = 0; a < us.length; a++) {
        const seen = new Set<number>();
        let b = a;
        for (; b < us.length; b++) {
          if (us[b] >= 0 && seen.has(us[b])) break;
          if (us[b] >= 0) seen.add(us[b]);
        }
        best = Math.max(best, b - a);
      }
      distinctHist.set(best, (distinctHist.get(best) ?? 0) + 1);
    }
    const modeFreq = Math.max(...[...distinctHist].filter(([k]) => k >= 3).map(([, v]) => v), 0);
    const widths = [...distinctHist]
      .filter(([k, v]) => k >= 3 && v >= 0.15 * modeFreq)
      .map(([k]) => k);
    const scores: [number, number][] = [];
    for (let nn = 3; nn <= 12; nn++) scores.push([nn, coverage(nn)]);
    scores.sort((a, b) => b[1] - a[1]);
    n = widths.length ? Math.max(...widths) : scores[0][1] > 0 ? scores[0][0] : Math.max(2, nUnits);
    nWhy = `widest look-distinct lane run (${[...distinctHist]
      .sort((a, b) => a[0] - b[0])
      .map(([k, v]) => `${k}:${v}`)
      .join(' ')})`;
    diag.coverage = scores
      .slice(0, 4)
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
    const runN = new Set(
      runs
        .filter((r) => r.labels.length >= 3 && (r.keyword || r.kind === 'legend'))
        .map((r) => r.labels.length),
    );
    if (legendRun.size >= 3) runN.add(legendRun.size);
    // the sheet prints «44−54» and labels its lines 44 … 54: a geometry count equal to that run
    // stands (polupalto's instructions say «46 bis 54» for another model)
    if (linesRun && linesRun.labels.length === n) runN.add(n);
    if (runN.size && !runN.has(n)) {
      // a printed legend / "sizes 72, 76, 80, 84, 88" outranks geometry when geometry supports it at all
      const alt = scores.filter(([k]) => runN.has(k)).sort((a, b) => b[1] - a[1])[0];
      const legendBacked = alt && alt[0] === legendRun.size;
      if (alt && (alt[1] >= 0.15 * scores[0][1] || (legendBacked && alt[1] > 0))) {
        nWhy += ` → ${alt[0]} (text run of ${alt[0]})`;
        n = alt[0];
      } else
        ambiguities.push({
          kind: 'size-count',
          message: `geometry says ${n} sizes, text runs say ${[...runN].join('/')}`,
          classes: [],
          chains: [],
          at: null,
        });
    }
  }
  if (legendId && n !== legendKey.length) {
    nWhy += ` → ${legendKey.length} (the legend names ${legendKey.join(' ')})`;
    n = legendKey.length;
  }
  diag.n = { n, why: nWhy };
  {
    const said = new Set(
      runs
        .filter((r) => r.labels.length >= 3 && (r.keyword || r.kind === 'legend'))
        .map((r) => r.labels.length),
    );
    if (said.size && !said.has(n))
      ambiguities.push({
        kind: 'size-count',
        message: `${n} sizes found in the drawing, the text names ${[...said].join(' or ')} (${runs
          .filter((r) => said.has(r.labels.length))
          .slice(0, 2)
          .map((r) => r.source)
          .join('; ')})`,
        classes: [],
        chains: [],
        at: null,
      });
  }

  // ── groups of ≤ n lanes ─────────────────────────────────────────────────────────────────────
  type G = { x: CrossSection; lanes: number[]; group: Group };
  const groups: G[] = [];
  let superSplit = 0;
  for (const x of xsB) {
    const parts = x.lanes.length > n ? splitSection(x, n, laneUnit) : [x.lanes.map((_, k) => k)];
    if (parts.length > 1) superSplit++;
    for (const p of parts) {
      if (p.length < 2) continue;
      // only the group holding the section's own chain: other groups are seen from their own chains
      if (!p.some((k) => x.lanes[k].includes(x.from))) continue;
      groups.push({
        x,
        lanes: p,
        group: { units: p.map((k) => laneUnit(x.lanes[k])), weights: p.map(() => 1), flip: false },
      });
    }
  }
  diag.groups = {
    total: groups.length,
    full: groups.filter((g) => g.lanes.length === n).length,
    superSplit,
  };

  // ── positions ───────────────────────────────────────────────────────────────────────────────
  const rankOf = new Map<number, number>();
  /** Ranks that took chains by nesting against their look (identityAgainstNesting): asked. */
  let movedByNesting = new Set<number>();
  const unitRank = new Array(nUnits).fill(-1);
  const unitPurity = new Array(nUnits).fill(0);
  const hitByChain = new Map<number, string[]>();
  for (const h of hits) {
    const a = hitByChain.get(h.chain);
    if (a) a.push(h.label);
    else hitByChain.set(h.chain, [h.label]);
  }
  let labels: (string | null)[] = new Array(n).fill(null);
  let labelEvidence: ClassEvidence[][] = Array.from({ length: n }, () => []);
  if (legendId) {
    labels = legendKey.slice();
    labels.forEach((l, r) =>
      labelEvidence[r].push({
        kind: 'text-label',
        text: `legend ${l}`,
        distanceMm: medianDist(legendHits, l!),
      }),
    );
    // where the key's sample is, how far from its label and how the lines match it (the legend
    // shows it) — by rank: also for a size whose own pen no line of the sheet draws
    const lid = legendId;
    legendKey.forEach((l, k) => {
      const h = legendHits.find((x) => x.label === l);
      if (!h) return;
      const sp = chains[h.chain].pts;
      const pk = lid.perKey[k];
      labelEvidence[k].push({
        kind: 'legend-sample',
        label: l,
        chain: h.chain,
        at: sp[sp.length >> 1],
        textAt: h.text.anchor,
        distanceMm: +h.d.toFixed(2),
        score: pk.score,
        second: pk.second,
        alike: pk.alike.map((a) => legendKey[a]),
        nestingOnly: pk.nestingOnly,
      });
    });
  }
  // votes[chain] = weight per rank
  const votes = new Map<number, number[]>();
  // sizes the legend shows but the sheet does not draw apart (viola 34 on 36's line) take no votes
  const noVote = new Set(legendId?.absent ?? []);
  const vote = (c: number, r: number, w: number) => {
    if (r < 0 || r >= n || noVote.has(r)) return;
    let v = votes.get(c);
    if (!v) {
      v = new Array(n).fill(0);
      votes.set(c, v);
    }
    v[r] += w;
  };
  const settle = (minShare: number) => {
    for (const [c, v] of votes) {
      const tot = v.reduce((a, b) => a + b, 0);
      let best = -1;
      let bw = 0;
      v.forEach((w, r) => {
        if (w > bw) {
          bw = w;
          best = r;
        }
      });
      if (best >= 0 && bw / tot >= minShare && !rankOf.has(c)) rankOf.set(c, best);
    }
  };

  if (encoding === 'ocg' || (encoding === 'file-per-size' && labelOrderKnown)) {
    const tok = unitNames.map((u, k) => ({
      k,
      t: parseSizeToken(
        encoding === 'ocg' ? u : fileSizeLabel(inp.fileNames?.get(u) ?? '') ?? '',
        true,
      ),
    }));
    tok.sort((a, b) => (a.t?.value ?? 0) - (b.t?.value ?? 0));
    tok.forEach(({ k, t }, r) => {
      unitRank[k] = r;
      unitPurity[k] = 1;
      labels[r] = t?.label ?? unitNames[k];
    });
    chains.forEach((_, i) => {
      if (unit[i] >= 0 && unitRank[unit[i]] >= 0) rankOf.set(i, unitRank[unit[i]]);
    });
    // SIZESOCG (sizes/ocg-ladder.ts): a layer holding a nest of outlines drawn in other sizes' own
    // looks is no size evidence there — each outline goes where its look AND its nesting place
    // name (or nesting + elimination), its marks with it; the class reads the look's layer
    if (encoding === 'ocg' && !debugFlag('SIZESOCG_OFF') && !debugFlag('SIZESOCG_LOOK_OFF')) {
      const lk = ocgLookMoves(chains, cand, unit, unitRank, styles);
      const unitOfRank = new Map<number, number>();
      unitRank.forEach((r, u) => r >= 0 && unitOfRank.set(r, u));
      const moved = new Map<number, number>();
      const apply = (ms: OcgLookMove[]) => {
        for (const m of ms) {
          rankOf.set(m.chain, m.to);
          moved.set(m.chain, m.to);
          unit[m.chain] = unitOfRank.get(m.to) ?? unit[m.chain];
        }
      };
      apply(lk.moves);
      // a ladder member neither look + nesting nor elimination placed stays on its layer, whose
      // read the ladder disproved: said, never silent (the sizes step shows it as a flag)
      for (const l of lk.ladders) {
        const left = l.members.filter((_, a) => l.ranks[a] < 0);
        if (left.length)
          ambiguities.push({
            kind: 'class-split',
            message: `${left.length} of ${l.members.length} nested outlines on layer "${unitNames[l.unit]}" (a layer drawn in other sizes' looks) could not be placed by look and nesting: left in ${unitNames[l.unit]} — confirm`,
            classes: [],
            chains: left,
            at: chains[left[0]].pts[0],
          });
      }
      const marks = ladderMarkMoves(chains, cand, unit, rankOf, lk.ladders, moved);
      apply(marks);
      if (lk.ladders.length)
        diag.ocgLadders = lk.ladders.map(
          (l) =>
            `layer ${unitNames[l.unit]}: ${l.members.length} nested outlines in ${l.foreignLooks} other sizes' looks → ${l.members
              .map((c, a) => `#${c}:${l.ranks[a] >= 0 ? labels[l.ranks[a]] ?? l.ranks[a] : '?'}`)
              .join(' ')}; moved ${
              lk.moves
                .filter((m) => l.members.includes(m.chain))
                .map((m) => `#${m.chain}${m.by === 'elimination' ? ' (elimination)' : ''}`)
                .join(' ') || '-'
            }; marks ${marks.length}`,
        );
    }
    // cross-check: does the nesting order agree with the label order? (inside vote, informational)
    let agree = 0;
    let against = 0;
    for (const g of groups) {
      const A = closureArea(chains[g.x.from].pts);
      if (Math.abs(A) < 100) continue;
      const rs = g.lanes.map((k) =>
        unit[g.x.lanes[k][0]] >= 0 ? unitRank[unit[g.x.lanes[k][0]]] : -1,
      );
      for (let k = 1; k < rs.length; k++) {
        if (rs[k] < 0 || rs[k - 1] < 0 || rs[k] === rs[k - 1]) continue;
        // lanes run toward +normal (left); A > 0 = interior on the left = ranks should fall there
        const inc = rs[k] > rs[k - 1];
        if (inc === A < 0) agree++;
        else against++;
      }
    }
    diag.nestingCheck = { agree, against };
  } else if (encoding === 'text-label') {
    const order = [...hitLabels.keys()]
      .map((l) => parseSizeToken(l, true)!)
      .sort((a, b) => a.value - b.value);
    labels = order.map((t) => t.label);
    const rankOfLabel = new Map(order.map((t, r) => [t.label, r]));
    const laneLabel = (lane: number[]) => {
      const m = new Map<number, number>();
      for (const c of lane)
        for (const l of hitByChain.get(c) ?? [])
          m.set(rankOfLabel.get(l)!, (m.get(rankOfLabel.get(l)!) ?? 0) + 1);
      let best = -1;
      let bn = 0;
      for (const [r, k] of m)
        if (k > bn) {
          bn = k;
          best = r;
        }
      return best;
    };
    for (const g of groups) {
      const lr = g.lanes.map((k) => laneLabel(g.x.lanes[k]));
      const known = lr.filter((r) => r >= 0).length;
      if (!known) continue;
      let bestFit: { base: number; dir: 1 | -1; ok: number } | null = null;
      for (const dir of [1, -1] as const)
        for (let base = -n; base < 2 * n; base++) {
          let ok = 0;
          let bad = 0;
          lr.forEach((v, k) => {
            const r = base + dir * k;
            if (r < 0 || r >= n) bad++;
            else if (v >= 0 && v === r) ok++;
          });
          if (bad) continue;
          if (ok && (!bestFit || ok > bestFit.ok)) bestFit = { base, dir, ok };
        }
      g.lanes.forEach((k, idx) => {
        const own = lr[idx];
        const fit =
          bestFit && (known >= 2 || g.lanes.length === n) ? bestFit.base + bestFit.dir * idx : -1;
        for (const c of g.x.lanes[k]) {
          if (fit >= 0) vote(c, fit, 1);
          else if (own >= 0) vote(c, own, 0.5);
        }
      });
    }
    // SIZESEP (sizes/look-order.ts): every size in a look of its own — the looks are ranked as a
    // whole where their order across the sheet, the inside vote and the labels beside the look
    // lines agree; then each look's chains vote its rank in every section they cross (the inside
    // guess of one section no longer decides alone). A line whose own label names another size
    // than its look takes no look vote, and the sizes step asks about it.
    if (!debugFlag('SIZESEP_OFF') && labels.length === n) {
      const lo = textLabelLookOrder(
        chains,
        groups.map((g) => ({ units: g.group.units, from: g.x.from, at: g.x.at })),
        unit,
        nUnits,
        n,
        rankOfLabel,
        allTexts,
      );
      diag.lookOrder = lo.why;
      const lr = lo.rank;
      if (lr) {
        const lookRank = (c: number) => (unit[c] >= 0 ? lr[unit[c]] : -1);
        const against = new Map<number, string>();
        for (const h of hits) {
          const r = lookRank(h.chain);
          if (r >= 0 && rankOfLabel.get(h.label) !== r) against.set(h.chain, h.label);
        }
        const lookVote = (c: number, w: number) => {
          const r = lookRank(c);
          if (r >= 0 && !against.has(c)) vote(c, r, w);
        };
        for (const g of groups)
          for (const k of g.lanes) for (const c of g.x.lanes[k]) lookVote(c, 1);
        for (const c of [...votes.keys()]) lookVote(c, 4);
        lr.forEach((r, u) => {
          if (r < 0) return;
          unitRank[u] = r;
          unitPurity[u] = 1;
        });
        if (against.size) {
          const [c0, l0] = [...against][0];
          ambiguities.push({
            kind: 'class-split',
            message: `${against.size} line(s) drawn in the look of ${labels[lookRank(c0)]} carry the label of another size (${l0}): check the legend`,
            classes: [],
            chains: [...against.keys()].slice(0, 200),
            at: hits.find((h) => h.chain === c0)?.text.anchor ?? null,
          });
          diag.lookAgainstLabel = against.size;
        }
      }
    }
    for (const [c, ls] of hitByChain) for (const l of ls) vote(c, rankOfLabel.get(l)!, 3);
    settle(0.5);
    // propagate along the line work: a chain ranked anywhere ranks its neighbours in every group it
    // shares; with one anchor the direction comes from the inside side (larger sizes outside)
    for (let round = 0; round < 6; round++) {
      let added = 0;
      for (const g of groups) {
        const lr = g.lanes.map((k) => {
          const m = new Map<number, number>();
          for (const c of g.x.lanes[k])
            if (rankOf.has(c)) m.set(rankOf.get(c)!, (m.get(rankOf.get(c)!) ?? 0) + 1);
          return m.size === 1 ? [...m.keys()][0] : -1;
        });
        const known = lr.map((r, k) => ({ r, k })).filter((e) => e.r >= 0);
        if (known.length === g.lanes.length) continue;
        let dir = 0;
        for (let a = 0; a < known.length; a++)
          for (let b = a + 1; b < known.length; b++)
            dir += Math.sign(known[b].r - known[a].r) * Math.sign(known[b].k - known[a].k);
        if (dir === 0) {
          const A = closureArea(chains[g.x.from].pts);
          if (Math.abs(A) < 100) continue;
          dir = A > 0 ? -1 : 1; // interior at +normal (higher lane index) → ranks fall that way
        }
        const step = dir > 0 ? 1 : -1;
        const anchors = known.length
          ? known
          : g.lanes.length === n
            ? [{ r: step > 0 ? 0 : n - 1, k: 0 }]
            : [];
        if (!anchors.length) continue;
        g.lanes.forEach((k, idx) => {
          if (lr[idx] >= 0) return;
          const a = anchors.reduce((x, y) => (Math.abs(y.k - idx) < Math.abs(x.k - idx) ? y : x));
          const r = a.r + step * (idx - a.k);
          if (r >= 0 && r < n)
            for (const c of g.x.lanes[k]) vote(c, r, known.length >= 2 ? 1 : 0.5);
        });
      }
      const before = rankOf.size;
      settle(0.5);
      added = rankOf.size - before;
      if (!added) break;
    }
    labels.forEach(
      (l, r) =>
        l &&
        labelEvidence[r].push({ kind: 'text-label', text: l, distanceMm: medianDist(hits, l) }),
    );
  } else {
    // nesting order (declared-dash, file without labels, rhythm): seriate the units over every
    // group, orient the axis by the inside vote, cut it into n ranks
    const ser = seriate(
      groups.map((g) => ({ units: g.group.units, turn: g.x.turn })),
      nUnits,
      n,
    );
    {
      // where all n sizes stand side by side in distinct looks/colours, the lane order IS the size
      // order (up to direction): one permutation dominating those cross-sections overrides the
      // seriation coordinates (leonie: 358 of 364 full sections read grey·purple·yellow·green·pink·blue)
      const perm = new Map<string, number>();
      let fullDistinct = 0;
      for (const g of groups) {
        const us = g.group.units;
        if (us.length !== n || us.some((u) => u < 0) || new Set(us).size !== n) continue;
        fullDistinct++;
        const seq = us[0] < us[us.length - 1] ? us : us.slice().reverse();
        const k = seq.join(',');
        perm.set(k, (perm.get(k) ?? 0) + 1);
      }
      const top = [...perm].sort((a, b) => b[1] - a[1]);
      diag.permutations = {
        fullDistinct,
        top: top.slice(0, 4).map(([k, v]) => `${k}:${v}`),
      };
      if (!legendId && top.length && top[0][1] >= 30 && top[0][1] >= 0.6 * fullDistinct) {
        const order = top[0][0].split(',').map(Number);
        const supp = ser.support.slice().sort((a, b) => a - b);
        const med = supp[supp.length >> 1] ?? 0;
        const outside = ser.support
          .map((sp, u) => ({ u, sp }))
          .filter((e) => !order.includes(e.u) && e.sp >= 0.1 * med);
        if (!outside.length) {
          const p0 = ser.p;
          // a minor look outside the permutation sits where its seriation coordinate is nearest
          ser.p = p0.map((x, u) => {
            if (order.includes(u)) return order.indexOf(u);
            if (!Number.isFinite(x)) return x;
            let bk = 0;
            for (let k = 1; k < order.length; k++)
              if (Math.abs(p0[order[k]] - x) < Math.abs(p0[order[bk]] - x)) bk = k;
            return bk;
          });
          diag.permutationOrder = order.map((u) => unitNames[u]);
        }
      }
    }
    // inside vote: the chain a section was cast from, closed by its chord, encloses the piece on
    // its left when its signed area is positive. Big closures (most of a piece outline) dominate;
    // local curvature is not used — princess seams (viola) curve both ways.
    const areaOf = new Map<number, number>();
    const signedArea = (c: number) => {
      let a = areaOf.get(c);
      if (a === undefined) {
        const pts = chains[c].pts;
        a = 0;
        for (let k = 0; k < pts.length; k++) {
          const p0 = pts[k];
          const p1 = pts[(k + 1) % pts.length];
          a += p0.x * p1.y - p1.x * p0.y;
        }
        a /= 2;
        areaOf.set(c, a);
      }
      return a;
    };
    let iv = 0;
    let ivAbs = 0;
    for (const g of groups) {
      const A = signedArea(g.x.from);
      if (Math.abs(A) < 100) continue;
      const known = g.group.units
        .map((u, k) => ({ k, p: u >= 0 ? ser.p[u] : NaN }))
        .filter((e) => Number.isFinite(e.p));
      if (known.length < 2) continue;
      const mk = known.reduce((a, e) => a + e.k, 0) / known.length;
      const mp = known.reduce((a, e) => a + e.p, 0) / known.length;
      const cov = known.reduce((a, e) => a + (e.k - mk) * (e.p - mp), 0);
      if (Math.abs(cov) < 1e-9) continue;
      // lanes run −normal → +normal (+normal = left of the chain); A > 0 puts the interior there
      const pGrowsInward = cov > 0 === A > 0;
      const w = Math.sqrt(Math.abs(A)) / 100;
      iv += pGrowsInward ? -w : w; // + = p grows outward (p already reads small → large)
      ivAbs += w;
    }
    const reverse = iv < 0;
    diag.insideVote = { vote: +iv.toFixed(2), of: +ivAbs.toFixed(2), reverse };
    if (reverse) {
      let mx = 0;
      for (const x of ser.p) if (Number.isFinite(x)) mx = Math.max(mx, x);
      ser.p = ser.p.map((x) => (Number.isFinite(x) ? mx - x : x));
    }
    if (ivAbs === 0 || Math.abs(iv) / ivAbs < 0.2)
      ambiguities.push({
        kind: 'rank-direction',
        message: `inside/outside vote is weak (${iv.toFixed(1)} of ${ivAbs.toFixed(1)}): smallest and largest size may be swapped`,
        classes: [],
        chains: [],
        at: null,
      });
    const identityUnits =
      encoding === 'declared-dash' || encoding === 'file-per-size' || !!legendId;
    let ur: number[];
    if (legendId) {
      // the key IS the order: unit k = key index k
      ur = unitNames.map((_, u) => u);
    } else if ((identityUnits || encoding === 'color') && nUnits === n) {
      // each unit IS a size: its rank is its place on the axis (coordinates compress, order holds)
      const order = ser.p
        .map((x, u) => ({ u, x: Number.isFinite(x) ? x : Infinity }))
        .sort((a, b) => a.x - b.x);
      ur = new Array(nUnits).fill(-1);
      order.forEach((e, r) => {
        if (Number.isFinite(e.x)) ur[e.u] = r;
      });
    } else ur = ranksFromCoords(ser.p, n, ser.support);
    for (let u = 0; u < nUnits; u++) {
      unitRank[u] = ur[u];
      unitPurity[u] = ser.support[u] ? 1 - ser.selfRepeat[u] / ser.support[u] : 0;
    }
    diag.seriation = {
      stress: +ser.stress.toFixed(2),
      p: ser.p.map((x) => (Number.isFinite(x) ? +x.toFixed(1) : null)),
    };
    const pure = (u: number) => u >= 0 && unitRank[u] >= 0 && unitPurity[u] >= 0.8;
    for (const g of groups) {
      const r = g.group.units.map((u) => (pure(u) ? unitRank[u] : -1));
      if (encoding === 'color') {
        // a lane whose colour breaks the order of the others is that look borrowed by another
        // size (leonie: 38 drawn in 44's purple on three tiles): keep the longest monotone run of
        // known ranks, the rest are filled from their neighbours like unknown lanes
        const keep = longestMonotone(r);
        for (let k = 0; k < r.length; k++) if (r[k] >= 0 && !keep.has(k)) r[k] = -1;
      }
      // direction of rank along the lanes, from the known lanes
      let dir = 0;
      for (let a = 0; a < r.length; a++)
        for (let b = a + 1; b < r.length; b++)
          if (r[a] >= 0 && r[b] >= 0) dir += Math.sign(r[b] - r[a]);
      // fill unknown lanes outward from the known ones, one step per lane, both directions
      const filled = r.slice();
      if (dir !== 0) {
        const step = dir > 0 ? 1 : -1;
        for (let pass = 0; pass < 2; pass++) {
          for (let idx = 1; idx < filled.length; idx++)
            if (filled[idx] < 0 && filled[idx - 1] >= 0) filled[idx] = filled[idx - 1] + step;
          for (let idx = filled.length - 2; idx >= 0; idx--)
            if (filled[idx] < 0 && filled[idx + 1] >= 0) filled[idx] = filled[idx + 1] - step;
        }
      }
      g.lanes.forEach((k, idx) => {
        const rk = filled[idx];
        const w = r[idx] >= 0 ? 1 : 0.7;
        if (rk >= 0 && rk < n) for (const c of g.x.lanes[k]) vote(c, rk, w);
      });
    }
    chains.forEach((_, i) => {
      const u = unit[i];
      if (identityUnits && u >= 0 && unitRank[u] >= 0)
        rankOf.set(i, unitRank[u]); // identity wins
      // colour is a hint, not identity: one vote, the cross-sections outvote it where they disagree
      else if (pure(u) && sizeCand[i] && (encoding !== 'color' || votes.has(i)))
        // a colour chain no cross-section saw (black text among the 46 lines) is not ranked by
        // its colour alone
        vote(i, unitRank[u], encoding === 'color' ? 1 : 4);
    });
    settle(0.45);
    if (legendId) movedByNesting = identityAgainstNesting();
    for (let u = 0; u < nUnits; u++)
      if (!identityUnits && ser.support[u] >= 10 && unitPurity[u] < 0.8)
        ambiguities.push({
          kind: 'class-merge',
          message: `look "${unitNames[u]}" appears twice side by side in ${(100 * (1 - unitPurity[u])).toFixed(0)} % of its sections: two sizes may be drawn alike; its chains are ranked by their neighbours`,
          classes: [],
          chains: chains
            .map((_, i) => i)
            .filter((i) => unit[i] === u)
            .slice(0, 50),
          at: null,
        });
    if (encoding === 'color') {
      // a colour chain that never runs beside a line of ANOTHER colour is not a size line: black
      // text and black construction lines share the 46 colour (leonie)
      const besideOther = new Set<number>();
      for (const x of xsB)
        x.lanes.forEach((ln, k) => {
          const own = majorityUnit(ln, unit, chains);
          const nb = [x.lanes[k - 1], x.lanes[k + 1]].filter(Boolean);
          if (nb.some((l) => majorityUnit(l, unit, chains) !== own))
            for (const c of ln) besideOther.add(c);
        });
      let dropped = 0;
      for (const c of [...rankOf.keys()])
        if (!besideOther.has(c)) {
          rankOf.delete(c);
          dropped += chains[c].lengthMm;
        }
      diag.colourAlone = +(dropped / 1000).toFixed(2);
      // colour borrowed by another size (leonie: 38 drawn in 44's purple on some tiles): the
      // cross-sections ranked these chains away from their colour — say where
      const moved = new Map<string, { n: number; len: number; ids: number[] }>();
      for (const [c, r] of rankOf) {
        const u = unit[c];
        if (u < 0 || unitRank[u] < 0 || unitRank[u] === r) continue;
        const k = `${u}|${r}`;
        const e = moved.get(k) ?? { n: 0, len: 0, ids: [] };
        e.n++;
        e.len += chains[c].lengthMm;
        if (e.ids.length < 50) e.ids.push(c);
        moved.set(k, e);
      }
      for (const [k, e] of moved) {
        if (e.len < 100) continue;
        const [u, r] = k.split('|').map(Number);
        ambiguities.push({
          kind: 'class-split',
          message: `${e.n} chains (${(e.len / 1000).toFixed(1)} m) drawn in ${unitNames[u]} (rank ${unitRank[u]}) sit where rank ${r} runs: ranked ${r} by nesting — confirm`,
          classes: [],
          chains: e.ids,
          at: chains[e.ids[0]].pts[0],
        });
      }
    }
    if (encoding === 'file-per-size') labels = labels.map(() => null);
  }

  // ── identity vs nesting: where every line carries its size (OCG, file, declared dash, the
  // legend), the sizes met crossing a graded group must come in order — in either direction. A
  // group whose known sizes go up and down contradicts the identities (shuffled dashes, a wrong
  // key match): flag it rather than trust either.
  if (identityEncoding(encoding) || legendId) {
    let mono = 0;
    let broken = 0;
    const bad: number[] = [];
    for (const g of groups) {
      // lanes of ONE size only (a line printed in every OCG layer is one lane of all sizes)
      const rs = g.lanes
        .map((k) => {
          const us = new Set(g.x.lanes[k].map((c) => unit[c]).filter((u) => u >= 0));
          return us.size === 1 ? unitRank[[...us][0]] : -1;
        })
        .filter((r) => r >= 0);
      if (rs.length < 3) continue;
      let up = 0;
      let down = 0;
      for (let k = 1; k < rs.length; k++) {
        if (rs[k] > rs[k - 1]) up++;
        else if (rs[k] < rs[k - 1]) down++;
      }
      if (up && down) {
        broken++;
        if (debugFlag('F3_ORDER') && broken % 200 === 1)
          console.log(
            `order broken at ${chains[g.x.from].pts[0].x.toFixed(0)},${chains[g.x.from].pts[0].y.toFixed(0)}: ${rs.map((r) => legendKey[r] ?? r).join(' ')}`,
          );
        if (bad.length < 50) bad.push(g.x.from);
      } else mono++;
    }
    diag.identityOrder = { monotone: mono, broken };
    if (broken > 0.2 * (mono + broken) && broken >= 10)
      ambiguities.push({
        kind: 'class-merge',
        message: `size identities and nesting disagree: in ${broken} of ${mono + broken} graded cross-sections the sizes do not come in order (${encoding}${legendId ? ', legend' : ''}) — a class may carry two sizes or a size two looks`,
        classes: [],
        chains: bad,
        at: bad.length ? chains[bad[0]].pts[0] : null,
      });
  }

  // ── legend: sample strokes with a size token beside them name the units directly ────────────
  diag.legendHits = legendHits.map((h) => `${h.label}:c${h.chain}`);
  if (
    legendHits.length >= 3 &&
    !legendId &&
    encoding !== 'ocg' &&
    encoding !== 'text-label' &&
    !(encoding === 'file-per-size' && labelOrderKnown)
  ) {
    // a legend sample is short: give it the unit whose chains look most like it
    const cent: (Float64Array | null)[] = Array.from({ length: nUnits }, () => null);
    const cw = new Array(nUnits).fill(0);
    chains.forEach((c, i) => {
      const u = unit[i];
      if (u < 0 || i >= sigs.length) return;
      const v = sigs[i].vec;
      const acc = cent[u] ?? new Float64Array(v.length);
      for (let k = 0; k < v.length; k++) acc[k] += v[k] * c.lengthMm;
      cent[u] = acc;
      cw[u] += c.lengthMm;
    });
    const legendUnit = (c: number) => {
      if (unit[c] >= 0) return unit[c];
      if (c >= sigs.length) return -1;
      let bu = -1;
      let bc = 0.7;
      cent.forEach((v, u) => {
        if (!v) return;
        const cs = cosine(sigs[c].vec, v);
        if (cs > bc) {
          bc = cs;
          bu = u;
        }
      });
      return bu;
    };
    const byRank = new Map<number, Map<string, number>>();
    for (const h of legendHits) {
      const u = legendUnit(h.chain);
      if (u < 0 || unitRank[u] < 0) continue;
      const m = byRank.get(unitRank[u]) ?? new Map<string, number>();
      m.set(h.label, (m.get(h.label) ?? 0) + 1);
      byRank.set(unitRank[u], m);
    }
    const pairs = [...byRank.entries()].map(([r, m]) => {
      const [label] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      return { r, label, value: parseSizeToken(label, true)!.value };
    });
    if (pairs.length >= Math.max(2, Math.ceil(n / 2))) {
      // order agreement between rank and label value (Kendall sign)
      let agree = 0;
      let against = 0;
      for (let a = 0; a < pairs.length; a++)
        for (let b = a + 1; b < pairs.length; b++) {
          const s1 =
            Math.sign(pairs[a].r - pairs[b].r) * Math.sign(pairs[a].value - pairs[b].value);
          if (s1 > 0) agree++;
          else if (s1 < 0) against++;
        }
      diag.legend = { pairs: pairs.map((p) => `r${p.r}=${p.label}`), agree, against };
      // the legend's labels form a run: label index = rank. Map the seriated ranks onto it with a
      // flip and/or a shift (a size that never shows as its own lane leaves a hole at one end).
      const legendLabels = [...legendRun]
        .map((l) => parseSizeToken(l, true)!)
        .sort((x, y) => x.value - y.value);
      const idxOf = new Map(legendLabels.map((t, k) => [t.label, k]));
      if (legendLabels.length === n) {
        let bestMap: { sgn: 1 | -1; t: number; hit: number } | null = null;
        for (const sgn of [1, -1] as const)
          for (let t = -n; t <= 2 * n; t++) {
            let hit = 0;
            for (const p of pairs) if (sgn * p.r + t === idxOf.get(p.label)) hit++;
            if (!bestMap || hit > bestMap.hit) bestMap = { sgn, t, hit };
          }
        if (bestMap && bestMap.hit < pairs.length)
          ambiguities.push({
            kind: 'class-merge',
            message: `legend: ${bestMap.hit} of ${pairs.length} sample strokes match the nesting order (${pairs.map((p) => `${p.label}→r${p.r}`).join(' ')})`,
            classes: [],
            chains: [],
            at: legendHits[0].text.anchor,
          });
        if (
          bestMap &&
          bestMap.hit >= Math.max(2, Math.ceil(pairs.length / 2)) &&
          (bestMap.sgn !== 1 || bestMap.t !== 0)
        ) {
          const f = (r: number) => bestMap!.sgn * r + bestMap!.t;
          for (const [c, r] of [...rankOf]) {
            const nr = f(r);
            if (nr >= 0 && nr < n) rankOf.set(c, nr);
            else rankOf.delete(c);
          }
          for (let u = 0; u < nUnits; u++) if (unitRank[u] >= 0) unitRank[u] = f(unitRank[u]);
          for (const p of pairs) p.r = f(p.r);
          diag.legendRemap = {
            sgn: bestMap.sgn,
            shift: bestMap.t,
            hit: bestMap.hit,
            of: pairs.length,
          };
          agree = pairs.length;
          against = 0;
          for (let a2 = 0; a2 < pairs.length; a2++)
            for (let b2 = a2 + 1; b2 < pairs.length; b2++)
              if (
                Math.sign(pairs[a2].r - pairs[b2].r) !==
                Math.sign(pairs[a2].value - pairs[b2].value)
              )
                against++;
          if (against) agree = 0;
          // every legend label sits on its index now
          legendLabels.forEach((t, k) => {
            labels[k] = t.label;
            labelEvidence[k].push({
              kind: 'text-label',
              text: `legend ${t.label}`,
              distanceMm: medianDist(legendHits, t.label),
            });
          });
        }
      } else if (legendLabels.length > n && pairs.length >= 3 && Math.min(agree, against) === 0) {
        // the key names more sizes than distinct lines were found (reef: 9 named, 8 drawn apart):
        // ranks move to the key's index; ranks between two anchors are spread between them
        const sgn = against > agree ? -1 : 1;
        const anchors = pairs
          .map((p) => ({ old: sgn > 0 ? p.r : n - 1 - p.r, idx: idxOf.get(p.label)! }))
          .sort((a, b) => a.old - b.old);
        const newN = legendLabels.length;
        const mapRank = (r0: number) => {
          const r = sgn > 0 ? r0 : n - 1 - r0;
          const hit = anchors.find((a) => a.old === r);
          if (hit) return hit.idx;
          const lo = [...anchors].reverse().find((a) => a.old < r);
          const hi = anchors.find((a) => a.old > r);
          if (lo && hi)
            return Math.round(lo.idx + ((r - lo.old) * (hi.idx - lo.idx)) / (hi.old - lo.old));
          if (lo) return Math.min(newN - 1, lo.idx + (r - lo.old));
          if (hi) return Math.max(0, hi.idx - (hi.old - r));
          return r;
        };
        for (const [c, r] of [...rankOf]) rankOf.set(c, mapRank(r));
        for (let u = 0; u < nUnits; u++) if (unitRank[u] >= 0) unitRank[u] = mapRank(unitRank[u]);
        diag.legendExpand = { from: n, to: newN, anchors: anchors.map((a) => `${a.old}→${a.idx}`) };
        n = newN;
        labels = legendLabels.map((t) => t.label);
        labelEvidence = labels.map((l) => [
          {
            kind: 'text-label' as const,
            text: `legend ${l}`,
            distanceMm: medianDist(legendHits, l!),
          },
        ]);
        agree = 1;
        against = 0;
        for (const p of pairs) p.r = idxOf.get(p.label)!;
      } else if (against > agree) {
        for (const [c, r] of rankOf) rankOf.set(c, n - 1 - r);
        for (let u = 0; u < nUnits; u++) if (unitRank[u] >= 0) unitRank[u] = n - 1 - unitRank[u];
        for (const p of pairs) p.r = n - 1 - p.r;
        diag.legendReversed = true;
        [agree, against] = [against, agree];
      }
      const consistent = Math.min(agree, against) === 0;
      if (consistent) {
        for (const p of pairs) {
          if (p.r < 0 || p.r >= n || labels[p.r] === p.label) continue;
          labels[p.r] = p.label;
          labelEvidence[p.r].push({
            kind: 'text-label',
            text: `legend ${p.label}`,
            distanceMm: medianDist(legendHits, p.label),
          });
        }
      } else
        ambiguities.push({
          kind: 'class-merge',
          message: `the legend's line samples do not follow the nesting order (${agree} pairs agree, ${against} disagree): check the legend`,
          classes: [],
          chains: [],
          at: legendHits[0].text.anchor,
        });
    }
  }

  // ── labels from a text size run with the same count ─────────────────────────────────────────
  const runEvidence = runs.map((r) => `${r.source} → ${r.labels.join(',')}`);
  if (labels.some((l) => !l)) {
    // when the file SAYS its size run (a key, "Size: 36-46") and the count differs, a coincidental
    // row of numbers with the right count must not name the sizes
    const said = runs.filter((r) => r.labels.length >= 3 && (r.keyword || r.kind === 'legend'));
    const exact = runs.filter(
      (r) => r.labels.length === n && (!said.length || r.keyword || r.kind === 'legend'),
    );
    // a legend ("размер 72", "SIZE XS") first, then a run said with the word "size", then the rest
    let pick =
      exact.find((r) => r.kind === 'legend') ??
      exact.find((r) => r.keyword && r.kind !== 'table') ??
      exact.find((r) => r.keyword) ??
      exact.find((r) => r.kind !== 'table') ??
      exact[0];
    if (pick && !pick.keyword && pick.kind !== 'legend')
      ambiguities.push({
        kind: 'labels-missing',
        message: `size names "${pick.labels.join(', ')}" taken from "${pick.source}" without the word "size" next to it — confirm`,
        classes: [],
        chains: [],
        at: null,
      });
    const known = labels.map((l, r) => [l, r] as const).filter(([l]) => !!l);
    const fits = (run: TextRun) => known.every(([l, r]) => run.labels[r] === l);
    if (pick && !fits(pick)) {
      const alt = exact.find(fits);
      if (alt) pick = alt;
    }
    if (pick && fits(pick)) {
      labels = pick.labels.slice();
      labels.forEach(
        (l, r) =>
          l &&
          labelEvidence[r].push({ kind: 'text-label', text: pick.source, distanceMm: Infinity }),
      );
    } else
      ambiguities.push({
        kind: 'labels-missing',
        message: `no size run of ${n} found in the text (${runs.map((r) => r.labels.length).join(',') || 'none'}): sizes are ranks only, name them in the legend`,
        classes: [],
        chains: [],
        at: null,
      });
  }

  /**
   * A line in the look of key k that runs where ANOTHER size runs (Paris: the size-10 line drawn
   * with the 24 pen — 24's look between 8 and 12): identity and nesting disagree for that line. In
   * the cross-sections it crosses, its nearest identified neighbours bracket another rank, again
   * and again: it is not k. Ranked by the gap it fills when its neighbours agree on one (one
   * evidence: the row is asked), else left without a rank. Never kept silently in k.
   */
  function identityAgainstNesting(): Set<number> {
    const per = new Map<number, { agree: number; against: number; to: Map<number, number> }>();
    const known = (u: number) => (u >= 0 && unitRank[u] >= 0 ? unitRank[u] : -1);
    for (const g of groups) {
      const r = g.group.units.map(known);
      // the lanes in order are the longest monotone run of the identified ones; a lane outside it
      // stands where its look does not belong (one wrong lane must not make its neighbours wrong)
      const keep = longestMonotone(r);
      if (keep.size < 2) continue;
      for (let idx = 0; idx < r.length; idx++) {
        const me = r[idx];
        if (me < 0) continue;
        let a = -1;
        let b = -1;
        for (let j = idx - 1; j >= 0 && a < 0; j--) if (keep.has(j)) a = j;
        for (let j = idx + 1; j < r.length && b < 0; j++) if (keep.has(j)) b = j;
        const fits = keep.has(idx);
        // a second lane of a neighbour's size (an overprint): no evidence either way
        if (!fits && ((a >= 0 && r[a] === me) || (b >= 0 && r[b] === me))) continue;
        // the kept neighbours bracket exactly the lanes between them: the rank this lane stands in
        const implied =
          !fits && a >= 0 && b >= 0 && Math.abs(r[b] - r[a]) === b - a
            ? r[a] + Math.sign(r[b] - r[a]) * (idx - a)
            : -1;
        for (const c of g.x.lanes[g.lanes[idx]]) {
          if (unit[c] < 0 || unitRank[unit[c]] !== me) continue;
          const e = per.get(c) ?? { agree: 0, against: 0, to: new Map<number, number>() };
          if (fits) e.agree++;
          else {
            e.against++;
            if (implied >= 0) e.to.set(implied, (e.to.get(implied) ?? 0) + 1);
          }
          per.set(c, e);
        }
      }
    }
    const moved = new Map<string, { n: number; len: number; ids: number[] }>();
    const into = new Set<number>();
    for (const [c, e] of per) {
      if (e.against < 3 || e.against < 2 * e.agree || !rankOf.has(c)) continue;
      const from = rankOf.get(c)!;
      const top = [...e.to].sort((x, y) => y[1] - x[1])[0];
      // a fragment (< 15 mm) is not worth a question on a whole row: it only loses its rank
      const to = top && top[1] >= 0.7 * e.against && chains[c].lengthMm >= 15 ? top[0] : -1;
      // A cross-section at a crossing can put an outer size inside another
      // one. A unique cycle traced with its keyed bead row supplies the missing
      // local evidence when the sections propose no consistent alternative.
      if (to < 0 && sigs[c]?.period === 'o' && legendId?.label[c] === unit[c]) {
        const peers = chains.filter((ch, id) => {
          if (
            rankOf.get(id) !== from ||
            legendId?.label[id] !== unit[c] ||
            sigs[id]?.period !== 'o' ||
            ch.lengthMm < 15
          )
            return false;
          const vote = per.get(id);
          return id === c || !vote || vote.against < 3 || vote.against < 2 * vote.agree;
        });
        const pitch = chains[c].lengthMm / Math.max(1, chains[c].ranges.length - 1);
        if (keyedFragmentLoop(c, peers, Math.min(4.5, 3.1 * pitch))) continue;
      }
      if (to >= 0) {
        rankOf.set(c, to);
        into.add(to);
        // a key whose own look the sheet never draws (Paris 10) is drawn after all — in another pen
        noVote.delete(to);
      } else rankOf.delete(c);
      const k = `${from}|${to}`;
      const m = moved.get(k) ?? { n: 0, len: 0, ids: [] };
      m.n++;
      m.len += chains[c].lengthMm;
      if (m.ids.length < 50) m.ids.push(c);
      moved.set(k, m);
    }
    for (const [k, m] of moved) {
      // every move is asked, however short: its size comes from nesting alone (D3)
      const [from, to] = k.split('|').map(Number);
      const name = (r: number) => labels[r] ?? `rank ${r}`;
      ambiguities.push({
        kind: 'class-split',
        message:
          to >= 0
            ? `${m.n} lines (${(m.len / 1000).toFixed(1)} m) drawn in ${name(from)}'s look run where ${name(to)} runs: ranked ${name(to)} by nesting only — confirm`
            : `${m.n} lines (${(m.len / 1000).toFixed(1)} m) drawn in ${name(from)}'s look run where another size runs: left without a size`,
        classes: [],
        chains: m.ids,
        at: chains[m.ids[0]].pts[0],
      });
    }
    diag.identityAgainstNesting = [...moved].map(
      ([k, m]) => `${k}:${m.n}/${(m.len / 1000).toFixed(1)}m`,
    );
    return into;
  }

  if (encoding === 'declared-dash') {
    const printed = new Map(
      sheet.paths.filter((p) => p.printedSize).map((p) => [p.id, p.printedSize!]),
    );
    if (printed.size) {
      const ranks = new Map(labels.map((label, rank) => [label, rank]));
      chains.forEach((c, i) => {
        if (!cand[i] || !c.ranges.length) return;
        const size = printed.get(c.ranges[0].path);
        const rank = size && ranks.get(size);
        if (typeof rank === 'number' && c.ranges.every((r) => printed.get(r.path) === size))
          rankOf.set(i, rank);
      });
    }
  }
  // OCG: a line repeated in every size layer is common (Pattern Union prints shared lines per layer)
  const ocgCommon: number[] = [];
  const ocgDropped: { id: number; why: string }[] = [];
  if (encoding === 'ocg') {
    const dup = duplicatesAcrossRanks(chains, rankOf, n);
    for (const [keep, drop] of dup) {
      rankOf.delete(keep);
      ocgCommon.push(keep);
      for (const d of drop) {
        rankOf.delete(d);
        ocgDropped.push({ id: d, why: `duplicate of common line ${keep} in another size layer` });
      }
    }
    diag.ocgDuplicates = dup.length;
  }

  // ── LABELFRAME (sizes/label-frame.ts): a small closed line around one size label, hugging it,
  // with no other line around it on every side, is that label's frame — no line of any size. Its
  // label's votes stay as they were (the ranks of the lines do not move); only the frame leaves.
  const frames = new Set<number>();
  // the rank each frame had: the other lines keep reading it where they read a neighbour's rank
  // (the outline pen, a lane beside a graded line, a notch on a size line) — only the frame leaves
  const frameRank = new Map<number, number>();
  if (!debugFlag('LABELFRAME_OFF')) {
    const done = new Set([...ocgCommon, ...ocgDropped.map((d) => d.id)]);
    for (const f of labelFrames(
      chains,
      N0,
      chains.map((_, i) => i < N0 && cand[i]),
      allTexts,
      new Set(labels.filter((l): l is string => !!l)),
    ))
      if (!done.has(f.chain)) frames.add(f.chain);
    for (const c of frames) {
      const r = rankOf.get(c);
      if (r !== undefined) frameRank.set(c, r);
      rankOf.delete(c);
    }
    if (frames.size) diag.labelFrames = frames.size;
  }

  // ── sizes drawn in ONE pen (the key prints one sample for several): their closed outlines are
  // told apart by how they nest, between the outlines of the sizes whose ranks are known
  const bracketedOutlines: { chain: number; label: string }[] = [];
  if (legendHits.length >= 3 && !debugFlag('ALIKE_NESTS_OFF')) {
    const keyRank = new Map<string, number>();
    labels.forEach((l, r) => l && keyRank.set(l, r));
    const given = rankAlikeNests({
      chains,
      rankOf,
      styles,
      anchorRank: (i) => keyRank.get(legendKey[legendId?.label[i] ?? -1]),
      onBracket: (chain, rank) => bracketedOutlines.push({ chain, label: labels[rank]! }),
      samples: legendHits.map((h) => ({ label: h.label, chain: h.chain })),
      keyRank,
      candidate: (i) => i < N0 && cand[i] && !furniture[i],
    });
    if (given.size) {
      diag.alikeNests = given.size;
      // the key's sample of a size that has a line now is no longer "matching no line"
      for (const r of given) {
        const l = labels[r];
        if (!l) continue;
        for (let k = ambiguities.length - 1; k >= 0; k--)
          if (
            ambiguities[k].kind === 'size-empty' &&
            ambiguities[k].message.includes(`sample for ${l} `)
          )
            ambiguities.splice(k, 1);
      }
    }
  }

  // ── shared stretches of size lines → common ─────────────────────────────────────────────────
  const sharedFrom = new Map<number, number>();
  // dashes of a size line the linker left apart (< 8 mm): ranked by the rhythm of the pen the
  // drawing's key named — only where the legend named the ranks (sizes/dash-train.ts)
  const adopted = new Map<number, number>();
  if (legendId && !debugFlag('DASH_TRAIN_OFF')) {
    const lid = legendId;
    const rhythms = rankRhythms(
      rankOf,
      (c) => c < N0 && c < sigs.length && lid.label[c] >= 0,
      (c) => sigs[c].declared ?? sigs[c].motif,
      (c) => chains[c].lengthMm,
    );
    for (const [f, h] of adoptDashTrains({
      chains,
      rankOf,
      rhythms,
      candidate: (i) => i < N0 && !furniture[i],
      debug: debugFlag('DT_DEBUG')
        ? (r, l) => console.log(`DT size ${labels[r] ?? r} ${l}`)
        : undefined,
    }))
      adopted.set(f, h);
    if (adopted.size) {
      diag.dashTrains = adopted.size;
      diag.dashTrainList = [...adopted].map(([f, h]) => ({ f, h, rank: rankOf.get(h) }));
    }
  }
  const samples = new Set([...rawLegend, ...legendHits].map((hit) => hit.chain));
  const bracketed = bracketedPenRanks(
    xsA.sections,
    rankOf,
    labels,
    sigs,
    legendHits,
    (id) => cand[id] && !furniture[id] && !notSize.has(id) && !samples.has(id),
  );
  const originalPoints = new Map([...bracketed.keys()].map((id) => [id, chains[id].pts]));
  const joined = bridgeSameRank(chains, rankOf);
  for (const [f, h] of adopted) joined.set(f, h);
  let cornerWalls: CornerWall[] = [];
  // MOOD Ф2: corners closed by the size's own stub / ramps / extended edges (sizes/corners.ts) —
  // only where a chain's own look names its rank (declared dashes, the drawing's key)
  if ((encoding === 'declared-dash' || legendId) && !debugFlag('MOOD_F2_OFF')) {
    const ownLook = (c: number) =>
      c < N0 && unit[c] >= 0 && unitRank[unit[c]] >= 0 && rankOf.get(c) === unitRank[unit[c]];
    const cc = closeCorners(
      chains,
      rankOf,
      styles,
      (c) => ownLook(c) && !joined.has(c),
      (c) => c < N0 && !furniture[c] && !joined.has(c) && !ownLook(c),
      n,
      debugFlag('MOOD_MARKS_OFF') ? [] : glyphMarks(sheet),
    );
    cornerWalls = cc.walls;
    diag.corners = {
      stubs: cc.stubs,
      ramps: cc.ramps,
      extended: cc.extended,
      crossed: cc.crossed,
      marked: cc.marked,
      arms: cc.walls.filter((w) => w.rule === 'arms').length,
      refused: cc.refused,
    };
  }
  const landings = landEnds(
    chains,
    rankOf,
    chains.map((_, i) => i < N0 && !furniture[i] && !joined.has(i) && chains[i].lengthMm >= 3),
  );
  const sectioned = new Set<number>();
  for (const x of xsB)
    if (x.lanes.length >= 2) for (const l of x.lanes) for (const c of l) sectioned.add(c);
  // which unranked size candidates actually run beside graded lines (a ranked neighbour lane), and
  // the widest section each sits in: drawn letters, grain arrows and notch stacks drawn in the size
  // pen bundle only with themselves
  const besideRanked = new Set<number>();
  const widest = new Map<number, number>();
  for (const x of xsB) {
    x.lanes.forEach((ln, k) => {
      for (const c of ln) widest.set(c, Math.max(widest.get(c) ?? 0, x.lanes.length));
      const nb = [x.lanes[k - 1], x.lanes[k + 1]].filter(Boolean).flat();
      if (nb.some((c) => rankOf.has(c) || frameRank.has(c)))
        for (const c of ln) besideRanked.add(c);
    });
  }
  splitShared(chains, rankOf, sharedFrom, landings, sectioned, sepMm);
  // The added evidence names the existing print. Keep its original geometry and operator line key.
  for (const [id, rank] of bracketed) {
    if (inp.previousPenRead) continue;
    if (
      !rankOf.has(id) &&
      !joined.has(id) &&
      !sharedFrom.has(id) &&
      chains[id].pts === originalPoints.get(id)
    ) {
      rankOf.set(id, rank);
      chains[id] = { ...chains[id], bracketedPen: labels[rank]! };
    }
  }
  diag.bridges = joined.size;
  if (debugFlag('SIZESOCG_DIAG'))
    console.error(
      `SIZESOCG ${JSON.stringify({ ladders: diag.ocgLadders, dup: diag.ocgDuplicates })}`,
    );
  diag.landings = landings.length;

  // ── classify the rest ───────────────────────────────────────────────────────────────────────
  const common: number[] = [...ocgCommon];
  const internal: number[] = [];
  const ignore: { id: number; why: string }[] = [
    ...ocgDropped,
    ...[...joined].map(([id, host]) => ({ id, why: `joined into chain ${host}` })),
    ...[...frames].map((id) => ({ id, why: LABEL_FRAME_WHY })),
  ];
  const orphans: number[] = [];
  const decided = new Set([
    ...ocgCommon,
    ...ocgDropped.map((d) => d.id),
    ...joined.keys(),
    ...frames,
  ]);
  const contourWidth = medianWidth(
    chains,
    frameRank.size ? new Map([...rankOf, ...frameRank]) : rankOf,
    styles,
  );
  const touchGrid = new SegGrid(6);
  chains.forEach((c, i) => {
    if (!(i < N0 && furniture[i])) touchGrid.addPolyline(i, c.pts);
  });
  const notches: number[] = [];
  const isNotch = (i: number) => {
    // a short straight mark ending on (or crossing) an outline at a steep angle
    const c = chains[i];
    if (c.lengthMm > 25 || c.lengthMm < 1.5) return false;
    const a = c.pts[0];
    const b = c.pts[c.pts.length - 1];
    const L = dist(a, b);
    if (L < 0.9 * c.lengthMm) return false;
    const t = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    let steep = false;
    // ends, middle, and every mm between: a graded notch stack crosses the size lines it marks
    const probes = [a, b];
    for (let t = 0; t <= L; t += 1)
      probes.push({ x: a.x + (b.x - a.x) * (t / L), y: a.y + (b.y - a.y) * (t / L) });
    for (const p of probes) {
      touchGrid.near(p, 1, (j, si) => {
        if (steep || j === i || !(rankOf.has(j) || sharedFrom.has(j) || frameRank.has(j))) return;
        const q0 = chains[j].pts[si];
        const q1 = chains[j].pts[si + 1];
        if (!q0 || !q1 || segNearest(p, q0, q1).d > 1) return;
        const sl = dist(q0, q1) || 1;
        if (Math.abs((t.x * (q1.x - q0.x) + t.y * (q1.y - q0.y)) / sl) < Math.cos(Math.PI / 4))
          steep = true;
      });
    }
    return steep;
  };
  const touchesOthers = (i: number) => {
    const pts = chains[i].pts;
    let n = 0;
    for (const p of [pts[0], pts[pts.length - 1]]) {
      let hit = false;
      touchGrid.near(p, 2, (j, si) => {
        if (hit || j === i) return;
        if (segNearest(p, chains[j].pts[si], chains[j].pts[si + 1]).d <= 2) hit = true;
      });
      if (hit) n++;
    }
    return n >= 1;
  };
  // MOOD Ф3 (R5): a line lying on an OVERLAY — the lines of ≥ 3 different sizes in one place, each
  // in its own pen (sizes/overlay.ts) — whose look names no size is not common: a common line is a
  // wall of every size, the sizes that do not run there included (Mood's 00/4/8/12 before the key
  // was read whole). It stays without a size and the legend step asks (the 'unassigned' question).
  const overlayRun = (encoding === 'declared-dash' || !!legendId) && !debugFlag('MOOD_F3_OFF');
  let overlay: OverlayLines | null = null;
  const onOverlay = (i: number) => {
    if (!overlayRun) return false;
    if (!overlay) {
      const g = new SegGrid(2);
      for (const id of rankOf.keys()) {
        const q = chains[id].pts;
        g.addPolyline(id, q);
        if (chains[id].closed && q.length > 2) g.addSeg(id, q.length - 1, q[q.length - 1], q[0]);
      }
      overlay = { grid: g, pts: (id) => chains[id]?.pts, rank: (id) => rankOf.get(id) };
    }
    return overlayShare(chains[i].pts, overlay) >= OVERLAY_ORPHAN_SHARE;
  };
  const overlaid: number[] = [];
  /** common, unless the line lies on an overlay of other sizes' lines (R5): then an orphan */
  const toCommon = (i: number) => {
    if (onOverlay(i)) {
      orphans.push(i);
      overlaid.push(i);
    } else common.push(i);
  };
  chains.forEach((c, i) => {
    if (rankOf.has(i) || decided.has(i)) return;
    if (sharedFrom.has(i)) {
      common.push(i);
      return;
    }
    const why = i < N0 ? furniture[i] : null;
    if (why) {
      ignore.push({ id: i, why });
      return;
    }
    if (isNotch(i)) {
      notches.push(i);
      return;
    }
    if (i < N0 && sizeCand[i]) {
      // never beside another size line: not a graded line at all — an outline drawn once in a
      // size's style when it meets other lines, else a free internal line (grain drawn in w0.35)
      if (!sectioned.has(i)) {
        if (touchesOthers(i)) toCommon(i);
        else internal.push(i);
      } else if (
        besideRanked.has(i) ||
        ((widest.get(i) ?? 0) >= Math.max(3, n - 1) && c.lengthMm >= 15)
      )
        orphans.push(i);
      else internal.push(i);
      return;
    }
    const st = styles.get(c.style);
    if (c.lengthMm < 8) {
      ignore.push({ id: i, why: 'fragment < 8 mm' });
      return;
    }
    // same weight as size lines = outline (common); thinner = internal (grain, darts, placement)
    if (
      st &&
      contourWidth > 0 &&
      st.widthMm >= contourWidth * 0.85 &&
      !(st.fill && st.widthMm === 0)
    )
      toCommon(i);
    else internal.push(i);
  });
  if (overlaid.length)
    diag.overlayOrphans = `${overlaid.length}/${(lenOf(chains, overlaid) / 1000).toFixed(2)}m`;
  if (legendId && legendHits0.some((hit, i) => rawLegend[i].chain !== hit.chain)) {
    // The patterned centre identifies the legend size. A separate, fully drawn
    // ungraded cut can use the solid pen of the caps without being an internal mark.
    const shared = sharedCutOutlines(
      sheet,
      chains,
      internal,
      new Set([...rankOf.keys(), ...orphans]),
      legendKey,
    );
    if (shared.size) {
      common.push(...shared);
      for (let i = internal.length - 1; i >= 0; i--) {
        if (shared.has(internal[i])) internal.splice(i, 1);
      }
    }
  }

  // ── classes ─────────────────────────────────────────────────────────────────────────────────
  const sizes: SizeClassOut[] = [];
  for (let r = 0; r < n; r++) {
    const ids = [...rankOf.entries()].filter(([, rr]) => rr === r).map(([c]) => c);
    const us = new Map<number, number>();
    for (const c of ids)
      if (unit[c] >= 0) us.set(unit[c], (us.get(unit[c]) ?? 0) + chains[c].lengthMm);
    const ev: ClassEvidence[] = [];
    const lk: string[] = [];
    [...us.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([u, L], k) => {
        if (k < 3 && L > 0.05 * lenOf(chains, ids)) {
          ev.push(...unitEvidence[u]);
          lk.push(unitNames[u]);
        }
      });
    ev.push(...labelEvidence[r]);
    ev.push({ kind: 'nesting-order', rank: r });
    let conf: number;
    if (encoding === 'ocg' || encoding === 'file-per-size') conf = 0.95;
    else if (encoding === 'text-label') conf = 0.8;
    else {
      const purities = [...us.keys()].map((u) => unitPurity[u]);
      const p = purities.length ? Math.max(...purities) : 0.4;
      conf = (encoding === 'declared-dash' ? 0.6 : 0.45) + 0.35 * p;
    }
    if (!labels[r]) conf *= 0.85;
    // R7: a key told apart from another only by nesting — one evidence: the legend asks; so does a
    // rank whose lines are mostly ones moved there by nesting against their look
    if (legendId?.perKey[r]?.nestingOnly) conf = Math.min(conf, 0.5);
    if (movedByNesting.has(r)) conf = Math.min(conf, 0.5);
    sizes.push({
      rank: r,
      label: labels[r] ?? null,
      chains: ids,
      evidence: ev,
      confidence: +conf.toFixed(2),
      looks: lk,
    });
    if (!ids.length)
      ambiguities.push({
        kind: 'size-empty',
        message: `no line found for rank ${r}${labels[r] ? ` (${labels[r]})` : ''}`,
        classes: [],
        chains: [],
        at: null,
      });
  }
  // a unit split over several ranks / several units in one rank are informational
  for (const s of sizes)
    if (s.looks.length > 1)
      ambiguities.push({
        kind: 'class-split',
        message: `size rank ${s.rank} is drawn in ${s.looks.length} looks (${s.looks.join(' | ')}): check the legend`,
        classes: [],
        chains: [],
        at: null,
      });
  if (orphans.length) {
    const L = lenOf(chains, orphans);
    const sizeL = lenOf(chains, rankOf.keys()) + L;
    ambiguities.push({
      kind: 'unassigned',
      message: `${orphans.length} size-line chains (${(L / 1000).toFixed(1)} m, ${((100 * L) / Math.max(1, sizeL)).toFixed(1)} %) have no rank`,
      classes: [],
      chains: orphans.slice(0, 200),
      at: chains[orphans.reduce((a, b) => (chains[a].lengthMm >= chains[b].lengthMm ? a : b))]
        .pts[0],
    });
  }

  // ── bundles: full groups whose lanes map to n distinct ranks, keyed by their chain tuple ──────
  const tuples = new Map<string, { chains: number[]; support: number; spacing: number }>();
  // ranks that exist at all: when a size never shows as its own line (viola 34), bundles of the
  // others are counted too (diagnostic only — a contract Bundle has one chain per rank)
  const present = new Set(rankOf.values());
  const relaxed = new Map<string, number>();
  for (const g of groups) {
    if (present.size < n && g.lanes.length === present.size) {
      const rs = g.lanes.map((k) => {
        const ids = g.x.lanes[k].filter((c) => rankOf.has(c));
        return ids.length
          ? rankOf.get(ids.reduce((a, b) => (chains[a].lengthMm >= chains[b].lengthMm ? a : b)))!
          : -1;
      });
      if (rs.every((r) => r >= 0) && new Set(rs).size === present.size) {
        const key = g.lanes
          .map((k) => g.x.lanes[k].filter((c) => rankOf.has(c)).sort((a, b) => a - b)[0])
          .sort((a, b) => a - b)
          .join(',');
        relaxed.set(key, (relaxed.get(key) ?? 0) + 1);
      }
    }
    // a size the legend shows but the sheet draws on another size's line (viola 34 on 36) has no
    // lane of its own: a full group has n − |absent| lanes and the absent rank takes the line it
    // is drawn on (its nearest present neighbour)
    if (g.lanes.length !== n - noVote.size) continue;
    const byRank = new Array<number>(n).fill(-1);
    let ok = true;
    for (const k of g.lanes) {
      const ids = g.x.lanes[k].filter((c) => rankOf.has(c));
      if (!ids.length) {
        ok = false;
        break;
      }
      const best = ids.reduce((a, b) => (chains[a].lengthMm >= chains[b].lengthMm ? a : b));
      const r = rankOf.get(best)!;
      if (byRank[r] >= 0) {
        ok = false;
        break;
      }
      byRank[r] = best;
    }
    if (ok)
      for (const r of noVote) {
        let best = -1;
        for (let d = 1; d < n && best < 0; d++)
          for (const q of [r + d, r - d])
            if (best < 0 && q >= 0 && q < n && !noVote.has(q) && byRank[q] >= 0) best = byRank[q];
        byRank[r] = best;
      }
    if (!ok || byRank.some((c) => c < 0)) continue;
    const offs = g.lanes.map((k) => g.x.offsets[k]);
    const sp = Math.abs(offs[offs.length - 1] - offs[0]) / Math.max(1, offs.length - 1);
    const key = byRank.join(',');
    const t = tuples.get(key);
    if (t) {
      t.support++;
      t.spacing += sp;
    } else tuples.set(key, { chains: byRank, support: 1, spacing: sp });
  }
  const bundles: Bundle[] = [];
  for (const t of [...tuples.values()].sort((a, b) => b.support - a.support)) {
    if (t.support < 3) continue;
    bundles.push({
      id: bundles.length,
      chains: t.chains,
      spacingMm: +(t.spacing / t.support).toFixed(2),
      endsOn: [endsOn(chains, t.chains[0], 0, common), endsOn(chains, t.chains[0], 1, common)],
    });
  }
  diag.presentRanks = present.size;
  diag.bundlesOfPresentRanks = [...relaxed.values()].filter((v) => v >= 3).length;
  diag.bundleSupport = bundles.map((b) => tuples.get(b.chains.join(','))!.support);
  if (
    encoding !== 'ocg' &&
    encoding !== 'file-per-size' &&
    encoding !== 'text-label' &&
    nUnits &&
    n &&
    nUnits !== n
  )
    diag.unitsVsSizes = `${nUnits} looks/classes for ${n} sizes`;
  diag.looks = unitNames;
  diag.unitRank = unitRank;
  diag.unitPurity = unitPurity.map((p) => +p.toFixed(2));
  return {
    bracketedOutlines,
    cornerWalls,
    encoding,
    n,
    sizes,
    rankOf,
    common,
    sharedFrom,
    internal,
    notches,
    ignore,
    orphans,
    bundles,
    ambiguities,
    chains,
    runEvidence,
    diag,
  };
}

/**
 * Legend entries: a size token with a short sample stroke ENDING next to it (≤ 8 mm from the text
 * box, the stroke pointing at it). Table rules and frames run past the text, they do not end there.
 */
function legendEndHits(texts: IRText[], chains: Chain[], ok: boolean[]) {
  const ends = new PtGrid(8);
  const list: { c: number; p: PtMm; t: PtMm }[] = [];
  chains.forEach((c, i) => {
    if (!ok[i] || c.lengthMm >= 150 || c.closed) return;
    for (const end of [0, 1] as const) {
      const t = endTangent(c.pts, end, 4);
      if (!t) continue;
      const p = end ? c.pts[c.pts.length - 1] : c.pts[0];
      ends.add(list.length, p);
      list.push({ c: i, p, t });
    }
  });
  // every (label, sample stroke) candidate with a score; assigned one-to-one below (a stroke
  // between two labels belongs to the nearer one: reef's chevrons are no chain, so "SIZE S" must not
  // take the XS stroke above it)
  type Cand = {
    text: IRText;
    label: string;
    value: number;
    chain: number;
    d: number;
    score: number;
  };
  const cands: Cand[] = [];
  const segs = new SegGrid(8);
  chains.forEach((c, i) => {
    if (ok[i] && c.lengthMm < 150 && !c.closed) segs.addPolyline(i, c.pts);
  });
  for (const tx of texts) {
    const worded = /^(size|größe|gr\.|taille|talla|maat|rozmiar|размер)\b/i.test(tx.text.trim());
    const tok = parseSizeToken(tx.text, !worded);
    if (!tok) continue;
    const b = tx.bbox;
    if (worded) {
      // "SIZE XS" with its sample stroke under / beside it (reef's Size Line Key)
      const best = new Map<number, number>();
      const c0 = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
      segs.near(c0, 12, (ci, si) => {
        const a = chains[ci].pts[si];
        const q = chains[ci].pts[si + 1];
        for (const p of [a, q, { x: (a.x + q.x) / 2, y: (a.y + q.y) / 2 }]) {
          const dx = Math.max(b.minX - p.x, 0, p.x - b.maxX);
          const dy = Math.max(b.minY - p.y, 0, p.y - b.maxY);
          const d = Math.hypot(dx, dy);
          if (d < 5 && d < (best.get(ci) ?? Infinity)) best.set(ci, d);
        }
      });
      for (const [ci, d] of best)
        cands.push({ text: tx, label: tok.label, value: tok.value, chain: ci, d, score: d });
      continue;
    }
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const h = Math.max(1, b.maxY - b.minY, b.maxX - b.minX);
    const best = new Map<number, { d: number; score: number }>();
    ends.near({ x: cx, y: cy }, 10, (k) => {
      const e = list[k];
      const dx = Math.max(b.minX - e.p.x, 0, e.p.x - b.maxX);
      const dy = Math.max(b.minY - e.p.y, 0, e.p.y - b.maxY);
      const d = Math.hypot(dx, dy);
      if (d > 8) return;
      const vx = cx - e.p.x;
      const vy = cy - e.p.y;
      const along = vx * e.t.x + vy * e.t.y;
      const lat = Math.abs(vx * e.t.y - vy * e.t.x);
      if (along <= 0 || lat > h) return; // the stroke must point at the label, not pass beside it
      const score = d + 3 * lat;
      const prev = best.get(e.c);
      if (!prev || score < prev.score) best.set(e.c, { d, score });
    });
    for (const [ci, v] of best)
      cands.push({
        text: tx,
        label: tok.label,
        value: tok.value,
        chain: ci,
        d: v.d,
        score: v.score,
      });
  }
  cands.sort((a, b) => a.score - b.score);
  if (debugFlag('F3_LEGEND'))
    for (const c of cands)
      console.log(`legend cand ${c.label} c${c.chain} d=${c.d.toFixed(2)} s=${c.score.toFixed(2)}`);
  const usedText = new Set<IRText>();
  const usedChain = new Set<number>();
  const out: { text: IRText; label: string; value: number; chain: number; d: number }[] = [];
  for (const c of cands) {
    if (usedText.has(c.text) || usedChain.has(c.chain)) continue;
    usedText.add(c.text);
    usedChain.add(c.chain);
    out.push({ text: c.text, label: c.label, value: c.value, chain: c.chain, d: c.d });
  }
  return out;
}

/**
 * A key is a column (or row) of labels: keep the aligned set with the most distinct labels, one hit
 * per label. Size numbers in a measurement table next to it (viola p29) end table rules too.
 *
 * A key printed in several PARALLEL columns (Mood 2024: «00 … 14 | 16 … 32») is one key: a column
 * on the same axis beside the best one joins it when every label it adds is new (a repeated label
 * is a table or another key, not more of this one), it stands beside the key (its rows overlap the
 * key's rows, ≤ 150 mm away) and the union is still ONE size run — every label of the union in it.
 */
function alignedLegend<
  T extends { text: IRText; label: string; value: number; d: number; chain: number },
>(hits: T[], chains: Chain[]): T[] {
  if (hits.length < 3) return hits;
  let best: T[] = [];
  let bestRun = 0;
  let bestAxis: 'x' | 'y' = 'x';
  const dedupe = (set: T[]) => {
    const byLabel = new Map<string, T>();
    for (const o of set) {
      const prev = byLabel.get(o.label);
      if (!prev || o.d < prev.d) byLabel.set(o.label, o);
    }
    return [...byLabel.values()];
  };
  for (const axis of ['x', 'y'] as const) {
    for (const h of hits) {
      const v = h.text.anchor[axis];
      const set = dedupe(hits.filter((o) => Math.abs(o.text.anchor[axis] - v) <= 2));
      // a ruler row has more distinct numbers than a key; the key's numbers form a size run
      const run = labelRun(set, 1, 2).size;
      if (run > bestRun || (run === bestRun && set.length > best.length)) {
        best = set;
        bestRun = run;
        bestAxis = axis;
      }
    }
  }
  if (bestRun < 3) return hits;
  // a key draws its samples alike long: a table rule or an outline ending near a number is not one
  // (per column: one column's samples may be printed shorter than the other's). A sample's length
  // is the span of its whole drawn row — Mood's «22» sample is 4 paths (a 15 mm dash run between
  // short lead-ins), only one of them the chain the label took
  const span = new Map<number, number>();
  const spanOf = (c: number) => {
    let v = span.get(c);
    if (v === undefined) span.set(c, (v = sampleSpan(chains, c)));
    return v;
  };
  const alike = (col: T[]) => {
    const lens = col.map((h) => spanOf(h.chain)).sort((a, b) => a - b);
    const med = lens[lens.length >> 1];
    return col.filter((h) => {
      const L = spanOf(h.chain);
      return L >= 0.6 * med && L <= 1.6 * med;
    });
  };
  let out = alike(best);
  const axis = bestAxis;
  const along = axis === 'x' ? 'y' : 'x';
  const at = (h: T) => h.text.anchor[axis];
  const pos = (h: T) => h.text.anchor[along];
  const v0 = at(best[0]);
  const lo = Math.min(...best.map(pos));
  const hi = Math.max(...best.map(pos));
  // the other columns on this axis, nearest first
  const rest = hits.filter((h) => Math.abs(at(h) - v0) > 2).sort((a, b) => at(a) - at(b));
  const cols: T[][] = [];
  for (const h of rest) {
    const c = cols[cols.length - 1];
    if (c && Math.abs(at(h) - at(c[0])) <= 2) c.push(h);
    else cols.push([h]);
  }
  cols.sort((a, b) => Math.abs(at(a[0]) - v0) - Math.abs(at(b[0]) - v0));
  let run = labelRun(out, 1, 2).size;
  // a key column draws a different pen per label; leaders of a table are one rule repeated —
  // only a key joins a key (the base column as much as the one added)
  const penful = (col: T[]) =>
    new Set(col.map((h) => `${chains[h.chain].style}|${chains[h.chain].motif?.join('/') ?? '-'}`))
      .size >= Math.min(3, col.length);
  for (const col0 of penful(out) ? cols : []) {
    if (Math.abs(at(col0[0]) - v0) > 150) break;
    const col = alike(dedupe(col0));
    const have = new Set(out.map((h) => h.label));
    if (col.length < 3 || col.some((h) => have.has(h.label))) continue;
    const cl = Math.min(...col.map(pos));
    const ch = Math.max(...col.map(pos));
    if (Math.min(hi, ch) - Math.max(lo, cl) < 0.5 * Math.min(hi - lo, ch - cl)) continue;
    if (!penful(col)) continue;
    // the column continues the key as one BLOCK of its run (00 … 14 | 16 … 32), never interleaved
    // with it (a key 34 38 42 46 beside table numbers 36 40 44 48 is no run of eight)
    const cMin = Math.min(...col.map((h) => h.value));
    const cMax = Math.max(...col.map((h) => h.value));
    if (out.some((h) => h.value >= cMin && h.value <= cMax)) continue;
    const union = [...out, ...col];
    const ur = labelRun(union, 1, 2);
    if (ur.size <= run || union.some((h) => !ur.has(h.label))) continue;
    out = union;
    run = ur.size;
  }
  return out;
}

/**
 * Length of a key sample's drawn row: the straight chain plus every chain collinear with it
 * (≤ 0.5 mm off its line) that continues it with gaps ≤ 4 mm. A curved chain is its own length.
 */
function sampleSpan(chains: Chain[], c: number): number {
  const pts = chains[c].pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const L = dist(a, b);
  if (L < 0.9 * chains[c].lengthMm || L < 1) return chains[c].lengthMm;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const proj = (p: PtMm) => (p.x - a.x) * u.x + (p.y - a.y) * u.y;
  const off = (p: PtMm) => Math.abs((p.x - a.x) * u.y - (p.y - a.y) * u.x);
  const reach = L + 60;
  const iv: [number, number][] = [];
  chains.forEach((o, i) => {
    if (i === c) return;
    const q = o.pts;
    if (dist(q[0], a) > reach && dist(q[0], b) > reach) return;
    if (!q.every((p) => off(p) <= 0.5)) return;
    const ts = q.map(proj);
    iv.push([Math.min(...ts), Math.max(...ts)]);
  });
  iv.sort((x, y) => x[0] - y[0]);
  let lo = 0;
  let hi = L;
  for (let grew = true; grew; ) {
    grew = false;
    for (const [x0, x1] of iv)
      if (x1 > hi && x0 <= hi + 4) {
        hi = x1;
        grew = true;
      } else if (x0 < lo && x1 >= lo - 4) {
        lo = x0;
        grew = true;
      }
  }
  return hi - lo;
}

/**
 * The size labels placed along lines (r4454 «44»…«54»): among size tokens near lines, the longest
 * consecutive run (numbers with step 2/4/6, or letters) whose labels each occur ≥ 2× and roughly
 * equally often. Ruler digits (step 1), tile marks and piece numbers do not form such a run.
 */
function labelRun(
  hits: { label: string; value: number }[],
  minCount: number,
  holes = 0,
): Set<string> {
  const cnt = new Map<string, { value: number; n: number; letter: boolean }>();
  for (const h of hits) {
    // a paired size («28/30», «00-0») is numeric too
    const e = cnt.get(h.label) ?? {
      value: h.value,
      n: 0,
      letter: !/^\d+(?:[/\-–]\d+)?$/.test(h.label),
    };
    e.n++;
    cnt.set(h.label, e);
  }
  const ok = [...cnt.entries()].filter(([, e]) => e.n >= minCount);
  let best: string[] = [];
  for (const letter of [false, true]) {
    const vals = ok.filter(([, e]) => e.letter === letter).sort((a, b) => a[1].value - b[1].value);
    const steps = letter ? [1] : [2, 4, 6];
    for (const step of steps)
      for (let i = 0; i < vals.length; i++) {
        const run = [vals[i]];
        let holed = 0;
        for (let j = i + 1; j < vals.length; j++) {
          const last = run[run.length - 1][1].value;
          if (vals[j][1].value === last + step) run.push(vals[j]);
          else if (!letter && holed < holes && vals[j][1].value === last + 2 * step) {
            // a key entry whose sample is not a chain (viola 44: dashes broken by «x» marks)
            run.push([
              holeLabel(last + step, vals[j][0]),
              { value: last + step, n: vals[j][1].n, letter },
            ]);
            run.push(vals[j]);
            holed++;
          }
        }
        const ns = run.map(([, e]) => e.n);
        // a hole needs a real run around it: ≥ 4 labels actually seen, at most a quarter missing
        if (holed && (run.length - holed < 4 || holed * 4 > run.length)) continue;
        if (
          run.length >= 3 &&
          Math.min(...ns) >= 0.25 * Math.max(...ns) &&
          run.length > best.length
        )
          best = run.map(([l]) => l);
      }
  }
  return new Set(best);
}

/** The bead diameters a bead histogram peaks at (mm), for reading. */
function beadModes(h: number[] | null): number[] {
  if (!h) return [];
  const out: number[] = [];
  for (let i = 0; i < h.length; i++)
    if (h[i] >= 0.12 && h[i] >= (h[i - 1] ?? 0) && h[i] > (h[i + 1] ?? 0))
      out.push(+(i * 0.1).toFixed(1));
  return out;
}

/** A hole in a numeric key spelled like its neighbour: «00» below «0», «6-8» between pairs. */
function holeLabel(v: number, like: string): string {
  const one = (x: number) => (x < 0 ? '0'.repeat(1 - x / 2) : String(x));
  const pair = /^\d+([/\-–])\d+$/.exec(like);
  return pair ? `${one(v)}${pair[1]}${one(v + 2)}` : one(v);
}

/** Lane indices of the longest strictly monotone (either direction) run of known ranks (≥ 0). */
function longestMonotone(r: number[]): Set<number> {
  const idx = r.map((v, k) => ({ v, k })).filter((e) => e.v >= 0);
  let best: number[] = [];
  for (const sgn of [1, -1]) {
    const L = idx.map(() => 1);
    const prev = idx.map(() => -1);
    for (let a = 0; a < idx.length; a++)
      for (let b = 0; b < a; b++)
        if (sgn * (idx[a].v - idx[b].v) > 0 && L[b] + 1 > L[a]) {
          L[a] = L[b] + 1;
          prev[a] = b;
        }
    let end = -1;
    for (let a = 0; a < idx.length; a++) if (end < 0 || L[a] > L[end]) end = a;
    const seq: number[] = [];
    for (let a = end; a >= 0; a = prev[a]) seq.push(idx[a].k);
    if (seq.length > best.length) best = seq;
  }
  return new Set(best);
}

/** Probe-only diagnostics (node); the browser worker has no `process`. */
/** MOOD Ф3 (R5): a line this much (by length) on an overlay of other sizes' lines is on it. */
const OVERLAY_ORPHAN_SHARE = 0.8;

function debugFlag(k: string): boolean {
  return typeof process !== 'undefined' && !!process.env?.[k];
}

function identityEncoding(e: SizeEncoding): boolean {
  return e === 'ocg' || e === 'file-per-size' || e === 'declared-dash';
}

function colourKey(rgb: number[]): string {
  return rgb.map((v) => Math.round(v / 8)).join(',');
}
function rgbDist(a: number[], b: number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function closureArea(pts: PtMm[]): number {
  let a = 0;
  for (let k = 0; k < pts.length; k++) {
    const p0 = pts[k];
    const p1 = pts[(k + 1) % pts.length];
    a += p0.x * p1.y - p1.x * p0.y;
  }
  return a / 2;
}

function majorityUnit(ids: number[], unit: number[], chains: Chain[]): number {
  const m = new Map<number, number>();
  for (const c of ids) if (unit[c] >= 0) m.set(unit[c], (m.get(unit[c]) ?? 0) + chains[c].lengthMm);
  let best = -1;
  let bl = 0;
  for (const [u, L] of m)
    if (L > bl) {
      bl = L;
      best = u;
    }
  return best;
}

function medianDist(hits: { label: string; d: number }[], label: string): number {
  const ds = hits
    .filter((h) => h.label === label)
    .map((h) => h.d)
    .sort((a, b) => a - b);
  return ds.length ? +ds[ds.length >> 1].toFixed(2) : Infinity;
}

function medianWidth(
  chains: Chain[],
  rankOf: Map<number, number>,
  styles: Map<number, Style>,
): number {
  const ws: number[] = [];
  for (const c of rankOf.keys()) {
    const st = styles.get(chains[c].style);
    if (st && st.widthMm > 0) ws.push(st.widthMm);
  }
  ws.sort((a, b) => a - b);
  return ws.length ? ws[0] : 0;
}

/** The sheet's glyphs (small paths of line work) for MOOD Ф2 MARKS (`sizes/corners.ts`). */
function glyphMarks(sheet: Sheet): CornerMark[] {
  const out: CornerMark[] = [];
  for (const p of sheet.paths) {
    if (p.background || p.pts.length < 2) continue;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const q of p.pts) {
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x);
      y1 = Math.max(y1, q.y);
    }
    const size = Math.max(x1 - x0, y1 - y0);
    if (size < CORNER.markMinMm || size > CORNER.markMaxMm) continue;
    const a = p.pts[0];
    const b = p.pts[p.pts.length - 1];
    out.push({
      path: p.id,
      c: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
      size,
      closed: p.closed || Math.hypot(a.x - b.x, a.y - b.y) < 0.05,
      style: p.style,
    });
  }
  return out;
}

/** Size label in a file name: "44.pdf", "wm_kka_15_01_xl_wykroj.pdf", "Толстовка 48". */
export function fileSizeLabel(name: string): string | null {
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  const parts = base.split(/[\s_\-.]+/).filter(Boolean);
  for (let k = parts.length - 1; k >= 0; k--) {
    const t = parseSizeToken(parts[k], true);
    if (t && (t.kind === 'letter' || (t.value >= 20 && t.value <= 70) || parts.length === 1))
      return t.label;
  }
  return null;
}

function endsOn(chains: Chain[], c: number, end: 0 | 1, common: number[]): number | null {
  const p = end ? chains[c].pts[chains[c].pts.length - 1] : chains[c].pts[0];
  let best = 1.5;
  let bi: number | null = null;
  for (const k of common) {
    const pts = chains[k].pts;
    for (let i = 0; i + 1 < pts.length; i++) {
      const r = segNearest(p, pts[i], pts[i + 1]);
      if (r.d < best) {
        best = r.d;
        bi = k;
      }
    }
  }
  return bi;
}

/**
 * Split the shared stretches off size chains. A stretch of a size chain with no other size line
 * running beside it (within maxSep, either side) is shared when other sizes' lines END on it at
 * the stretch's border (a landing). It becomes a new common chain; the size chain keeps the rest.
 */
function splitShared(
  chains: Chain[],
  rankOf: Map<number, number>,
  sharedFrom: Map<number, number>,
  landings: Landing[],
  sectioned: Set<number>,
  sepMm = BUNDLE.maxSepMm,
): void {
  const ids = [...rankOf.keys()];
  const rank0 = new Map(rankOf);
  const poly = new Map(ids.map((i) => [i, chains[i].pts]));
  const grid = new SegGrid(8);
  for (const i of ids) grid.addPolyline(i, chains[i].pts);
  const landOn = new Map<number, PtMm[]>();
  const addLand = (on: number, at: PtMm) => {
    const a = landOn.get(on);
    if (a) a.push(at);
    else landOn.set(on, [at]);
  };
  for (const l of landings) {
    if (!rank0.has(l.on) || rank0.get(l.on) === rank0.get(l.chain)) continue;
    addLand(l.on, l.at);
  }
  // ends that stop within 2 mm of another size's line count too (several lines converge there)
  for (const i of ids) {
    const pts = chains[i].pts;
    for (const p of [pts[0], pts[pts.length - 1]]) {
      const seen = new Set<number>();
      grid.near(p, 2, (j, si) => {
        if (j === i || seen.has(j) || rank0.get(j) === rank0.get(i)) return;
        const pj = poly.get(j)!;
        if (segNearest(p, pj[si], pj[si + 1]).d <= 2) {
          seen.add(j);
          addLand(j, p);
        }
      });
    }
  }
  const step = 2;
  const minRun = 15;
  for (const i of ids) {
    const c = chains[i];
    const r = rank0.get(i)!;
    const smp = resample(c.pts, step);
    if (smp.length < 4) continue;
    const accompanied = smp.map((s) => {
      let hit = false;
      grid.near(s.p, 1.4 * sepMm, (j, si) => {
        if (hit || j === i || rank0.get(j) === r) return;
        const pj = poly.get(j)!;
        const q = segNearest(s.p, pj[si], pj[si + 1]);
        if (q.d <= 1.4 * sepMm) {
          const a = pj[si];
          const b = pj[si + 1];
          const L = dist(a, b) || 1;
          const dot = Math.abs((s.t.x * (b.x - a.x) + s.t.y * (b.y - a.y)) / L);
          if (dot > 0.8) hit = true;
        }
      });
      return hit;
    });
    // landing positions (arc length) on this chain
    const land: number[] = [];
    for (const at of landOn.get(i) ?? []) {
      let best = Infinity;
      let bs = 0;
      for (const sp of smp) {
        const d = dist(sp.p, at);
        if (d < best) {
          best = d;
          bs = sp.s;
        }
      }
      if (best <= step + 0.5) land.push(bs);
    }
    // runs of unaccompanied samples
    const runs: [number, number][] = [];
    let k = 0;
    while (k < smp.length) {
      if (accompanied[k]) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < smp.length && !accompanied[e + 1]) e++;
      runs.push([smp[k].s, smp[e].s]);
      k = e + 1;
    }
    const total = c.lengthMm;
    const accFrac = accompanied.filter(Boolean).length / accompanied.length;
    if (accFrac < 0.05 && total >= 30 && !sectioned.has(i)) {
      // never beside another size anywhere: one line drawn for every size (palto: the hem and the
      // right edge of piece 23 are drawn in the largest size's style)
      rankOf.delete(i);
      sharedFrom.set(i, r);
      continue;
    }
    const shared = runs.filter(([a, b]) => {
      if (b - a < minRun) return false;
      const nearLanding = (s: number) => land.some((x) => Math.abs(x - s) <= 10);
      const atStart = a <= step;
      const atEnd = b >= total - step - 0.5;
      return (
        (nearLanding(a) || atStart) &&
        (nearLanding(b) || atEnd) &&
        (nearLanding(a) || nearLanding(b))
      );
    });
    if (!shared.length) continue;
    // cut: keep size parts, emit shared parts as new chains
    const cuts: { a: number; b: number; shared: boolean }[] = [];
    let cur = 0;
    for (const [a, b] of shared) {
      if (a > cur + 1) cuts.push({ a: cur, b: a, shared: false });
      cuts.push({ a, b, shared: true });
      cur = b;
    }
    if (cur < total - 1) cuts.push({ a: cur, b: total, shared: false });
    const sizeParts = cuts.filter((x) => !x.shared);
    const sizeKeep = sizeParts.reduce(
      (best, x) => (!best || x.b - x.a > best.b - best.a ? x : best),
      null as null | { a: number; b: number },
    );
    const original = { ...c };
    for (const part of cuts) {
      const pts = sliceByArc(original.pts, part.a, part.b);
      if (pts.length < 2) continue;
      const len = part.b - part.a;
      if (part === sizeKeep) {
        chains[i] = { ...original, pts, lengthMm: len };
        continue;
      }
      const id = chains.length;
      chains.push({ ...original, id, pts, lengthMm: len, closed: false });
      if (part.shared) sharedFrom.set(id, r);
      else rankOf.set(id, r);
    }
    if (!sizeKeep) {
      // the whole chain was shared
      rankOf.delete(i);
      sharedFrom.set(i, r);
    }
  }
}

function sliceByArc(pts: PtMm[], a: number, b: number): PtMm[] {
  const out: PtMm[] = [];
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const L = dist(p, q);
    const s1 = s + L;
    if (s1 >= a && s <= b) {
      const t0 = L > 0 ? Math.max(0, (a - s) / L) : 0;
      const t1 = L > 0 ? Math.min(1, (b - s) / L) : 1;
      const P = { x: p.x + (q.x - p.x) * t0, y: p.y + (q.y - p.y) * t0 };
      const Q = { x: p.x + (q.x - p.x) * t1, y: p.y + (q.y - p.y) * t1 };
      if (!out.length) out.push(P);
      out.push(Q);
    }
    s = s1;
  }
  return out;
}

/** SIZESOCG: a stretch of one outline this long (mm) off the other's line: not a copy of it. */
const COPY_GAP_MM = 10;

/** Every stretch of each line lies on the other (within 0.3 mm), but for gaps < COPY_GAP_MM. */
function copyEndToEnd(a: Chain, b: Chain): boolean {
  const loop = (c: Chain) => (c.closed && c.pts.length > 2 ? [...c.pts, c.pts[0]] : c.pts);
  const off = (x: Chain, y: Chain) => {
    const q = loop(y);
    const g = new SegGrid(4);
    g.addPolyline(0, q);
    let run = 0;
    let worst = 0;
    let lead = -1;
    let prev: number | null = null;
    for (const sp of resample(loop(x), 1)) {
      let on = false;
      g.near(sp.p, 0.35, (_, si) => {
        if (!on && segNearest(sp.p, q[si], q[si + 1]).d <= 0.3) on = true;
      });
      if (on && lead < 0) lead = run;
      run = on ? 0 : run + (prev == null ? 0 : sp.s - prev);
      prev = sp.s;
      worst = Math.max(worst, run);
    }
    // a closed outline's gap may run over its seam
    return x.closed && lead > 0 ? Math.max(worst, lead + run) : worst;
  };
  return off(a, b) < COPY_GAP_MM && off(b, a) < COPY_GAP_MM;
}

/** OCG: chains of different size layers that coincide (≤ 0.2 mm everywhere) → [keep, drop[]]. */
function duplicatesAcrossRanks(
  chains: Chain[],
  rankOf: Map<number, number>,
  n: number,
): [number, number[]][] {
  const ids = [...rankOf.keys()];
  const grid = new SegGrid(8);
  for (const i of ids) grid.addPolyline(i, chains[i].pts);
  const groupOf = new Map<number, number>();
  const endToEnd = !debugFlag('SIZESOCG_OFF');
  const out: [number, number[]][] = [];
  for (const i of ids) {
    if (groupOf.has(i)) continue;
    const smp = resample(chains[i].pts, 3);
    const matches = new Map<number, number>();
    for (const s of smp) {
      const seen = new Set<number>();
      grid.near(s.p, 0.3, (j, si) => {
        if (j === i || seen.has(j) || rankOf.get(j) === rankOf.get(i)) return;
        if (segNearest(s.p, chains[j].pts[si], chains[j].pts[si + 1]).d <= 0.2) {
          seen.add(j);
          matches.set(j, (matches.get(j) ?? 0) + 1);
        }
      });
    }
    const dups = [...matches.entries()]
      .filter(
        ([j, k]) =>
          k >= 0.9 * smp.length &&
          Math.abs(chains[j].lengthMm - chains[i].lengthMm) < 0.1 * chains[i].lengthMm + 2 &&
          // SIZESOCG: a closed outline is a copy only end to end — nested strip outlines share
          // three sides and differ at their end (kombinezon's waistbands): each size's own,
          // never one size's outline made common and the others' dropped, own ends and all
          !(
            endToEnd &&
            (chains[i].closed || chains[j].closed) &&
            !copyEndToEnd(chains[i], chains[j])
          ),
      )
      .map(([j]) => j);
    const ranks = new Set([rankOf.get(i)!, ...dups.map((j) => rankOf.get(j)!)]);
    if (ranks.size >= Math.max(2, Math.ceil(n / 2))) {
      // LINEASSIGN-2: a line already in an earlier group (a copy of two kept lines, or an earlier
      // group's kept line) stays where that group put it — dropped twice it sat twice in the
      // ignore row (kombinezon #598/#602; #110 before SIZESOCG), a kept line dropped too sat in
      // common and in ignore
      const fresh = dups.filter((j) => !groupOf.has(j));
      for (const j of fresh) groupOf.set(j, i);
      groupOf.set(i, i);
      out.push([i, fresh]);
    }
  }
  return out;
}
