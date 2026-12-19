import { describe, expect, it } from 'vitest';

import { ASK_WINDOW_MS, askDue, enterPath, handoffPath, parseEnter } from './enter';

describe('entry through the root', () => {
  it('asks for the team and the page, and reads the same back', () => {
    const path = enterPath('acc-switch-b', '/tasks/12?tab=files');
    expect(path.startsWith('/auth/enter?')).toBe(true);
    expect(parseEnter(path.slice(path.indexOf('?')))).toEqual({
      team: 'acc-switch-b',
      next: '/tasks/12?tab=files',
    });
  });

  it('drops a page that would leave the team host', () => {
    expect(parseEnter('?team=grbpwr&next=%2F%2Fevil.example')).toEqual({
      team: 'grbpwr',
      next: '',
    });
    expect(parseEnter('?team=grbpwr&next=https%3A%2F%2Fevil.example')).toEqual({
      team: 'grbpwr',
      next: '',
    });
    expect(enterPath('grbpwr', '//evil.example')).toBe('/auth/enter?team=grbpwr');
  });

  it('refuses a request without a valid team address', () => {
    expect(parseEnter('')).toBeNull();
    expect(parseEnter('?team=')).toBeNull();
    expect(parseEnter('?team=evil.example')).toBeNull();
    expect(parseEnter('?team=evil.example%2Fx')).toBeNull();
    expect(parseEnter('?team=Grbpwr')).toBeNull();
  });

  it('carries the page through the hand-off fragment', () => {
    expect(handoffPath('c/1+2', '/tasks/12?tab=files')).toBe(
      '/auth#code=c%2F1%2B2&next=%2Ftasks%2F12%3Ftab%3Dfiles',
    );
    expect(handoffPath('abc', '')).toBe('/auth#code=abc');
    expect(handoffPath('abc', '/auth')).toBe('/auth#code=abc');
  });

  it('asks once a minute per tab at most', () => {
    const now = 1_000_000;
    expect(askDue(null, now)).toBe(true);
    expect(askDue('', now)).toBe(true);
    expect(askDue('junk', now)).toBe(true);
    expect(askDue(String(now - 1000), now)).toBe(false);
    expect(askDue(String(now - ASK_WINDOW_MS), now)).toBe(true);
    // a clock moved back must not lock the tab out for good
    expect(askDue(String(now + 5000), now)).toBe(true);
  });
});
