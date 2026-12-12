import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import { seamLengthDiagnostics } from './seam-length-check';
import { resolveSide, seamSpanFromSide } from './sewing';
import { capReviewSelection, sleeveCapReviews } from './sleeve-cap-review';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
let fixture: ShirtFixture;

beforeAll(async () => {
  if (source) fixture = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source)).buffer);
}, 30_000);

it.skipIf(!source)('reports mirrored cap sectors in anatomical order and highlights both sides of their shared notch', () => {
  const review = sleeveCapReviews(fixture, seamLengthDiagnostics(fixture).measured);
  expect(review.map(({ side }) => side)).toEqual(['right', 'left']);
  for (const sleeve of review) {
    const [front, back] = sleeve.regions;
    expect(front!.sectors.map(({ title }) => title)).toEqual(['Shoulder to notch', 'Notch to underarm']);
    expect(back!.sectors.map(({ title }) => title)).toEqual(['Shoulder to yoke join', 'Yoke join to underarm']);
    expect(front!.sum!.cap).toBeCloseTo(258.32, 2);
    expect(front!.sum!.armhole).toBeCloseTo(258.11, 2);
    expect(back!.sum!.cap).toBeCloseTo(266.16, 2);
    expect(sleeve.sum!.cap).toBeCloseTo(524.48, 2);

    const sector = front!.sectors[0]!;
    expect(sector.cap - sector.armhole).toBeCloseTo(1.04, 2);
    const selection = capReviewSelection(review, { side: sleeve.side, region: 'front', section: sector.id });
    expect(selection).toEqual([sector]);
    const handedness = sleeve.side === 'right' ? 'R' : 'L';
    expect(selection[0]!.runs.map(({ pieceId }) => pieceId)).toEqual(['SL_' + handedness, 'FP_' + handedness]);
    expect(sector.notchEnds.filter(Boolean)).toHaveLength(1);
  }
});

it.skipIf(!source)('keeps actual ease independent of a section target and avoids totals for disconnected sewing', () => {
  const rightFront = fixture.seams.find(({ name }) => name === 'R armhole 1')!;
  const pair = seamLengthDiagnostics(fixture).measured.find(({ seam }) => seam.id === rightFront.id)!;
  const sectionEase = [{ section: pair.notches!.sections![0]!.key, easeMm: -0.5 }];
  const adjusted = { ...fixture,
    seams: fixture.seams.map((seam) => seam.id === rightFront.id ? { ...seam, sectionEase } : seam),
  };
  const reviewed = sleeveCapReviews(adjusted, seamLengthDiagnostics(adjusted).measured);
  const sector = reviewed[0]!.regions[0]!.sectors[0]!;
  expect(sector.target).toBe(0.5);
  expect(sector.cap - sector.armhole - sector.target!).toBeCloseTo(0.54, 2);

  const partial = { ...adjusted, seams: adjusted.seams.filter(({ name }) => name !== 'R armhole 3') };
  const report = sleeveCapReviews(partial, seamLengthDiagnostics(partial).measured)[0]!;
  expect(report.sum).toBeUndefined();
  expect(report.regions[0]!.sum!.cap).toBeCloseTo(258.32, 2);
  expect(report.regions[1]!.sum).toBeUndefined();
  expect(report.regions[1]!.warnings.map(({ message }) => message)).toContain('Lower back: check the sleeve and armhole connection.');

  const overlapping = { ...fixture,
    seams: fixture.seams.map((seam) => seam.name === 'R armhole 3' ? { ...seam, sideA: rightFront.sideA } : seam),
  };
  const invalid = sleeveCapReviews(overlapping, seamLengthDiagnostics(overlapping).measured)[0]!;
  expect(invalid.sum).toBeUndefined();
  expect(invalid.regions[1]!.sum).toBeUndefined();
  expect(invalid.regions[1]!.warnings.map(({ message }) => message)).toContain('Lower back: check the adjoining sleeve cap spans.');

  const reversed = { ...fixture,
    seams: fixture.seams.map((seam) => seam.id === rightFront.id ? { ...seam, direction: 'reversed' as const } : seam),
  };
  const reverseReport = sleeveCapReviews(reversed, seamLengthDiagnostics(reversed).measured)[0]!;
  expect(reverseReport.regions[0]!.warnings.map(({ message }) => message)).toContain('Front: reverse the seam to pair the corresponding ends.');
  expect(reverseReport.sum).toBeUndefined();

  const lower = fixture.seams.find(({ name }) => name === 'R armhole 3')!;
  const testGap = (from: string, to: string) => {
    const broken = { ...fixture, seams: fixture.seams.map((seam) => seam.id === lower.id
      ? { ...seam, sideA: resolveSide(fixture, { ...seamSpanFromSide(seam.sideA), from, to }) } : seam) };
    const report = sleeveCapReviews(broken, seamLengthDiagnostics(broken).measured)[0]!;
    expect(report.regions[1]!.sum).toBeUndefined();
    expect(report.sum).toBeUndefined();
  };
  testGap('SL_R:cut:1', 'SL_R:cut:137');
  testGap('SL_R:cut:7', 'SL_R:cut:143');

  const missingNotches = { ...fixture, pieceFeatures: new Map([...fixture.pieceFeatures].map(([key, features]) =>
    [key, { ...features, notches: [] }])) };
  const unmarked = sleeveCapReviews(missingNotches, seamLengthDiagnostics(missingNotches).measured)[0]!;
  expect(unmarked.regions[0]!.sectors).toHaveLength(1);
  expect(unmarked.regions[0]!.sectors[0]!.warning).toBe('No paired notches on the front seam.');
  expect(unmarked.regions[0]!.sum!.cap).toBeCloseTo(258.32, 2);
}, 20_000);
