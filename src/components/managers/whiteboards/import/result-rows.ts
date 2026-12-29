import type { ImportResult } from './import-jam';

const SKIPPED: Record<string, string> = {
  VECTOR: 'skipped icons',
  BOOLEAN_OPERATION: 'skipped icons',
  INSTANCE: 'skipped components',
  WIDGET: 'skipped widgets',
};

/** What the person reads after an import. Rows with nothing to report are left out. */
export function resultRows({
  board,
  missingPictures,
  skipped,
}: Pick<ImportResult, 'missingPictures' | 'skipped'> & { board: { objectCount?: number } }) {
  const rows = new Map([
    ['objects', board.objectCount ?? 0],
    ['missing pictures', missingPictures],
  ]);
  for (const [type, count] of Object.entries(skipped)) {
    const label = SKIPPED[type] ?? 'skipped other';
    rows.set(label, (rows.get(label) ?? 0) + count);
  }
  return [...rows].filter(([, count]) => count > 0);
}
