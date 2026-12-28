// Both samples and fittings drive per-sample actions. Never present an incomplete page as
// the full set of relationships, even when the server caps the requested page size.
export async function collectCardRecords<T extends { id?: number }>(
  load: (offset: number) => Promise<{ rows: T[] | undefined; total: number | undefined }>,
): Promise<T[]> {
  const records: T[] = [];
  const seen = new Set<number>();
  for (;;) {
    const { rows = [], total } = await load(records.length);
    for (const row of rows) {
      if (!row.id || seen.has(row.id)) throw new Error('Card records changed while loading');
      seen.add(row.id);
      records.push(row);
    }
    if (total == null || records.length >= total) return records;
    if (!rows.length) throw new Error('Incomplete card records');
  }
}
