import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { createPatternImportDxfPhaseECadTableZeroCanvasSessionV1 as createTable } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-zero-connect-canvas-v1';
import { readTableLayout, readTablePlacements } from './table-layout-storage';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { readShirtPatternSource } from './pattern-source';
import { readPatternSheets, sheetSetDigest } from './pattern-sheets';
import { supportOnly } from './sheet-layers';
import type { ShirtFixture } from './fixture';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';

const source = process.env.LEKALO_SHIRT_TEST_DXF;

it('keeps cloth available while importing sheets and editing the last fabric panel', () => {
  const pieces = [{ pieceId: 'a' }, { pieceId: 'b' }] as unknown as ShirtFixture['pieces'];
  const patternSlots = new Map([
    ['a', PURPOSE.interfacing],
    ['b', PURPOSE.interfacing],
  ]);
  const f = { pieces, patternSlots };
  expect(supportOnly(f)).toBe(true);
  expect(supportOnly({ pieces })).toBe(false);
  expect(supportOnly({ pieces: [] })).toBe(false);
  expect(supportOnly(f, { pieceId: 'b', slot: PURPOSE.lining })).toBe(false);
  const last = {
    pieces,
    patternSlots: new Map([
      ['a', PURPOSE.interfacing],
      ['b', PURPOSE.pocketing],
    ]),
  };
  expect(supportOnly(last)).toBe(false);
  expect(supportOnly(last, { pieceId: 'b', slot: PURPOSE.interfacing })).toBe(true);
});

it('rejects duplicate sheets and a card with a different sheet set', async () => {
  const file = new File([], 'sheet.dxf');
  const sheet = { file, sha256: 'one' };
  await expect(sheetSetDigest([sheet, sheet])).rejects.toThrow('duplicate');
  await expect(
    sheetSetDigest([sheet], { sheets: [], pieces: [], operations: [], seams: [] }),
  ).rejects.toThrow('pattern sheets');
});

it.skipIf(!source)(
  'keeps equally named blocks independent across sheets and import order',
  async () => {
    const bytes = Uint8Array.from(await readFile(source!));
    // The DXF comment changes the document, leaving all block names intact.
    const main = new File([bytes], 'item-main.dxf');
    const lining = new File(['999\r\nlining\r\n', bytes], 'item-lining.dxf');
    const base = (await readShirtPatternSource({ file: main })).fixture;
    const single = (await readShirtPatternSource({ file: lining })).fixture;
    expect(base.canonicalShirt).toBe(true);
    expect(single.patternSlots?.size).toBe(single.pieces.length);
    expect(new Set(single.patternSlots?.values())).toEqual(new Set([PURPOSE.lining]));
    const first = await readPatternSheets([lining, main]);
    const second = await readPatternSheets([main, lining]);
    expect(first.fixture.canonicalShirt).toBe(false);
    expect(first.fixture.sha256).toBe(second.fixture.sha256);
    expect(first.fixture.tableProjection.sourceFileId).toBe(
      second.fixture.tableProjection.sourceFileId,
    );
    expect(first.fixture.tableProjection.sourceFileId).not.toBe(base.tableProjection.sourceFileId);
    const archived = await readShirtPatternSource({
      file: main,
      sheets: [lining],
      archiveId: 'saved',
    });
    expect(archived.fixture.tableProjection.sourceFileId).not.toBe(
      first.fixture.tableProjection.sourceFileId,
    );
    expect(archived.fixture.sha256).toBe(first.fixture.sha256);
    const table = createTable(first.fixture.tableProjection);
    const restore = (fixture: ShirtFixture) =>
      readTablePlacements(readTableLayout('test', table, undefined, fixture).layout.pieces);
    const zero = readTablePlacements(table.layout.pieces).map((p) => ({
      ...p,
      x: 0,
      y: 0,
      degrees: 0,
    }));
    let stored: string | null = null;
    vi.stubGlobal('localStorage', { getItem: () => stored });
    try {
      const arranged = restore(first.fixture);
      expect(arranged).not.toEqual(zero);
      stored = JSON.stringify(zero);
      expect(restore(first.fixture)).toEqual(arranged);
      expect(restore(archived.fixture)).toEqual(zero);
      const manual = zero.map((p, i) => (i ? p : { ...p, x: p.x + 1 }));
      stored = JSON.stringify(manual);
      expect(restore(first.fixture)).toEqual(manual);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(first.fixture.patternSlots).toEqual(second.fixture.patternSlots);
    expect(first.source.originals.map((s) => s.file)).toEqual([main, lining]);
    expect(first.fixture.patternSlots?.size).toBe(base.pieces.length + single.pieces.length);
    const selected = first.fixture.pieces.find(
      (p) => first.fixture.patternSlots?.get(p.pieceId) === PURPOSE.lining,
    )!;
    const edited = applyShirtPieceEdits(first.fixture, {
      [selected.pieceId]: {
        name: 'cut',
        ...shirtPieceDimensions(selected),
        moves: [],
        patternSlot: PURPOSE.pocketing,
        layerOrder: -1,
      },
    });
    expect(edited.patternSlots?.get(selected.pieceId)).toBe(PURPOSE.pocketing);
    expect(edited.layerByPiece?.get(selected.pieceId)).toBe(-1);
    expect(first.fixture.patternSlots?.get(selected.pieceId)).toBe(PURPOSE.lining);
    expect([...edited.patternSlots!.values()].filter((s) => s === PURPOSE.main)).toHaveLength(
      base.pieces.length,
    );
  },
  60_000,
);

const uniFile = process.env.LEKALO_UNI_SHEET_DXF;
it.skipIf(!uniFile)(
  'keeps only explicit UNI pieces on both sheets when the same names occur twice',
  async () => {
    const bytes = Uint8Array.from(await readFile(uniFile!));
    const main = new File([bytes], 'item-main.dxf');
    const lining = new File(['999\r\nlining\r\n', bytes], 'item-lining.dxf');
    const { fixture: base } = await readShirtPatternSource({ file: main });
    const uni = [...base.ungradedIdentities];
    expect(uni.length).toBeGreaterThan(0);
    expect(uni.length).toBeLessThan(base.pieces.length);
    const expected = new Set([0, 1].flatMap((i) => uni.map((id) => `sheet${i}_${id}`)));
    for (const files of [
      [main, lining],
      [lining, main],
    ]) {
      const { fixture } = await readPatternSheets(files);
      expect(fixture.ungradedIdentities).toEqual(expected);
      expect(fixture.pieces.map((p) => p.pieceId)).toEqual(expect.arrayContaining([...expected]));
    }
  },
  60_000,
);
