// 6f, 8 Dec: the header's AUTOPILOT switch replaces «skip — decide for me» — switched on over an
// idle run it takes the step's likely answers (the skip); otherwise it is the plain switch.
import { describe, expect, it } from 'vitest';
import { autopilotSwitch } from './ui-bits';

describe('the AUTOPILOT switch', () => {
  it('on over an idle run is the skip', () => expect(autopilotSwitch(true, 7, false)).toBe('skip'));
  it('on while the run works is the plain switch', () =>
    expect(autopilotSwitch(true, 7, true)).toBe('on'));
  it('on before a run exists is the plain switch', () =>
    expect(autopilotSwitch(true, null, false)).toBe('on'));
  it('off is off', () => expect(autopilotSwitch(false, 7, false)).toBe('off'));
});
