import type { readShirtChest } from '../chest-adjustment';
import type { WorkspacePatternGeometry } from '../workspace-pieces';

type Chest = ReturnType<typeof readShirtChest>;

// Both fronts include the full front increment. The back is one full panel,
// whereas the garment measurement counts half its width.
export function chestShares(delta: number, frontShare: number) {
  if (!Number.isFinite(delta) || !Number.isFinite(frontShare) || frontShare < 0 || frontShare > 100)
    throw Error('Enter a change and a front share between 0 and 100%.');
  const front = (delta * frontShare) / 100;
  const back = delta - front;
  return { front, back, widths: [front, front, 2 * back] as const };
}

export function chestWidths(measure: Chest) {
  return measure.frames.map(({ pieceId, width }) => ({ pieceId, width }));
}

type Widths = { frames: readonly { pieceId: string; width: number }[] };
export function verifyChestWidths(before: Widths, after: Widths, delta: number, percent: number) {
  const { widths } = chestShares(delta, percent);
  before.frames.forEach(({ pieceId, width }, i) => {
    const next = after.frames[i];
    if (
      !next ||
      next.pieceId !== pieceId ||
      !Number.isFinite(next.width) ||
      Math.abs(next.width - width - widths[i]) > 0.05
    )
      throw Error(
        'Check the chest change on ' +
          pieceId +
          '. The measured width differs from the requested share.',
      );
  });
}

export function chestProtection(state: WorkspacePatternGeometry, size: string, pieceId: string) {
  const sheet = state.grading?.sheets.find((s) => s.pieceId === pieceId);
  if (!sheet) return;
  if (sheet.locked.includes(size) || sheet.constant || sheet.omitted?.includes(size))
    return 'Protected';
  const row = sheet.rows.find((r) => (r.sourceSize ?? r.size) === size);
  if (
    !sheet.sizes.includes(size) ||
    sheet.rows.some((r) => r.size === size && r.sourceSize && r.sourceSize !== size) ||
    (row && row.size !== size) ||
    sheet.heightGrid?.cells.some((cell) => cell.key === size)
  )
    return 'Check size mapping';
  if (row?.override || row?.facing || row?.allowance) return 'Review grade edit';
}

export function blockedChestShare(
  pieces: readonly { pieceId: string; protection?: string }[],
  delta: number,
  percent: number,
) {
  const { widths } = chestShares(delta, percent);
  const blocked = pieces.filter(({ protection }, i) => protection && Math.abs(widths[i]) > 1e-7);
  if (!blocked.length) return;
  const residual = pieces.reduce((n, piece, i) => n + (piece.protection ? widths[i] / 2 : 0), 0);
  return { blocked, residual };
}
