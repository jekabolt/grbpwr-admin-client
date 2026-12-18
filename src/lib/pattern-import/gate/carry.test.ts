import { describe, expect, it } from 'vitest';

import type { CarryEvidence } from '../types';
import { g28, type GateCtx } from './checks';
import { applyConfirmations, confirmableBlocks } from './confirm';

const ctxOf = (carry: Record<string, CarryEvidence>) =>
  ({
    blocks: Object.keys(carry).map((block) => ({
      block,
      mb: { identity: block.split('_')[0], sizeToken: block.split('_')[1] },
    })),
    expect: { carryByBlock: carry },
  }) as unknown as GateCtx;

describe('G28: what lies inside a cut reaches its size', () => {
  it('a size with lines inside its cut and none carried is to confirm, with the count', () => {
    const c = g28(
      ctxOf({
        'BP_10-12': { inside: 20, carried: 20, removed: 0 },
        'BP_14-16': { inside: 20, carried: 1, removed: 0 },
      }),
    );
    expect(c.ok).toBe(false);
    expect(c.severity).toBe('block');
    expect(c.blocks).toEqual(['BP_14-16']);
    expect(c.note).toBe('BP 14-16: 1 of 20 internal lines carried');
    expect(confirmableBlocks(c)).toEqual(['BP_14-16']);
    const [left] = applyConfirmations([c], [], () => 'cut');
    expect(left.toConfirm).toEqual([{ block: 'BP_14-16', cut: 'cut' }]);
  });

  it('every line carried, or taken out by the operator: ok', () => {
    const c = g28(
      ctxOf({
        'BP_10-12': { inside: 20, carried: 20, removed: 0 },
        'BP_14-16': { inside: 20, carried: 18, removed: 2 },
      }),
    );
    expect(c.ok).toBe(true);
  });

  it('no evidence (a DXF source, a traced sheet): nothing to check', () => {
    expect(g28(ctxOf({})).ok).toBe(true);
  });
});
