import type { ShirtFixture, ShirtPoint } from './fixture';

export function defaultCollarOuterSeam(fixture: ShirtFixture) {
  const stage = fixture.panelLayout?.stage;
  if (!stage) return;
  return fixture.seams.find(
    ({ id, sideA, sideB }) =>
      id === stage.seam && sideA.pieceId === stage.first && sideB.pieceId === stage.second,
  );
}

/** The two collar layers the outer collar seam joins: one shape cut twice, the facing laid out
 * `offset` from the shell on the chart (their roll guides are the same curve at that offset). */
export function collarLayerPair(fixture: ShirtFixture) {
  const seam = defaultCollarOuterSeam(fixture);
  const [shell, facing] = [seam?.sideA.pieceId, seam?.sideB.pieceId].map((id) =>
    fixture.pieces.find(({ pieceId }) => pieceId === id),
  );
  if (!shell || !facing) return undefined;
  const offset: ShirtPoint = {
    x: facing.sourceCenterMm.x - shell.sourceCenterMm.x,
    y: facing.sourceCenterMm.y - shell.sourceCenterMm.y,
  };
  return { shellId: shell.pieceId, facingId: facing.pieceId, offset };
}
