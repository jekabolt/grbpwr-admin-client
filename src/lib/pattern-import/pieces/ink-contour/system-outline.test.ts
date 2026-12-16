import { describe, expect, it } from 'vitest';
import type {
  ChainSet,
  IRPath,
  PieceCandidate,
  PieceFamily,
  PieceEdit,
  Seed,
  Sheet,
  SizeRun,
  Style,
} from '../../types';
import { cutOf, replacedFill } from '../operator-cut';
import { acceptOutlineEdit, applyOutlineAcceptances, waitsForOperator } from '../accept-outline';
import type { GuardPage } from '../guard/pdf-ink';
import { applySystemOutlines, offerSystemOutlines } from './system-outline';

const p = (x: number, y: number) => ({ x, y });
const corners = [p(10, 10), p(40, 10), p(40, 40), p(10, 40)];
const styles: Style[] = [null, [3, 1]].map((dash, id) => ({
  id,
  dash,
  widthMm: 0.3,
  strokeRgb: [0, 0, 0],
  layer: null,
  fill: false,
  clip: null,
}));
const axes = [
  [p(15, 10), p(35, 10)],
  [p(40, 15), p(40, 35)],
  [p(35, 40), p(15, 40)],
  [p(10, 35), p(10, 15)],
];
const turns = [
  [p(10, 14), corners[0], p(14, 10)],
  [p(36, 10), corners[1], p(40, 14)],
  [p(40, 36), corners[2], p(36, 40)],
  [p(14, 40), corners[3], p(10, 36)],
];
const box = { minX: 0, maxX: 50, minY: 0, maxY: 50 };
const src = (op: number) => ({ file: 'p', page: 0, op, sub: 0 });
function read(
  shown = corners,
  extra: IRPath[] = [],
  setChanges: Partial<ChainSet> = {},
  changes: Partial<PieceCandidate> = {},
  edits: PieceEdit[] = [],
) {
  const paths: IRPath[] = [...turns, ...axes]
    .map((pts, id) => ({ pts, id, style: id < 4 ? 0 : 1, closed: false, src: src(id) }))
    .concat(extra);
  const pg: GuardPage = {
    pose: {
      file: 'p',
      page: 0,
      widthMm: 50,
      heightMm: 50,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    styles,
    printedDashes: [{ size: 'S', dash: [3, 1], width: 0.3 }],
    strokes: paths.map((path) => ({ ...path, clip: box })),
    polygonPaint: { paths, straight: new Set(paths.map((path) => path.id)) },
  };
  const sheet = { paths, texts: [], poses: [pg.pose], styles } as unknown as Sheet;
  const set = {
    printedInk: [{ classId: 1, lines: axes }],
    classes: [{ id: 1, role: 'size', sizeLabel: 'S', chains: [] }],
    chains: [],
    ...setChanges,
  } as ChainSet;
  const run = { sizes: [{ label: 'S', rank: 0, classId: 1, file: 'p' }] } as SizeRun;
  const seed = { id: 1, at: p(25, 25), origin: 'text', text: { src: src(100) } } as Seed;
  const guard = {
    status: 'held' as const,
    issues: [{ kind: 'corner_miss' as const, at: p(10.3, 10) }],
  };
  const c = {
    seed: 1,
    rank: 0,
    outcome: 'closed',
    outer: corners,
    areaMm2: 900,
    bbox: box,
    guard,
    cornerBase: { points: shown, guard },
    ...changes,
  } as PieceCandidate;
  const families = offerSystemOutlines(
    [{ seed: 1, candidates: [c], monotone: true }],
    [seed],
    sheet,
    set,
    run,
    [pg],
    edits,
  );
  return { families, sheet, set, c: families[0].candidates[0] };
}
describe('system acceptance of the displayed outline', () => {
  it('saves the same shown points as the review button with its own evidence, including an offset on a clear side', () => {
    const shown = [corners[0], p(17, 10.12), p(32, 10.12), ...corners.slice(1)];
    const { families, sheet, set, c } = read(shown);
    expect(c.systemOutline).toBeDefined();
    const edit = {
      kind: 'system-outline' as const,
      seed: c.seed,
      rank: c.rank,
      key: c.systemOutline!.key,
    };
    const accepted = applySystemOutlines(families, [edit], sheet, set)[0].candidates[0];
    const manual = applyOutlineAcceptances(families, [acceptOutlineEdit(c, undefined)!])[0]
      .candidates[0];
    expect(accepted.outer).toEqual(manual.outer);
    expect(replacedFill(accepted)).toEqual(replacedFill(manual));
    const scene = {
      chains: [
        { id: 51, pts: [p(20, 20), p(30, 20)] },
        { id: 52, pts: [p(10, 18), p(10, 25)] },
      ],
      texts: [],
    };
    expect(cutOf(accepted, scene)?.inside).toEqual(cutOf(manual, scene)?.inside);
    expect(cutOf(accepted, scene)?.inside).toContain(51);
    expect(accepted.systemAccepted?.sources).toHaveLength(8);
    expect(accepted.operatorAccepted).toBeUndefined();
    expect(waitsForOperator(accepted)).toBe(false);
    expect(
      applySystemOutlines(families, [{ ...edit, key: 'older' }], sheet, set)[0].candidates[0],
    ).toBe(c);
    expect(waitsForOperator(applySystemOutlines(families, [], sheet, set)[0].candidates[0])).toBe(
      true,
    );
  });
  it('keeps a nearby excursion onto a distinct stroke for review even inside the width tolerance', () => {
    const shown = [
      corners[0],
      p(16, 10),
      p(18, 10.22),
      p(22, 10.22),
      p(24, 10),
      ...corners.slice(1),
    ];
    const foreign = {
      id: 10,
      style: 0,
      src: src(10),
      closed: false,
      pts: [p(17, 10.22), p(23, 10.22)],
    };
    expect(read(shown, [foreign]).c.systemOutline).toBeUndefined();
  });
  it('keeps the cut across white and a manually ignored source out of system acceptance', () => {
    expect(read([p(12, 10), ...corners.slice(1), p(10, 12)]).c.systemOutline).toBeUndefined();
    const set = {
      assigned: [{ chain: 1, classes: [] }],
      chains: [{ id: 1, ranges: [{ path: 4, from: 0, to: 1 }] }],
    } as unknown as Partial<ChainSet>;
    expect(read(corners, [], set).c.systemOutline).toBeUndefined();
  });
});

it('applies a verified shown mend and honours its undo before offering system acceptance', () => {
  const mend = {
    kind: 'spur' as const,
    at: p(10, 10),
    mm: 0.1,
    shiftMm: 0.1,
    lenMm: 1,
    witness: 'print' as const,
    patch: [p(10, 10)],
  };
  const { c, families, sheet, set } = read(corners, [], {}, { programMends: [mend] });
  expect(
    applySystemOutlines(
      families,
      [{ kind: 'system-outline', seed: c.seed, rank: c.rank, key: c.systemOutline!.key }],
      sheet,
      set,
    )[0].candidates[0].systemAccepted,
  ).toBeDefined();
  const undo = {
    kind: 'mend-undo' as const,
    seed: c.seed,
    rank: c.rank,
    fault: mend.kind,
    at: mend.at,
  };
  expect(read(corners, [], {}, {}, [undo]).c.systemOutline).toBeUndefined();
  expect(read(corners, [], {}, {}, [undo, { ...undo, undo: true }]).c.systemOutline).toBeDefined();
});

it('accepts a straight passage across a marking and keeps its other branches under review', () => {
  const offset = [corners[0], p(16, 10.12), p(30, 10.12), ...corners.slice(1)];
  const mark = { id: 21, style: 0, closed: false, src: src(21), pts: [p(22, 7), p(22, 13)] };
  const detour = [
    corners[0],
    p(21.9, 10),
    p(22, 10),
    p(22, 10.32),
    p(22.1, 10),
    ...corners.slice(1),
  ];
  const parallel = { ...mark, id: 22, src: src(22), pts: [p(20, 10.12), p(26, 10.12)] };
  expect(read(offset, [mark]).c.systemOutline).toBeDefined();
  expect(read(detour, [mark]).c.systemOutline).toBeUndefined();
  expect(read(offset, [mark, parallel]).c.systemOutline).toBeUndefined();
  expect(
    read(offset, [{ ...mark, pts: [p(22, 10.12), p(22, 13)] }]).c.systemOutline,
  ).toBeUndefined();
});
