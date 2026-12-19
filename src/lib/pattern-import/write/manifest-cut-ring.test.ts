import { describe, expect, it } from 'vitest';

import { squareSpec } from '../gate';
import { contourSigCap } from '../manifest/contour-sig';
import type { PtMm, WriteJob } from '../types';
import { num } from './format';
import { writeDxfDetailed } from './index';
import { buildManifest, manifestBlock } from './manifest-build';
import type { PlannedBlock } from './plan';

// A derived cut (a seam line + allowance, a RUL size) sits on its offset grid, so a corner can land
// on a 0.05 mm tie of the 0.1 mm contour signature. Unrounded, 80.35 + 4e-9 quantises to 804; the
// file holds 80.350000, and its re-read quantises to 803 — the saved-row replay of an owner DXF+RUL
// shell (seam line + 10 mm) wrote one and replayed the other on 3 of 50 blocks.
const X = 80.35 + 4e-9;
const RAW: PtMm[] = [
  { x: 0, y: 0 },
  { x: X, y: 0 },
  { x: X, y: 50 },
  { x: 0, y: 50 },
];
const asWritten = (ring: readonly PtMm[]) =>
  ring.map((p) => ({ x: Number(num(p.x)), y: Number(num(p.y)) }));

const job: WriteJob = {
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
  dialect: 'r12',
};

const blockWith = (cut: PtMm[]): PlannedBlock => ({
  ...writeDxfDetailed(job, { embed: null, now: () => new Date(0) }).plan.blocks[0],
  cut,
});
const cap = contourSigCap(1);

describe('manifest cut ring: the first write and the re-read of the file agree', () => {
  it('takes the contour signature and bbox from the ring as written', () => {
    const first = manifestBlock(blockWith(RAW), cap);
    expect(manifestBlock(blockWith(asWritten(RAW)), cap)).toEqual(first);
    expect(first.contour?.pts).toContain(803);
  });

  it('legacy keeps the numbers of the unrounded ring (saved rows written before)', () => {
    const legacy = manifestBlock(blockWith(RAW), cap, true);
    expect(legacy.contour?.pts).toContain(804);
    // the unrounded ring is what made the two writes differ
    expect(manifestBlock(blockWith(asWritten(RAW)), cap, true)).not.toEqual(legacy);
  });

  it('WriteJob.legacyCutRing reaches every manifest block', () => {
    const b = blockWith(RAW);
    const at = '1970-01-01T00:00:00.000Z';
    expect(buildManifest(job, job.pieces, [b], at).blocks[0]).toEqual(manifestBlock(b, cap));
    expect(buildManifest({ ...job, legacyCutRing: true }, job.pieces, [b], at).blocks[0]).toEqual(
      manifestBlock(b, cap, true),
    );
  });
});
