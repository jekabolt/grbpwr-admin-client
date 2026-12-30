import { readFile } from 'node:fs/promises';
import { it, expect, vi } from 'vitest';
import { readShirtSizeState } from '../size-range';
import { prepareLekaloShirtFixture } from '../fixture';
import { stitchStations } from '../contour-stitch';
import { shirtStitchingContour } from '../sewing';
import { distanceToPolyline, dist } from 'lib/grade-map/geom';
import { previewContourOffset } from './contour-preview';

it('replays an offset once, holds allowance on the seam and holds stitching on a cut-only change', async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem });
  try {
    const raw = await prepareLekaloShirtFixture(
      Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
      file,
      'M',
    );
    const doc = readShirtSizeState(raw);
    const id = 'BP_1';
    const piece = (fixture: typeof raw) => fixture.pieces.find((p) => p.pieceId === id)!;
    const cut = (fixture: typeof raw) => piece(fixture).contours[0].vertices;
    const gap = (fixture: typeof raw) => {
      const [a, b] = cut(fixture).map((v) => v.pointMm);
      return distanceToPolyline(
        { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        shirtStitchingContour(fixture, id)!,
        true,
      );
    };
    const sheet = doc.fixture;
    const stitch = stitchStations(sheet, piece(sheet))!;
    const request = {
      size: 'M',
      piece: id,
      line: 'stitch' as const,
      vertices: stitch.slice(0, 2).map((v) => v.vertexId),
      mm: 5,
    };
    expect(previewContourOffset(doc, { ...request, mm: 0 })).toBeUndefined();
    expect(() => previewContourOffset(doc, { ...request, size: 'L' })).toThrow(/assembly/);
    expect(() =>
      previewContourOffset(doc, { ...request, vertices: [stitch[0].vertexId, stitch[2].vertexId] }),
    ).toThrow(/continuous/);
    const plan = previewContourOffset(doc, request)!;
    expect(gap(sheet)).toBeCloseTo(10, 1);
    expect(gap(plan.fixture)).toBeCloseTo(gap(sheet), 1);
    for (const i of [0, 1])
      expect(dist(shirtStitchingContour(plan.fixture, id)![i], stitch[i].pointMm)).toBeCloseTo(
        5,
        6,
      );
    expect(plan.fixture.gradeContours).toEqual(sheet.gradeContours);
    const again = doc.rebuild(sheet, JSON.parse(JSON.stringify(plan.edits)));
    expect(cut(again)).toEqual(cut(plan.fixture));
    const trim = previewContourOffset(doc, {
      ...request,
      line: 'cut',
      vertices: cut(sheet)
        .slice(0, 2)
        .map((v) => v.vertexId),
    })!;
    expect(shirtStitchingContour(trim.fixture, id)).toEqual(shirtStitchingContour(sheet, id));
    expect(dist(cut(trim.fixture)[0].pointMm, cut(sheet)[0].pointMm)).toBeCloseTo(5, 6);
    expect(setItem).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
}, 90000);
