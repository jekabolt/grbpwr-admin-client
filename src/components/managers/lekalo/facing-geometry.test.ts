import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { pathOf } from 'lib/grade-map/geom';
import { readShirtDraftProject } from './draft-project';
import { facingPatternPiece, facingSourceEdges, planFacingGeometry } from './facing-geometry';
import { prepareLekaloShirtFixture } from './fixture';
import { shirtStitchingContour } from './sewing';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from './workspace-pieces';

it('makes a separate facing with an exactly matched trimmed seam, width and cut allowance', async () => {
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Facing',
    size: 'M',
  });
  const workspace: WorkspacePatternGeometry = {
    removed: [],
    pieces: [
      {
        id: 'body',
        name: 'Body',
        outline: [
          { x: 0, y: 0 },
          { x: 160, y: 0 },
          { x: 160, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    ],
  };
  const fixture = applyWorkspacePattern(draft.fixture, workspace);
  const reference = facingSourceEdges(fixture, 'body').find(
    ({ reference }) => reference.from === 'body:cut:0' && reference.to === 'body:cut:1',
  )!.reference;
  const settings = {
    pieceId: 'body',
    reference,
    widthMm: 30,
    allowanceMm: 8,
    trimStartMm: 10,
    trimEndMm: 20,
    side: 'inside' as const,
  };
  const result = planFacingGeometry(fixture, settings);
  expect(result.source).toEqual([
    { x: 10, y: 0 },
    { x: 140, y: 0 },
  ]);
  expect(result.sewing).toEqual([
    { x: 10, y: 0 },
    { x: 140, y: 0 },
    { x: 140, y: 30 },
    { x: 10, y: 30 },
  ]);
  expect(result.sourceLengthMm).toBe(130);
  expect(result.matchingLengthMm).toBe(130);
  expect(Math.min(...result.cut.map(({ y }) => y))).toBeCloseTo(-8);
  expect(Math.max(...result.cut.map(({ y }) => y))).toBeCloseTo(38);
  const facing = facingPatternPiece(fixture, 'body', result, 'facing', 'Front facing');
  const final = applyWorkspacePattern(draft.fixture, {
    ...workspace,
    pieces: [...workspace.pieces, facing],
  });
  expect(shirtStitchingContour(final, 'facing')).toEqual(result.sewing);
  expect(final.pieces[0]).toEqual(fixture.pieces[0]);
  expect(() =>
    planFacingGeometry(fixture, { ...settings, trimStartMm: 140, trimEndMm: 20 }),
  ).toThrow('at least 1 mm');
});

const fixturePath =
  process.env.LEKALO_SHIRT_TEST_DXF ||
  new URL('../../../../public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf', import.meta.url);
it('duplicates the curved sewing edge of the source shirt without using the cut allowance', async () => {
  const bytes = Uint8Array.from(await readFile(fixturePath)).buffer;
  const fixture = await prepareLekaloShirtFixture(bytes);
  const edges = facingSourceEdges(fixture, 'FP_R');
  expect(edges.every(({ reference }) => reference.role === 'sewing-boundary')).toBe(true);
  const edge = edges.find(({ lengthMm }) => Math.abs(lengthMm - 127.91) < 1)!;
  expect(edge.seamName).toBe('Neckline 1');
  expect(edge.curved).toBe(true);
  const geometry = planFacingGeometry(fixture, {
    pieceId: 'FP_R',
    reference: edge.reference,
    widthMm: 30,
    allowanceMm: 8,
    trimStartMm: 5,
    trimEndMm: 3,
    side: 'inside',
  });
  expect(geometry.source.length).toBeGreaterThan(3);
  expect(geometry.sewing.slice(0, geometry.source.length)).toEqual(geometry.source);
  expect(pathOf(geometry.sewing.slice(0, geometry.source.length), false)?.total).toBeCloseTo(
    edge.lengthMm - 8,
    6,
  );
}, 30_000);
