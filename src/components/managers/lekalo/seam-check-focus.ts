import { useLayoutEffect, useState, type RefObject } from 'react';
import type { CadTableZeroCanvasOwner } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-zero-connect-canvas-v1';
import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtSeam, ShirtSide } from './fixture';

type Span = { seam: Pick<ShirtSeam, 'id'>; part: Pick<ShirtSide, 'samples'> };

// Extend the automatic fit upwards, leaving the layout, manual zoom
// and the explicit Fit seam command in the original CAD coordinates.
export function belowTools(
  bounds: CadTableZeroCanvasOwner['session']['viewportBounds'],
  height: number,
  covered: number,
) {
  if (!(height > covered && covered > 0) || !Number.isFinite(height)) return bounds;
  const top = ((bounds.maxY - bounds.minY) * covered) / (height - covered);
  return { ...bounds, maxY: bounds.maxY + top };
}

export function useCheckLengthTable(
  table: CadTableZeroCanvasOwner | null,
  surface: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [size, setSize] = useState({ height: 0, covered: 0 });
  useLayoutEffect(() => {
    if (!enabled) return;
    const sheet = surface.current?.querySelector('svg[data-sheet-viewport]');
    const tools = surface.current?.querySelector('[data-lekalo-canvas-tools]');
    if (!sheet || !tools) return;
    const measure = () => {
      const { height, top } = sheet.getBoundingClientRect();
      const covered = tools.getBoundingClientRect().bottom - top;
      setSize((old) =>
        old.height === height && old.covered === covered ? old : { height, covered },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    observer.observe(tools);
    return () => observer.disconnect();
  }, [enabled, surface]);
  if (!table || !enabled) return table;
  const viewportBounds = belowTools(table.session.viewportBounds, size.height, size.covered);
  return { ...table, session: { ...table.session, viewportBounds } };
}

// Use the paths actually drawn by Check lengths, including the other
// edge of a fold. A full panel can extend far beyond the selected join.
export function checkedSeamBounds(
  id: string,
  spans: ReadonlyMap<string, readonly Span[]>,
  pieces: readonly PatternImportDxfPhaseECadTablePieceLayoutV1[],
  height: number,
  covered: number,
) {
  if (!Number.isFinite(height) || !Number.isFinite(covered) || covered < 0 || height <= covered)
    return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [pieceId, edges] of spans) {
    const active = edges.filter((edge) => edge.seam.id === id);
    if (!active.length) continue;
    const piece = pieces.find((p) => p.identity.pieceId === pieceId);
    if (!piece) return;
    const transform = cadTablePieceRigidTransformV1(piece);
    for (const { part } of active) {
      if (!part.samples.length) return;
      for (const sample of part.samples) {
        const { x, y } = transform.toDisplay(sample);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const span = Math.max(maxX - minX, maxY - minY);
  if (!Number.isFinite(span) || span <= 0) return;
  const pad = Math.max(1, span * 0.12);
  // CAD y increases upwards. Reserve the toolbar's share of the height
  // before the sheet viewport expands the box to the canvas aspect ratio.
  return belowTools(
    { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad },
    height,
    covered,
  );
}
