import { describe, expect, it } from 'vitest';
import type { PieceCandidate, PieceEdit, PieceFamily, PtMm } from '../types';
import type { GuardVerdict } from './guard';
import {
  acceptOutlineEdit,
  acceptableOutline,
  applyOutlineAcceptances,
  needsOutlineReview,
  whyNotAcceptable,
  withOutlineAcceptance,
} from './accept-outline';

const square = (s: number, dx = 0): PtMm[] => [
  { x: dx, y: 0 },
  { x: dx + s, y: 0 },
  { x: dx + s, y: s },
  { x: dx, y: s },
];
const held = (...at: PtMm[]): GuardVerdict => ({
  status: 'held',
  issues: at.map((p, i) => ({ kind: i % 2 ? 'jog' : 'corner_miss', at: p }) as never),
});

function candidate(seed: number, rank: number, extra: Partial<PieceCandidate> = {}) {
  const points = square(100, seed * 200);
  return {
    seed,
    rank,
    outer: [],
    walls: [],
    inside: [],
    textsInside: [],
    outcome: 'leak',
    areaMm2: 0,
    cornerBase: { points, guard: held(points[0], points[2]) },
    ...extra,
  } as unknown as PieceCandidate;
}
const family = (...candidates: PieceCandidate[]) =>
  ({ seed: candidates[0].seed, candidates }) as unknown as PieceFamily;
const pick = (fams: PieceFamily[], seed: number, rank: number) =>
  fams.find((f) => f.seed === seed)!.candidates.find((c) => c.rank === rank)!;

describe('accept current outline', () => {
  it('confirms the shown held outline as is, every warning with it, and keeps the guard verdict', () => {
    const c = candidate(1, 2);
    const other = candidate(1, 3);
    const edit = acceptOutlineEdit(c, undefined)!;
    const out = applyOutlineAcceptances([family(c, other)], [edit]);
    const got = pick(out, 1, 2);
    expect(got.operatorCorner).toEqual(c.cornerBase!.points);
    expect(got.operatorAccepted?.guard).toEqual(c.cornerBase!.guard);
    expect(got.operatorAccepted?.guard.issues).toHaveLength(2);
    // the neighbouring pair keeps its own status
    expect(pick(out, 1, 3)).toBe(other);
  });

  it('survives a replay from the saved edits (a reopened session)', () => {
    const c = candidate(4, 0);
    const saved = JSON.parse(JSON.stringify([acceptOutlineEdit(c, undefined)])) as PieceEdit[];
    const fresh = candidate(4, 0);
    expect(pick(applyOutlineAcceptances([family(fresh)], saved), 4, 0).operatorCorner).toEqual(
      fresh.cornerBase!.points,
    );
  });

  it('a second click with the same geometry adds no second decision', () => {
    const edit = acceptOutlineEdit(candidate(1, 0), undefined)!;
    const once = withOutlineAcceptance([], edit);
    expect(withOutlineAcceptance(once, { ...edit })).toBe(once);
    expect(once).toHaveLength(1);
  });

  it('undo (the edit removed) brings the warnings back', () => {
    const c = candidate(1, 0);
    const out = applyOutlineAcceptances([family(c)], []);
    expect(pick(out, 1, 0).operatorCorner).toBeUndefined();
    expect(pick(out, 1, 0).cornerBase!.guard.issues).toHaveLength(2);
  });

  it('a changed outline drops the earlier consent', () => {
    const c = candidate(1, 0);
    const edit = acceptOutlineEdit(c, undefined)!;
    const moved = candidate(1, 0);
    moved.cornerBase = {
      points: moved.cornerBase!.points.map((p, i) => (i === 1 ? { ...p, x: p.x + 0.5 } : p)),
      guard: moved.cornerBase!.guard,
    };
    expect(pick(applyOutlineAcceptances([family(moved)], [edit]), 1, 0).operatorCorner).toBe(
      undefined,
    );
  });

  it('a new warning on the same outline needs its own decision', () => {
    const c = candidate(1, 0);
    const edit = acceptOutlineEdit(c, undefined)!;
    const more = candidate(1, 0);
    const pts = more.cornerBase!.points;
    more.cornerBase = { points: pts, guard: held(pts[0], pts[2], pts[1]) };
    expect(pick(applyOutlineAcceptances([family(more)], [edit]), 1, 0).operatorCorner).toBe(
      undefined,
    );
  });

  it('nothing to accept without a closed held outline', () => {
    expect(acceptOutlineEdit(candidate(1, 0, { cornerBase: undefined }), undefined)).toBe(
      undefined,
    );
    const open = candidate(1, 0);
    open.cornerBase = { points: open.cornerBase!.points.slice(0, 2), guard: held() };
    expect(acceptableOutline(open, undefined)).toBe(undefined);
    const bow: PtMm[] = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(
      acceptOutlineEdit(
        candidate(1, 0, { cornerBase: { points: bow, guard: held(bow[0]) } }),
        undefined,
      ),
    ).toBe(undefined);
    const ready = candidate(1, 0);
    ready.cornerBase = { points: ready.cornerBase!.points, guard: { status: 'ready', issues: [] } };
    expect(acceptOutlineEdit(ready, undefined)).toBe(undefined);
  });

  it('accepts the fill outline only when the review showed the fill', () => {
    const fillRing = square(90, 5);
    const c = candidate(1, 0, {
      outcome: 'closed',
      outer: fillRing,
      guard: held(fillRing[1]),
    });
    const edit = acceptOutlineEdit(c, 'fill')!;
    expect(edit.baseKind).toBe('fill');
    const got = pick(applyOutlineAcceptances([family(c)], [edit]), 1, 0);
    expect(got.operatorCorner).toEqual(fillRing);
    // the assembly's key does not accept the fill and the other way round
    const assembly = acceptOutlineEdit(c, undefined)!;
    expect(assembly.key).not.toBe(edit.key);
  });

  it('a stale decision on a pair is no decision; the latest one counts', () => {
    const c = candidate(1, 0);
    const good = acceptOutlineEdit(c, undefined)!;
    const stale = { ...good, key: 'old' };
    expect(pick(applyOutlineAcceptances([family(c)], [good, stale]), 1, 0).operatorCorner).toBe(
      undefined,
    );
    expect(
      pick(applyOutlineAcceptances([family(c)], [stale, good]), 1, 0).operatorCorner,
    ).toBeDefined();
  });

  it('says why the button is off', () => {
    expect(whyNotAcceptable(candidate(1, 0), undefined)).toBeUndefined();
    expect(whyNotAcceptable(candidate(1, 0, { cornerBase: undefined }), undefined)).toMatch(
      /No closed outline/,
    );
    const spur = candidate(1, 0);
    const p = spur.cornerBase!.points;
    // runs out along an edge and back: a spur, not one clean closed line
    spur.cornerBase = {
      points: [p[0], { x: p[0].x + 50, y: 0 }, { x: p[0].x + 20, y: 0 }, p[1], p[2], p[3]],
      guard: held(p[0], p[1]),
    };
    expect(acceptOutlineEdit(spur, undefined)).toBeUndefined();
    expect(whyNotAcceptable(spur, undefined)).toMatch(/not one clean closed line/);
  });

  it('a vertex written twice in a row is accepted without it, no point moved', () => {
    const c = candidate(1, 0);
    const p = c.cornerBase!.points;
    c.cornerBase = { points: [p[0], p[1], { ...p[1] }, p[2], p[3]], guard: c.cornerBase!.guard };
    const got = pick(
      applyOutlineAcceptances([family(c)], [acceptOutlineEdit(c, undefined)!]),
      1,
      0,
    );
    expect(got.operatorCorner).toEqual(p);
  });

  it('a closed size held by the guard waits for review and, once accepted, keeps its cut', () => {
    const fillRing = square(90, 5);
    const c = candidate(1, 0, { outcome: 'closed', outer: fillRing, guard: held(fillRing[1]) });
    expect(needsOutlineReview(c)).toBe(true);
    // the assembly the review shows by default becomes the cut ring
    const got = pick(
      applyOutlineAcceptances([family(c)], [acceptOutlineEdit(c, undefined)!]),
      1,
      0,
    );
    expect(needsOutlineReview(got)).toBe(false);
    expect(got.outer).toEqual(c.cornerBase!.points);
    expect(got.areaMm2).toBe(100 * 100);
    // an open size is not given a cut ring
    const open = candidate(1, 1);
    const o = pick(
      applyOutlineAcceptances([family(open)], [acceptOutlineEdit(open, undefined)!]),
      1,
      1,
    );
    expect(o.outer).toEqual([]);
  });

  it('a closed held fill with no assembly is reviewed and accepted as the fill', () => {
    const fillRing = square(90, 5);
    const c = candidate(1, 0, {
      outcome: 'closed',
      outer: fillRing,
      guard: held(fillRing[1]),
      cornerBase: undefined,
    });
    const got = pick(
      applyOutlineAcceptances([family(c)], [acceptOutlineEdit(c, undefined)!]),
      1,
      0,
    );
    expect(got.operatorCorner).toEqual(fillRing);
    expect(got.outer).toEqual(fillRing);
  });

  it('a ready closed size needs no review', () => {
    const c = candidate(1, 0, {
      outcome: 'closed',
      outer: square(90),
      guard: { status: 'ready', issues: [] },
    });
    expect(needsOutlineReview(c)).toBe(false);
  });
});
