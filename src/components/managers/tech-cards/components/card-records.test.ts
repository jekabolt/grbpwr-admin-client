import { describe, expect, it } from 'vitest';
import { collectCardRecords } from './card-records';

describe('tech card samples and fittings', () => {
  it.each([0, 100, 101, 200, 201, 365])(
    'loads %i records using actual page lengths',
    async (total) => {
      const rows = Array.from({ length: total }, (_, i) => ({ id: i + 1 }));
      const offsets: number[] = [];
      const result = await collectCardRecords(async (offset) => {
        offsets.push(offset);
        return { rows: rows.slice(offset, offset + 100), total };
      });
      expect(result).toEqual(rows);
      expect(offsets).toEqual(
        Array.from({ length: Math.max(1, Math.ceil(total / 100)) }, (_, i) => i * 100),
      );
    },
  );
  it('accepts omitted protobuf defaults for an empty list', async () => {
    expect(await collectCardRecords(async () => ({ rows: undefined, total: undefined }))).toEqual(
      [],
    );
  });
  it('rejects repeated pages', async () => {
    await expect(collectCardRecords(async () => ({ rows: [{ id: 1 }], total: 3 }))).rejects.toThrow(
      'changed',
    );
  });
  it('does not use a partial list when a page is missing', async () => {
    await expect(
      collectCardRecords(async (offset) => ({ rows: offset ? [] : [{ id: 1 }], total: 3 })),
    ).rejects.toThrow('Incomplete');
  });
});
