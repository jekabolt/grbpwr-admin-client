import { useLayoutEffect, useMemo, type Dispatch, type SetStateAction } from 'react';
import type { CadTableZeroCanvasOwner } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-zero-connect-canvas-v1';
import { fitPatternImportDxfPhaseECadTablePieceBoundsV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { SheetKeyboardView } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';

type Layout = CadTableZeroCanvasOwner['session']['layout'];

// Keep the sheet coordinates, selection and rotations out of the preview.
// The two pieces use the same scale, even when their lengths differ.
export function stationLayout(layout: Layout, first: string, second: string, focus?: string) {
  if (first === second || (focus && focus !== first && focus !== second)) return;
  const left = layout.pieces.find((p) => p.identity.pieceId === first);
  const right = layout.pieces.find((p) => p.identity.pieceId === second);
  if (!left || !right) return;
  const pieces = [left, right];
  const span = Math.max(
    ...pieces.flatMap(({ sourceBounds: b }) => [b.maxX - b.minX, b.maxY - b.minY]),
  );
  if (!Number.isFinite(span) || span <= 0) return;
  const gap = span * 0.12;
  let x = 0;
  const placed = pieces.map((piece) => {
    const b = piece.sourceBounds;
    const offsetMm = { x: x - b.minX, y: -b.maxY };
    x += b.maxX - b.minX + gap;
    return { ...piece, rotationDegrees: 0, offsetMm };
  });
  const shown = placed.filter((p) => !focus || p.identity.pieceId === focus);
  const preview = {
    ...layout,
    pieces: placed,
    selectedPieceKeys: shown.map((p) => p.identity.key),
  };
  const bounds = fitPatternImportDxfPhaseECadTablePieceBoundsV1(
    { ...preview, pieces: shown },
    span * 0.14,
  );
  if (bounds) return { layout: preview, bounds };
}

export function useStationTable(
  table: CadTableZeroCanvasOwner | null,
  [first, second]: readonly string[],
  focus: string | undefined,
  setView: Dispatch<SetStateAction<SheetKeyboardView | undefined>>,
  contextOnly = false,
) {
  const layout = table?.session.layout;
  const pair = useMemo(
    () => (layout && first && second ? stationLayout(layout, first, second, focus) : undefined),
    [layout, first, second, focus],
  );
  // Do not refit after typing a distance or changing the origin.
  const { minX, minY, maxX, maxY } = pair?.bounds ?? {};
  useLayoutEffect(() => {
    if (minX === undefined || minY === undefined || maxX === undefined || maxY === undefined)
      return;
    setView((prev) => ({
      action: 'focus',
      bounds: { minX, minY, maxX, maxY },
      paddingRatio: 0,
      sequence: (prev?.sequence ?? 0) + 1,
    }));
  }, [first, second, focus, minX, minY, maxX, maxY, setView]);
  if (!pair || !table) return table;
  const previewLayout = contextOnly
    ? { ...pair.layout, selectedPieceKeys: pair.layout.selectedPieceKeys.slice(0, 1) }
    : pair.layout;
  return {
    session: { ...table.session, layout: previewLayout, viewportBounds: pair.bounds },
    update: () => {},
  };
}
