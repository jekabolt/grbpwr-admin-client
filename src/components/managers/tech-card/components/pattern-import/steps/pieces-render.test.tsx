// The pieces step renders with a piece selected and a line declared shared by its sizes. tsc does
// not see a hook-order or use-before-declare slip in the step's body (a `const` read in its
// temporal dead zone threw on render and took the whole step down on the live Harrington run), so
// the render itself is the check.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { FillOpts, PieceEdit, SharedLineState } from 'lib/pattern-import/types';
import {
  fixtureAssemble,
  fixtureChains,
  fixturePieces,
  fixtureSizes,
  SOURCE_SIZES,
} from '../fixture';
import type { ImportSessionApi } from '../use-import-session';
import { PiecesStep } from './pieces';

function apiWith(edits: PieceEdit[], sharedLines: SharedLineState[] = []): ImportSessionApi {
  const sheet = fixtureAssemble();
  const chains = fixtureChains();
  const card = SOURCE_SIZES.map((name, rank) => ({ sizeId: rank + 1, name, token: name, rank }));
  const sizes = fixtureSizes(card as never, undefined, chains.classes);
  const pieces = {
    ...fixturePieces({ edits, opts: {} as FillOpts }, SOURCE_SIZES.length),
    sharedLines,
  };
  const noop = async () => undefined;
  const session = {
    sessionId: 1,
    busy: false,
    error: null,
    variant: null,
    files: [],
    names: [],
    sheet,
    chains,
    sizes,
    pieces,
  };
  return new Proxy(
    {
      session,
      flatSemantics: null,
      inputs: { edits, clickSeeds: [], sheetAnswers: {} },
      baseSeeds: [],
    },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : noop) },
  ) as unknown as ImportSessionApi;
}

describe('pieces step render', () => {
  it('renders with a piece selected and a line declared shared by its sizes', () => {
    const plain = apiWith([]);
    const seed = plain.session.pieces!.families[0].seed;
    const edit = {
      kind: 'shared-line',
      seed,
      sheet: 0,
      keys: ['L1|00000000|o|100|0,0|0,100'],
      ranks: [0, 1],
    } as PieceEdit;
    const target = { seed, rank: null, why: 'shared line' };
    // the declared line as the pieces stage returns it: the edit's keys found as chain 0
    const line = {
      seed,
      sheet: 0,
      keys: edit.kind === 'shared-line' ? edit.keys : [],
      ranks: [0, 1],
      chains: [0],
      stale: [],
    };
    // the whole step, not the early `return null`; the line's own row waits behind the fixture's
    // open question, but every hook and const of the body runs with the line on the selected piece
    for (const api of [plain, apiWith([edit], [line])])
      expect(renderToStaticMarkup(<PiecesStep api={api} initialTarget={target} />)).toContain(
        '<section',
      );
  });

  it('an answer that stopped acting is shown on the sheet while a question owns the panel', () => {
    const seed = apiWith([]).session.pieces!.families[0].seed;
    const keys = ['L1|bdaabc15|o|569|465.0,1569.5|533.5,1068.0'];
    const edit = { kind: 'shared-line', seed, sheet: 0, keys, ranks: [0, 1] } as PieceEdit;
    const stale = [{ key: keys[0], why: 'not-straight', detail: 'the line is not straight' }];
    const line = { seed, sheet: 0, keys, ranks: [0, 1], chains: [], stale } as SharedLineState;
    const html = renderToStaticMarkup(
      <PiecesStep
        api={apiWith([edit], [line])}
        initialTarget={{ seed, rank: null, why: 'shared line' }}
      />,
    );
    expect(html).toContain('data-shared-stale');
    expect(html).toContain('shared line: not a straight line — not declared');
  });

  it('renders the place window only for a destination with a point on an editable size', () => {
    const api = apiWith([]);
    const family = api.session.pieces!.families.find((f) =>
      f.candidates.every((c) => c.outcome === 'closed'),
    )!;
    const size = family.candidates[1];
    const target = { seed: family.seed, rank: size.rank, why: 'A corner of this size' };
    const render = (at?: { x: number; y: number }) =>
      renderToStaticMarkup(<PiecesStep api={api} initialTarget={{ ...target, at }} />);
    const html = render(size.outer[0]);
    expect(html).toContain('data-testid="place-window"');
    expect(html).toContain(target.why);
    expect(render()).not.toContain('data-testid="place-window"');
  });

  // b9, 7 Dec (A1, A5): the open size is a row of the «left» list, its answers in the row's card;
  // the old question block under the list is not a second way in. A leak's card promises no
  // drawing from one free end to the other (the trace keeps no pair of ends): «not in this piece»,
  // «not a piece» — that no closing action exists is in the tool table, not hidden here.
  it('stage 4 → 5a: an open outline is a «left» row, not a second question under the list', () => {
    // one closed piece with its first size left open, and the card's garment already chosen, so
    // the open outline is the question on the card
    const withLeak = (leak: boolean) => {
      const api = apiWith([]);
      const s = api.session as { variant: unknown; pieces: NonNullable<typeof api.session.pieces> };
      s.variant = 'chosen';
      const f = s.pieces.families.find((x) => x.candidates.every((c) => c.outcome === 'closed'))!;
      if (leak)
        f.candidates = f.candidates.map((c, i) =>
          i ? c : { ...c, outcome: 'leak' as const, outer: [], leakAt: { x: 10, y: 10 } },
        );
      s.pieces = { ...s.pieces, families: [f] };
      return renderToStaticMarkup(
        <PiecesStep api={api} initialTarget={{ seed: f.seed, rank: null, why: 'open outline' }} />,
      );
    };
    const leak = withLeak(true);
    expect(leak).toContain('data-testid="pieces-left"');
    expect(leak).not.toContain('data-ask-zone');
    expect(leak.match(/data-testid="left-size-/g)).toHaveLength(1);
    expect(leak).not.toContain('Nothing is left on this step.');
    const complete = withLeak(false);
    expect(complete).not.toContain('data-testid="pieces-left"');
    expect(complete).toContain('Nothing is left on this step.');
    expect(complete).toContain('Continue');
  });
});
