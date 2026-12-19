import { describe, expect, it } from 'vitest';

import type { WriteJob } from '../types';
import { squareSpec } from '../gate';
import { num } from './format';
import { writeDxfDetailed } from './index';
import type { PlannedBlock, PlannedGrain } from './plan';
import { writeR12 } from './r12';
import { labelAnchor, writeR2000 } from './r2000';

// A slightly slanted grain whose ends, printed with 6 decimals, have their middle on a half-micron
// tie: (768.376961 + 768.376984) / 2 = 768.3769725. The unrounded ends round that middle up, the
// rounded ends a re-read of the file gives round it down — the saved-row replay of an owner pocket
// file (`All_sizes_pck.dxf`, WS_1) wrote 768.376973 and replayed 768.376972.
const RAW: PlannedGrain = {
  tail: { x: 768.3769612, y: 100 },
  tip: { x: 768.3769843, y: 280 },
  barb: { x: 761.3769, y: 263 },
  u: { x: 0, y: 1 },
};
const asWritten = (g: PlannedGrain): PlannedGrain => {
  const w = (p: { x: number; y: number }) => ({ x: Number(num(p.x)), y: Number(num(p.y)) });
  return { tail: w(g.tail), tip: w(g.tip), barb: w(g.barb), u: g.u };
};

const job = (dialect: 'r2000' | 'r12'): WriteJob => ({
  techCardId: 0,
  scope: {
    scopeKey: 'probe',
    fabricPurpose: 'probe',
    bomLineKey: '',
    label: 'probe',
    isInterlining: false,
  },
  pieces: [squareSpec()],
  sizes: [{ token: 'M', sizeId: 1, name: 'm', sourceLabel: 'M', rank: 0 }],
  source: {
    files: [],
    scale: { method: 'none', factor: 1, measuredMm: null, declaredMm: null },
    sheet: { pages: 1, method: 'single', maxResidualMm: 0 },
    sizeEncoding: 'single',
    variant: null,
  },
  generator: 'test',
  dialect,
});

const blockWith = (grain: PlannedGrain): PlannedBlock => ({
  ...writeDxfDetailed(job('r2000'), { embed: null, now: () => new Date(0) }).plan.blocks[0],
  grain,
});
const printed = (p: { x: number; y: number }) => `${num(p.x)},${num(p.y)}`;

describe('label anchor: the first write and the re-read of the file agree', () => {
  it('takes the middle of the grain ends as written, so a tie lands the same way twice', () => {
    const first = labelAnchor(blockWith(RAW));
    const reread = labelAnchor(blockWith(asWritten(RAW)));
    expect(printed(first)).toBe(printed(reread));
    expect(num(first.x)).toBe('768.376972');
  });

  it('legacy keeps the old middle of the unrounded ends (saved rows written before)', () => {
    expect(num(labelAnchor(blockWith(RAW), true).x)).toBe('768.376973');
    expect(num(labelAnchor(blockWith(asWritten(RAW)), true).x)).toBe('768.376972');
  });

  it('r2000: a block written from re-read coordinates gives the same bytes', () => {
    const first = writeR2000([blockWith(RAW)]);
    expect(writeR2000([blockWith(asWritten(RAW))])).toBe(first);
    expect(first).toContain('768.376972');
    // the old anchor is what made the two writes differ
    expect(writeR2000([blockWith(asWritten(RAW))], [], true)).not.toBe(
      writeR2000([blockWith(RAW)], [], true),
    );
  });

  it('r12: a block written from re-read coordinates gives the same bytes', () => {
    const meta = { styleName: 'probe', createdAt: '1970-01-01', sampleSize: 'M' };
    const first = writeR12([blockWith(RAW)], meta);
    expect(writeR12([blockWith(asWritten(RAW))], meta)).toBe(first);
    const legacy = { ...meta, legacyLabelAnchor: true };
    expect(writeR12([blockWith(asWritten(RAW))], legacy)).not.toBe(
      writeR12([blockWith(RAW)], legacy),
    );
  });
});
