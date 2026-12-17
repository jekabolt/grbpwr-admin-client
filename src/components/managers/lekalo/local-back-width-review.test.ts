import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import {
  backWidthArea, backWidthDefaults, backWidthSection, backWidthZone, planLocalBackWidth, readBackWidthFrame,
} from './local-back-width';
import { shirtSeamCheckGeometry } from './sewing';
import { applyWorkspacePattern, assertPatternOutline, type WorkspaceBoundaryEdit } from './workspace-pieces';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
let fixture: ShirtFixture;

beforeAll(async () => {
  if (source) fixture = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source)).buffer);
}, 30_000);

it.skipIf(!source)('applies signed back width at a measured level while protecting the yoke, shoulders and hem', () => {
  const frame = readBackWidthFrame(fixture);
  const zone = backWidthZone(frame, backWidthDefaults(frame));
  const table = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === frame.pieceId)!;
  const protectedSeams = fixture.seams.filter(({ name }) => /^(Back yoke|Left shoulder|Right shoulder|Neckline)/.test(name));
  const area = backWidthArea(frame.stitch);
  const counts = table.contours.map(({ vertices }) => vertices.length);

  for (const change of [20, -20]) {
    const { stations, map } = planLocalBackWidth(frame, zone, change);
    const boundaryEdits = table.contours.flatMap((contour): WorkspaceBoundaryEdit[] => {
      if (contour.role !== 'cut-boundary' && contour.role !== 'sewing-boundary') return [];
      const next = stations(contour.vertices);
      const points = next.map(({ point }) => point);
      expect(() => assertPatternOutline(points, next.map(({ source }) => source))).not.toThrow();
      expect(points.length).toBeGreaterThan(contour.vertices.length);
      expect(new Set(next.flatMap(({ vertexId }) => vertexId ? [vertexId] : []))).toEqual(
        new Set(contour.vertices.map(({ vertexId }) => vertexId)),
      );
      return [{ pieceId: frame.pieceId, role: contour.role, points,
        vertexIds: next.map(({ vertexId }, index) => vertexId ?? contour.role + ':width:' + index) }];
    });
    const output = applyWorkspacePattern(fixture, { removed: [], pieces: [], boundaryEdits });
    const adjusted = readBackWidthFrame(output);
    expect(backWidthSection(adjusted, zone.center).width - zone.section.width).toBeCloseTo(change, 6);
    expect(Math.sign(backWidthArea(adjusted.stitch) - area)).toBe(Math.sign(change));
    expect(adjusted.top).toBe(frame.top);
    expect(adjusted.bottom).toBe(frame.bottom);
    for (const contour of table.contours)
      for (const { pointMm } of contour.vertices) {
        if (Math.abs(frame.along(pointMm) - zone.center) >= zone.height / 2)
          expect(map(pointMm)).toEqual(pointMm);
      }
    for (const seam of protectedSeams) {
      const updated = output.seams.find(({ id }) => id === seam.id)!;
      const before = shirtSeamCheckGeometry(fixture, seam)!.lengths;
      const after = shirtSeamCheckGeometry(output, updated)!.lengths;
      expect(after[0]).toBeCloseTo(before[0], 8);
      expect(after[1]).toBeCloseTo(before[1], 8);
    }
  }
  expect(table.contours.map(({ vertices }) => vertices.length)).toEqual(counts);
}, 20_000);

it.skipIf(!source)('keeps an oversized or overlapping adjustment outside the apply path', () => {
  const frame = readBackWidthFrame(fixture);
  const draft = backWidthDefaults(frame);
  const zone = backWidthZone(frame, draft);
  expect(() => backWidthZone(frame, { ...draft, level: '25' })).toThrow(/between the yoke and the hem/);
  expect(() => backWidthZone(frame, { ...draft, height: '0' })).toThrow(/at least 20 mm/);
  expect(() => planLocalBackWidth(frame, zone, -100)).toThrow(/smaller change/);
});
