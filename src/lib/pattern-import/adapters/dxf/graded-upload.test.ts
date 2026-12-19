// Owner 19.12: an upload is one single-size DXF or a base DXF + its RUL. A DXF with several sizes in
// it and a drop of several DXFs (one per size) are refused with `graded-dxf`; stored reads still
// read a graded drawing.
import { describe, expect, it } from 'vitest';

import { MANIFEST_TAG } from '../../types';
import { Session } from '../../worker/session';
import { dxfSetUploadRefusal, gradedDxfReadRefusal, gradedDxfUploadRefusal } from './graded-upload';

type Tag = [number, string | number];
type Piece = { block: string; labels?: { text: string; layer?: string }[]; width?: number };

function rectangle(layer: string, low: number, high: number): Tag[] {
  return [
    [0, 'POLYLINE'],
    [8, layer],
    [66, 1],
    [70, 1],
    ...[
      [low, low],
      [high, low],
      [high, high],
      [low, high],
    ].flatMap(([x, y]): Tag[] => [
      [0, 'VERTEX'],
      [8, layer],
      [10, x],
      [20, y],
    ]),
    [0, 'SEQEND'],
  ];
}

/** An R12 AAMA-like drawing: one block per piece, its labels as TEXT, one INSERT each. */
function dxf(pieces: Piece[], head: Tag[] = []): ArrayBuffer {
  const tags: Tag[] = [
    ...head,
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1009'],
    [9, '$INSUNITS'],
    [70, 4],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'BLOCKS'],
    ...pieces.flatMap((p, i): Tag[] => [
      [0, 'BLOCK'],
      [8, '1'],
      [2, p.block],
      [70, 0],
      [10, 0],
      [20, 0],
      ...rectangle('1', 0, p.width ?? 100 + 10 * i),
      ...(p.labels ?? []).flatMap((l): Tag[] => [
        [0, 'TEXT'],
        [8, l.layer ?? '1'],
        [10, 10],
        [20, 10],
        [40, 5],
        [1, l.text],
      ]),
      [0, 'ENDBLK'],
    ]),
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    ...pieces.flatMap((p, i): Tag[] => [
      [0, 'INSERT'],
      [8, '1'],
      [2, p.block],
      [10, 300 * i],
      [20, 0],
    ]),
    [0, 'ENDSEC'],
    [0, 'EOF'],
  ];
  return new TextEncoder().encode(tags.map(([c, v]) => `${c}\n${v}\n`).join('')).buffer;
}

const SIZES = ['XS', 'S', 'M'];
/** The graded "all sizes in one" export: every piece once per size, the size in the block name. */
const gradedByName = () =>
  dxf(SIZES.flatMap((z, i) => ['BP', 'FP'].map((p) => ({ block: `${p}_${z}`, width: 100 + i }))));
/** The same with the size only in each block's SIZE label. */
const gradedByLabel = () =>
  dxf(SIZES.map((z, i) => ({ block: `P${i + 1}`, labels: [{ text: `SIZE: ${z}` }] })));
/** A CLO base DXF: every block named with the base size, plus a hand-typed note on layer 15. */
const cloBase = () =>
  dxf(
    ['BP_R_XS', 'FP_L_XS', 'PCK_R_#_1_XS'].map((block) => ({
      block,
      labels: [
        { text: 'SIZE: XS' },
        ...(block === 'FP_L_XS' ? [{ text: 'size: S', layer: '15' }] : []),
      ],
    })),
  );
const file = (name: string, bytes: ArrayBuffer) => ({ name, bytes });
const ctx = { checkCancel() {}, progress() {} };
const extract = (files: { name: string; bytes: ArrayBuffer }[], upload: boolean) =>
  new Session(1, files, undefined, { upload }).runStage(
    'extract',
    { opts: { sagittaMm: 0.05, keepFills: true } },
    ctx,
  );
const MESSAGE =
  'This upload holds several sizes; only one base-size DXF is read. Export the base size as DXF + RUL from the CAD and drop both files (or their zip).';

describe('graded DXF upload refusal', () => {
  it('refuses a DXF with several sizes in its block names', () => {
    const r = gradedDxfUploadRefusal(gradedByName());
    expect(r?.code).toBe('graded-dxf');
    expect(r?.message).toBe(`${MESSAGE} (3 sizes: XS, S, M)`);
  });

  it('refuses a DXF with several SIZE labels', () => {
    expect(gradedDxfUploadRefusal(gradedByLabel())?.code).toBe('graded-dxf');
  });

  it('reads a CLO base DXF (one size in every block name, a stray note aside)', () => {
    expect(gradedDxfUploadRefusal(cloBase())).toBeNull();
  });

  it('reads a single-size DXF with no size at all', () => {
    expect(gradedDxfUploadRefusal(dxf([{ block: 'BACK' }, { block: 'FRONT' }]))).toBeNull();
  });

  it('trusts our own output (manifest) as it is', () => {
    expect(gradedDxfUploadRefusal(dxf([], [[999, `${MANIFEST_TAG} v1`]]))).toBeNull();
  });

  it('refuses a read drawing with several sizes or nested outlines', () => {
    const meta = { manifest: false, generatedFusing: false };
    const one = [{ token: 'M' }];
    expect(gradedDxfReadRefusal(meta, { sizes: [{ token: 'S' }, ...one], pieces: [] })?.code).toBe(
      'graded-dxf',
    );
    expect(
      gradedDxfReadRefusal(meta, { sizes: one, pieces: [{ block: 'BP', nested: {} }] })?.message,
    ).toMatch(/several outlines nested in BP/);
    expect(gradedDxfReadRefusal(meta, { sizes: one, pieces: [{ block: 'BP' }] })).toBeNull();
    expect(
      gradedDxfReadRefusal({ ...meta, manifest: true }, { sizes: [...one, ...one], pieces: [] }),
    ).toBeNull();
  });

  it('names the set refusal', () => {
    expect(dxfSetUploadRefusal(3).message).toBe(`${MESSAGE} (3 DXF files)`);
  });
});

describe('session: the upload rules', () => {
  it('refuses an uploaded graded DXF before reading it; a stored read still reads it', async () => {
    await expect(extract([file('coat.dxf', gradedByName())], true)).rejects.toMatchObject({
      code: 'unsupported-format',
      message: `coat.dxf: ${MESSAGE} (3 sizes: XS, S, M)`,
    });
    const stored = await extract([file('coat.dxf', gradedByName())], false);
    expect(stored.presegmented).toBe(true);
  });

  it('uploads a CLO base DXF alone', async () => {
    await expect(extract([file('shell.dxf', cloBase())], true)).resolves.toBeTruthy();
  });

  it('refuses a per-size DXF set at open, upload or not', () => {
    const set = SIZES.map((z) =>
      file(`coat_${z.toLowerCase()}.dxf`, dxf([{ block: `BP_${z}` }, { block: `FP_${z}` }])),
    );
    for (const upload of [true, false])
      expect(() => new Session(1, set, undefined, { upload })).toThrow(
        expect.objectContaining({
          code: 'unsupported-format',
          message: `coat_xs.dxf, coat_s.dxf, coat_m.dxf: ${MESSAGE} (3 DXF files)`,
        }),
      );
  });
});
