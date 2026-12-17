import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import {
  collarBackNotch,
  collarLeafId,
  collarSources,
  collarStandId,
  collarUnitIds,
  linkCollarGeometry,
  lowerFrontNeckline,
  readCollarNeckline,
} from './collar-unit';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import { applyShirtDrawnMarks } from './pattern-marks';
import { applyShirtPieceEdits, mapShirtPieceFeatures, shirtPieceDimensions } from './piece-edits';
import { applyShirtCustomSeams, shirtConstructionFeatures, shirtSeamCheckGeometry } from './sewing';
import { applyWorkspacePattern, type WorkspaceBoundaryEdit } from './workspace-pieces';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
let fixture: ShirtFixture;

beforeAll(async () => {
  if (source)
    fixture = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source)).buffer);
}, 30_000);

it.skipIf(!source)('refuses missing sections or split paths without guessing a guide', () => {
  const layout = fixture.panelLayout!;
  const stage = layout.stage!;
  const unit = stage.unit!;
  const incomplete = { ...fixture, panelLayout: { ...layout, stage: { ...stage, unit: null } } };
  expect(() => readCollarNeckline(incomplete)).toThrow('Missing neckline sections');
  expect(() => linkCollarGeometry(incomplete, fixture)).toThrow('Missing collar split paths');
  const splitPaths: [number, number] = [Number.MAX_SAFE_INTEGER, unit.splitPaths[1]];
  const changed = { ...layout, stage: { ...stage, unit: { ...unit, splitPaths } } };
  expect(() => linkCollarGeometry({ ...fixture, panelLayout: changed }, fixture)).toThrow(
    'Check collar split paths',
  );
});

function draftUnit(drop: number) {
  const neckline = readCollarNeckline(fixture);
  const boundaryEdits = [neckline[0]!, neckline[2]!].flatMap((section) => {
    const piece = fixture.tableProjection.pieces.find(
      ({ pieceId }) => pieceId === section.side.pieceId,
    )!;
    const features = shirtConstructionFeatures(fixture, piece.pieceId)!;
    const map = lowerFrontNeckline(section, drop);
    return piece.contours.flatMap((contour): WorkspaceBoundaryEdit[] => {
      if (contour.role !== 'cut-boundary' && contour.role !== 'sewing-boundary') return [];
      return [
        {
          pieceId: piece.pieceId,
          role: contour.role,
          points: contour.vertices.map(({ pointMm }) => map(pointMm)),
          vertexIds: contour.vertices.map(({ vertexId }) => vertexId),
          ...(contour.role === 'cut-boundary'
            ? {
                features: mapShirtPieceFeatures(
                  features,
                  features.pieceLabel ?? piece.pieceId,
                  map,
                ),
              }
            : {}),
        },
      ];
    });
  });
  const changed = applyWorkspacePattern(fixture, { removed: [], pieces: [], boundaryEdits });
  const backMark = collarBackNotch(changed)!;
  const marked = applyShirtDrawnMarks(changed, [backMark]);
  const unit = linkCollarGeometry(fixture, marked);
  const split = applyWorkspacePattern(fixture, {
    removed: collarSources(fixture.panelLayout),
    pieces: unit.pieces,
    boundaryEdits,
  });
  const allowances = Object.fromEntries(
    split.pieces
      .filter(({ pieceId }) => collarUnitIds.some((id) => id === pieceId))
      .map((piece) => [
        piece.pieceId,
        { ...shirtPieceDimensions(piece), name: piece.block, moves: [], allowanceMm: 7 },
      ]),
  );
  const output = applyShirtDrawnMarks(
    applyShirtCustomSeams(applyShirtPieceEdits(split, allowances), unit.operations),
    [backMark],
  );
  return { unit, output, neckline };
}

it.skipIf(!source)(
  'splits the original guide into four pieces and pairs all physical stitches and notches',
  () => {
    const { unit, output, neckline } = draftUnit(8);
    expect(unit.pieces.map(({ id }) => id)).toEqual(collarUnitIds);
    expect(output.pieces).toHaveLength(fixture.pieces.length + 2);
    expect(readCollarNeckline(output).reduce((sum, { mm }) => sum + mm, 0)).toBeCloseTo(469.05, 2);
    expect(unit.neckline[1]!.mm).toBeCloseTo(neckline[1]!.mm, 7);
    for (const operation of unit.operations) {
      const seam = output.seams.find(({ id }) => id === operation.id)!;
      const length = shirtSeamCheckGeometry(output, seam)!.lengths;
      expect(Math.abs(length[0] - length[1]), operation.name).toBeLessThan(0.05);
      const pairing = pairShirtPatternSeam(output, seam, 14);
      expect(pairing.status, operation.name).toBe('matched');
    }
    const stand = shirtConstructionFeatures(output, collarStandId)!;
    const leaf = shirtConstructionFeatures(output, collarLeafId)!;
    expect(stand.notches.length).toBeGreaterThanOrEqual(8);
    expect(leaf.notches).toHaveLength(3);
    expect(stand.seamAllowance?.cut.length).toBeGreaterThan(0);
    expect(leaf.seamAllowance?.cut.length).toBeGreaterThan(0);
    const lower = output.seams.find(({ name }) => name === 'Neckline 2')!;
    const pairing = pairShirtPatternSeam(output, lower, 14);
    expect(pairing.status).toBe('matched');
    if (pairing.status === 'matched')
      expect(pairing.pairs.some(({ notch }) => Boolean(notch))).toBe(true);
  },
  30_000,
);

it.skipIf(!source)(
  'shortens the stand when the neckline rises, leaving shoulder endpoints fixed',
  () => {
    const { neckline, unit } = draftUnit(-8);
    expect(unit.neckline[0]!.mm).toBeLessThan(neckline[0]!.mm);
    expect(unit.neckline[2]!.mm).toBeLessThan(neckline[2]!.mm);
    for (const i of [0, 2]) {
      const entry = neckline[i]!;
      const shoulder = [entry.side.samples[0]!, entry.side.samples.at(-1)!].sort(
        (a, b) => b.y - a.y,
      )[0]!;
      expect(dist(shoulder, lowerFrontNeckline(entry, -8)(shoulder))).toBeLessThan(1e-8);
    }
    expect(() => lowerFrontNeckline(neckline[0]!, 16)).toThrow('Enter a front neck change');
  },
  30_000,
);

it.skipIf(!source)(
  'starts the linked center back behind the neck and holds the collar plies until their seams',
  () => {
    const { output } = draftUnit(8);
    const positions: number[] = [];
    for (let station = 0; station <= 75; station++) {
      for (let i = 0; i < 24; i++) {
        const angle = (2 * Math.PI * i) / 24;
        positions.push(0.17 * Math.cos(angle), 0.02 * station, 0.1 * Math.sin(angle));
        if (station > 60) continue;
        for (const sign of [-1, 1]) {
          positions.push(
            sign * (0.23 + 0.006 * station + 0.04 * Math.cos(angle)),
            1.2 - 0.008 * station + 0.03 * Math.cos(angle),
            0.01 + 0.05 * Math.sin(angle),
          );
        }
      }
    }
    const body = {
      bodyPositionsM: Float32Array.from(positions),
      bodyTriangles: new Uint32Array(12),
    };
    const placements = initialFashionCraftPlacements(output);
    const input = prepareFashionCraftInput(output, placements, body, {
      useDefaultTorso: true,
      stageDefaultCollar: true,
    });
    expect(input.options?.holdPanelsUntilFirstSeam).toEqual(
      expect.arrayContaining([...collarUnitIds]),
    );
    for (const id of collarUnitIds) {
      const panel = input.panels.find((part) => part.id === id)!;
      const vertices = input.vertices.slice(
        panel.vertexStart,
        panel.vertexStart + panel.vertexCount,
      );
      const originX = placements.find(({ pieceId }) => pieceId === id)!.sourceOriginM[0];
      const center = vertices.filter(({ flat }) => Math.abs(flat[0] - originX) < 0.02);
      const tips = vertices.filter(({ flat }) => Math.abs(flat[0] - originX) > 0.19);
      expect(center.length).toBeGreaterThan(0);
      expect(center.every(({ world }) => world[2] < -0.06)).toBe(true);
      expect(tips.length).toBeGreaterThan(0);
      expect(tips.every(({ world }) => world[2] > 0.07)).toBe(true);
    }
  },
  30_000,
);
