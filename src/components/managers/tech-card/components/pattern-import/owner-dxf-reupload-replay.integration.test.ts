import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { adminService } from 'api/api';
import type { AdminService, common_TechCard } from 'api/proto-http/admin';
import type { LiveCard } from 'lib/pattern-import/fabrics/apply';
import { PATIMPORT } from 'lib/pattern-import/types';
import { expect, it, vi } from 'vitest';
import { createCardApply } from './card-apply';
import { DirectClient, draftThroughWizardStages } from './ordinary-dxf-wizard.test-fixture';
import { createPatternsConfirmedSessionLifecycleV1 } from './patterns-confirmed-session-lifecycle-v1';
import { readPatternImportDxfPhaseECardSessionV1 } from './phase-e-workbench-card-session-v1';
import { buildPatternImportDxfPhaseESavedCardContextV1 } from './phase-e-workbench-v2/saved-card-production-projection-v1';

vi.mock('./phase-e-workbench-v2/saved-dxf-reprocess-host-v1', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('./phase-e-workbench-v2/saved-dxf-reprocess-host-v1')>();
  return {
    ...original,
    createPatternImportDxfPhaseESavedDxfReprocessHostV1: (
      deps: Parameters<typeof original.createPatternImportDxfPhaseESavedDxfReprocessHostV1>[0],
    ) =>
      original.createPatternImportDxfPhaseESavedDxfReprocessHostV1({
        ...deps,
        createClient: () => new DirectClient(),
      }),
  };
});

// Owner files stay outside the repo: OWNER_DXF_DIR=<folder> runs every DXF there alone and, when
// a same-name .rul sits beside it, as the DXF+RUL pair the wizard gets — once with the outline
// read as the cut line, once answered on the details step as the seam line + 10 mm (the writer
// then derives every graded cut, the saved-row replay of a derived cut is what broke).
type Outline = 'cut line' | 'seam line';
const DIR = process.env.OWNER_DXF_DIR ?? '';
const CASES: [string, string, Outline][] = DIR
  ? readdirSync(DIR)
      .filter((name) => /\.dxf$/i.test(name))
      .flatMap((dxf): [string, string, Outline][] => {
        const rul = dxf.replace(/\.dxf$/i, '.rul');
        return existsSync(resolve(DIR, rul))
          ? [
              [dxf, '', 'cut line'],
              [dxf, rul, 'cut line'],
              [dxf, rul, 'seam line'],
            ]
          : [[dxf, '', 'cut line']];
      })
  : [];

/** The wizard drops the .rul next to its base DXF into the same session. */
class PairClient extends DirectClient {
  constructor(private readonly rul: string) {
    super();
  }
  async open(
    files: Parameters<DirectClient['open']>[0],
    opts?: Parameters<DirectClient['open']>[1],
  ) {
    if (!this.rul) return super.open(files, opts);
    const bytes = readFileSync(resolve(DIR, this.rul));
    return super.open(
      [
        ...files,
        {
          name: this.rul,
          bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        },
      ],
      opts,
    );
  }
}

it.skipIf(!CASES.length).each(CASES.length ? CASES : [['', '', 'cut line' as Outline]])(
  'owner DXF re-upload opens the saved-row session: %s %s, outline = %s',
  async (FILE, RUL, OUTLINE) => {
    const tokens = ['XS', 'S', 'M', 'L', 'XL'];
    const sizes = tokens.map((token, rank) => ({ sizeId: rank + 5, rank, token, name: token }));
    const fabricPurpose = 'TECH_CARD_BOM_PURPOSE_MAIN';
    const bomLineKey = 'bom-main';
    const live: LiveCard = { patterns: [], pieces: [], aliases: [] };
    const card = {
      id: 9001,
      lockVersion: 8,
      techCard: {
        bomItems: [
          { lineKey: bomLineKey, section: 'TECH_CARD_BOM_SECTION_FABRIC', purpose: fabricPurpose },
        ],
        sizeIds: sizes.map(({ sizeId }) => sizeId),
        pieces: [],
        patterns: [],
      },
    } as unknown as common_TechCard;
    const buildCardContext = (current: common_TechCard) =>
      buildPatternImportDxfPhaseESavedCardContextV1(
        current,
        (ids) => ids,
        new Map(sizes.map(({ sizeId, name }) => [sizeId, name])),
      );
    const context = buildCardContext(card);
    const input = new File([readFileSync(resolve(DIR, FILE))], FILE);
    const draft = await draftThroughWizardStages(
      input,
      context,
      new PairClient(RUL),
      undefined,
      undefined,
      // a fresh slot drop writes R12 (a pinned saved-join review keeps its own dialect)
      'r12',
      // RUL expansion changes the source geometry before the detailed read: a pair has no native
      // sewing replay by design; the saved-row byte replay below is required for every case
      !RUL,
      OUTLINE === 'seam line'
        ? {
            fileAllowance: {
              meaning: 'seam',
              allowanceMm: PATIMPORT.defaultAllowanceMm,
              origin: 'operator',
              evidence: [],
            },
          }
        : {},
    );

    const downloadUrl = 'https://owner-reupload.invalid/current-download.dxf';
    let bytes = new Uint8Array();
    vi.spyOn(adminService, 'UploadPattern').mockImplementation(async ({ raw, filename }) => {
      bytes = Uint8Array.from(atob(raw ?? ''), (value) => value.charCodeAt(0));
      return { url: 'https://owner-reupload.invalid/saved.dxf', filename, sizeBytes: bytes.length };
    });
    const service = {
      GetTechCard: vi.fn(async () => ({
        techCard: structuredClone(card),
        patternViewerToken: '',
        clothFormToken: undefined,
        clothFormMannequin: undefined,
        clothFormInputs: undefined,
      })),
      GetTechCardPatternSemanticSidecar: vi.fn<AdminService['GetTechCardPatternSemanticSidecar']>(
        async () => ({ semanticSidecar: undefined }),
      ),
      PutTechCardPatternSemanticSidecar: vi.fn<AdminService['PutTechCardPatternSemanticSidecar']>(
        async () => ({ semanticSidecar: undefined }),
      ),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(bytes.slice(), { headers: { 'content-length': String(bytes.length) } }),
      ),
    );
    const lifecycle = createPatternsConfirmedSessionLifecycleV1({
      techCardId: card.id!,
      service,
      readCard: async () => (await service.GetTechCard()).techCard,
      buildCardContext,
    });
    const onError = vi.fn();
    const applyToCard = createCardApply({
      read: () => live,
      write: (path, value) => {
        if (!Array.isArray(value)) throw new Error('Expected form rows');
        if (path === 'patterns') live.patterns = value;
        else if (path === 'pieces') live.pieces = value;
        else if (path === 'pieceDxfAliases') live.aliases = value;
        else throw new Error(`Unexpected form write ${path}`);
      },
      scopeOf: (row) =>
        row.fabricPurpose === fabricPurpose && row.bomLineKey === bomLineKey ? 'main' : '',
      storageSizeId: 7,
      readPreviousLockVersion: () => card.lockVersion!,
      save: async () => {
        card.lockVersion!++;
        Object.assign(card.techCard!, {
          patterns: live.patterns.map((row) => ({
            ...row,
            downloadUrl,
            savedRowRevision: 5,
            version: 2,
          })),
          pieces: live.pieces,
          pieceDxfAliases: { items: live.aliases },
        });
        return 'ok';
      },
      afterConfirmedPatternImportSave: async (d, apply) => {
        await lifecycle.afterConfirmedSave(d, apply, 'main');
      },
      onPatternSemanticAttachmentHostError: onError,
    });
    try {
      const applied = await applyToCard(draft);
      expect(applied.ok, JSON.stringify(applied).slice(0, 2000)).toBe(true);
      expect(onError.mock.calls.map(([error]) => String(error))).toEqual([]);
      expect(readPatternImportDxfPhaseECardSessionV1(card.id!)).not.toBeNull();
      // a DXF+RUL pair lands every card size, not only the base one
      if (RUL) {
        const lines = new TextDecoder()
          .decode(bytes)
          .split(/\r?\n/)
          .map((l) => l.trim());
        const labelled = new Set(
          lines.filter((l) => /^SIZE:\s*/i.test(l)).map((l) => l.replace(/^SIZE:\s*/i, '')),
        );
        expect([...labelled].sort()).toEqual([...tokens].sort());
      }
    } finally {
      lifecycle.dispose();
      vi.unstubAllGlobals();
    }
  },
  600_000,
);
