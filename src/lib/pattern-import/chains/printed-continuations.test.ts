import { describe, expect, it } from 'vitest';
import type { ChainSet, Sheet } from '../types';
import type { GuardPage } from '../pieces/guard/pdf-ink';
import { printedContinuations } from './printed-continuations';

const point = (x: number, y: number) => ({ x, y });
function fixture(combined: boolean) {
  // Two independently labelled ranks. The four foreign 2 mm dashes run parallel on a third row.
  const paths = [0, 5]
    .flatMap((y) => [-2, 0, 2, 4, 6, 8].map((x) => [point(x, y), point(x + 2, y)]))
    .concat([0, 2, 4, 6].map((x) => [point(x, 1), point(x + 2, 1)]))
    .map((pts, id) => ({
      id,
      pts,
      closed: false,
      src: { file: 'test', page: 0, op: combined ? 0 : id, sub: id },
      style: 0,
    }));
  const styles: Sheet['styles'] = [
    {
      id: 0,
      widthMm: 0.35,
      strokeRgb: [0, 0, 0],
      fill: false,
      layer: null,
      clip: null,
      dash: null,
    },
  ];
  const sheet = { paths, styles } as Sheet;
  const chains = [0, 5, 6, 11].map((path, id) => ({
    id,
    pts: paths[path].pts,
    ranges: [{ path, from: 0, to: 1 }],
    closed: false,
    style: 0,
    lengthMm: 2,
    motif: null,
  }));
  const classes = ['XS', 'XL'].map((sizeLabel, id) => ({
    id,
    role: 'size',
    sizeLabel,
    chains: [2 * id, 2 * id + 1],
    totalLengthMm: 4,
  }));
  const set = { chains, classes } as ChainSet;
  const page = {
    styles,
    pose: {
      page: 0,
      file: 'test',
      widthMm: 20,
      heightMm: 10,
      residualMm: 0,
      toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    },
    strokes: paths.map((p) => ({ ...p, clip: { minX: -5, minY: -1, maxX: 15, maxY: 6 } })),
  } as GuardPage;
  return { sheet, set, page };
}
describe('original print between ranked ends', () => {
  it.each([false, true])(
    'restores both sizes and excludes 8 mm of foreign print; combined paint %s',
    (combined) => {
      const { sheet, set, page } = fixture(combined),
        out = printedContinuations(set, sheet, [page]);
      expect(out.classes.map((c) => c.chains.length)).toEqual([3, 3]);
      expect(out.chains.slice(4).map((c) => c.ranges.map((r) => r.path))).toEqual([
        [1, 2, 3, 4],
        [7, 8, 9, 10],
      ]);
    },
  );
  it('uses automatic ignore as a source but respects an explicitly excluded row', () => {
    const { sheet, set, page } = fixture(true);
    set.chains.push({
      ...set.chains[0],
      id: 4,
      pts: sheet.paths[2].pts,
      ranges: [{ path: 2, from: 0, to: 1 }],
    });
    set.classes.push({
      id: 2,
      role: 'ignore',
      sizeLabel: null,
      chains: [4],
      totalLengthMm: 2,
      evidence: [],
      confidence: 1,
    });
    const automatic = printedContinuations(set, sheet, [page]);
    expect(automatic.classes[0].chains).toHaveLength(3);
    const confirmed = printedContinuations(set, sheet, [page], new Set([2]));
    expect(confirmed.classes[0].chains).toEqual([0, 1]);
    expect(confirmed.classes[1].chains).toHaveLength(3);
    const moved = printedContinuations(set, sheet, [page], new Set(), [{ chain: 4, classes: [1] }]);
    expect(moved.classes[0].chains).toEqual([0, 1]);
  });

  it('drops the inferred run when an operator moves its anchor', () => {
    const { sheet, set, page } = fixture(false);
    const out = printedContinuations(set, sheet, [page], new Set(), [{ chain: 1, classes: [1] }]);
    expect(out.classes[0].chains).toEqual([0, 1]);
    expect(out.classes[1].chains).toHaveLength(3);
  });

  it('keeps a hole when the print is clipped or branches', () => {
    const { sheet, set, page } = fixture(true);
    page.strokes[2].clip = { minX: -2, maxX: 2, minY: -1, maxY: 6 };
    const branch = {
      ...sheet.paths[7],
      id: 99,
      src: { ...sheet.paths[7].src, sub: 99 },
      pts: [point(0, 5), point(2, 5.1)],
    };
    sheet.paths.push(branch);
    page.strokes.push({ ...branch, clip: page.strokes[0].clip });
    expect(printedContinuations(set, sheet, [page])).toBe(set);
  });
});
