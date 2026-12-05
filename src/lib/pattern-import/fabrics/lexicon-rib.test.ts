// O3 (Harrington Hoodie, 5 Dec): the cuffs and waistband are labelled «RIBBED KNIT FABRIC Cut 1/2».
// No rib stem matched «ribbed», so both pieces stayed main cloth and no fabric question was asked.
import { describe, expect, it } from 'vitest';

import { fabricKindsIn } from './lexicon';

const kinds = (s: string) => fabricKindsIn(s).map((h) => h.kind);

describe('rib knit spelled «ribbed»', () => {
  it('the Harrington labels name rib', () => {
    expect(kinds('RIBBED KNIT FABRIC Cut 1')).toEqual(['rib']);
    expect(kinds('RIBBED KNIT FABRIC Cut 2')).toEqual(['rib']);
  });

  it('«RIB KNIT» reads as before', () => {
    expect(fabricKindsIn('RIB KNIT Cut 2')).toEqual([{ kind: 'rib', stem: 'rib', at: 0 }]);
  });

  it('a whole word only: not inside another word', () => {
    expect(kinds('ribbedx knit')).toEqual([]);
    expect(kinds('unribbed knit')).toEqual([]);
    expect(kinds('ribbon')).toEqual([]);
  });
});
