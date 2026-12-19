import { describe, expect, it } from 'vitest';

import type { common_TechCardPiece } from 'api/proto-http/admin';

import {
  fusingBaseAttacher,
  fusingBaseFromWire,
  fusingBaseKeyOf,
  fusingBaseSizeOf,
  fusingMarkupStale,
  hasFusingMarkup,
  splitFusingSignature,
  validFusingBase,
} from './fusing-base';
import { fusingBaseRows } from './fusing-base-source';
import {
  currentFusingBases,
  fusingBaseResolver,
  fusingMarkupStaleByPiece,
  getFusingBases,
  getFusingRecheckPending,
  isRecheckStale,
  hasPendingFusingKeys,
  pendingFusingKey,
  publishFusingBases,
  setPendingFusingKeys,
} from './fusing-base-store';
import { decodeContourSignature } from './signature';

const square = (side: number, x0 = 0) => [
  { x: x0, y: 0 },
  { x: x0 + side, y: 0 },
  { x: x0 + side, y: side },
  { x: x0, y: side },
];
const BASE = square(200);
const KEY = fusingBaseKeyOf(4, BASE)!;

const zonePiece = {
  fused: true,
  fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_ZONE',
  fusingEdges: [],
  fusingZone: { rect: [10, 10, 50, 50] as [number, number, number, number] },
};

describe('fusing markup stale', () => {
  it('an unfused piece is never stale; a whole-piece fusing is keyed like a zone', () => {
    expect(fusingMarkupStale({ fused: false }, BASE, 4)).toEqual({ stale: false });
    const whole = { fused: true, fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL' };
    expect(fusingMarkupStale(whole, BASE, 4).reason).toBe('no_key');
    expect(fusingMarkupStale({ ...whole, fusingBase: KEY }, BASE, 4)).toEqual({ stale: false });
  });

  it('markup without a key → no_key', () => {
    expect(fusingMarkupStale(zonePiece, BASE, 4)).toMatchObject({ stale: true, reason: 'no_key' });
    expect(fusingMarkupStale({ ...zonePiece, fusingBase: null }, null, null).reason).toBe('no_key');
  });

  it('same base → fresh, also after re-saving with jitter', () => {
    const piece = { ...zonePiece, fusingBase: KEY };
    expect(fusingMarkupStale(piece, BASE, 4)).toEqual({ stale: false });
    const resaved = BASE.map((p, i) => ({ x: p.x + (i % 2 ? 0.04 : -0.03), y: p.y + 0.02 }));
    expect(fusingMarkupStale(piece, resaved, 4)).toEqual({ stale: false });
  });

  it('another base size → base_size_changed', () => {
    expect(fusingMarkupStale({ ...zonePiece, fusingBase: KEY }, BASE, 5)).toMatchObject({
      stale: true,
      reason: 'base_size_changed',
    });
  });

  it('a changed contour → contour_changed; an unknown one → cannot tell', () => {
    const piece = { ...zonePiece, fusingBase: KEY };
    expect(fusingMarkupStale(piece, square(203), 4)).toMatchObject({
      stale: true,
      reason: 'contour_changed',
    });
    expect(fusingMarkupStale(piece, null, 4)).toEqual({ stale: false });
    expect(fusingMarkupStale(piece, null, null)).toEqual({ stale: false });
  });

  it('every fused piece carries the key, in any mode', () => {
    expect(hasFusingMarkup({ fused: true, fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_ZONE' })).toBe(
      true,
    );
    expect(hasFusingMarkup({ fused: true })).toBe(true);
    expect(hasFusingMarkup({ fused: false })).toBe(false);
  });
});

describe('fusing base key', () => {
  it('reads only a whole key off the wire', () => {
    expect(fusingBaseFromWire({ baseSizeId: 4, contourSignature: KEY.contourSignature })).toEqual(
      KEY,
    );
    expect(fusingBaseFromWire({ baseSizeId: 4, contourSignature: '' })).toBeNull();
    expect(fusingBaseFromWire({ baseSizeId: 0, contourSignature: 'v1:x' })).toBeNull();
    expect(fusingBaseFromWire(undefined)).toBeNull();
  });

  it('picks the base size the generator picks', () => {
    const sizes = [{ sizeId: 3 }, { sizeId: 4 }, { sizeId: 5 }];
    expect(fusingBaseSizeOf(sizes, 4)?.sizeId).toBe(4);
    expect(fusingBaseSizeOf(sizes, 9)?.sizeId).toBe(3);
    expect(fusingBaseSizeOf(sizes, 0)?.sizeId).toBe(3);
    expect(fusingBaseSizeOf([], 4)).toBeNull();
  });
});

describe('fusing base attacher (save)', () => {
  const wireZone = {
    rect: {
      x0: { value: '10' },
      y0: { value: '10' },
      x1: { value: '50' },
      y1: { value: '50' },
    },
    holes: [],
    islands: [],
  };
  const out = (zone = wireZone) =>
    ({
      lineKey: 'FP',
      fused: true,
      fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_ZONE',
      fusingEdges: { items: [] },
      fusingZone: zone,
    }) as unknown as common_TechCardPiece;
  const resolve = (k: string) => (k.toLowerCase() === 'fp' ? KEY : null);

  it('no resolver → nothing changes', () => {
    expect(fusingBaseAttacher(undefined, undefined)(out()).fusingBase).toBeUndefined();
  });

  it('a new piece with markup gets the key', () => {
    expect(fusingBaseAttacher(undefined, resolve)(out()).fusingBase).toEqual(KEY);
  });

  it('unchanged markup → omitted (the stored key stays)', () => {
    const stored = [
      { ...out(), fusingZone: { ...wireZone, rect: { ...wireZone.rect, x0: { value: '10.0' } } } },
    ];
    expect(fusingBaseAttacher(stored, resolve)(out()).fusingBase).toBeUndefined();
  });

  it('changed markup → key; contour unknown → omitted, never empty', () => {
    const moved = { ...wireZone, rect: { ...wireZone.rect, x1: { value: '60' } } };
    const stored = [out()];
    expect(fusingBaseAttacher(stored, resolve)(out(moved)).fusingBase).toEqual(KEY);
    expect(fusingBaseAttacher(stored, () => null)(out(moved)).fusingBase).toBeUndefined();
  });

  it('no markup → omitted', () => {
    const plain = { lineKey: 'FP', fused: false } as unknown as common_TechCardPiece;
    expect(fusingBaseAttacher(undefined, resolve)(plain).fusingBase).toBeUndefined();
  });
});

describe('current bases (source + store + selector)', () => {
  const poly = (side: number) => square(side / 10).map((p) => ({ x: p.x, y: p.y }));
  const ref = {
    pieceLineKey: 'FP',
    entry: {
      sizes: ['m', 's', 'l'],
      bySize: new Map([
        ['s', { poly: poly(180) }],
        ['m', { poly: poly(200) }],
        ['l', { poly: poly(220) }],
      ]),
    },
  };
  const card = new Map([
    ['s', { sizeId: 3, rank: 0 }],
    ['m', { sizeId: 4, rank: 1 }],
    ['l', { sizeId: 5, rank: 2 }],
  ]);
  const sizeOf = (t: string) => card.get(t);

  it('takes the sample size, else the first in grade order, in mm', () => {
    const [row] = fusingBaseRows([ref], sizeOf, 4);
    expect(row.baseSizeId).toBe(4);
    expect(row.contour[2]).toEqual({ x: 200, y: 200 });
    expect(fusingBaseRows([ref], sizeOf, 0)[0].baseSizeId).toBe(3);
  });

  it('an unsized single block stands for the sample size', () => {
    const uni = {
      pieceLineKey: 'P',
      entry: { sizes: [''], bySize: new Map([['', { poly: poly(100) }]]) },
    };
    expect(fusingBaseRows([uni], sizeOf, 4)[0].baseSizeId).toBe(4);
    expect(fusingBaseRows([uni], sizeOf, 0)).toEqual([]);
  });

  it('publishes per card; the resolver and the selector read it', () => {
    const bases = currentFusingBases(fusingBaseRows([ref], sizeOf, 4));
    publishFusingBases(77, bases);
    // the published key carries the grade suffix; its base part is the plain key's signature
    const published = getFusingBases(77).get('fp')!.key;
    expect(published.baseSizeId).toBe(4);
    expect(published.contourSignature.startsWith(`${KEY.contourSignature}~`)).toBe(true);
    expect(published.contourSignature.length).toBeLessThanOrEqual(64);
    expect(fusingBaseResolver(77)('FP')).toEqual(published);
    expect(fusingBaseResolver(78)('FP')).toBeNull();
    const flags = fusingMarkupStaleByPiece(
      [
        { lineKey: 'FP', ...zonePiece, fusingBase: KEY },
        { lineKey: 'BP', ...zonePiece },
        { lineKey: 'XP', fused: false },
      ],
      getFusingBases(77),
    );
    expect(flags.get('fp')).toEqual({ stale: false });
    expect(flags.get('bp')).toMatchObject({ stale: true, reason: 'no_key' });
    expect(flags.get('xp')).toEqual({ stale: false });
  });
});

describe('grade suffix (fusing re-check)', () => {
  const g = (sizes: [string, number][]) =>
    sizes.map(([sizeKey, side]) => ({ sizeKey, contour: square(side) }));
  const keyOf = (sizes: [string, number][]) =>
    fusingBaseKeyOf(4, BASE, { sizes: g(sizes), baseSizeKey: 'id:4' })!;
  const whole = { fused: true, fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL' };

  it('a key is ≤ 64 printable characters and an old key stays readable', () => {
    const k = keyOf([
      ['id:4', 200],
      ['id:5', 220],
    ]);
    expect(k.contourSignature).toMatch(/^v1:[A-Za-z0-9_-]{48}~[A-Za-z0-9_-]{10}$/);
    expect(validFusingBase(k)).toBe(true);
    expect(splitFusingSignature(KEY.contourSignature)).toEqual({ base: KEY.contourSignature });
    expect(decodeContourSignature(k.contourSignature)).toEqual(
      decodeContourSignature(KEY.contourSignature),
    );
    // an old key against a new one: the base alone decides
    expect(fusingMarkupStale({ ...whole, fusingBase: KEY }, BASE, 4, k)).toEqual({ stale: false });
  });

  it('new sizes → sizes_changed only, even when the old ones moved', () => {
    const before = keyOf([['id:4', 200]]);
    const now = keyOf([
      ['id:4', 200],
      ['id:5', 220],
    ]);
    expect(fusingMarkupStale({ ...whole, fusingBase: before }, BASE, 4, now)).toEqual({
      stale: true,
      reason: 'sizes_changed',
      reasons: ['sizes_changed'],
    });
  });

  it('another size moved → grade_changed; the base moved too → both', () => {
    const before = keyOf([
      ['id:4', 200],
      ['id:5', 220],
    ]);
    const now = keyOf([
      ['id:4', 200],
      ['id:5', 230],
    ]);
    expect(fusingMarkupStale({ ...whole, fusingBase: before }, BASE, 4, now).reasons).toEqual([
      'grade_changed',
    ]);
    const movedBase = fusingBaseKeyOf(4, square(210), {
      sizes: g([
        ['id:4', 210],
        ['id:5', 230],
      ]),
      baseSizeKey: 'id:4',
    })!;
    expect(
      fusingMarkupStale({ ...whole, fusingBase: before }, square(210), 4, movedBase).reasons,
    ).toEqual(['contour_changed', 'grade_changed']);
  });

  it('the same grade re-exported with jitter is the same key', () => {
    const jitter = (side: number) =>
      square(side).map((p, i) => ({ x: p.x + (i % 2 ? 0.03 : -0.02), y: p.y + 0.01 }));
    const a = keyOf([
      ['id:4', 200],
      ['id:5', 220],
    ]);
    const b = fusingBaseKeyOf(4, BASE, {
      sizes: [
        { sizeKey: 'id:4', contour: jitter(200) },
        { sizeKey: 'id:5', contour: jitter(220) },
      ],
      baseSizeKey: 'id:4',
    })!;
    expect(fusingMarkupStale({ ...whole, fusingBase: a }, BASE, 4, b)).toEqual({ stale: false });
  });
});

describe('pending keys (re-upload / ok)', () => {
  const OLD = { baseSizeId: 4, contourSignature: `${KEY.contourSignature}~AAAAAAAAAA` };
  const wholeOut = {
    lineKey: 'WS',
    fused: true,
    fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL',
  } as unknown as common_TechCardPiece;

  it('unchanged markup + a pending key → the pending key; already stored → omitted', () => {
    setPendingFusingKeys(91, [['WS', OLD]]);
    const resolve = fusingBaseResolver(91);
    expect(fusingBaseAttacher([wholeOut], resolve)(wholeOut).fusingBase).toEqual(OLD);
    const stored = [{ ...wholeOut, fusingBase: { ...OLD } }];
    expect(fusingBaseAttacher(stored, resolve)(wholeOut).fusingBase).toBeUndefined();
    expect(pendingFusingKey(91, 'ws')).toBeNull();
  });

  it('a pending key is body work until the card stores it', () => {
    setPendingFusingKeys(92, [['WS', OLD]]);
    expect(hasPendingFusingKeys(92)).toBe(true);
    const stored = [{ ...wholeOut, fusingBase: { ...OLD } }];
    fusingBaseAttacher(stored, fusingBaseResolver(92))(wholeOut);
    expect(hasPendingFusingKeys(92)).toBe(false);
  });

  it('a markup change sends the current key and settles the pending one', () => {
    publishFusingBases(
      91,
      currentFusingBases([{ pieceLineKey: 'WS', baseSizeId: 4, contour: BASE }]),
    );
    setPendingFusingKeys(91, [['WS', OLD]]);
    const zoned = {
      ...wholeOut,
      fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_ZONE',
      fusingZone: {
        rect: { x0: { value: '1' }, y0: { value: '1' }, x1: { value: '5' }, y1: { value: '5' } },
        holes: [],
        islands: [],
      },
    } as unknown as common_TechCardPiece;
    expect(fusingBaseAttacher([wholeOut], fusingBaseResolver(91))(zoned).fusingBase).toEqual(KEY);
    expect(pendingFusingKey(91, 'ws')).toBeNull();
  });

  it('the selector reads a pending key in place of the stored one', () => {
    publishFusingBases(
      92,
      currentFusingBases([
        {
          pieceLineKey: 'WS',
          baseSizeId: 4,
          contour: BASE,
          grade: {
            sizes: [
              { sizeKey: 'id:4', contour: BASE },
              { sizeKey: 'id:5', contour: square(220) },
            ],
            baseSizeKey: 'id:4',
          },
        },
      ]),
    );
    const old = fusingBaseKeyOf(4, BASE, {
      sizes: [{ sizeKey: 'id:4', contour: BASE }],
      baseSizeKey: 'id:4',
    })!;
    setPendingFusingKeys(92, [['ws', old]]);
    const piece = { lineKey: 'WS', fused: true, fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL' };
    const read = () =>
      fusingMarkupStaleByPiece([piece], getFusingBases(92), getFusingRecheckPending(92)).get('ws');
    expect(read()?.reason).toBe('sizes_changed');
    expect(isRecheckStale(read())).toBe(true);
    setPendingFusingKeys(92, [['ws', getFusingBases(92).get('ws')!.key]]);
    expect(read()).toEqual({ stale: false });
  });
});
