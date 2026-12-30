import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { readShirtPatternSource } from './pattern-source';
import { applyWorkspacePattern } from './workspace-pieces';
import { applyShirtPieceEdits } from './piece-edits';
import { readShirtProjectArchive, makeShirtProjectDownload } from './export-project';
import { isShirtDraftProject, readShirtDraftProject } from './draft-project';
import { landmarks } from './desk-fit';
import { applyShirtCustomSeams, type ShirtCustomSeam } from './sewing';
import { reuseSeams } from './reuse-seams';
import { inspectPattern } from './studio-check';

const other = process.env.LEKALO_ASSEMBLY_SHIRT;
const pants = process.env.LEKALO_ASSEMBLY_PANTS;

it.runIf(other)(
  'joins cap to armhole across the contour origin on the other CLO shirt',
  async () => {
    const file = new File([Uint8Array.from(await readFile(other!))], 'allsizes.dxf');
    const { fixture, source } = await readShirtPatternSource({ file });
    expect(fixture.seams).toHaveLength(0);
    // These material stations belong to this particular CLO drawing. The demo shirt
    // uses different vertex counts, winding and contour origins.
    const seam: ShirtCustomSeam = {
      id: 'cap',
      name: 'Join 1',
      direction: 'reversed',
      stitchOn: 'sewing',
      constructionRole: 'armhole-b',
      a: { pieceId: 'SL_L', from: 'SL_L:cut:83', to: 'SL_L:cut:170' },
      b: { pieceId: 'FP_L', from: 'FP_L:cut:89', to: 'FP_L:cut:37', crossesOrigin: true },
    };
    const joined = applyShirtCustomSeams(fixture, [seam]);
    expect(landmarks(joined, 'FP_L', 'armhole')).toHaveLength(1);
    expect(landmarks(joined, 'SL_L', 'armhole')).toEqual([]);
    const { blob } = await makeShirtProjectDownload(joined, source, {
      editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [seam] },
      placements: joined.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
    });
    const archive = await readShirtProjectArchive(new File([blob], 'review.zip'));
    expect(archive.editable.seams[0]?.constructionRole).toEqual('armhole-b');
    const resaved = await readShirtPatternSource({ file: new File([file, '\r\n'], 'saved.dxf') });
    const restored = reuseSeams(fixture, archive.editable.seams, resaved.fixture, []);
    const rebuilt = applyShirtCustomSeams(resaved.fixture, restored);
    expect(landmarks(rebuilt, 'FP_L', 'armhole')).toEqual(landmarks(joined, 'FP_L', 'armhole'));
  },
  60000,
);

it.runIf(pants)(
  'distinguishes inseam and side seam between the same two trouser panels',
  async () => {
    const archive = await readShirtProjectArchive(
      new File([Uint8Array.from(await readFile(pants!))], 'trousers.zip'),
    );
    const { document, editable } = archive;
    const { fixture } = isShirtDraftProject(document)
      ? await readShirtDraftProject(document)
      : await readShirtPatternSource(document, document.size);
    const original = applyShirtPieceEdits(
      applyWorkspacePattern(fixture, editable.geometry),
      editable.edits,
    );
    const joins = editable.seams
      .slice(1, 3)
      .map((s, i) => ({ ...s, constructionRole: i ? ('side' as const) : ('inseam' as const) }));
    expect(joins[0]!.a.pieceId).toBe(joins[1]!.a.pieceId);
    expect(joins[0]!.b.pieceId).toBe(joins[1]!.b.pieceId);
    const selected = reuseSeams(original, joins, original, editable.seams);
    const candidate = applyShirtCustomSeams(original, selected);
    const review = inspectPattern(
      {
        candidate,
        apply: () => {},
        adjust: () => {
          throw Error('unexpected edit');
        },
      },
      new Set(),
      { unit: 'mm', limit: 3 },
    );
    for (const [index, label] of ['Trouser inseam', 'Side seam'].entries()) {
      const row = review.find((r) => r.seam === joins[index]!.id);
      expect(row?.title).toContain(label);
      expect(row?.paths?.length).toBeGreaterThan(0);
    }
  },
  60000,
);
