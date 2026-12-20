// Golden: prod card 7 (SS26-019), main row v10 (XS only) → v12 (XS–XL, DXF+RUL). The owner's files
// stay outside the repo: OWNER_FUSING_DIR=<folder with main-v10.dxf and main-v12.dxf>.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  defaultContourLayer,
  layerOptions,
} from 'components/managers/tech-card/components/nesting/contour-layer';
import { splitPiecesBySize } from 'components/managers/tech-card/components/nesting/split-pieces';
import { indexSheet } from 'lib/dxf-reconcile/match';
import { parseSheets } from 'lib/nesting/worker/parse-files';

import { fusingMarkupStale } from './fusing-base';
import { fusingBaseRows } from './fusing-base-source';
import { currentFusingBases } from './fusing-base-store';
import { fusingRecheckReasons } from './fusing-recheck';

const DIR = process.env.OWNER_FUSING_DIR ?? '';
const OLD = join(DIR, 'main-v10.dxf');
const NEW = join(DIR, 'main-v12.dxf');
const READY = !!DIR && existsSync(OLD) && existsSync(NEW);
const DICT = new Set(['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', '2xl', '3xl', 'os']);

const parse = async (path: string) => {
  const b = readFileSync(path);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const out = await parseSheets([{ name: path, open: async () => buf }], {
    unit: 'auto',
    tol: 0.03,
    tolChain: 0.05,
  });
  // patterns-field contourPiecesByScope: the default contour layer only
  const split = splitPiecesBySize(out.pieces, DICT);
  const layer = defaultContourLayer(layerOptions(out.pieces, split.codeById));
  return {
    pieces: out.pieces.filter((p) => (p.layer ?? '') === layer),
    blockNames: out.blockNames ?? [],
  };
};

describe.skipIf(!READY)('golden card 7: fused pieces after main v10 → v12', () => {
  it('FL, FL_1, FL_2, WS are all «new sizes», none «shape»', async () => {
    const o = indexSheet(await parse(OLD), DICT);
    const n = indexSheet(await parse(NEW), DICT, o.layer);
    for (const k of ['fl', 'fl_1', 'fl_2', 'ws']) {
      expect([k, fusingRecheckReasons(o.entries.get(k), n.entries.get(k))]).toEqual([
        k,
        ['new_sizes'],
      ]);
    }
    // an unfused piece of the same file is not this module's business, but its reasons stay honest
    expect(fusingRecheckReasons(o.entries.get('bp_r'), n.entries.get('bp_r'))).toContain(
      'new_sizes',
    );

    // the key the re-upload writes (old geometry) against the current one: «new sizes» only
    const CARD = ['xs', 's', 'm', 'l', 'xl'];
    const sizeOf = (t: string) => {
      const rank = CARD.indexOf(t.trim().toLowerCase());
      return rank < 0 ? undefined : { sizeId: rank + 1, rank };
    };
    const keyOf = (entries: typeof o.entries, k: string) =>
      currentFusingBases(
        fusingBaseRows([{ pieceLineKey: k, entry: entries.get(k)! }], sizeOf, 1),
      ).get(k)!;
    for (const k of ['fl', 'fl_1', 'fl_2', 'ws']) {
      const was = keyOf(o.entries, k);
      const now = keyOf(n.entries, k);
      expect(now.key.contourSignature.length).toBeLessThanOrEqual(64);
      const piece = {
        fused: true,
        fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL',
        fusingBase: was.key,
      };
      expect([k, fusingMarkupStale(piece, now.contour, now.baseSizeId, now.key).reasons]).toEqual([
        k,
        ['sizes_changed'],
      ]);
      expect(
        fusingMarkupStale({ ...piece, fusingBase: now.key }, now.contour, now.baseSizeId, now.key),
      ).toEqual({ stale: false });
    }
  }, 300_000);
});
