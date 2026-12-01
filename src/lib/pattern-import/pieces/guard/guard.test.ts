import { describe, expect, it } from 'vitest';
import type { ClassEvidence, PtMm } from '../../types';
import { prepareGuard } from './index';

const p = (x: number, y: number): PtMm => ({ x, y });
const square = [p(20, 20), p(80, 20), p(80, 80), p(20, 80)];
const dash: ClassEvidence = { kind: 'declared-dash', dash: [2, 1] };
function judge(
  lines: { pts: PtMm[]; closed?: boolean }[],
  ring = square,
  evidence: ClassEvidence = dash,
) {
  const sheet = {
    poses: [
      {
        file: '0',
        page: 0,
        widthMm: 100,
        heightMm: 100,
        residualMm: 0,
        toSheet: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      },
    ],
    styles: [],
  };
  const chains = lines.map((l, id) => ({
    ...l,
    id,
    closed: l.closed ?? false,
    style: 0,
    ranges: [],
    lengthMm: 0,
    motif: null,
  }));
  const classes = chains.map((c) => ({
    id: c.id,
    chains: [c.id],
    role: 'size' as const,
    sizeLabel: String(c.id),
    evidence: [evidence],
    confidence: 1,
    totalLengthMm: 0,
  }));
  return prepareGuard(sheet, { chains, classes }, { sizes: [] })(ring, '0');
}
describe('outline guard', () => {
  it('accepts a contour on its size lines', () =>
    expect(judge([{ pts: square, closed: true }]).status).toBe('ready'));
  it('skips glyph evidence, shared lines and missing pages', () => {
    expect(
      judge([{ pts: square, closed: true }], square, { kind: 'recovered-motif', motif: [0, 1.5] })
        .status,
    ).toBe('not-judged');
    expect(judge(Array.from({ length: 3 }, () => ({ pts: square, closed: true }))).status).toBe(
      'not-judged',
    );
    expect(
      judge(
        [{ pts: square, closed: true }],
        square.map((q) => p(q.x + 200, q.y)),
      ).status,
    ).toBe('not-judged');
  });
  const held = (kind: string, result: ReturnType<typeof judge>) => {
    expect(result.status).toBe('held');
    expect(result.issues.some((f) => f.kind === kind)).toBe(true);
  };
  it('finds a foreign stroke', () =>
    held(
      'jump',
      judge([
        { pts: [p(20, 22), p(80, 22), ...square.slice(2)], closed: true },
        { pts: square, closed: true },
      ]),
    ));
  it('measures missing own ink', () => held('own', judge([{ pts: square.slice(1) }])));
  it('locates an unsupported corner side', () =>
    held('corner_blind', judge([{ pts: square.slice(1) }])));
  it('locates a clipped corner', () =>
    held(
      'corner_miss',
      judge([{ pts: square, closed: true }], [p(20, 22), p(22, 20), ...square.slice(1)]),
    ));
  it('judges a clipped corner where three sizes share the printed vertex', () => {
    const sharedCorner = { pts: [p(20, 32), square[0], p(32, 20)] };
    const result = judge(
      [{ pts: square, closed: true }, sharedCorner, sharedCorner],
      [p(20, 22), p(22, 20), ...square.slice(1)],
    );
    held('corner_miss', result);
    expect(result.ownShare).toBe(1);
  });
  it('locates a corner overshoot', () =>
    held(
      'corner_over',
      judge(
        [{ pts: square, closed: true }],
        [p(20, 20), p(18.5, 20), p(21, 20), ...square.slice(1)],
      ),
    ));
  it('locates a spur', () =>
    held(
      'spur',
      judge(
        [{ pts: square, closed: true }],
        [square[0], p(42, 20), p(43, 22), p(44, 20), ...square.slice(1)],
      ),
    ));
  it('locates a lateral step', () =>
    held(
      'jog',
      judge(
        [{ pts: square, closed: true }],
        [square[0], p(42, 20), p(42, 21.5), p(65, 21.5), ...square.slice(1)],
      ),
    ));
});
