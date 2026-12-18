// Harrington r2, 5 Dec (b9): a checked section refused with «The whole outline still needs review»
// gave the operator no place and no number to start from (FRONT 38's corner, 0.75 mm on the
// dotted pen). The refusal now names what stops the section: a fault in the new section, a fault
// new on the outline, or the marked fault still there — with its size and place. Reporting only:
// which sections are kept does not change.
import { describe, expect, it } from 'vitest';

import type { Fault } from '../guard/geometry';
import { refusal } from './corner';

const p = (x: number, y: number) => ({ x, y });
const patch = [p(0, 0), p(10, 0), p(10, 10)];
const marked: Fault = { kind: 'corner_miss', at: p(50, 50), mm: 0.75 };
const elsewhere: Fault = { kind: 'jog', at: p(80, 80), mm: 1.2 };

describe('a refused section names what stops it', () => {
  it('the marked fault still there: named with its size and place', () => {
    const r = refusal({ status: 'held', issues: [marked] }, [marked, elsewhere], patch, marked.at);
    expect(r.left).toEqual([{ ...marked, why: 'the marked one' }]);
    expect(r.error).toBe(
      'The whole outline still needs review: missed corner 0.75 mm at (50.0, 50.0), the marked one.',
    );
  });

  it('a fault in the new section comes first; a fault already elsewhere does not count', () => {
    const inSection: Fault = { kind: 'spur', at: p(10, 5), mm: 2.4 };
    const r = refusal(
      { status: 'held', issues: [elsewhere, inSection] },
      [marked, elsewhere],
      patch,
      marked.at,
    );
    expect(r.left.map((f) => f.why)).toEqual(['in the new section']);
    expect(r.error).toMatch(/sharp turns 2\.40 mm at \(10\.0, 5\.0\), in the new section\.$/);
    expect(r.remaining).toBe(2);
  });

  it('a fault new on the outline, and the count of the rest', () => {
    const fresh: Fault = { kind: 'jump', at: p(200, 0) };
    const fresh2: Fault = { kind: 'own', at: p(300, 0) };
    const r = refusal({ status: 'held', issues: [fresh, fresh2] }, [marked], patch, marked.at);
    expect(r.error).toBe(
      'The whole outline still needs review: on another size at (200.0, 0.0), new; 1 more.',
    );
  });

  it('nothing to name: the counts, or «could not be judged»', () => {
    expect(
      refusal({ status: 'held', issues: [elsewhere] }, [elsewhere], patch, marked.at).error,
    ).toBe('The whole outline still needs review: 1 of 1 warnings remain.');
    expect(refusal({ status: 'not-judged', issues: [] }, [marked], patch, marked.at).error).toBe(
      'The whole outline still needs review: the outline could not be judged.',
    );
  });
});
