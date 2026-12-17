import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DraftScope, GatePlace, GateReport, PieceFamily } from 'lib/pattern-import/types';
import type { ImportSessionApi } from '../use-import-session';
import { targetFromBlocked } from '../piece-focus';
import { QuizHistoryContext, type QuizHistory } from '../ui-bits';
import { CheckBoard, sizePlaces } from './check-board';
import { targetPlace } from './pieces-left';
import { checkTarget } from './place-view';

const pt = (x: number, y: number) => ({ x, y });
const block = { block: 'front_6-8', identity: 'front', sizeToken: '6-8' };
const other = { ...block, block: 'front_10', sizeToken: '10' };
const scope = {
  target: { scopeKey: 'fabric' },
  manifest: {
    blocks: [block, other],
    sizes: [
      { token: '6', rank: 4 },
      { token: '8', rank: 5 },
      { token: '10', rank: 6 },
    ],
  },
  toWritten: { [block.block]: { a: 1, b: 0, c: 0, d: 1, e: 100, f: 50 } },
} as unknown as DraftScope;
const ring = [pt(0, 0), pt(20, 0), pt(20, 20), pt(0, 20)];
const family = {
  seed: 9,
  candidates: [
    {
      seed: 9,
      rank: 4,
      outcome: 'closed',
      outer: ring,
      operatorCorner: ring,
      operatorAccepted: { guard: { issues: [{ kind: 'jog', at: pt(20, 10), mm: 2 }] } },
    },
  ],
} as unknown as PieceFamily;
const session = {
  semantics: {
    pieces: [
      {
        seed: 1,
        identity: 'front',
        sizes: [
          { sourceSeed: 9, rank: 4, sizeToken: '6' },
          { rank: 6, sizeToken: '10' },
        ],
      },
    ],
  },
  pieces: { families: [family] },
} as unknown as ImportSessionApi['session'];
const place: GatePlace = {
  block: block.block,
  at: [105, 50],
  rel: [0.25, 0],
  mm: 2,
  what: 'Cut is beside the print',
};
const report = {
  checks: [
    { id: 'G4-hausdorff', ok: false, blocks: [block.block], places: [place], note: 'measured' },
    { id: 'G27-simple-cut', ok: false, blocks: [block.block], note: 'crosses' },
    { id: 'G8-monotone', ok: false, blocks: [other.block], note: 'area' },
  ],
} as unknown as GateReport;
const destination = (t: NonNullable<ReturnType<typeof checkTarget>>) =>
  targetPlace(t, family, family.candidates[0], 'front', '6');

describe('opening Pieces from a later step', () => {
  it('opens the Check warning on the source piece of a paired size in sheet coordinates', () => {
    const t = checkTarget(session, scope, block.block, 'warning', place)!;
    expect(t).toMatchObject({ seed: 9, rank: 4, at: pt(5, 0) });
    expect(destination(t)).toMatchObject({ seed: 9, rank: 4, at: pt(5, 0) });
  });
  it('opens the two written sizes behind a growth warning even when their contours are closed', () => {
    const growth = {
      peak: { rank: 6, sizeToken: '10', areaMm2: 10000 },
      drop: { rank: 7, sizeToken: '12', areaMm2: 9800 },
    };
    const issue = { seed: 9, reason: 'non-monotone' as const, detail: 'area', growth };
    expect(targetFromBlocked(issue, family)).toEqual({ seed: 9, rank: 7, growth, why: 'area' });
  });
  it('opens an unfinished Details outline on the size of its accepted section', () => {
    const partial = {
      seed: 9,
      candidates: [
        family.candidates[0],
        {
          seed: 9,
          rank: 7,
          outer: ring,
          operatorSection: { points: ring, guard: { issues: [{ kind: 'jog', at: pt(2, 0) }] } },
        },
      ],
    } as unknown as PieceFamily;
    expect(
      targetFromBlocked({ seed: 9, reason: 'outline-review', detail: 'open' }, partial),
    ).toMatchObject({ seed: 9, rank: 7, at: pt(2, 0) });
  });
  it('opens a Details offset at its own size and point', () => {
    const t = targetFromBlocked(
      {
        seed: 9,
        reason: 'offset-topology',
        detail: 'crosses',
        offset: { rank: 4, at: pt(0, 7), line: 'seam', mm: 2 },
      },
      family,
    );
    expect(destination(t)).toMatchObject({ seed: 9, rank: 4, at: pt(0, 7) });
  });
  it('keeps the warning on its size when no point was reported or the map is missing', () => {
    for (const t of [
      checkTarget(session, scope, block.block, 'warning'),
      checkTarget(session, { ...scope, toWritten: {} }, block.block, 'warning', place),
    ]) {
      expect(t).toEqual({ seed: 9, rank: 4, why: 'warning' });
      expect(destination(t!)).toBeUndefined();
    }
  });
});
describe('places of the selected written size', () => {
  it('includes DXF and accepted guard points plus the unlocated check row', () => {
    const spots = sizePlaces(session, scope, report, scope.manifest.blocks[0], 'front');
    expect(spots.map((s) => s.view?.at ?? null)).toEqual([pt(5, 0), null, pt(20, 10)]);
    expect(spots[2].text).toContain('sideways step');
    expect(
      sizePlaces(session, scope, report, scope.manifest.blocks[1], 'front').map((s) => s.view),
    ).toEqual([null]);
  });
  it('renders two selectable map markers, one editor action and only the applicable note', () => {
    const api = {
      session,
      checkConfirmations: {},
      writeStorage: { rewriting: false },
    } as unknown as ImportSessionApi;
    const history: QuizHistory = new Map();
    const board = createElement(CheckBoard, {
      api,
      scope,
      report: {
        ...report,
        checks: [...report.checks, { ...report.checks[0], id: 'G5-features', places: [] }],
      },
      rows: [],
      name: (id) => id,
      noPrint: [],
      side: null,
    });
    const view = createElement(QuizHistoryContext.Provider, { value: history }, board);
    expect(renderToStaticMarkup(view)).toContain('data-testid="flat-board"');
    // Inspect the selected piece in the legacy review board to exercise its place markers.
    const slot = history.get('check-board/' + scope.target.scopeKey);
    if (!slot || typeof slot !== 'object' || !('flat' in slot)) throw Error('missing board state');
    slot.flat = false;
    const html = renderToStaticMarkup(view);
    expect(html).toContain('2 places on the drawing · 1 note');
    expect(html.match(/data-testid="check-board-spot"/g)).toHaveLength(1);
    expect(html.match(/data-testid="check-place-marker"/g)).toHaveLength(2);
    expect(html.match(/data-testid="check-board-spot-open"/g)).toHaveLength(1);
    expect(html).not.toContain('data-testid="check-mend-size"');
    expect(html).not.toContain('Notches, drills');
    expect(html.match(/data-testid="check-place-note"/g)).toHaveLength(1);
  });
  it('keeps a single editable row when the accepted guard names the same sheet point', () => {
    const same = { ...place, at: [120, 60] as [number, number] };
    const one = { ...report, checks: [{ ...report.checks[0], places: [same] }] };
    const spots = sizePlaces(session, scope, one, scope.manifest.blocks[0], 'front');
    expect(spots).toHaveLength(1);
    expect(spots[0].view?.at).toEqual(pt(20, 10));
    expect(spots[0].text).toContain('Measured beside the print');
    expect(spots[0].text).toContain('sideways step');
  });
  it('shows an accepted guard with no saved coordinate as text', () => {
    const candidate = {
      ...family.candidates[0],
      operatorAccepted: { guard: { issues: [{ kind: 'jog', mm: 2 }] } },
    };
    const old = {
      ...session,
      pieces: { families: [{ ...family, candidates: [candidate] }] },
    } as unknown as ImportSessionApi['session'];
    const spots = sizePlaces(
      old,
      scope,
      { ...report, checks: [] },
      scope.manifest.blocks[0],
      'front',
    );
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({ view: null, text: 'a sideways step of 2.0 mm' });
  });
});

it('keeps Download focused on the layout without the report or correction controls', async () => {
  const { CheckStep } = await import('./check');
  const draftScope = {
    ...scope,
    filename: 'front.dxf',
    manifest: {
      ...scope.manifest,
      autopilot: {
        v: 1,
        assumptions: [{ kind: 'automatic-draft', subject: 'front / M', answer: 'shown' }],
      },
    },
  };
  const api = {
    session: {
      draft: { scopes: [draftScope] },
      gate: {
        fabric: {
          passed: true,
          checks: [
            { ok: false, severity: 'warn', id: 'G5-features', note: 'notch off the cut line' },
            { ok: false, severity: 'warn', id: 'G4-hausdorff', note: 'printed line' },
          ],
        },
      },
    },
  } as unknown as ImportSessionApi;
  const html = renderToStaticMarkup(createElement(CheckStep, { api, automaticDraft: true }));
  expect(html).not.toContain('Ready to download');
  expect(html).not.toContain('notch off the cut line');
  expect(html).not.toContain('front / M');
  expect(html).not.toMatch(/download report|automatic outlines|findings|60vh/i);
  expect(html).not.toContain('check-board');
  expect(html).not.toContain('check-confirm');
});

it.each([true, false])(
  'previews all written sizes without editing controls (draft %s)',
  async (automaticDraft) => {
    const { CheckStep } = await import('./check');
    const blocks = [block, other];
    const dxfText = [
      '0',
      'SECTION',
      '2',
      'BLOCKS',
      ...blocks.flatMap((b, i) => [
        '0',
        'BLOCK',
        '2',
        b.block,
        '0',
        'LWPOLYLINE',
        '8',
        '1',
        '70',
        '1',
        '10',
        String(i * 2),
        '20',
        '0',
        '10',
        String(10 + i * 2),
        '20',
        '0',
        '10',
        '0',
        '20',
        '12',
        '0',
        'ENDBLK',
      ]),
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n');
    const file = {
      ...scope,
      filename: 'front.dxf',
      dxfText,
      manifest: { ...scope.manifest, blocks, layers: { cut: '1' } },
    };
    const api = {
      session: {
        draft: { scopes: [file] },
        gate: {
          fabric: {
            passed: false,
            checks: [
              {
                id: 'G5-features',
                ok: false,
                severity: 'block',
                note: 'notch displaced',
                toConfirm: [{ block: block.block }],
              },
            ],
          },
        },
      },
    } as unknown as ImportSessionApi;
    const html = renderToStaticMarkup(createElement(CheckStep, { api, automaticDraft }));
    expect(html.match(/<svg\b/g)).toHaveLength(1);
    expect(html.match(/<polygon\b/g)).toHaveLength(2);
    expect(html).toContain('All sizes');
    expect(html).toContain('points="0,0 10,0 0,-12"');
    expect(html).toContain('points="2,0 12,0 0,-12"');
    for (const b of blocks) expect(html).toContain('aria-label="' + b.block + '"');
    expect(html).toContain('File blocked');
    expect(html).not.toMatch(
      /check-board|check-confirm|fix in pieces|fix in sizes|fix in details/i,
    );
  },
);
