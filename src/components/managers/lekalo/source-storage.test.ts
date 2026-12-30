import { expect, it } from 'vitest';
import { continuesPatternProject, readStoredCard } from './source-storage';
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
it('tells the open project from another one', () => {
  const file = new File([], 'shirt.dxf');
  const draft = (id: string) => ({
    kind: 'draft' as const,
    id: id.repeat(36),
    name: 'New',
    size: 'M',
  });
  const open = { file, size: 'M' };
  expect(continuesPatternProject({ file, size: 'L' }, open, false)).toBe(true);
  expect(continuesPatternProject({ file, rul: new File([], 'shirt.rul') }, open, false)).toBe(true);
  expect(continuesPatternProject({ file }, draft('a'), true)).toBe(true);
  expect(continuesPatternProject(draft('a'), draft('a'), false)).toBe(true);
  expect(continuesPatternProject({ file }, draft('a'), false)).toBe(false);
  expect(continuesPatternProject({ file: new File([], 'shirt.dxf') }, open, false)).toBe(false);
  expect(continuesPatternProject(draft('a'), open, false)).toBe(false);
  expect(continuesPatternProject(draft('b'), draft('a'), true)).toBe(false);
});
