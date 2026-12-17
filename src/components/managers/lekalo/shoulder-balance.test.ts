import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { prepareLekaloShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { balanceShoulderMoves, balanceShoulders, readShoulderBalance } from './shoulder-balance';

const source = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!source)('checks both shirt shoulders and previews a move across the front, back and yoke facing', async () => {
  const fixture = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source!)).buffer);
  const shoulders = balanceShoulders(fixture);
  expect(shoulders.map(({ name }) => name)).toEqual(['Right shoulder', 'Left shoulder']);
  for (const seam of shoulders) {
    const current = readShoulderBalance(fixture, seam);
    expect(current.front.seamMm).toBeGreaterThan(100);
    expect(current.back.seamMm).toBeGreaterThan(100);
    expect(current.front.shoulderToHemMm).toBeGreaterThan(500);
    expect(current.back.shoulderToHemMm).toBeGreaterThan(500);
    expect(current.front.armholeMm).toBeGreaterThan(200);
    expect(current.back.armholeMm).toBeGreaterThan(200);
    expect(current.front.hemMm).toBeGreaterThan(100);
    expect(current.back.hemMm).toBeGreaterThan(100);

    const moves = balanceShoulderMoves(current, 'both', 'neck', 8);
    expect(moves).toHaveLength(3);
    const edited = applyShirtPieceEdits(fixture, Object.fromEntries(moves.map(({ pieceId, ...move }) => {
      const piece = fixture.pieces.find((value) => value.pieceId === pieceId)!;
      return [pieceId, { name: pieceId, ...shirtPieceDimensions(piece), moves: [move] }];
    })));
    const changed = readShoulderBalance(edited, edited.seams.find(({ id }) => id === seam.id)!);
    expect(changed.front.slope).toBeGreaterThan(current.front.slope);
    expect(changed.back.slope).toBeGreaterThan(current.back.slope);
    expect(changed.front.armholeMm).not.toBeCloseTo(current.front.armholeMm!);
    expect(changed.back.armholeMm).not.toBeCloseTo(current.back.armholeMm!);
    expect(changed.front.necklineMm).toBeCloseTo(current.front.necklineMm);
    expect(changed.front.hemMm).toBeCloseTo(current.front.hemMm!);
    expect(changed.back.hemMm).toBeCloseTo(current.back.hemMm!);
  }
});
