import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DraftScope, GatePlace, PieceFamily } from 'lib/pattern-import/types';
import type { ImportSessionApi } from '../use-import-session';
import { targetFromBlocked } from '../piece-focus';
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
  expect(html).toContain('Warnings · 3');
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
              {
                id: 'G15-derived',
                ok: false,
                severity: 'block',
                blocks: ['SK_B_L'],
                note: Array(2)
                  .fill(
                    'SK_B_L: grade-draw 2.9 mm: an end does not land on a drawn wall (0 / 1.51 mm)',
                  )
                  .join('; '),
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
    expect(html).toContain('Inspect');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-testid="inspect-sheet"');
    expect(html.match(/data-key=/g)).toHaveLength(2);
    expect(html).toContain('points="0,0 10,0 0,-12"');
    expect(html).toContain('points="2,0 12,0 0,-12"');
    for (const b of blocks) expect(html).toContain('aria-label="' + b.block + '"');
    expect(html).toContain('File blocked');
    expect(html).not.toContain('notch displaced');
    expect(html).not.toContain('A reconstructed line ends away from the printed outline.');
    expect(html).not.toContain('1.51 mm');
    expect(html).not.toMatch(
      /check-board|check-confirm|fix in pieces|fix in sizes|fix in details/i,
    );
  },
);
