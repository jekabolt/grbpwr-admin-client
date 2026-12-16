import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceFamily, Seed, Sheet, SizeRun } from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { locatePrintedFragments } from './located-fragments';
const p = (x: number, y: number) => ({ x, y });
const pose = { file: 'a', page: 0, toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } };
const outer = [p(0, 0), p(10, 0), p(10, 10), p(0, 10)];
const src = (op: number, file = 'a') => ({ op, page: 0, file, sub: 0 });
const box = { minX: 0, maxX: 10, minY: 0, maxY: 10 };
const family = {
  seed: 0,
  candidates: [
    { rank: 0, outcome: 'leak', outer: [] },
    { rank: 1, outcome: 'closed', outer, bbox: box },
  ],
} as PieceFamily;
const seed = { id: 0, origin: 'text', at: p(5, 5), text: { src: src(8) } } as Seed;
const run = {
  sizes: [
    { rank: 0, classId: 1, label: 'S' },
    { rank: 1, classId: 2, label: 'M' },
  ],
} as SizeRun;
const paths = [
  { id: 2, src: src(2), style: 0, pts: [p(1, 2), p(3, 2)] },
  { id: 3, src: src(3), style: 0, pts: [p(5, 2), p(7, 2)] },
  { id: 4, src: src(4, 'b'), style: 0, pts: [p(1, 3), p(3, 3)] },
];
const sheet = {
  poses: [pose],
  paths,
  styles: [{ strokeRgb: [0, 0, 0], widthMm: 0.3, fill: false }],
} as Sheet;
const cls = { id: 1, role: 'size', chains: [1] };
const set = {
  classes: [cls, { ...cls, id: 2, chains: [] }],
  chains: [{ id: 1, ranges: paths.map((r) => ({ path: r.id, from: 0, to: 1 })) }],
} as ChainSet;
const page = {
  pose,
  strokes: paths
    .slice(0, 2)
    .map((path) => ({ src: path.src, clip: { ...box, maxX: 6 }, pts: path.pts })),
} as GuardPage;
function locate(data = set, pages = [page], families = [family], seeds = [seed], sh = sheet) {
  return locatePrintedFragments(families, seeds, run, data, sh, pages)[0].candidates[0];
}
describe('reviewing possible size strokes for an open outline', () => {
  it('keeps the original source pen lifts and clips the visible end without changing an open cut', () => {
    const c = locate();
    expect(c.printedFragments).toEqual([
      [p(1, 2), p(3, 2)],
      [p(5, 2), p(6, 2)],
    ]);
    expect(c.outer).toBe(family.candidates[0].outer);
    expect(c.outcome).toBe('leak');
  });
  it('omits ambiguous chain assignments, foreign sources, missing clip evidence and overlapping regions', () => {
    expect(locate({ ...set, classes: [set.classes[0], { ...set.classes[1], chains: [1] }] })).toBe(
      family.candidates[0],
    );
    expect(locate(set, [])).toBe(family.candidates[0]);
    expect(
      locate(set, [{ ...page, strokes: page.strokes.map((st) => ({ ...st, clip: null })) }]),
    ).toBe(family.candidates[0]);
    expect(locate(set, [page], [family, { ...family, seed: 1 }], [seed, { ...seed, id: 1 }])).toBe(
      family.candidates[0],
    );
  });
  it('omits a source path used by two differently assigned chains', () => {
    const result = locate({
      ...set,
      classes: [set.classes[0], { ...set.classes[1], chains: [2] }],
      chains: [...set.chains, { ...set.chains[0], id: 2, ranges: [{ path: 2, from: 0, to: 1 }] }],
    });
    expect(result.printedFragments).toEqual([[p(5, 2), p(6, 2)]]);
  });
  it('keeps a source path a set-aside (ignore) chain also uses: ignoring claims no stroke', () => {
    // 6f, 7 Dec — palto piece 5: 72's dashes shared their paths with an ignore chain
    const result = locate({
      ...set,
      classes: [...set.classes, { id: 3, role: 'ignore', chains: [2] }],
      chains: [...set.chains, { ...set.chains[0], id: 2, ranges: [{ path: 2, from: 0, to: 1 }] }],
    } as ChainSet);
    expect(result.printedFragments).toEqual([
      [p(1, 2), p(3, 2)],
      [p(5, 2), p(6, 2)],
    ]);
  });
  it('a stroke the PDF draws twice (copies apart by float noise) enters the fragments once', () => {
    // 6f, 8 Dec — palto page 13: size 72 drawn in up to five copies; «found» counted each
    const copy = { id: 5, src: src(5), style: 0, pts: [p(3 + 1e-7, 2 - 4e-7), p(1 - 3e-7, 2)] };
    const result = locate(
      {
        ...set,
        chains: [{ id: 1, ranges: [...paths, copy].map((r) => ({ path: r.id, from: 0, to: 1 })) }],
      } as ChainSet,
      [
        {
          ...page,
          strokes: [...page.strokes, { src: copy.src, clip: { ...box, maxX: 6 }, pts: copy.pts }],
        } as GuardPage,
      ],
      [family],
      [seed],
      { ...sheet, paths: [...paths, copy] } as Sheet,
    );
    expect(result.printedFragments).toEqual([
      [p(1, 2), p(3, 2)],
      [p(5, 2), p(6, 2)],
    ]);
  });
  it('uses separate marks when a size layer exists and omits the mark shared with a differently segmented layer', () => {
    const c = locate({
      ...set,
      printedInk: [
        { classId: 1, lines: [[p(2, 2), p(3, 3)]] },
        { classId: 2, lines: [[p(3, 3)]] },
      ],
    });
    expect(c.printedFragments).toEqual([[p(2, 2)]]);
  });
});

describe('manual review of source ranges', () => {
  const sh = {
    ...sheet,
    paths: [
      { ...paths[0], pts: [p(1, 2), p(2, 2), p(3, 2)], printedSize: 'S' },
      { ...paths[1], printedSize: 'S' },
    ],
  } as Sheet;
  const pg = {
    ...page,
    tableRanges: [
      { src: src(2), size: 'S', from: 0, to: 2 },
      { src: src(3), size: 'S', from: 0, to: 1 },
    ],
  };
  const data = {
    ...set,
    classes: [
      { ...set.classes[0], sizeLabel: 'S' },
      { ...set.classes[1], sizeLabel: 'M' },
    ],
    chains: [{ ...set.chains[0], id: 1, ranges: [{ path: 2, from: 0, to: 1 }] }],
  };
  it('resolves a partial ignore in the rebuilt source path and retains a disjoint source', () => {
    const r = locate(
      { ...data, assigned: [{ chain: 1, classes: [] }] },
      [pg],
      [family],
      [seed],
      sh,
    );
    expect(r.printedFragmentSources?.map((e) => [e.src.op, e.from, e.to, e.line])).toEqual([
      [2, 1, 2, [p(2, 2), p(3, 2)]],
      [3, 0, 1, sh.paths[1].pts],
    ]);
    expect(r.printedFragments).not.toContainEqual([p(1, 2), p(2, 2)]);
  });
  it('retains the independent fallback for an unrelated assignment and a partial PDF layer', () => {
    const candidate = locate(
      {
        ...data,
        assigned: [{ chain: 99, classes: [] }],
        printedInk: [{ classId: 1, lines: [[p(8, 8)]] }],
      },
      [page],
      [family],
      [seed],
      sh,
    );
    expect(candidate.printedFragments).toContainEqual([p(1, 2), p(2, 2)]);
  });
});

it('moves the original interval, preserves a distinct neighbour, and accepts only explicit sharing', () => {
  const open = {
    ...family,
    printedSearchBox: box,
    candidates: run.sizes.map((s) => ({ ...family.candidates[0], rank: s.rank })),
  };
  const source = {
    ...sheet,
    paths: paths
      .slice(0, 2)
      .map((v, i) => ({ ...v, pts: [p(1, 2 + i * 0.05), p(3, 2 + i * 0.05)] })),
  } as Sheet;
  const guard = {
    ...page,
    tableRanges: source.paths.map((v) => ({ src: v.src, size: 'S', from: 0, to: 1 })),
  };
  const check = (labels: number[]) => {
    const current = {
      ...set,
      classes: run.sizes.map((s) => ({
        ...set.classes[0],
        id: s.classId!,
        role: 'size' as const,
        sizeLabel: s.label,
        chains: labels.includes(s.classId!) ? [7] : [],
      })),
      assigned: [{ chain: 7, classes: labels }],
      chains: [{ ...set.chains[0], id: 7, ranges: [{ path: 2, from: 0, to: 1 }] }],
    };
    return locatePrintedFragments([open], [seed], run, current, source, [guard])[0].candidates;
  };
  const ops = (c: (typeof family.candidates)[number]) =>
    c.printedFragmentSources?.map((v) => v.src.op) ?? [];
  const move = check([2]);
  expect(ops(move[0])).toEqual([3]);
  expect(ops(move[1])).toEqual([2]);
  expect(move[1].printedFragmentSources?.[0]).toMatchObject({
    sampleSize: 'S',
    line: source.paths[0].pts,
  });
  const shared = check([1, 2]);
  expect(ops(shared[0])).toEqual([2, 3]);
  expect(ops(shared[1])).toEqual([2]);
  const ignored = check([]);
  expect(ops(ignored[0])).toEqual([3]);
  expect(ops(ignored[1])).toEqual([]);
});

describe('using the visible centre of a filled PDF dash', () => {
  const marks = [p(2, 2), p(4, 2), p(6, 2)];
  const outline = [p(1, 1), p(7, 1), p(7, 3), p(1, 3)];
  const glyph = { op: 2, sub: 0, size: 'S', marks, filledOutline: outline };
  const path = { ...paths[0], pts: outline, closed: true };
  const sh = { ...sheet, paths: [path], styles: [{ ...sheet.styles[0], fill: true }] };
  const data = { ...set, printedInk: [{ classId: 1, lines: [marks, [p(8, 8)]] }] };
  const read = (pg: GuardPage, d = data) => locate(d, [pg], [family], [seed], sh);

  it('passes one visible stroke and its PDF reference, leaving separate marks as points', () => {
    const c = read({ ...page, glyphs: [glyph] });
    const visible = [p(1, 2), ...marks, p(7, 2)];
    expect(c.printedFragments).toEqual([visible, [p(8, 8)]]);
    expect(c.printedFragmentSources).toEqual([{ src: path.src, from: 0, to: 4, line: visible }]);
    expect(c.outcome).toBe('leak');
  });

  it('does not bridge a mask cut between two visible samples or connect unsourced dash samples', () => {
    const mask = [
      p(0, 0),
      p(10, 0),
      p(10, 5),
      p(3.2, 5),
      p(3.2, 1.5),
      p(2.8, 1.5),
      p(2.8, 5),
      p(0, 5),
    ];
    const clipped = read({
      ...page,
      glyphs: [{ ...glyph, clip: 'marked' }],
      glyphClips: { marked: { box, masks: [mask] } },
    });
    for (const candidate of [clipped, read(page)])
      expect(candidate.printedFragments).toEqual([...marks.map((point) => [point]), [p(8, 8)]]);
  });

  it('uses the whole bracketed source only while its marks remain exclusive', () => {
    const pg = { ...page, glyphs: [{ ...glyph, size: '' }] };
    const bracketed = {
      ...data,
      printedInk: [{ classId: 1, lines: [[p(8, 8)]] }],
      chains: [
        { ...set.chains[0], bracketedPen: 'S', ranges: [{ path: path.id, from: 0, to: 4 }] },
      ],
    };
    expect(read(pg, bracketed).printedFragmentSources?.[0].line).toEqual([
      p(1, 2),
      ...marks,
      p(7, 2),
    ]);
    for (const local of [bracketed.printedInk, data.printedInk]) {
      const conflict = {
        ...bracketed,
        printedInk: [...local, { classId: 2, lines: [[marks[1]]] }],
      };
      expect(read(pg, conflict).printedFragmentSources).toBeUndefined();
    }
  });

  it('respects a manual exclusion of the source figure', () => {
    const result = read(
      { ...page, glyphs: [glyph] },
      { ...data, assigned: [{ chain: 1, classes: [] }] },
    );
    expect(result.printedFragments).toEqual([[p(8, 8)]]);
    expect(result.printedFragmentSources).toBeUndefined();
  });
});
