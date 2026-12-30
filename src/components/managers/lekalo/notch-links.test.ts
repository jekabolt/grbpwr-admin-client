import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import type { CadTableNotch } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { prepareLekaloShirtFixture } from './fixture';
import { matchedShirtNotches, shirtCanvasNotches } from './notch-links';

const original = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!original)('resolves both choices on the original right sleeve and leaves unverified marks alone', async () => {
  const dxf = Uint8Array.from(await readFile(original!)).buffer;
  const fixture = await prepareLekaloShirtFixture(dxf);
  const notches = shirtCanvasNotches(fixture);
  const sleeve = [...notches.values()].filter(({ pieceId }) => pieceId === 'SL_R');
  const links = sleeve.flatMap(({ id }) => matchedShirtNotches(fixture, notches, id)
    .filter(({ peer }) => peer.pieceId === 'FP_R')
    .map((link) => ({ id, ...link })));

  expect(links.length).toBeGreaterThan(0);
  for (const { id, peer, seamId } of links) {
    expect(matchedShirtNotches(fixture, notches, peer.id))
      .toEqual(expect.arrayContaining([expect.objectContaining({ seamId, peer: expect.objectContaining({ id }) })]));
  }
  expect(sleeve.some(({ id }) => matchedShirtNotches(fixture, notches, id).length === 0)).toBe(true);
});

it.skipIf(!original)('anchors a moved notch to the visible sewing glyph when the cut is hidden', async () => {
  const dxf = Uint8Array.from(await readFile(original!)).buffer;
  const fixture = await prepareLekaloShirtFixture(dxf);
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === 'SL_R')!;
  const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
  const features = fixture.pieceFeatures.get(key)!;
  const notch: CadTableNotch = {
    ...features.notches[0]!,
    markId: 'allowance-notch',
    at: { x: 110, y: 65 },
    seamSourceAt: { x: 100, y: 65 },
    seg: [{ x: 110, y: 65 }, { x: 106, y: 65 }],
  };
  const rect = (right: number) => [{ x: 0, y: 0 }, { x: right, y: 0 }, { x: right, y: 100 }, { x: 0, y: 100 }];
  const pieceFeatures = new Map(fixture.pieceFeatures).set(key, {
    ...features,
    notches: [notch],
    seamAllowance: { cutPathId: 1, sewingPathId: 2, cut: rect(110), sewing: rect(100) },
  });

  expect(shirtCanvasNotches({ ...fixture, pieceFeatures }).get(notch.markId!)).toMatchObject({
    point: { x: 100, y: 65 },
    sourcePoint: { x: 100, y: 65 },
  });
  const visible = () => shirtCanvasNotches({ ...fixture, pieceFeatures }).get(notch.markId!)!.point;
  notch.seamSourceAt = { x: 100, y: 67 };
  expect(visible()).toEqual({ x: 100, y: 65 });
  notch.reviewedStation = true;
  expect(visible()).toEqual({ x: 100, y: 67 });
  notch.seamSourceAt = { x: 99, y: 67 };
  expect(visible()).toEqual({ x: 100, y: 65 });
});
