import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chestDropMm, planChestWidth, readShirtChest } from './chest-adjustment';
import { prepareLekaloShirtFixture } from './fixture';
import { evaluateShirtPom, shirtChestPom } from './points-of-measure';
import { sampleWidthStations } from './local-back-width';
import { readShirtPatternSource } from './pattern-source';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
const describeSource = source ? describe : describe.skip;
const originalRules = source?.replace(/\.dxf$/i, '.rul');
async function shirt() {
  const dxf = await readFile(source!);
  return prepareLekaloShirtFixture(Uint8Array.from(dxf).buffer);
}

describeSource('shirt half chest adjustment on the source DXF', () => {
  it('measures a sewn half chest from both center-front lines and the back', async () => {
    const fixture = await shirt();
    const chest = readShirtChest(fixture);
    const pom = shirtChestPom(fixture, [])!;
    expect(chest.frames.map(({ pieceId }) => pieceId)).toEqual(['FP_R', 'FP_L', 'BP_1']);
    expect(chest.frames.every(({ upper, level }) => Math.abs(upper - level - chestDropMm) < 1e-8)).toBe(true);
    expect(chest.front + chest.back).toBeCloseTo(601.62, 1);
    expect(evaluateShirtPom(fixture, pom, 'M')?.mm).toBeCloseTo(chest.front + chest.back, 8);
    expect(evaluateShirtPom(fixture, { ...pom, fullRound: true }, 'M')?.mm).toBeCloseTo(2 * (chest.front + chest.back), 8);
  });

  it('allocates +12 mm to the average front and +8 mm to the back contribution while fixing the upper seam', async () => {
    const fixture = await shirt();
    const { frames } = readShirtChest(fixture);
    const amounts = [12, 12, 16];
    const increments = frames.map((frame, index) => {
      const { map, levels, along } = planChestWidth(frame, amounts[index]!);
      const [a, b] = frame.ends;
      const before = Math.abs(frame.across(b) - frame.across(a));
      const after = Math.abs(frame.across(map(b)) - frame.across(map(a)));
      if (frame.centerRail) expect(map(a)).toEqual(a);
      const piece = fixture.tableProjection.pieces.find(({ pieceId }) => pieceId === frame.pieceId)!;
      const vertices = piece.contours.find(({ role }) => role === 'sewing-boundary')!.vertices;
      const mapped = sampleWidthStations(vertices, along, levels, map);
      const upper = vertices.filter(({ pointMm }) => along(pointMm) >= frame.upper);
      expect(upper.length).toBeGreaterThan(0);
      expect(upper.every(({ pointMm }) => map(pointMm) === pointMm)).toBe(true);
      expect(mapped.some(({ point }) => Math.abs(along(point) - frame.level) < 1e-7)).toBe(true);
      return after - before;
    });
    expect(increments[0]).toBeCloseTo(12, 7);
    expect(increments[1]).toBeCloseTo(12, 7);
    expect(increments[2]).toBeCloseTo(16, 7);
    expect(increments.reduce((sum, increment) => sum + increment, 0) * 0.5).toBeCloseTo(20, 7);
  });

  it.skipIf(!originalRules || !existsSync(originalRules))('keeps reference-size measurements attached to the original graded geometry', async () => {
    const { fixture } = await readShirtPatternSource({
      file: new File([new Uint8Array(await readFile(source!))], basename(source!)),
      rul: new File([new Uint8Array(await readFile(originalRules!))], basename(originalRules!)),
    });
    const row = shirtChestPom(fixture, [])!;
    const size = fixture.sizeOptions.find((value) => value !== fixture.projection.sizeToken)!;
    const modified = { ...row, parts: row.parts.slice(0, 1) };
    const sourceReading = evaluateShirtPom(fixture, row, size)?.mm;
    expect(sourceReading).toBeGreaterThan(0);
    expect(evaluateShirtPom(fixture, modified, size)?.mm).not.toBeCloseTo(sourceReading!, 4);
    expect(evaluateShirtPom({ ...fixture, chestGradeSource: fixture }, modified, size)?.mm).toBe(sourceReading);
  });

  it('handles a reduction at the back and rejects an excessive request', async () => {
    const fixture = await shirt();
    const { frames } = readShirtChest(fixture);
    const back = frames[2];
    const { map } = planChestWidth(back, -40);
    expect(Math.abs(back.across(map(back.ends[0])) - back.across(map(back.ends[1])))).toBeCloseTo(back.width - 40, 7);
    expect(() => planChestWidth(frames[0], 90)).toThrow('Choose a smaller chest change');
  });
});
