import { describe, expect, it } from 'vitest';
import { notCheckedRows, sideOf } from './not-checked-rows';

describe('«not checked against the print» on the check step', () => {
  it('the two hands with the same sizes are one line', () => {
    const rows = notCheckedRows([
      { what: 'sleeve', side: sideOf('SL_L'), sizes: ['72', '76'] },
      { what: 'sleeve', side: sideOf('SL_R'), sizes: ['72', '76'] },
      { what: 'back', side: sideOf('BP'), sizes: ['80'] },
    ]);
    expect(rows.map((r) => [r.what, r.sides, r.sizes.join()])).toEqual([
      ['sleeve', 'L and R', '72,76'],
      ['back', null, '80'],
    ]);
  });
  it('hands with different sizes stay two lines, each with its hand', () => {
    const rows = notCheckedRows([
      { what: 'sleeve', side: 'L', sizes: ['72'] },
      { what: 'sleeve', side: 'R', sizes: ['76'] },
    ]);
    expect(rows.map((r) => r.sides)).toEqual(['L', 'R']);
  });
});
