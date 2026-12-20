import { describe, expect, it, vi } from 'vitest';

import {
  ASK_WINDOW_MS,
  askDue,
  askVerdict,
  clearSignedOut,
  enterPath,
  handoffPath,
  markSignedOut,
  parseEnter,
  signedOut,
} from './enter';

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

  it('marks the entry the root asked for, so a team host can tell it from a click', () => {
    expect(handoffPath('abc', '', 'enter')).toBe('/auth#code=abc&from=enter');
    expect(handoffPath('abc', '/tasks', 'enter')).toBe('/auth#code=abc&next=%2Ftasks&from=enter');
  });

  it("break the lock: a team host's log out stays, every tab and every reload", () => {
    const local = new Map<string, string>();
    const session = new Map<string, string>();
    const storage = (m: Map<string, string>) => ({
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    });
    vi.stubGlobal('localStorage', storage(local));
    vi.stubGlobal('sessionStorage', storage(session));
    try {
      const now = 1_000_000;
      const ask = (out: boolean) =>
        askVerdict({ team: true, devHost: false, out, asked: null, now });
      expect(ask(signedOut())).toBe(true);
      markSignedOut();
      expect(signedOut()).toBe(true);
      expect(ask(signedOut())).toBe(false);
      // a new tab (empty sessionStorage), a minute later: still no silent entry
      session.clear();
      expect(ask(signedOut())).toBe(false);
      // only a sign-in on this host clears it
      clearSignedOut();
      expect(ask(signedOut())).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never asks outside a team host or from a dev build pretending to be one', () => {
    const base = { team: true, devHost: false, out: false, asked: null, now: 1 };
    expect(askVerdict({ ...base, team: false })).toBe(false);
    expect(askVerdict({ ...base, devHost: true })).toBe(false);
  });
});
