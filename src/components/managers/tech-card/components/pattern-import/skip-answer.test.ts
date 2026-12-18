// Stage 2 item 6: «skip — decide for me» is shown only where skip has an answer. On «cutting list
// folds right?» and on fabrics it turned the autopilot on with no guess to apply and drove in
// circles (Oahu runs, 5 Dec): a false exit.
import { describe, expect, it } from 'vitest';

import { skipHasAnswer, skipToken, type LikelyGuess } from './ui-bits';

const guess = (sig?: string): LikelyGuess => ({
  key: 'sizes-map',
  what: 'size order',
  answer: 'as proposed',
  ...(sig ? { sig } : {}),
  likely: () => Promise.resolve(),
});
const base = {
  sessionId: 7,
  step: 'sizes',
  idle: true,
  blocker: true,
  offer: null,
  guesses: [] as [string, LikelyGuess | null][],
  tried: new Set<string>(),
};

describe('skip is shown only where it has an answer', () => {
  it('a question with no registered guess: no skip (the false exit)', () => {
    expect(skipHasAnswer({ ...base, guesses: [['cutlist', null]] })).toBe(false);
  });

  it('a registered guess not yet tried: skip', () => {
    expect(skipHasAnswer({ ...base, guesses: [['order', guess('3')]] })).toBe(true);
  });

  it('the same guess already tried on the same outputs: no skip', () => {
    const tried = new Set([skipToken(7, 'sizes', 'order', '3')]);
    expect(skipHasAnswer({ ...base, guesses: [['order', guess('3')]], tried })).toBe(false);
    // the outputs changed: a new try
    expect(skipHasAnswer({ ...base, guesses: [['order', guess('4')]], tried })).toBe(true);
  });

  it('nothing blocks and an offer is left: skip goes on past it, once', () => {
    const offer = { ...base, blocker: false, offer: 'use 3 pieces' };
    expect(skipHasAnswer(offer)).toBe(true);
    const tried = new Set([skipToken(7, 'sizes', 'offer', 'use 3 pieces')]);
    expect(skipHasAnswer({ ...offer, tried })).toBe(false);
    // a blocker with an offer: the offer is not the answer
    expect(skipHasAnswer({ ...offer, blocker: true })).toBe(false);
  });

  it('busy, failed or no session: no skip', () => {
    const g: [string, LikelyGuess | null][] = [['order', guess()]];
    expect(skipHasAnswer({ ...base, guesses: g, idle: false })).toBe(false);
    expect(skipHasAnswer({ ...base, guesses: g, sessionId: null })).toBe(false);
  });
});
