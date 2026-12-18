import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, Sheet } from '../../types';
import type { GuardPage } from '../guard/pdf-ink';
import { clippedGapInk } from './clipped-gap-ink';

const p = (x: number, y: number) => ({ x, y });
const src = (op: number) => ({ file: 'pdf', page: 0, op, sub: 0 });
function fixture() {
  const edge = [p(19, 11), p(21, 9)],
    cut = [p(19.7, 10.3), p(20.3, 9.7)];
  const masks = [
    [p(10, 9), p(10, 11), ...edge],
    [...edge, p(21, 20), p(19, 20)],
  ];
  const fills = [
    [p(17, 9.7), p(17, 10.3), ...cut],
    [...cut, p(20.3, 15), p(19.7, 15)],
    [p(14, 9.7), p(14, 10.3), p(15, 10.3), p(15, 9.7)],
    [],
  ];
  const ends = [
    [p(6, 10), p(9, 10)],
    [p(20, 21), p(20, 24)],
  ];
  const paths = [...fills, ...ends].map((points, id) => ({
    id,
    src: src(id),
    style: id === 1 ? 1 : id < 4 ? 0 : 2,
    closed: id < 4,
    pts: points,
    visibleFill: points,
  }));
  const paint = { fill: true, widthMm: 0, strokeRgb: [0, 0, 0] };
  const styles = [...masks.map((clipQuad, i) => ({ ...paint, clipQuad, clip: String(i) })), paint];
  const page = {
    pose: { file: 'pdf', page: 0, toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } },
    symbolic: {
      tiles: [{ size: '18', period: 10 }],
      page: {
        paths,
        styles,
        glyphClips: { '0': { masks: [masks[0]] }, '1': { masks: [masks[1]] } },
      },
    },
    glyphs: [
      ...ends.map((marks, i) => ({ op: 4 + i, sub: 0, marks, size: '18' })),
      { op: 2, sub: 0, marks: [p(14.5, 10)], size: '24' },
    ],
  } as unknown as GuardPage;
  const c = {
    stretchLine: { gaps: [{ from: ends[0][1], to: ends[1][0], bends: true }] },
    printedFragmentSources: ends.map((line, i) => ({ src: src(4 + i), line })),
  } as unknown as PieceCandidate;
  const sheet = { paths } as unknown as Sheet;
  const set = {
    chains: [{ id: 7, ranges: [{ path: 4, from: 0, to: 1 }] }],
    classes: [],
  } as unknown as ChainSet;
  return { page, c, sheet, set, read: () => clippedGapInk(c, '18', [page], sheet, set) };
}
describe('clipped ink in an unattended gap', () => {
  it('uses only visible unsigned fills on the two signed continuations', () => {
    const f = fixture(),
      rows = f.read();
    expect(rows.map((r) => r.src.op)).toEqual([0, 1]);
    expect(rows.map((r) => r.line[0])).toEqual([p(20, 10), p(20, 10)]);
    expect(rows.map((r) => r.line.at(-1))).toEqual([p(17, 10), p(20, 15)]);
  });
  it('withdraws both arms when an anchor has an explicit line decision', () => {
    const f = fixture();
    f.set.assigned = [{ chain: 7, classes: [] }];
    expect(f.read()).toEqual([]);
  });
  it('abstains when a second pen also continues on the same axis', () => {
    const f = fixture();
    f.page.glyphs!.push({ ...f.page.glyphs![0], op: 22, size: '20' });
    expect(f.read()).toEqual([]);
  });
  it('abstains when the shared clip edge has no visible paint on one side', () => {
    const f = fixture();
    f.page.symbolic!.page.paths[1].visibleFill = [];
    expect(f.read()).toEqual([]);
  });
});
