import { describe, expect, it } from 'vitest';
import type { Sheet } from '../../types';
import { interiorFoldEdges, printedFoldGuides } from './fold-guide';

function rectangle(left: number, bottom: number, right: number, top: number) {
  return [
    { x: left, y: bottom },
    { x: right, y: bottom },
    { x: right, y: top },
    { x: left, y: top },
  ];
}
function sheet(text = 'Fold Line', ambiguous = false) {
  // A vertical guide exercises the same test as a horizontal inscription.
  const path = (x: number) => ({
    pts: [
      { x, y: -40 },
      { x, y: 40 },
    ],
    src: { file: '0' },
    style: 0,
  });
  return {
    styles: [{ id: 0, strokeRgb: [0, 0, 0] }],
    texts: [
      {
        text,
        rotationDeg: 90,
        fontSizeMm: 4,
        bbox: { minX: 0, maxX: 4, minY: -6, maxY: 6 },
        src: { file: '0' },
      },
    ],
    paths: ambiguous ? [path(0), path(3)] : [path(0)],
  } as unknown as Sheet;
}
describe('interior printed fold', () => {
  const size8 = { size: '8', outer: rectangle(-20, -20, 20, 20) };
  const size10 = { size: '10', outer: rectangle(-20, -20, 20, 30) };
  const edgeSize = { size: '12', outer: rectangle(0, -20, 20, 40) };
  it('excludes travel along the labelled interior, preserving the end and the cut on fold', () => {
    const guides = printedFoldGuides(sheet(), 0.3);
    const skip = interiorFoldEdges(guides, [size8, size10, edgeSize], 0.3);
    expect(skip.get('8')?.skip({ x: 0, y: -4 }, { x: 0, y: 4 })).toBe(true);
    expect(skip.get('8')?.skip({ x: -10, y: 2 }, { x: 10, y: 2 })).toBe(false);
    expect(skip.get('8')?.skip({ x: 0, y: 30 }, { x: 0, y: 40 })).toBe(false);
    expect(skip.has('12')).toBe(false);
    expect(
      interiorFoldEdges(
        guides,
        [size8, { ...size8, size: '10', outer: size8.outer.slice().reverse() }],
        0.3,
      ).size,
    ).toBe(0);
  });
  it('requires an explicit local guide and one agreed axis', () => {
    expect(printedFoldGuides(sheet('Cut on fold'), 0.3)).toEqual([]);
    expect(printedFoldGuides(sheet('Fold Line', true), 0.3)).toEqual([]);
  });
});
