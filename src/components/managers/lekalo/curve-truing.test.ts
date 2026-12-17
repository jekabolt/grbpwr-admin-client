import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { describeTrueCurveEnds, inspectTrueCurve, planTrueCurve } from './curve-truing';
import { prepareLekaloShirtFixture } from './fixture';
import {
  applyWorkspacePattern,
  withWorkspaceBoundary,
  type WorkspacePatternGeometry,
} from './workspace-pieces';

const fixturePath = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!fixturePath)(
  'trues both shoulder ends while keeping the stitch span and original station identities',
  async () => {
    const dxf = Uint8Array.from(await readFile(fixturePath!)).buffer;
    const before = await prepareLekaloShirtFixture(dxf);
    const shoulder = before.seams.find(({ name }) => name === 'Right shoulder')!;
    expect(shoulder).toBeDefined();
    const labels = describeTrueCurveEnds(before, shoulder);
    expect(labels.start).toMatch(/neckline/i);
    expect(labels.end).toMatch(/armhole/i);
    for (const end of ['start', 'end'] as const) {
      for (const mode of ['blend', 'keep-a', 'keep-b'] as const) {
        const proposed = planTrueCurve(before, shoulder, end, mode, 25);
        if (mode === 'keep-a') expect(proposed.sides[0].stations).toBeUndefined();
        if (mode === 'keep-b') expect(proposed.sides[1].stations).toBeUndefined();
        let workspace: WorkspacePatternGeometry = { pieces: [], removed: [] };
        for (const { pieceId, role, stations } of proposed.sides) {
          if (!stations) continue;
          const contour = before.tableProjection.pieces
            .find((piece) => piece.pieceId === pieceId)!
            .contours.find((contour) => contour.role === role)!;
          const ids = stations.map(({ sourceIndex }, index) =>
            sourceIndex === undefined
              ? pieceId + ':true:' + index
              : contour.vertices[sourceIndex]!.vertexId,
          );
          expect(ids.filter((id) => !id.includes(':true:'))).toEqual(
            contour.vertices.map(({ vertexId }) => vertexId),
          );
          workspace = withWorkspaceBoundary(workspace, before, {
            pieceId,
            role,
            points: stations.map(({ point }) => point),
            vertexIds: ids,
          });
        }
        const after = applyWorkspacePattern(before, workspace);
        const joined = inspectTrueCurve(
          after,
          after.seams.find(({ id }) => id === shoulder.id)!,
          end,
          25,
        );
        expect(joined.gapDegrees).toBeLessThan(1);
        expect(joined.gapDegrees).toBeLessThan(proposed.gapDegrees);
        joined.lengths.forEach((value, i) =>
          expect(Math.abs(value - proposed.lengths[i]!)).toBeLessThan(0.1),
        );
      }
    }
    expect(() => planTrueCurve(before, shoulder, 'start', 'blend', 101)).toThrow('2 to 100 mm');
  },
);
