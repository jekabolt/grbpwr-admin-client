// 6f, 8 Dec: the footer never shows the gate's raw check codes; the step says the reason in words.
import { describe, expect, it } from 'vitest';
import { rawGateStop } from './ui-bits';

describe('the footer leaves out a stop that is only gate codes', () => {
  it('the autopilot stop with codes', () =>
    expect(rawGateStop('the gate blocks: main G3-coverage, main G4-hausdorff')).toBe(true));
  it('a stop in words stays', () =>
    expect(rawGateStop('which notch: a or b? — the sheet does not say')).toBe(false));
  it('no stop', () => expect(rawGateStop(null)).toBe(false));
});
