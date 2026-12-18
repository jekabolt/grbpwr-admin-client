import { expect, it } from 'vitest';
import type { Chain, LineClass, SizeRun, IRPath } from '../../types';
import { targetPrint } from './target-print';
const p = (x: number, y: number) => ({ x, y });
const path = (id: number, op: number, y: number, x: number): IRPath => ({
  id,
  style: 0,
  src: { file: '0', page: 0, op, sub: id },
  closed: false,
  pts: [p(x, y), p(x + 1, y)],
});
const chain = (id: number): Chain => ({
  id,
  closed: false,
  pts: [],
  ranges: [{ path: id, from: 0, to: 1 }],
  style: 0,
  motif: null,
  lengthMm: 1,
});
const row = (id: number): LineClass => ({
  id,
  role: 'size',
  sizeLabel: String(id),
  chains: [id],
  totalLengthMm: 1,
  evidence: [],
  confidence: 1,
});
const set = { chains: [chain(0), chain(1)], classes: [row(0), row(1)] };
const run: SizeRun = {
  encoding: 'declared-dash',
  evidence: [],
  sizes: [0, 1].map((rank) => ({ rank, label: String(rank), classId: rank, file: '0' })),
};
const a = path(0, 10, 0, 0),
  b = path(1, 11, 1, 0),
  extension = path(2, 10, 0, 1),
  apart = path(3, 10, 0, 4);
it('shows original marks and their joined continuation for the selected size before any click', () => {
  expect(targetPrint({ paths: [a, b, extension, apart] }, set, run, 0, p(0, 0), 10)).toEqual({
    assigned: [a.pts],
    continuation: [extension.pts],
  });
  expect(targetPrint({ paths: [a, b, extension, apart] }, set, run, 1, p(0, 0), 10)).toEqual({
    assigned: [b.pts],
    continuation: [],
  });
});
it('does not extend an operation that also paints another size, or highlight hidden print', () => {
  const mixed = { ...b, src: { ...b.src, op: 10 } };
  const hidden = { ...extension, visibleEdges: [] };
  expect(
    targetPrint({ paths: [a, mixed, extension] }, set, run, 0, p(0, 0), 10).continuation,
  ).toEqual([]);
  expect(targetPrint({ paths: [a, b, hidden] }, set, run, 0, p(0, 0), 10).continuation).toEqual([]);
});
it('reports an unknown target when sizes share an indistinguishable class or the area is empty', () => {
  expect(
    targetPrint(
      { paths: [a] },
      set,
      { ...run, sizes: run.sizes.map((s) => ({ ...s, classId: 0 })) },
      0,
      p(0, 0),
      10,
    ).assigned,
  ).toEqual([]);
  expect(targetPrint({ paths: [a] }, set, run, 0, p(100, 100), 10).assigned).toEqual([]);
});
