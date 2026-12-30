import { beforeAll, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import { newLine, validateInternal } from './internal-model';
import { markPath } from './pattern-marks';
import { lineControls } from './internal-geometry';
import { breakPath, joinPaths, meetGuide, divideEdge, fillet } from './desk-operations';
import { pathOf } from 'lib/grade-map/geom';
let f: ShirtFixture;
beforeAll(async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  f = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
    file,
    'M',
  );
});
function line(...points: [number, number][]) {
  return newLine(
    f.pieces.find((o) => o.pieceId === 'FP_L')!,
    points.map(([x, y]) => ({ x, y })),
    'line',
  );
}
it('rounds a 90° corner and divides its cubic into equal arc spans without flattening', () => {
  const corner = line([90, 1080], [190, 1080], [190, 1180]);
  const rounded = fillet(f, corner, 1, 20);
  const split = divideEdge(f, rounded, 1, 4);
  expect(lineControls(f, split)).toHaveLength(7);
  expect(split.tangentFractions?.filter(Boolean)).toHaveLength(4);
  expect(pathOf(markPath(f, split), false)!.total).toBeCloseTo(160 + Math.PI * 10, 1);
  expect(() => validateInternal(f, [], [split])).not.toThrow();
  expect(() => fillet(f, corner, 1, 100)).toThrow(/fit/);
});
it('trims and extends only the closest end and leaves the other guide untouched', () => {
  const a = line([90, 1100], [190, 1100]);
  const b = line([175, 1090], [175, 1110]);
  const trimmed = meetGuide(f, a, b, false);
  expect(lineControls(f, trimmed)[1]!.x).toBeCloseTo(175);
  const extended = meetGuide(f, trimmed, line([205, 1090], [205, 1110]), true);
  expect(lineControls(f, extended)[1]!.x).toBeCloseTo(205);
  expect(lineControls(f, a)[1]!.x).toBeCloseTo(190);
  expect(() => meetGuide(f, a, line([92, 1150], [109, 1150]), true)).toThrow();
});
it('splits and rejoins an authored cubic, retaining tangents and identity', () => {
  const rounded = fillet(f, line([90, 1080], [190, 1080], [190, 1180]), 1, 15);
  const batch = breakPath(f, [rounded], rounded, 2);
  const joined = joinPaths(f, batch, batch[0]!, batch[1]!);
  expect(joined).toHaveLength(1);
  expect(joined[0]!.id).toBe(rounded.id);
  expect(markPath(f, joined[0]!)).toEqual(markPath(f, rounded));
});
