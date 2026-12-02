import { describe, it, expect } from 'vitest';
import type {
  Sheet,
  Seed,
  SizeRun,
  PieceFamily,
  SourceFileInfo,
  IRText,
  PieceEdit,
  WriteJob,
} from '../types';
import { proposeSizeMap } from '../sizes/map';
import { buildPieceSpecsDetailed } from '../semantics/build';
import { writeDxfDetailed } from '../write';
import { sameReviewOutline } from './ink-contour/source-span';
import { applySharedOutlineChoices, reviewSharedOutlines } from './shared-outline';

const box = { minX: 0, minY: 0, maxX: 100, maxY: 60 };
const pts = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 60 },
  { x: 0, y: 60 },
];
const title: IRText = {
  id: 1,
  text: 'A - Panel',
  anchor: { x: 40, y: 20 },
  bbox: { minX: 40, minY: 20, maxX: 65, maxY: 24 },
  fontSizeMm: 4,
  rotationDeg: 0,
  layer: null,
  src: { file: '0', page: 0, op: 2, sub: 0 },
};
const tag = { ...title, id: 2, text: 'ALL SIZES', src: { ...title.src, op: 3 } };
const seed: Seed = { id: 0, origin: 'text', at: title.anchor, text: title, variant: null };
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: ['S', 'M', 'L'].map((label, rank) => ({ label, rank, file: null, classId: rank })),
};
const map = proposeSizeMap(
  run,
  run.sizes.map((s) => ({ token: s.label, name: s.label, sizeId: s.rank + 1, rank: s.rank })),
);
const file: SourceFileInfo = {
  kind: 'pdf',
  id: '0',
  name: 'drawing',
  bytes: 100,
  pages: 1,
  sha256: 'first',
};
const sheet: Sheet = {
  id: 0,
  bbox: box,
  paths: [{ id: 0, style: 0, src: { ...title.src, op: 1 }, pts, closed: true, visibleEdges: true }],
  texts: [title, tag],
  styles: [
    { id: 0, widthMm: 0.5, fill: false, strokeRgb: [0, 0, 0], dash: null, clip: null, layer: null },
  ],
  poses: [
    {
      file: '0',
      page: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      widthMm: 120,
      heightMm: 90,
      residualMm: 0,
    },
  ],
  pairs: [],
  missing: [],
  warnings: [],
  rasters: [],
};
const family: PieceFamily = {
  seed: 0,
  monotone: true,
  candidates: run.sizes.map((s) => ({
    seed: 0,
    rank: s.rank,
    bbox: box,
    outer: pts,
    outcome: 'closed',
    areaMm2: 6000,
    walls: [],
    textsInside: [1, 2],
    inside: [],
    sourceCoverage: 1,
    p95Mm: 0,
    guard: { status: 'held', issues: [{ kind: 'own', at: pts[0] }] },
  })),
};
const review = (edits: PieceEdit[] = [], data = sheet, f = family, m = map, source = file) =>
  applySharedOutlineChoices(
    reviewSharedOutlines([f], data, [seed], run, m, [source], 3, null),
    edits,
  )[0];
const edit: PieceEdit = { kind: 'shared-outline', seed: 0, key: review().sharedOutline!.key };

describe('manual confirmation of a shared printed outer path', () => {
  it('binds one reversible decision to the current source, mapping, label and geometry', () => {
    expect(review().sharedOutline?.confirmed).toBe(false);
    expect(review([edit]).sharedOutline?.confirmed).toBe(true);
    expect(
      review([edit], sheet, family, map, { ...file, sha256: 'second' }).sharedOutline?.confirmed,
    ).toBe(false);
    expect(
      review([edit], { ...sheet, texts: [title, { ...tag, src: { ...tag.src, op: 9 } }] })
        .sharedOutline?.confirmed,
    ).toBe(false);
    const changed = {
      ...map,
      entries: map.entries.map((e) => ({ ...e, card: { ...e.card!, token: e.card!.token + '2' } })),
    };
    expect(review([edit], sheet, family, changed).sharedOutline?.confirmed).toBe(false);
    const moved = {
      ...family,
      candidates: family.candidates.map((c) => ({
        ...c,
        outer: pts.map((p) => ({ ...p, x: p.x + 0.1 })),
      })),
    };
    expect(review([edit], sheet, moved).sharedOutline?.confirmed).toBe(false);
    expect(review().sharedOutline?.confirmed).toBe(false);
  });
  it('rejects a sub-tolerance loop in either input, including a matching loop in both', () => {
    const bow = [
      pts[0],
      { x: 45, y: 0 },
      { x: 46, y: 0.18 },
      { x: 45, y: 0.18 },
      { x: 46, y: 0 },
      ...pts.slice(1),
      pts[0],
    ];
    const withRing = (outer: typeof pts) => ({
      ...family,
      candidates: family.candidates.map((c) => ({ ...c, outer })),
    });
    const withPath = (points: typeof pts) => ({
      ...sheet,
      paths: [{ ...sheet.paths[0], pts: points }],
    });
    expect(sameReviewOutline(bow, pts)).toBe(true);
    expect(review([], sheet, withRing(bow)).sharedOutline).toBeUndefined();
    expect(review([], withPath(bow)).sharedOutline).toBeUndefined();
    expect(review([edit], withPath(bow), withRing(bow)).sharedOutline).toBeUndefined();
    const closed = [...pts, { x: pts[0].x, y: pts[0].y + 2e-13 }];
    expect(review([], withPath([...pts, pts[0]]), withRing(closed)).sharedOutline).toBeDefined();
    for (const bad of [
      [pts[0], { x: 60, y: 0 }, { x: 40, y: 0 }, ...pts.slice(1)],
      [pts[0], pts[1], pts[2], { x: 50, y: 0 }, pts[3]],
      [pts[0], pts[1], pts[2], pts[1], pts[3]],
    ])
      expect(review([], withPath(bad), withRing(bad)).sharedOutline).toBeUndefined();
  });
  it('refuses document ranges, internal labels, ambiguous paths, partial coverage and differing sizes', () => {
    for (const text of [
      'Ladies Sizes 00 to 32',
      'Ruffles placement for all sizes',
      'Placement (all sizes)',
    ])
      expect(
        review([], { ...sheet, texts: [title, { ...tag, text }] }).sharedOutline,
      ).toBeUndefined();
    for (const paths of [
      [...sheet.paths, { ...sheet.paths[0], id: 5 }],
      [{ ...sheet.paths[0], visibleEdges: undefined }],
      [
        ...sheet.paths,
        { ...sheet.paths[0], pts: pts.map((p) => ({ x: 30 + p.x / 2, y: 15 + p.y / 2 })) },
      ],
    ])
      expect(review([edit], { ...sheet, paths }).sharedOutline).toBeUndefined();
    expect(
      review([edit], sheet, { ...family, candidates: family.candidates.slice(1) }).sharedOutline,
    ).toBeUndefined();
    const wrong = {
      ...family,
      candidates: family.candidates.map((c, i) =>
        i ? c : { ...c, outer: pts.map((p) => ({ ...p, x: p.x + 4 })) },
      ),
    };
    expect(review([edit], sheet, wrong).sharedOutline).toBeUndefined();
  });
  it.each(['r12', 'r2000'] as const)(
    'exports every mapped confirmation on its operator layer and removes them on undo (%s)',
    (dialect) => {
      function write(edits: PieceEdit[], sizeMap = map) {
        const { output } = buildPieceSpecsDetailed({
          families: [review(edits)],
          sheet,
          run,
          sizeMap,
          set: { chains: [], classes: [], bundles: [], orphans: [], warnings: [] },
          fileAllowance: { meaning: 'cut', allowanceMm: 10, origin: 'operator', evidence: [] },
          pieceOverrides: {
            0: {
              code: 'PNL',
              displayName: 'Panel',
              mods: [],
              nameOrigin: 'operator',
              piecesPerGarment: 1,
              pairHand: null,
              unfoldedFold: false,
              ungraded: true,
            },
          },
          operatorGrain: { 0: { a: { x: 30, y: 20 }, b: { x: 70, y: 20 } } },
        });
        expect(output.blocked).toEqual([]);
        const job: WriteJob = {
          pieces: output.pieces.map((p) => ({ ...p, fabrics: ['main'] })),
          techCardId: 1,
          dialect,
          generator: 'test',
          scope: {
            scopeKey: 'main',
            fabricPurpose: 'main',
            bomLineKey: '',
            label: 'main',
            isInterlining: false,
          },
          sizes: sizeMap.entries.map((e) => ({ ...e.card!, sourceLabel: e.source.label })),
          source: {
            files: [],
            scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
            sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
            sizeEncoding: 'single',
            variant: null,
          },
        };
        return writeDxfDetailed(job, { embed: null, now: () => new Date(0) });
      }
      const before = write([]),
        after = write([edit]);
      expect(after.plan.blocks).toEqual(before.plan.blocks);
      for (const size of run.sizes)
        expect(after.bareText).toContain('OPERATOR PNL SIZE ' + size.label);
      expect(after.bareText).toContain('OPERATOR_CONFIRMED');
      expect(before.bareText).not.toContain('OPERATOR PNL SIZE');
      const remapped = {
        ...map,
        entries: map.entries.map((e, i) =>
          i === 1 ? { ...e, card: { ...e.card!, sizeId: 99 } } : e,
        ),
      };
      expect(write([edit], remapped).bareText).not.toContain('OPERATOR PNL SIZE');
      expect(write([]).bareText).toBe(before.bareText);
    },
  );
});
