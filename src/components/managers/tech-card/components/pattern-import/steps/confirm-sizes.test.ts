import { describe, expect, it } from 'vitest';

import type { CheckConfirmation, GateCheck } from 'lib/pattern-import/types';
import {
  applyConfirmations,
  confirmationOf,
  piecesToConfirm,
} from 'lib/pattern-import/gate/confirm';

import { confirmSizes, unconfirmSize } from './confirm-sizes';

const SIZES = ['10', '12', '14', '16', '18'];
const blocks = SIZES.map((z) => `P_${z}`);
const sizeOf = (b: string) => b.split('_')[1];
const g4: GateCheck = {
  id: 'G4-hausdorff',
  ok: false,
  severity: 'block',
  note: 'far from the print',
  blocks,
  places: blocks.map((block, i) => ({ block, at: [i, 0], rel: [0, 0], mm: 2 + i, what: 'cut' })),
} as unknown as GateCheck;
const t = new Date('2026-12-07T12:00:00Z');

const run = (confs: CheckConfirmation[], print: (b: string) => string) => {
  const [c] = applyConfirmations([g4], confs, (b) => print(b));
  const rows = piecesToConfirm([c], () => 'P');
  return { c, row: rows[0] };
};
const printed = (b: string) => `cut-${b}`;

describe('check by size: the same confirmation as the piece, one size at a time', () => {
  it('4 of 5 sizes confirmed: the check still blocks, only the fifth is asked', () => {
    const { row } = run([], printed);
    const conf = confirmSizes(row, null, sizeOf, SIZES.slice(0, 4), t);
    const { c, row: left } = run([conf], printed);
    expect(c.severity).toBe('block');
    expect(c.toConfirm).toEqual([{ block: 'P_18', cut: 'cut-P_18' }]);
    expect(left.items.map((x) => x.block)).toEqual(['P_18']);
    expect(conf.sizes?.map((z) => z.size)).toEqual(SIZES.slice(0, 4));
  });

  it('all 5 one by one = the piece confirmed at once, exactly', () => {
    let conf: CheckConfirmation | null = null;
    for (const z of SIZES)
      conf = confirmSizes(
        run(conf ? [conf] : [], printed).row ?? {
          identity: 'P',
          checks: [],
          blocks: [],
          items: [],
        },
        conf,
        sizeOf,
        [z],
        t,
      );
    const whole = confirmationOf(run([], printed).row, t);
    const bySize = run([conf!], printed).c;
    const atOnce = run([whole], printed).c;
    expect(bySize).toEqual(atOnce);
    expect(bySize.severity).toBe('warn');
    expect(new Set(conf!.blocks.map((b) => b.block))).toEqual(
      new Set(whole.blocks.map((b) => b.block)),
    );
    expect(conf!.checks).toEqual(whole.checks);
  });

  it('a size whose cut changed is asked again alone; confirming it keeps the others', () => {
    const conf = confirmSizes(run([], printed).row, null, sizeOf, SIZES, t);
    const changed = (b: string) => (b === 'P_14' ? 'cut-new' : printed(b));
    const { c, row } = run([conf], changed);
    expect(c.toConfirm).toEqual([{ block: 'P_14', cut: 'cut-new' }]);
    const again = confirmSizes(row, conf, sizeOf, ['14'], t);
    expect(run([again], changed).c.severity).toBe('warn');
    expect(again.blocks.filter((b) => b.block === 'P_14')).toEqual([
      { block: 'P_14', cut: 'cut-new' },
    ]);
  });

  it('undo takes one size back, the rest stay confirmed', () => {
    const conf = confirmSizes(run([], printed).row, null, sizeOf, SIZES, t);
    const back = unconfirmSize(conf, sizeOf, '12', t);
    const { c } = run([back], printed);
    expect(c.toConfirm).toEqual([{ block: 'P_12', cut: 'cut-P_12' }]);
    expect(back.sizes?.map((z) => z.size)).toEqual(['10', '14', '16', '18']);
  });
});
