import { expect, it } from 'vitest';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import type { ShirtFixture } from './fixture';
import type { ShirtPlacement } from './simulation';
import { sheetPocketGroups } from './sheet-pocket-groups';

const ids = ['wall', 'mate', 'host', 'corner'];
const slots = new Map<string, string>(
  ids.map((id, i) => [id, i < 2 ? PURPOSE.pocketing : PURPOSE.main]),
);
const side = (pieceId: string) => ({ pieceId });
const seam = (a: string, b: string) => ({ sideA: side(a), sideB: side(b) });
const joins = [seam('host', 'wall'), seam('mate', 'wall')];
const tacks = [{ a: side('corner'), b: side('mate') }];
const fixture = {
  sheetLayers: {},
  patternSlots: slots,
  seams: joins,
  layerGuides: tacks,
} as unknown as ShirtFixture;
const ranges = ids.map((pieceId) => ({ pieceId, vertexCount: 3 }));
const start = (sign = 1): ShirtPlacement[] =>
  ids.map((pieceId, i) => ({
    pieceId,
    translationM: [0, 0, sign * (0.1 + i * 0.003)],
    sourceOriginM: [0, 0, 0],
    rotationRowMajor: [sign, 0, 0, 0, 1, 0, 0, 0, sign],
  }));
const group = { a: ['wall', 'mate'], b: ['host', 'corner'], normal: [0, 0, 1] };

it('uses the two sewn walls and each active corner on either side of the body', () => {
  for (const sign of [-1, 1]) {
    const p = start(sign);
    expect(sheetPocketGroups(fixture, p, start(sign), ranges)).toEqual([group]);
    expect(sheetPocketGroups({ ...fixture, layerGuides: [] }, p, p, ranges)).toEqual([
      { ...group, b: ['host'] },
    ]);
  }
});

it('does not make a contact from missing, relabelled, ambiguous or compound seams', () => {
  const p = start();
  for (const changes of [
    { seams: joins.slice(1) },
    { seams: [...joins, seam('wall', 'corner')] },
    { seams: [...joins, seam('mate', 'corner')] },
    { seams: [{ ...joins[0], sideATail: [side('corner')] }, joins[1]] },
    { patternSlots: new Map(slots).set('mate', PURPOSE.lining) },
  ]) {
    expect(
      sheetPocketGroups({ ...fixture, ...changes } as unknown as ShirtFixture, p, p, ranges),
    ).toEqual([]);
  }
});

it('leaves a whole pocket alone if any panel has moved or is no longer flat and separate', () => {
  const p = start();
  for (const id of ids) {
    const moved = p.map((s) =>
      id === s.pieceId ? { ...s, translationM: [0.1, 0, s.translationM[2]] as const } : s,
    );
    expect(sheetPocketGroups(fixture, moved, p, ranges)).toEqual([]);
    expect(
      sheetPocketGroups(
        fixture,
        p,
        p,
        ranges.filter((r) => r.pieceId !== id),
      ),
    ).toEqual([]);
  }
  const tilted = start();
  tilted[0] = { ...p[0]!, rotationRowMajor: [0, 0, 1, 0, 1, 0, -1, 0, 0] };
  expect(sheetPocketGroups(fixture, tilted, tilted, ranges)).toEqual([]);
  const crossing = start();
  crossing[1] = { ...p[1]!, translationM: p[2]!.translationM };
  expect(sheetPocketGroups(fixture, crossing, crossing, ranges)).toEqual([]);
  const wrapped = {
    ...fixture,
    panelLayout: { steps: [{ piece: 'host' }] },
  } as unknown as ShirtFixture;
  expect(sheetPocketGroups(wrapped, p, p, ranges)).toEqual([]);
});
