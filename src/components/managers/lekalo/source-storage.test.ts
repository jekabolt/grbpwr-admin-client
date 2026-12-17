import { expect, it } from 'vitest';
import { readStoredCard } from './source-storage';
import { sheetSetDigest } from './pattern-sheets';
import { cardSchema } from './sheet-layers';

const sheet = { file: new File([], 'sheet.dxf'), sha256: '0'.repeat(64) };
const imported = cardSchema.parse({
  sheets: [{ sha256: sheet.sha256, blocks: [] }],
  pieces: [],
  seams: [],
  operations: [],
  gradeCompleteEdges: true,
});
it('keeps the active sheet workspace after a local decision appends a setting', async () => {
  const card = { ...imported, verifyFoldKeys: ['turn'] };
  for (const initial of [card, cardSchema.parse(card)]) {
    const restored = readStoredCard(structuredClone(initial));
    expect(await sheetSetDigest([sheet], restored)).toBe(await sheetSetDigest([sheet], initial));
    expect(JSON.stringify(readStoredCard(restored))).toEqual(JSON.stringify(initial));
  }
});
it('keeps only validated fields from storage', () => {
  const card = readStoredCard({ ...imported, verifyFoldKeys: [3], unknownProperty: 'unused' });
  expect(card.verifyFoldKeys).toBeUndefined();
  expect(card).not.toHaveProperty('unknownProperty');
  expect(() => readStoredCard({ ...imported, sheets: null })).toThrow();
});
