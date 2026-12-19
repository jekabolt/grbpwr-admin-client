import { describe, expect, it } from 'vitest';

import { identitiesOf, identityGrammarProblem, sizeTokenTest } from '../manifest/identity';
import { CANONICAL_CODE_MAX, readName, separateMergedNames, type NameReading } from './names';

// The rule every stable id downstream checks (native sewing replay, provenance bridges, backend
// scope keys). A piece identity is one of those ids, so a name must never produce anything else.
const STABLE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
const isSizeToken = sizeTokenTest(['XS', 'S', 'M', 'L', 'XL']);

const read = (dxfIdentity: string, dxfDisplayName?: string) =>
  readName({ dxfIdentity, dxfDisplayName, texts: [], isSizeToken });
/** The identity build.ts writes for an unpaired piece (hand first, `#` dropped). */
const identityOf = (n: NameReading) =>
  identitiesOf(n.code, [...(n.hand ? [n.hand] : []), ...n.mods], null)[0].identity;
/** The re-read of the written file: the identity is the block's `Piece Name:`. */
const reread = (n: NameReading) => read(identityOf(n), n.displayName);

// `#`, a space, Cyrillic, brackets, `+`, a leading `_`, and worse: none may stop an upload.
const NASTY = [
  'PCK_R_#_1',
  'PCK_R_#1',
  '#',
  'FRONT PANEL',
  'front panel L',
  'ФП',
  'ФП_L',
  'Карман #2',
  '(1)',
  'FP (1)',
  'FP+LIN',
  '_FP',
  '__FP__L__',
  'SL-L',
  'Ёлка',
  'Ä-Teil',
  '前片',
  'UNI',
  'M',
  'FP_L_R',
  // a long name the grammar refuses gets a bounded code
  'Ж'.repeat(40) + ' #1',
];

describe('a DXF block name of any characters names its piece', () => {
  it.each(NASTY)('%j reads as a stable identity and keeps its spelling', (raw) => {
    const n = read(raw);
    expect(n, raw).not.toBeNull();
    const id = identityOf(n!);
    expect(id).toMatch(STABLE_ID);
    expect(id).not.toContain('#');
    expect(identityGrammarProblem(id)).toBeNull();
    expect(n!.code.length).toBeLessThanOrEqual(CANONICAL_CODE_MAX);
    expect(n!.displayName).toBe(raw.trim());
    // same file, same id
    expect(identityOf(read(raw)!)).toBe(id);
    // the written file reads back as the same piece, display name included
    const back = reread(n!);
    expect(back && identityOf(back)).toBe(id);
    expect(back?.displayName).toBe(raw.trim());
  });

  it('CLO `#` main mark: PCK_R_#_1 is written PCK_R_1 and shown as PCK_R_#_1', () => {
    const n = read('PCK_R_#_1')!;
    expect(identityOf(n)).toBe('PCK_R_1');
    expect(n.displayName).toBe('PCK_R_#_1');
  });

  it('a blank block name is no name', () => {
    expect(read('   ')).toBeNull();
  });

  it('the AI namer still gets the names the grammar cannot read', () => {
    const r = readName({ dxfIdentity: 'ФП', texts: [], isSizeToken, canonical: false });
    expect(r).toBeNull();
  });
});

describe('identitiesOf never writes the `#` main mark', () => {
  it('drops it from a pair and from a single piece', () => {
    const pair = identitiesOf('PCK', ['L', '1', '#'], 'L');
    expect(pair.map((p) => p.identity)).toEqual(['PCK_L_1', 'PCK_R_1']);
    expect(pair.every((p) => !p.mods.includes('#'))).toBe(true);
    expect(identitiesOf('PCK', ['#'], null)[0].identity).toBe('PCK');
  });
});

describe('separateMergedNames: two block names never become one identity', () => {
  const separate = (names: string[]) => {
    const items = names.map((source) => ({ name: read(source)!, source }));
    separateMergedNames(items, isSizeToken);
    return items.map((it) => it.name);
  };
  const SETS: [string[], string[]][] = [
    // the name spelled like the identity keeps it; hands of one name stay twins
    [
      ['FP_L', 'ФП_L', 'FP_R', 'ФП_R'],
      ['FP_L', 'FP3730_L', 'FP_R', 'FP3730_R'],
    ],
    [
      ['(1)', '1', 'Piece 1'],
      ['PIECE8657_1', 'PIECE4444_1', 'PIECE_1'],
    ],
    [
      ['PCK_R_1', 'PCK_R_#_1', 'PCK_L_#_1'],
      ['PCK_R_1', 'PCK7181_R_1', 'PCK7181_L_1'],
    ],
    [
      ['#', '前片', '后片'],
      ['PIECE', 'PIECE7309', 'PIECE3602'],
    ],
    [
      ['FP+LIN', 'FP LIN', 'FP_LIN'],
      ['FP_LIN2779', 'FP_LIN0956', 'FP_LIN'],
    ],
  ];

  it.each(SETS)('%j → %j, and the re-read keeps them', (names, want) => {
    const got = separate(names);
    expect(got.map(identityOf)).toEqual(want);
    // every identity is a stable id, and only the hands of one name share a code
    expect(got.map(identityOf).every((id) => STABLE_ID.test(id))).toBe(true);
    expect(new Set(got.map(identityOf)).size).toBe(names.length);
    // deterministic: the same names, the same identities
    expect(separate(names).map(identityOf)).toEqual(want);
    // the written file: names are the identities, display names the source spelling
    const again = got.map((n) => ({ name: reread(n)!, source: identityOf(n) }));
    separateMergedNames(again, isSizeToken);
    expect(again.map((it) => identityOf(it.name))).toEqual(want);
    expect(again.map((it) => it.name.displayName)).toEqual(names);
  });

  it('leaves distinct names alone (the owner shell and pocket files)', () => {
    const shell = [
      'BP_R',
      'BP_L',
      'FL',
      'FL_1',
      'FP_R',
      'FP_L',
      'FL_2',
      'WS',
      'PCK_R_#_1',
      'PCK_L_#_2',
    ];
    expect(separate(shell).map(identityOf)).toEqual(shell.map((s) => identityOf(read(s)!)));
    const pck = ['PCK_L', 'PCK_R', 'WS_1', 'PCK_R_#_2', 'PCK_L_#_1'];
    expect(separate(pck).map(identityOf)).toEqual(['PCK_L', 'PCK_R', 'WS_1', 'PCK_R_2', 'PCK_L_1']);
  });

  it('two blocks of the very same name are left to the duplicate check', () => {
    expect(separate(['FP_L', 'FP_L']).map(identityOf)).toEqual(['FP_L', 'FP_L']);
  });
});
