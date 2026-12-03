import { describe, expect, it } from 'vitest';
import type {
  ChainSet,
  IRPath,
  PieceCandidate,
  PieceEdit,
  PtMm,
  Sheet,
  SizeRun,
  Style,
} from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { selectPrintedContours } from './select';
import { restoreNativePolygon } from './native-polygon';

const xy = (x: number, y: number) => ({ x, y });
const corners = [xy(5, 5), xy(25, 5), xy(25, 20), xy(5, 20)];
const guide = [xy(5.5, 5.4), ...corners.slice(1)];
const styles: Style[] = [null, [3, 1], [1, 3]].map((dash, id) => ({
  id,
  dash,
  widthMm: 0.3,
  strokeRgb: [0, 0, 0],
  layer: null,
  fill: false,
  clip: null,
}));
function path(id: number, pts: PtMm[], style = 0): IRPath {
  return { id, pts, style, closed: false, src: { file: 'p', page: 0, op: id, sub: 0 } };
}
function toward(p: PtMm, q: PtMm) {
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  return xy(p.x + (q.x - p.x) / d, p.y + (q.y - p.y) / d);
}
function series(vertices = corners) {
  return vertices.flatMap((p, i) => {
    const b = vertices[(i + 1) % vertices.length],
      a = vertices[(i + vertices.length - 1) % vertices.length];
    return [
      path(2 * i, [toward(p, a), p, toward(p, b)]),
      path(2 * i + 1, [toward(p, b), toward(b, p)], 1),
    ];
  });
}
function tile(paths = series()): GuardPage {
  return {
    pose: {
      file: 'p',
      page: 0,
      widthMm: 40,
      heightMm: 40,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    strokes: [],
    styles,
    printedDashes: [
      { size: 'S', width: 0.3, dash: [3, 1] },
      { size: 'M', width: 0.3, dash: [1, 3] },
    ],
    polygonPaint: { paths, straight: new Set(paths.map((p) => p.id)) },
  };
}
const restore = (paths: IRPath[]) => restoreNativePolygon(guide, [tile(paths)], 'S');
describe('native polygon assembled from ordered operations', () => {
  it('uses the printed turns and retains winding, including a nonrectangular corner', () => {
    const poly = [...corners.slice(0, 2), xy(25, 15), xy(20, 20), corners[3]].reverse();
    const result = restoreNativePolygon(poly, [tile(series(poly))], 'S');
    expect(result).toEqual(poly);
    expect(restore(series())).toEqual(corners);
  });
  it('requires all turns and independent pen support on each side', () => {
    expect(restore(series().filter((p) => p.id !== 0))).toBeUndefined();
    expect(restore(series().filter((p) => p.id !== 3))).toBeUndefined();
    expect(
      restore(series().map((p) => ({ ...p, style: p.style === 1 ? 2 : p.style }))),
    ).toBeUndefined();
  });
  it('rejects parallel print runs and mixed size attribution', () => {
    const other = series(corners.map((p) => xy(p.x + 0.15, p.y)));
    expect(restore([...series(), path(9, [xy(30, 30), xy(31, 30)]), ...other])).toBeUndefined();
    expect(restore([...series(), path(20, [xy(6, 5), xy(9, 5)], 2)])).toBeUndefined();
  });
  it('requires a full visible corner and a contiguous sequence of paint', () => {
    const paths = series();
    const masked = tile(paths);
    masked.styles = [...styles, { ...styles[0], id: 3, clip: 'unknown' }];
    masked.polygonPaint!.paths = paths.map((p) => (p.id === 0 ? { ...p, style: 3 } : p));
    expect(restoreNativePolygon(guide, [masked], 'S')).toBeUndefined();
    const curved = tile(paths);
    curved.polygonPaint!.straight = new Set(paths.filter((p) => p.id !== 0).map((p) => p.id));
    expect(restoreNativePolygon(guide, [curved], 'S')).toBeUndefined();
    const hidden = { ...path(9, [xy(9, 5), xy(10, 5)]), unknownPaint: true as const };
    expect(restore([...paths.slice(0, 4), hidden, ...paths.slice(4)])).toBeUndefined();
  });
  it('cannot discard a visible spur in either direction', () => {
    expect(restore([...series(), path(20, [xy(10, 5), xy(10, 5.5)])])).toBeUndefined();
    const withNotch = [corners[0], xy(10, 5), xy(10, 7), xy(10.2, 5), ...corners.slice(1)];
    expect(restoreNativePolygon(withNotch, [tile()], 'S')).toBeUndefined();
  });
  it('requires positive overlap of the two independently attributed page strokes', () => {
    // The overlap is bracketed by the left and right pair of printed turns.
    const all = series();
    const left = tile([all[5], all[6], all[7], all[0], all[1]]);
    left.pose.widthMm = 16;
    const right = tile([all[1], all[2], all[3], all[4], all[5]]);
    right.pose.page = 1;
    function moveRight(frameStart: number) {
      right.pose.toSheet.e = frameStart;
      right.polygonPaint!.paths = [all[1], all[2], all[3], all[4], all[5]].map((p) => ({
        ...p,
        pts: p.pts.map((q) => xy(q.x - frameStart, q.y)),
      }));
    }
    moveRight(13);
    expect(restoreNativePolygon(guide, [right, left], 'S')).toEqual(corners);
    moveRight(16);
    expect(restoreNativePolygon(guide, [right, left], 'S')).toBeUndefined();
  });
  it('uses page coordinates for clipping and sheet coordinates for the confirmed axes', () => {
    const page = tile();
    page.pose.toSheet = { a: 0, b: 1, c: -1, d: 0, e: 100, f: 80 };
    const transform = (p: PtMm) => xy(100 - p.y, 80 + p.x);
    expect(restoreNativePolygon(guide.map(transform), [page], 'S')).toEqual(corners.map(transform));
  });
});

it('selects a complete native polygon for an unjudged fill and preserves manual decisions', () => {
  const page = tile();
  const bounds = { minX: 5, minY: 5, maxX: 35, maxY: 30 };
  const expected = [corners[0], xy(35, 5), xy(35, 30), xy(5, 30)];
  const fill: PieceCandidate = {
    seed: 1,
    rank: 0,
    outcome: 'closed',
    outer: [xy(5.5, 5.4), ...expected.slice(1)],
    areaMm2: 738,
    bbox: bounds,
    walls: [],
    inside: [],
    textsInside: [],
    sourceCoverage: 0,
    p95Mm: 0,
    guard: { status: 'not-judged', issues: [] },
  };
  const sheet: Sheet = {
    id: 0,
    poses: [page.pose],
    pairs: [],
    bbox: bounds,
    missing: [],
    paths: [],
    texts: [],
    rasters: [],
    styles: page.styles,
    warnings: [],
  };
  const set: ChainSet = {
    chains: [],
    classes: [],
    bundles: [],
    orphans: [],
    warnings: [],
    printedInk: [{ classId: 0, lines: [] }],
  };
  const run: SizeRun = {
    encoding: 'declared-dash',
    evidence: [],
    sizes: [{ rank: 0, classId: 0, file: 'p', label: 'S' }],
  };
  const select = (paths: IRPath[], edits: PieceEdit[] = []) =>
    selectPrintedContours(
      [{ seed: fill.seed, monotone: true, candidates: [fill] }],
      sheet,
      set,
      run,
      [tile(paths)],
      edits,
      0.3,
      () => {},
    )[0].candidates[0];
  const paths = series(expected);
  const selected = select(paths);
  const start = selected.outer.findIndex((p) => p.x === expected[0].x && p.y === expected[0].y);
  expect(start).toBeGreaterThanOrEqual(0);
  expect([...selected.outer.slice(start), ...selected.outer.slice(0, start)]).toEqual(expected);
  expect(selected).toMatchObject({
    contourSource: 'native-polygon',
    guard: { status: 'ready' },
  });
  expect(
    select(paths, [
      {
        kind: 'corner',
        seed: fill.seed,
        rank: fill.rank,
        issue: expected[0],
        pin: expected[0],
        handles: expected,
      },
    ]),
  ).toBe(fill);
  expect(select(paths.filter((p) => p.id !== 1))).toBe(fill);
});
