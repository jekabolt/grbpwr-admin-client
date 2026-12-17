import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { collarLayerPair } from './collar-layers';
import { prepareFashionCraftCollarFacing } from './fashioncraft-collar-facing';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';

const source = process.env.LEKALO_SHIRT_TEST_DXF ?? process.env.LEKALO_SHIRT_DXF;
let fixture: ShirtFixture;

beforeAll(async () => {
  if (source)
    fixture = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(source)).buffer);
}, 30_000);

// collar-unit.test's stand-in body: a torso and two arms held clear of it
const body = (() => {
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
  return { bodyPositionsM: Float32Array.from(positions), bodyTriangles: new Uint32Array(12) };
})();

it.skipIf(!source)(
  'keeps the saved seam when a user moves either an unrelated panel or one ply',
  () => {
    const stage = fixture.panelLayout!.stage!;
    const poses = initialFashionCraftPlacements(fixture);
    const other = poses.find(({ pieceId }) => pieceId !== stage.first && pieceId !== stage.second)!;
    for (const id of [other.pieceId, stage.first]) {
      const moved = poses.map((p) =>
        p.pieceId === id
          ? {
              ...p,
              translationM: [
                p.translationM[0] + 0.01,
                p.translationM[1],
                p.translationM[2],
              ] as const,
            }
          : p,
      );
      const input = prepareFashionCraftInput(fixture, moved, body, {
        useDefaultTorso: true,
        stageDefaultCollar: true,
        onSewingLine: true,
      });
      for (const p of input.panels)
        expect(p.meshDetail).toEqual(fixture.panelLayout?.meshDetail?.[p.id]);
      expect(input.options?.stagePanelsUntilFirstSeam ?? []).toEqual(
        id === stage.first ? [] : [stage.first],
      );
      expect(prepareFashionCraftCollarFacing(fixture, input)).toHaveLength(
        stage.returnStitches!.length,
      );
      const removed = { ...fixture, seams: fixture.seams.filter((s) => s.id !== stage.seam) };
      expect(prepareFashionCraftCollarFacing(removed, input)).toEqual([]);
    }
  },
  30_000,
);

function moved(pieceId: string, vertexId: string, dx: number, dy: number) {
  const piece = fixture.pieces.find((p) => p.pieceId === pieceId)!;
  const size = shirtPieceDimensions(piece);
  const edit = {
    name: pieceId,
    ...size,
    moves: [{ vertexId, dx, dy, radius: Math.max(12, Math.min(size.widthMm, size.heightMm) / 3) }],
  };
  return applyShirtPieceEdits(fixture, { [pieceId]: edit });
}

const internal = (edited: ShirtFixture, pieceId: string) => {
  const piece = edited.pieces.find((p) => p.pieceId === pieceId)!;
  return edited.pieceFeatures.get(
    patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey),
  )!.internal;
};

it.skipIf(!source)(
  'an edit of either collar layer reshapes both, so the roll guides still match',
  () => {
    const pair = collarLayerPair(fixture)!;
    expect(pair).toMatchObject({ shellId: 'CLR_3', facingId: 'CLR_4' });
    // neckline at the center back (both layers, both ways), the outer edge, a corner
    for (const [pieceId, vertexId, dy] of [
      ['CLR_3', 'CLR_3:cut:203', 10],
      ['CLR_3', 'CLR_3:cut:203', -10],
      ['CLR_4', 'CLR_4:cut:203', 10],
      ['CLR_3', 'CLR_3:cut:44', -10],
      ['CLR_4', 'CLR_4:cut:0', -10],
    ] as const) {
      const edited = moved(pieceId, vertexId, 0, dy);
      const before = fixture.pieces
        .find((p) => p.pieceId === pieceId)!
        .contours[0].vertices.find((v) => v.vertexId === vertexId)!;
      const after = edited.pieces
        .find((p) => p.pieceId === pieceId)!
        .contours[0].vertices.find((v) => v.vertexId === vertexId)!;
      expect(after.pointMm.y - before.pointMm.y).toBeCloseTo(dy, 6);
      // the other layer took the same reshape: its inner lines are the shell's at the same offset
      const shellLines = internal(edited, pair.shellId);
      const facingLines = internal(edited, pair.facingId);
      expect(facingLines.length).toBe(shellLines.length);
      for (const [index, line] of shellLines.entries())
        for (const [k, point] of line.pts.entries()) {
          const other = facingLines[index]!.pts[k]!;
          expect(other.x - point.x - pair.offset.x).toBeCloseTo(0, 3);
          expect(other.y - point.y - pair.offset.y).toBeCloseTo(0, 3);
        }
      const input = prepareFashionCraftInput(edited, initialFashionCraftPlacements(edited), body, {
        useDefaultTorso: true,
        stageDefaultCollar: true,
        onSewingLine: true,
      });
      const stitches = prepareFashionCraftCollarFacing(edited, input);
      expect(stitches.length).toBeGreaterThan(0);
      expect(stitches.length).toBe(edited.panelLayout?.stage?.returnStitches?.length);
      for (const { a, b } of stitches) {
        for (const { weights } of [a, b]) {
          expect(weights).toContain(0);
          expect(weights.reduce((u, v) => u + v)).toBeCloseTo(1, 12);
        }
      }
      const plain = { ...edited, panelLayout: undefined };
      expect(collarLayerPair(plain)).toBeUndefined();
      expect(prepareFashionCraftCollarFacing(plain, input)).toEqual([]);
    }
  },
  60_000,
);

it.skipIf(!source)(
  'a collar without edits stays as imported',
  () => {
    expect(applyShirtPieceEdits(fixture, {})).toBe(fixture);
    const edited = moved(
      'BP_1',
      fixture.pieces.find((p) => p.pieceId === 'BP_1')!.contours[0].vertices[0]!.vertexId,
      0,
      5,
    );
    for (const id of ['CLR_3', 'CLR_4'])
      expect(edited.pieces.find((p) => p.pieceId === id)).toBe(
        fixture.pieces.find((p) => p.pieceId === id),
      );
  },
  30_000,
);
