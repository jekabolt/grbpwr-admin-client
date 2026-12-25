import { wsLocal } from 'lib/workspace/storage';
import {
  fitPatternImportDxfPhaseECadTableZeroCanvasSessionV1,
  type PatternImportDxfPhaseECadTableZeroCanvasSessionV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-zero-connect-canvas-v1';
import {
  cadTablePieceRigidTransformV1,
  patternImportDxfPhaseECadTablePieceKeyV1,
  type PatternImportDxfPhaseECadTablePieceLayoutSessionV1,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture } from './fixture';

export function tableLayoutStorageKey(fixture: ShirtFixture) {
  return (
    `lekalo:shirt-table-layout:1:${fixture.sha256}:${fixture.projection.sizeToken}` +
    (fixture.archiveId ? ':' + fixture.archiveId : '')
  );
}

export type ShirtTablePlacement = Readonly<{
  key: string;
  x: number;
  y: number;
  degrees: number;
}>;

export function readTablePlacements(
  pieces: PatternImportDxfPhaseECadTablePieceLayoutSessionV1['pieces'],
): readonly ShirtTablePlacement[] {
  return pieces.map(({ identity, offsetMm, rotationDegrees }) => ({
    key: identity.key,
    x: offsetMm.x,
    y: offsetMm.y,
    degrees: rotationDegrees ?? 0,
  }));
}

export function storedTablePlacements(key: string): readonly ShirtTablePlacement[] {
  const rows: unknown = JSON.parse(wsLocal.getItem(key) ?? 'null');
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row): row is ShirtTablePlacement =>
      row && typeof row.key === 'string' && [row.x, row.y, row.degrees].every(Number.isFinite),
  );
}

export function inheritCutTablePlacements(
  parent: PatternImportDxfPhaseECadTablePieceLayoutSessionV1['pieces'][number],
  children: readonly ShirtFixture['pieces'][number][],
): readonly ShirtTablePlacement[] {
  const transform = cadTablePieceRigidTransformV1(parent);
  return children.map(({ pieceId, pieceLineKey, cameraMm: { minX, minY, maxX, maxY } }) => {
    const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const displayed = transform.toDisplay(center);
    return {
      key: patternImportDxfPhaseECadTablePieceKeyV1(pieceId, pieceLineKey),
      x: displayed.x - center.x,
      y: displayed.y - center.y,
      degrees: parent.rotationDegrees ?? 0,
    };
  });
}

// Each incoming drawing has its own origin. Keep the 2D offsets separate
// from the pattern's material coordinates and from its 3D arrangement.
export function initialSheetLayout(
  panels: PatternImportDxfPhaseECadTablePieceLayoutSessionV1['pieces'],
  fixture: ShirtFixture,
): ShirtTablePlacement[] {
  const gap = Math.max(0, ...fixture.pieces.map((p) => p.cameraMm.padding));
  const rows = panels.map(({ identity, sourceBounds: b }) => ({
    key: identity.key,
    layer: fixture.patternSlots?.get(identity.pieceId),
    x: b.minX,
    y: b.maxY,
    w: b.maxX - b.minX,
    h: b.maxY - b.minY,
  }));
  const limit = Math.max(
    ...rows.map((p) => p.w),
    Math.sqrt(rows.reduce((sum, p) => sum + (p.w + gap) * (p.h + gap), 0)),
  );
  const groups = new Map<string | undefined, typeof rows>();
  for (const p of rows) {
    if (!groups.has(p.layer)) groups.set(p.layer, []);
    groups.get(p.layer)!.push(p);
  }
  const layout: ShirtTablePlacement[] = [];
  let y = 0;
  for (const pieces of groups.values()) {
    let x = 0,
      height = 0;
    for (const piece of pieces.sort((a, b) => b.h - a.h)) {
      if (x && x + piece.w > limit) {
        y -= height + gap;
        x = 0;
        height = 0;
      }
      layout.push({ key: piece.key, x: x - piece.x, y: y - piece.y, degrees: 0 });
      height = Math.max(height, piece.h);
      x += piece.w + gap;
    }
    y -= height + gap;
  }
  return layout;
}

// Older imports wrote zero translations for every panel when an open
// drawing was replaced by a set of sheets. Repair only that full set of
// placeholders with overlapping sheets. An archive or a single manual
// edit always takes precedence.
function missingSheetLayout(
  panels: PatternImportDxfPhaseECadTablePieceLayoutSessionV1['pieces'],
  fixture: ShirtFixture,
  saved: readonly ShirtTablePlacement[],
) {
  if (!saved.length) return true;
  if (
    fixture.archiveId ||
    saved.length !== panels.length ||
    saved.some((row) => row.x !== 0 || row.y !== 0 || row.degrees !== 0)
  )
    return false;
  const keys = new Set(saved.map((s) => s.key));
  if (panels.some((p) => !keys.has(p.identity.key))) return false;
  return panels.some(({ identity: a, sourceBounds: p }, index) =>
    panels.some(
      ({ identity: b, sourceBounds: q }, j) =>
        j > index &&
        fixture.patternSlots?.get(a.pieceId) !== fixture.patternSlots?.get(b.pieceId) &&
        p.minX < q.maxX &&
        q.minX < p.maxX &&
        p.minY < q.maxY &&
        q.minY < p.maxY,
    ),
  );
}

export function readTableLayout(
  key: string,
  session: PatternImportDxfPhaseECadTableZeroCanvasSessionV1,
  previous?: PatternImportDxfPhaseECadTablePieceLayoutSessionV1,
  sheets?: ShirtFixture,
): PatternImportDxfPhaseECadTableZeroCanvasSessionV1 {
  try {
    const known = new Set(previous?.pieces.map(({ identity }) => identity.key));
    if (previous && session.layout.pieces.every(({ identity }) => known.has(identity.key)))
      return session;
    const saved = storedTablePlacements(key);
    const initial =
      sheets && !previous && missingSheetLayout(session.layout.pieces, sheets, saved)
        ? initialSheetLayout(session.layout.pieces, sheets)
        : saved;
    const byKey = new Map(initial.map((row) => [row.key, row]));
    if (!byKey.size) return session;
    const pieces = session.layout.pieces.map((piece) => {
      const row = known.has(piece.identity.key) ? undefined : byKey.get(piece.identity.key);
      return row
        ? { ...piece, offsetMm: { x: row.x, y: row.y }, rotationDegrees: row.degrees }
        : piece;
    });
    const restored = { ...session, layout: { ...session.layout, pieces } };
    return previous ? restored : fitPatternImportDxfPhaseECadTableZeroCanvasSessionV1(restored);
  } catch {
    return session;
  }
}
