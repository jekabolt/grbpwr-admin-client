import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webcrypto } from 'node:crypto';
import type { common_TechCard } from 'api/proto-http/admin';
import {
  computeDxfProductSavedSourceFileIdV1,
  createDxfProductSavedReprocessOwnerV1,
  DXF_PRODUCT_SAVED_REPROCESS_REQUEST_V1,
  isDxfProductSavedReprocessVerifiedV1,
  validateAndRedactSavedDxfDraftV1,
} from 'lib/pattern-import/dxf-product-saved-reprocess-owner-v1';
import {
  PATTERN_IMPORT_DXF_PRODUCT_WRITER_REPLAY_V1,
  replayPatternImportDxfProductWriterV1,
} from 'lib/cloth/domain/pattern-import-dxf-product-writer-replay-v1';
import { readManifestBytes } from 'lib/pattern-import/manifest';
import { readGradeMapBlockBytes } from 'lib/pattern-import/manifest/grade-map-block';
import type { CardDraft } from 'lib/pattern-import/types';
import { expect, it } from 'vitest';
import { DirectClient } from './ordinary-dxf-wizard.test-fixture';
import { createPatternImportDxfPhaseESavedDxfReprocessHostV1 } from './phase-e-workbench-v2/saved-dxf-reprocess-host-v1';
import { buildPatternImportDxfPhaseESavedCardContextV1 } from './phase-e-workbench-v2/saved-card-production-projection-v1';

// Prod card 7, 19.12: the owner dropped All_sizes_Shell.dxf+.rul (main) and All_sizes_pck.dxf+.rul
// (pockets) with AUTOPILOT on. The save landed, then the saved-row session refused both rows
// («Reconstructed writer bytes do not exact-match the saved row size and SHA-256»): the gate
// appends `automaticDraft` to the manifest after the writer, and the replay re-embedded the
// writer's manifest without it. These are the two saved rows as stored, on the card as it was.
// Prod rows stay outside the repo: OWNER_PROD_ROW_DIR=<folder with main-row.dxf, pocketing-row.dxf>.
const DIR = process.env.OWNER_PROD_ROW_DIR ?? '';

const card = {
  id: 7,
  lockVersion: 149,
  techCard: {
    sizeIds: [2, 3, 4, 5, 6],
    bomItems: [
      {
        lineKey: '01KZV98TMNK5SDYAHE4WNEVZXR',
        section: 'TECH_CARD_BOM_SECTION_FABRIC',
        purpose: 'TECH_CARD_BOM_PURPOSE_MAIN',
        name: 'base fabric',
      },
      {
        lineKey: '01KZVA3YXJC85JQE87DT53C6DS',
        section: 'TECH_CARD_BOM_SECTION_LINING',
        purpose: 'TECH_CARD_BOM_PURPOSE_POCKETING',
        name: 'pockets',
      },
      {
        lineKey: '01M5WP0P6SYAWN6P34TJMZRTGB',
        section: 'TECH_CARD_BOM_SECTION_INTERLINING',
        purpose: 'TECH_CARD_BOM_PURPOSE_INTERFACING',
        name: 'interlining',
      },
    ],
    pieces: [
      ['BP_L_XS', '01KZVA252YRDX4626G1JWSHRE2', false],
      ['BP_R_XS', '01KZVA252ZJDYCFX8H2PVDGMBH', false],
      ['FL_XS', '01KZVA252ZP2N4CEA6BW938F76', true],
      ['FL_1_XS', '01KZVA252Z961N0HM5WN3S5JZQ', true],
      ['FL_2_XS', '01KZVA252Z7SA9PCMT2GNX9BSA', true],
      ['FP_L_XS', '01KZVA252ZQPPPE7JWQZN9KR2H', false],
      ['FP_R_XS', '01KZVA252ZDEDVVT7ET1T6RCKQ', false],
      ['PCK_L_#_2_XS', '01KZVA252Z09PNB2PPCKHNKR4M', false],
      ['PCK_R_#_1_XS', '01KZVA252ZT82EAVWPW6PSSGDV', false],
      ['WS_XS', '01KZVA252ZAQ5ARKVD63H30694', true],
      ['ws_1', '01M0FKFCH7JQ1KWCZ64MAVSC1C', false],
      ['PCK_L_#_1', '01M1VE7F9WW26SRS3S1973TGER', false],
      ['PCK_L', '01M1VE7F9WFNA950MD47JHJARH', false],
      ['PCK_R_#_2', '01M1VE7F9WR4SX6J5VGMRBM72X', false],
      ['PCK_R', '01M1VE7F9W05TWR46X1SW3SPQE', false],
      ['WS_1_XS', '01M1VE7F9WNWKJ15KPKSCXMPVN', false],
    ].map(([name, lineKey, fused]) => ({
      name,
      lineKey,
      piecesPerGarment: 1,
      cutSymmetry: 'TECH_CARD_PIECE_CUT_SYMMETRY_IDENTICAL',
      fused,
      fusingMode: fused ? 'TECH_CARD_PIECE_FUSING_MODE_FULL' : undefined,
    })),
    pieceDxfAliases: { items: [] as unknown[] },
    patterns: [] as unknown[],
  },
} as unknown as common_TechCard;

const pieceLine = Object.fromEntries(
  (card.techCard!.pieces ?? []).map((p) => [p.name!, p.lineKey!]),
);
const pieceById: Record<number, string> = {
  19: 'BP_L_XS',
  20: 'BP_R_XS',
  21: 'FL_XS',
  22: 'FL_1_XS',
  23: 'FL_2_XS',
  24: 'FP_L_XS',
  25: 'FP_R_XS',
  26: 'PCK_L_#_2_XS',
  27: 'PCK_R_#_1_XS',
  28: 'WS_XS',
  92: 'ws_1',
  284: 'PCK_L_#_1',
  285: 'PCK_L',
  286: 'PCK_R_#_2',
  287: 'PCK_R',
  288: 'WS_1_XS',
};
const purposeOf = (p: string) =>
  p === 'main'
    ? 'TECH_CARD_BOM_PURPOSE_MAIN'
    : p === 'pocketing'
      ? 'TECH_CARD_BOM_PURPOSE_POCKETING'
      : undefined;
const aliasRows: [string, string, string, number][] = [
  ['01M5WP0P6SYAWN6P34TJMZRTGB', '', 'FL', 21],
  ['01M5WP0P6SYAWN6P34TJMZRTGB', '', 'FL_1', 22],
  ['01M5WP0P6SYAWN6P34TJMZRTGB', '', 'FL_2', 23],
  ['01M5WP0P6SYAWN6P34TJMZRTGB', '', 'WS', 28],
  ...(['BP_L', 'BP_L_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 19]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['BP_R', 'BP_R_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 20]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['FL', 'FL_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 21]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['FL_1', 'FL_1_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 22]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['FL_2', 'FL_2_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 23]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['FP_L', 'FP_L_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 24]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['FP_R', 'FP_R_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 25]) as [
    string,
    string,
    string,
    number,
  ][]),
  ...(['PCK_L_#_2_XS', 'PCK_L_2', 'PCK_L_2_#'].map((b) => [
    '01KZV98TMNK5SDYAHE4WNEVZXR',
    'main',
    b,
    26,
  ]) as [string, string, string, number][]),
  ...(['PCK_R_#_1_XS', 'PCK_R_1', 'PCK_R_1_#'].map((b) => [
    '01KZV98TMNK5SDYAHE4WNEVZXR',
    'main',
    b,
    27,
  ]) as [string, string, string, number][]),
  ...(['WS', 'WS_XS'].map((b) => ['01KZV98TMNK5SDYAHE4WNEVZXR', 'main', b, 28]) as [
    string,
    string,
    string,
    number,
  ][]),
  ['01KZVA3YXJC85JQE87DT53C6DS', 'pocketing', 'PCK_L', 285],
  ...(['PCK_L_#_1', 'PCK_L_1', 'PCK_L_1_#'].map((b) => [
    '01KZVA3YXJC85JQE87DT53C6DS',
    'pocketing',
    b,
    284,
  ]) as [string, string, string, number][]),
  ['01KZVA3YXJC85JQE87DT53C6DS', 'pocketing', 'PCK_R', 287],
  ...(['PCK_R_#_2', 'PCK_R_2', 'PCK_R_2_#'].map((b) => [
    '01KZVA3YXJC85JQE87DT53C6DS',
    'pocketing',
    b,
    286,
  ]) as [string, string, string, number][]),
  ['01KZVA3YXJC85JQE87DT53C6DS', 'pocketing', 'WS_1', 92],
];
card.techCard!.pieceDxfAliases!.items = aliasRows.map(([bomLineKey, purpose, blockName, id]) => ({
  bomLineKey,
  fabricPurpose: purposeOf(purpose),
  blockName,
  pieceLineKey: pieceLine[pieceById[id]],
}));
const ROWS = [
  {
    file: 'main-row.dxf',
    lineKey: '01M1VE4KZM05PPTJKNKDNZ6MC8',
    bom: '01KZV98TMNK5SDYAHE4WNEVZXR',
    purpose: 'main',
  },
  {
    file: 'pocketing-row.dxf',
    lineKey: '01M1VE5C9ZT9SDHKD3RFQT5TVA',
    bom: '01KZVA3YXJC85JQE87DT53C6DS',
    purpose: 'pocketing',
  },
];
card.techCard!.patterns = [
  ...ROWS.map((r) => ({
    lineKey: r.lineKey,
    bomLineKey: r.bom,
    fabricPurpose: purposeOf(r.purpose),
    sizeId: 2,
    url: `https://prod.invalid/${r.file}`,
    filename: r.file,
  })),
  {
    lineKey: '01M5WP3DK603Q0DAJ1DSZ384EZ',
    bomLineKey: '01M5WP0P6SYAWN6P34TJMZRTGB',
    sizeId: 0,
    url: 'https://prod.invalid/fusing.dxf',
    filename: 'ss26-019-fusing-interlining.dxf',
  },
] as never;

const sizeNames = new Map([2, 3, 4, 5, 6].map((id, i) => [id, ['xs', 's', 'm', 'l', 'xl'][i]]));

it.skipIf(!DIR).each(ROWS)(
  'prod autopilot row replays byte-exact: $file',
  async (r) => {
    const bytes = readFileSync(resolve(DIR, r.file));
    const sha = Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes)).toString('hex');
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    expect(readManifestBytes(buf)?.automaticDraft).toBe(true);
    const context = buildPatternImportDxfPhaseESavedCardContextV1(card, (ids) => ids, sizeNames);
    const scopeKey = context.scopes.find((s) => s.bomLineKey === r.bom)!.scopeKey;
    const row = {
      techCardId: 7,
      scopeKey,
      patternLineKey: r.lineKey,
      revision: 11,
      cardLockVersion: 149,
      url: `https://prod.invalid/${r.file}`,
      sizeBytes: bytes.length,
      sha256: sha,
    };
    let rebuilt: CardDraft | undefined;
    const host = createPatternImportDxfPhaseESavedDxfReprocessHostV1({
      resolveCard: async () => ({ card: context, cardLockVersion: 149 }),
      readAuthoritativeRow: async () => ({ row, downloadUrl: row.url }),
      createClient: () => new DirectClient(),
      fetch: (async () =>
        new Response(bytes.slice(), {
          headers: { 'content-length': String(bytes.length) },
        })) as typeof fetch,
      crypto: webcrypto as unknown as Crypto,
      serverUrl: 'https://prod.invalid',
    });
    const owner = createDxfProductSavedReprocessOwnerV1({
      ...host,
      reprocess: async (...args) => {
        const out = await host.reprocess(...args);
        rebuilt = structuredClone(out.draft);
        return out;
      },
    });
    const result = await owner.run({ schemaVersion: DXF_PRODUCT_SAVED_REPROCESS_REQUEST_V1, row });
    expect(result.ok ? [] : result.blockers).toEqual([]);
    expect(isDxfProductSavedReprocessVerifiedV1(result)).toBe(true);
    expect(result.ok && result.draft.scopes[0].manifest.automaticDraft).toBe(true);

    // The SHA still decides: the same rebuilt draft without the autopilot mark is refused.
    const grade = readGradeMapBlockBytes(buf);
    const savedGradeMap = grade.status === 'ok' ? grade.bytes : null;
    const sourceFileId = computeDxfProductSavedSourceFileIdV1(row);
    const unmarked = structuredClone(rebuilt!);
    delete unmarked.scopes[0].manifest.automaticDraft;
    const refused = await validateAndRedactSavedDxfDraftV1(
      unmarked,
      row,
      sourceFileId,
      webcrypto as unknown as Crypto,
      savedGradeMap,
    );
    expect(refused.ok ? 'ok' : refused.code).toBe('reconstructed-writer-byte-replay-mismatch');

    // The product writer replay of the saved-row reviews, fed the verified session draft, admits
    // the same row and proves the same SHA; without the mark it is refused.
    if (!result.ok) return;
    const verified = result.draft.scopes[0];
    const finalManifest = verified.manifest;
    const product = await replayPatternImportDxfProductWriterV1(
      {
        schemaVersion: PATTERN_IMPORT_DXF_PRODUCT_WRITER_REPLAY_V1,
        replay: verified.writerReplay!,
        finalManifest,
        expected: { scopeKey, exportSha256: sha },
      },
      webcrypto as unknown as Crypto,
    );
    expect(product.ok ? [] : product.blockers).toEqual([]);
    const unmarkedManifest = structuredClone(finalManifest);
    delete unmarkedManifest.automaticDraft;
    const productRefused = await replayPatternImportDxfProductWriterV1(
      {
        schemaVersion: PATTERN_IMPORT_DXF_PRODUCT_WRITER_REPLAY_V1,
        replay: verified.writerReplay!,
        finalManifest: unmarkedManifest,
        expected: { scopeKey, exportSha256: sha },
      },
      webcrypto as unknown as Crypto,
    );
    expect(productRefused.ok ? 'ok' : productRefused.blockers[0].code).toBe('export-sha-mismatch');
  },
  600_000,
);
