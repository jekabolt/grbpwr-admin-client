import { it, expect } from 'vitest';
import { readFileSync as read } from 'node:fs';
import { basename } from 'node:path';
import { nativeSample } from './native-sample.mjs';
import {
  applyShirtPieceEdits,
  shirtPieceDimensions,
} from '../../src/components/managers/lekalo/piece-edits';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  checkProduction,
  defaultProduction,
} from '../../src/components/managers/lekalo/production-check';
import {
  prepareProductionGroup,
  layersFor,
} from '../../src/components/managers/lekalo/production-group';
import {
  inspectRange,
  productionSurvey,
} from '../../src/components/managers/lekalo/production-survey';
import { inside } from '../../src/components/managers/lekalo/grading/containment';
import { closestOnPolyline } from '../../src/lib/pattern-import/write/geom';

async function panels() {
  const raw = nativeSample({ marks: false }).replace(
    '0\nLINE\n8\n7\n10\n150\n20\n60\n11\n150\n21\n340\n',
    '',
  );
  const { fixture, source } = await readShirtPatternSource({
    file: new File([raw], 'shirt-main.dxf'),
    sheets: [new File(['999\nsecond panel\n', raw], 'shirt-lining.dxf')],
  });
  const ids = fixture.pieces.map((p) => p.pieceId);
  expect(ids).toHaveLength(2);
  const stage = (id, change, prior) => {
    const next = { ...prior, [id]: change };
    return { next, preview: applyShirtPieceEdits(fixture, next) };
  };
  const survey = (f) => productionSurvey(f, source, defaultProduction(f), new Map(), []).rows;
  return { fixture, ids, stage, survey };
}
it('exposes every missing role at once and attributes equal names to their own sheets', async () => {
  const { fixture, ids, survey, stage } = await panels();
  const rows = survey(fixture);
  for (const role of ['stitch', 'grain']) {
    const found = rows.filter((r) => r.role === role);
    expect(found.map((r) => r.id)).toEqual(ids);
    expect(new Set(found.map((r) => r.source))).toEqual(
      new Set(['shirt-main.dxf', 'shirt-lining.dxf']),
    );
  }
  for (const mode of ['outside', 'inside', 'zero']) {
    const p = prepareProductionGroup(
      fixture,
      fixture,
      {},
      [],
      ids,
      { mode, mm: mode === 'zero' ? 0 : 7.5 },
      stage,
    );
    expect(p.changes.map((c) => c.id)).toEqual(ids);
    expect(survey(p.preview).map((r) => r.role)).toEqual(['grain', 'grain']);
    for (const id of ids) {
      const layer = layersFor(p.preview, id),
        original = layersFor(fixture, id);
      expect(mode === 'outside' ? layer.seam : layer.cut).toEqual(original.cut);
      expect(original.seam).toBeFalsy();
    }
    const grain = prepareProductionGroup(
      fixture,
      p.preview,
      p.next,
      [],
      ids,
      { mode: 'grain', angle: 90 },
      stage,
    );
    expect(survey(grain.preview)).toEqual([]);
    expect(survey(p.preview)).toHaveLength(2);
    expect(survey(fixture)).toHaveLength(4);
  }
});
it('refuses a late lock, missing geometry, unsafe widths and silent changes to other pieces', async () => {
  const { fixture, ids, stage, survey } = await panels();
  const original = survey(fixture);
  const run = (choice, target = ids, edits = {}, fn = stage) =>
    prepareProductionGroup(fixture, fixture, edits, [], target, choice, fn);
  const choice = { mode: 'outside', mm: 5 };
  expect(() =>
    run(choice, ids, {
      [ids[1]]: {
        name: 'locked',
        ...shirtPieceDimensions(fixture.pieces[1]),
        moves: [],
        lockMovement: true,
      },
    }),
  ).toThrow(/locked/i);
  expect(() => run(choice, [...ids, 'missing'])).toThrow(/source/i);
  expect(() => run(choice, [...ids, ids[0]])).toThrow(/distinct/i);
  for (const mm of [NaN, Infinity, -5, 0, 101]) expect(() => run({ ...choice, mm })).toThrow();
  expect(() => run({ mode: 'zero', mm: 1 })).toThrow();
  expect(() => run({ mode: 'grain', angle: 360 })).toThrow();
  const partial = run(choice, [ids[1]]);
  expect(Object.keys(partial.next)).toEqual([ids[1]]);
  expect(() => run(choice, [ids[0]], partial.next, (id, change) => stage(id, change, {}))).toThrow(
    /would be lost/i,
  );
  expect(() =>
    run(choice, ids, {}, (id, change, prior) => {
      const step = stage(id, change, prior);
      if (id === ids[1]) step.preview = applyShirtPieceEdits(fixture, { [id]: change });
      return step;
    }),
  ).toThrow();
  expect(survey(fixture)).toEqual(original);
});

// Distances measured independently on layers 1 and 14 of the original DXFs.
// Keep the arc tessellation error visible, without reindexing an existing drawing.
const witnesses = [
  ['db86ba2d970a60', 'BP_MAINa', 'M', 0.241],
  ['1687fb05d8297d', '22', 'M', 0.091206],
  ['b68d83b5966dc3', 'pocketFacing', '42', 0.1259],
  ['e01babea7d5ce0', 'underCollar', '42', 0.1437],
  ['3394091a65614b', 'flyFacing', '42', 0.1273],
  ['6a0929f7789a51', 'front', '42', 0.1278],
  ...[
    'db4ff9559f2457',
    '78e688f58584c7',
    'fb5f3fc2a05394',
    '318f2273a2c3ae',
    '7c0705b9cf2451',
    'f80de63791725a',
    '3461d82e125b97',
    'da050a26b14899',
    '9e2baa9b7270d8',
  ].map((id) => [id, 'BP', 'XL', 2.96185]),
];
it.runIf(!!process.env.LEKALO_COLLECTION)(
  'keeps strict source crossings and prior notch or stitch addresses visible across sizes',
  async () => {
    const manifest = JSON.parse(read(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json'));
    for (const [key, id, size, distance] of witnesses) {
      const item = manifest.find((r) => r.id === key);
      const { fixture, source } = await readShirtPatternSource({
        file: new File([read(item.path)], item.name),
        rul: item.rul ? new File([read(item.rul)], basename(item.rul)) : undefined,
      });
      const options = defaultProduction(fixture);
      const { peers } = await inspectRange(fixture, source, options, new AbortController().signal);
      const result = await checkProduction(fixture, source, options);
      expect(result.issue, key).toMatchObject({ code: 'outline', pieceId: id, size });
      const { rows, drawings } = productionSurvey(
        fixture,
        source,
        options,
        peers,
        [],
        result.issue,
      );
      expect(rows[0], key).toMatchObject({ role: 'contour', id, size, release: result.issue });
      if (size === 'XL')
        expect(
          rows.some((r) => r.role === 'mark' && r.id === 'FP_R' && r.size === 'M'),
          key,
        ).toBe(true);
      if (['flyFacing', 'front'].includes(id))
        expect(
          rows.some((r) => r.role === 'stitch'),
          key,
        ).toBe(true);
      const { seam, cut } = layersFor(drawings.get(size), id);
      let peak = 0;
      for (const [i, p] of seam.entries()) {
        const q = seam[(i + 1) % seam.length],
          dx = q.x - p.x,
          dy = q.y - p.y;
        const n = Math.ceil(Math.hypot(dx, dy) / 0.05);
        for (let j = 0; j < n; j++) {
          const point = { x: p.x + (dx * j) / n, y: p.y + (dy * j) / n };
          if (!inside(point, cut, 0)) peak = Math.max(peak, closestOnPolyline(point, cut, true).d);
        }
      }
      expect(peak, key).toBeGreaterThan(0.02);
      expect(Math.abs(peak - distance), key).toBeLessThan(id === '22' ? 0.025 : 0.001);
    }
  },
  300000,
);
