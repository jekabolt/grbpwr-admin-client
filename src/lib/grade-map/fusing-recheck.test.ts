import { describe, expect, it } from 'vitest';

import {
  fusingRecheckByPiece,
  fusingRecheckReasons,
  type FusingRecheckEntry,
} from './fusing-recheck';

// cm, like the parse
const rect = (w: number, h: number) => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];
const entry = (bySize: Record<string, { x: number; y: number }[]>): FusingRecheckEntry => ({
  sizes: Object.keys(bySize),
  bySize: new Map(Object.entries(bySize).map(([s, poly]) => [s, { poly }])),
});

describe('fusing recheck', () => {
  it('same contours, same sizes → nothing', () => {
    expect(fusingRecheckReasons(entry({ xs: rect(10, 20) }), entry({ xs: rect(10, 20) }))).toEqual(
      [],
    );
  });

  it('sub-tolerance jitter is the same shape', () => {
    const j = rect(10, 20).map((p) => ({ x: p.x + 0.002, y: p.y - 0.003 }));
    expect(fusingRecheckReasons(entry({ xs: rect(10, 20) }), entry({ xs: j }))).toEqual([]);
  });

  it('a contour moved in an old size → shape', () => {
    expect(
      fusingRecheckReasons(
        entry({ xs: rect(10, 20), s: rect(11, 21) }),
        entry({ xs: rect(10, 20), s: rect(12, 21) }),
      ),
    ).toEqual(['shape']);
  });

  it('only new sizes appear → new sizes (even when they copy the old one)', () => {
    expect(
      fusingRecheckReasons(
        entry({ xs: rect(10, 20) }),
        entry({ xs: rect(10, 20), s: rect(10, 20) }),
      ),
    ).toEqual(['new_sizes']);
  });

  it('both reasons apply together', () => {
    expect(
      fusingRecheckReasons(
        entry({ xs: rect(10, 20) }),
        entry({ xs: rect(10, 25), s: rect(11, 26) }),
      ),
    ).toEqual(['shape', 'new_sizes']);
  });

  it('a single unsized block on both sides compares as one size', () => {
    expect(fusingRecheckReasons(entry({ '': rect(10, 20) }), entry({ '': rect(10, 30) }))).toEqual([
      'shape',
    ]);
  });

  it('a piece missing on a side is not a recheck', () => {
    expect(fusingRecheckReasons(null, entry({ xs: rect(10, 20) }))).toEqual([]);
    expect(fusingRecheckReasons(entry({ xs: rect(10, 20) }), undefined)).toEqual([]);
  });

  it('only fused pieces are listed, by lower-cased line key', () => {
    const before = entry({ xs: rect(10, 20) });
    const after = entry({ xs: rect(10, 20), m: rect(12, 22) });
    const out = fusingRecheckByPiece(
      [
        { lineKey: 'A', fused: true, fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_FULL' },
        { lineKey: 'B', fused: false },
        { lineKey: 'C', fused: true },
      ],
      (p, side) => (p.lineKey === 'C' ? before : side === 'before' ? before : after),
    );
    expect([...out]).toEqual([['a', ['new_sizes']]]);
  });
});
