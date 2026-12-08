import { describe, expect, it } from 'vitest';
import { ACCESS } from './hooks';
import { sectionAllowed, type SectionAccessState } from './section-access';

const base: SectionAccessState = {
  resolved: true,
  isSuper: false,
  closed: true,
  readOnly: false,
  catalog: new Set(['techcards', 'files']),
  grants: new Map([
    ['techcards', ACCESS.WRITE],
    ['files', ACCESS.READ],
  ]),
};

describe('sectionAllowed', () => {
  it('grants follow the account', () => {
    expect(sectionAllowed(base, 'techcards', ACCESS.WRITE)).toBe(true);
    expect(sectionAllowed(base, 'files', ACCESS.WRITE)).toBe(false);
    expect(sectionAllowed(base, 'files', ACCESS.READ)).toBe(true);
    expect(sectionAllowed(base, 'unknown', ACCESS.READ)).toBe(false);
  });

  it('a suspended team writes nowhere, reads as before', () => {
    const paused = { ...base, readOnly: true };
    expect(sectionAllowed(paused, 'techcards', ACCESS.WRITE)).toBe(false);
    expect(sectionAllowed(paused, ['files', 'techcards'], ACCESS.WRITE)).toBe(false);
    expect(sectionAllowed(paused, undefined, ACCESS.WRITE)).toBe(false);
    expect(sectionAllowed(paused, 'techcards', ACCESS.READ)).toBe(true);
    expect(sectionAllowed(paused, 'files', ACCESS.READ)).toBe(true);
  });

  it('a super account of a suspended team writes nowhere either', () => {
    const superPaused = { ...base, isSuper: true, readOnly: true };
    expect(sectionAllowed(superPaused, 'techcards', ACCESS.WRITE)).toBe(false);
    expect(sectionAllowed(superPaused, 'anything', ACCESS.READ)).toBe(true);
    expect(sectionAllowed({ ...base, isSuper: true }, 'anything', ACCESS.WRITE)).toBe(true);
  });

  it('still loading fails open unless the team is suspended', () => {
    const loading = { ...base, resolved: false };
    expect(sectionAllowed(loading, 'files', ACCESS.WRITE)).toBe(true);
    expect(sectionAllowed({ ...loading, readOnly: true }, 'files', ACCESS.WRITE)).toBe(false);
  });

  it('legacy (no workspace) keeps unknown keys open', () => {
    const legacy = { ...base, closed: false };
    expect(sectionAllowed(legacy, 'unknown', ACCESS.WRITE)).toBe(true);
  });
});
