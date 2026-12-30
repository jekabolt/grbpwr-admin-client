import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { shirtChestPom } from '../points-of-measure';
import { readShirtSizeState, projectShirtSizeChest } from '../size-range';
import { shirtWorkspaceIdentity } from '../fixture';
import { workspacePatternKey, workspacePatternSchema } from '../workspace-pieces';
import { stepPath } from './chest-step';
import { gradeSheetFor, saveGradeSheet } from './document';
import { chestRange, halfSpec } from './chest-range';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rules || !existsSync(rules))(
  'checks the current shirt range with one measured local edit and no writes',
  async () => {
    const write = vi.fn();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: write,
      removeItem: write,
      clear: write,
    });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const sizes = ['XS', 'S', 'M', 'L', 'XL'];
    const docs = new Map<string, ReturnType<typeof readShirtSizeState>>();
    for (const size of sizes)
      docs.set(size, readShirtSizeState((await readShirtPatternSource(files, size)).fixture));
    const base = docs.get('M')!.fixture;
    const views = new Map([...docs].map(([size, d]) => [size, d.fixture]));
    const pom = shirtChestPom(base, [])!;
    const series = { sizes, base, views, pom, unit: 'mm' as const, limit: 3 };
    const original = chestRange(series, {});
    const preview = projectShirtSizeChest(docs.get('L')!, 10, 60).fixture;
    const rows = chestRange(series, {}, preview);
    expect(rows.map((r) => r.size)).toEqual(sizes);
    for (const [i, row] of rows.entries()) {
      const data = row.data!;
      const prev = original[i].data!;
      console.log(
        row.size,
        row.source,
        prev.half.toFixed(2),
        data.half.toFixed(2),
        data.changedCount,
        data.worst?.mm ?? 'No section target',
      );
      expect(data.half - prev.half).toBeCloseTo(row.size === 'L' ? 10 : 0, 2);
      expect(data.spec).toBeUndefined();
      expect(data.changedCount).toBe(row.size === 'L' ? 2 : 0);
      if (row.size === 'L') {
        expect(data.half).toBeCloseTo(631.64, 2);
        expect(data.measured.frames.reduce((sum, p) => sum + p.width, 0)).toBeCloseTo(1263.27, 2);
        expect(
          data.measured.frames.map((p, j) => Math.round(p.width - prev.measured.frames[j].width)),
        ).toEqual([6, 6, 8]);
      } else expect(data.current).toBe(prev.current);
    }
    expect(
      halfSpec({ ...pom, fullRound: true, specMm: { L: 1240 }, lowerMm: 4, upperMm: 6 }, 'L'),
    ).toEqual({ target: 620, lower: 2, upper: 3 });
    expect(
      chestRange({ ...series, sizes: ['S', 'XS'], views: new Map([['S', base]]) }, {}).every(
        (r) => !r.data,
      ),
    ).toBe(true);
    expect(chestRange({ ...series, sizes: ['L'] }, {})[0].data!.half).toBeCloseTo(621.64, 2);
    const workspace = docs.get('M')!.geometry;
    const steps = { ...series, stepInputs: { documents: docs, workspace, visible: ['M', 'L'] } };
    const projected = chestRange(steps, {}, preview, 60);
    const xl = projected.at(-1)!;
    console.log(
      'Step preview',
      projected.map((r) => [r.size, r.source, r.data?.half, r.reason, r.error]),
    );
    expect(xl.source).toBe('Forecast');
    expect(projected.filter((r) => r.hidden).map((r) => r.size)).toEqual(['XL']);
    expect(xl.data!.half).toBeCloseTo(original.at(-1)!.data!.half + 10, 4);
    expect(xl.data!.changedCount).toBe(2);
    expect(projected.slice(0, 4).map((r) => r.data?.current)).toEqual(
      rows.slice(0, 4).map((r) => r.data?.current),
    );
    expect(chestRange(steps, { XL: { independent: true } }, preview, 60).at(-1)?.reason).toMatch(
      /Separate cut/,
    );
    const back = gradeSheetFor(base, workspace, rows[3].data!.before.frames[2].pieceId);
    const locked = saveGradeSheet(workspace, { ...back, locked: ['XL'] });
    const protectedXL = chestRange(
      { ...steps, stepInputs: { documents: docs, workspace: locked } },
      {},
      preview,
      60,
    ).at(-1)!;
    expect(protectedXL.reason).toMatch(/4.00 mm unallocated/);
    expect(protectedXL.data?.current).toBe(views.get('XL'));
    const raw = docs.get('L')!.raw;
    const seam = raw.seams.find((s) => s.name === 'Right side')!;
    const rule = {
      id: 'check-side',
      pieceId: seam.sideA.pieceId,
      label: seam.name,
      spec: { kind: 'ease', seam: seam.id },
      values: [0],
    };
    const snapshot = { ...docs.get('L')!.geometry, contourRules: [rule] };
    store.set(workspacePatternKey(raw), JSON.stringify(snapshot));
    const withRules = readShirtSizeState(raw);
    const geometry = projectShirtSizeChest(withRules, 10, 60).geometry;
    expect(workspacePatternSchema.parse(JSON.parse(JSON.stringify(geometry))).contourRules).toEqual(
      [rule],
    );
    store.set(
      workspacePatternKey(raw),
      JSON.stringify({ ...snapshot, contourRules: [{ ...rule, future: true }] }),
    );
    expect(() => readShirtSizeState(raw)).toThrow(/contour rules/);
    const path = {
      pieceId: seam.sideA.pieceId,
      sewing: true,
      start: 'one',
      end: 'two',
      nodes: [
        { x: 0, y: 0, outgoing: { x: 1, y: 0 } },
        { x: 4, y: 3, incoming: { x: 0, y: 1 } },
      ],
    };
    for (const invalid of [
      { ...path, future: true },
      { ...path, nodes: [path.nodes[0]] },
      { ...path, nodes: [path.nodes[0], { x: 4, y: 3, incoming: { x: 2, y: 3, z: 4 } }] },
    ]) {
      const doc = JSON.stringify({ ...snapshot, editablePaths: [invalid] });
      store.set(workspacePatternKey(raw), doc);
      expect(() => readShirtSizeState(raw)).toThrow(/saved pattern has been preserved/);
      expect(store.get(workspacePatternKey(raw))).toBe(doc);
    }
    store.set(workspacePatternKey(raw), JSON.stringify(snapshot));
    const pending = 'lekalo:contour-range-pending:1:' + shirtWorkspaceIdentity(base);
    store.set(pending, 'pending');
    expect(() => readShirtSizeState(raw)).toThrow(/recover the size range/);
    expect(() => readShirtSizeState(base)).toThrow(/recover the size range/);
    expect(store.get(pending)).toBe('pending');
    expect(write).not.toHaveBeenCalled();
  },
  90000,
);

it('keeps a second height separate and stops at a break in either panel', () => {
  const sizes = Array.from({ length: 20 }, (_, i) => String(36 + 2 * i));
  const run = { base: '44', sizes };
  const heightGrid = {
    primary: 164,
    heights: [164, 176],
    cells: sizes.map((size) => ({ height: 176, size, key: 'other-' + size })),
  };
  const first = {
    ...run,
    sizes: [...sizes, ...heightGrid.cells.map((c) => c.key)],
    heightGrid,
    pieceId: 'right',
    anchors: [],
    rows: [],
    locked: [],
  };
  const steps = stepPath(run, '46', [first, { ...first, pieceId: 'back', breaksBefore: ['52'] }]);
  expect(steps.map((s) => s.size)).toEqual(sizes.slice(6));
  expect(steps.filter((s) => !s.blocked).map((s) => s.size)).toEqual(['48', '50']);
  expect(stepPath(run, '42', [first]).map((s) => s.size)).toEqual(['40', '38', '36']);
  expect(
    stepPath(run, '46', [
      first,
      { ...first, pieceId: 'back', heightGrid: { ...heightGrid, primary: 176, cells: [] } },
    ]).every((s) => s.blocked),
  ).toBe(true);
});
