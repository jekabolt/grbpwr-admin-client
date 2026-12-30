import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { prepareLekaloShirtFixture } from '../fixture';
import { placketButtonRow } from '../button-row-layout';
import { readPieceGrading, addGradeCopies } from './operations';
import { gradeHardware, hardwareDraft, openHardware } from './hardware';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';

it('grades the six native placket pairs of the bundled M shirt into a newly created size on both fronts', async () => {
  const file = await readFile('public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf');
  const fixture = await prepareLekaloShirtFixture(Uint8Array.from(file).buffer);
  const row = placketButtonRow(fixture);
  expect(row).toHaveLength(6);
  let state: WorkspacePatternGeometry = { removed: [], pieces: [] };
  const id = row[0].a.pieceId;
  const size = 'L1';
  const model = () => readPieceGrading(applyWorkspacePattern(fixture, state), state, id);
  expect([...model().rings.keys()]).toEqual(['M']);
  for (const side of ['a', 'b'] as const) {
    const piece = row[0][side].pieceId;
    state = addGradeCopies(
      state,
      readPieceGrading(applyWorkspacePattern(fixture, state), state, piece),
      ['M', size],
    );
  }
  expect([...model().rings.keys()]).toContain(size);
  const blank = state;
  const pivot = openHardware(model(), size, row[2], row[2].id);
  const rail = hardwareDraft({ ...pivot, rail: true }, fixture, row);
  expect(rail.items).toHaveLength(6);
  expect(rail.row?.count).toBe(6);
  expect(rail.state.grading?.fasteners).toHaveLength(6);
  expect(blank.grading?.fasteners).toBeUndefined();
  const pitch = rail.items[1].row!.a.prev!;
  const shorter = hardwareDraft({ ...pivot, rail: true, step: String(pitch * 0.98) }, fixture, row);
  expect(shorter.items[2].a.glyph.at).toEqual(rail.items[2].a.glyph.at);
  for (const item of shorter.items.slice(1)) {
    expect(item.row?.a.prev).toBeCloseTo(pitch * 0.98, 5);
    expect(item.row?.b.prev).toBeCloseTo(pitch * 0.98, 5);
  }
  expect(() => hardwareDraft({ ...pivot, rail: true, step: '2' }, fixture, row)).toThrow(/overlap/);
  expect(() => hardwareDraft({ ...pivot, rail: true, step: '500' }, fixture, row)).toThrow(/cut/);
  for (const [index, pair] of row.entries()) {
    const e = openHardware(model(), size, pair, pair.id);
    e.a.y = e.b.y = '1';
    const next = hardwareDraft(e, fixture, row);
    expect(next.row!.count).toBe(index + 1);
    if (index) expect(next.row!.a.prev).toBeGreaterThan(0);
    state = next.state;
  }
  const assigned = gradeHardware(model(), fixture, row);
  expect(assigned.errors).toEqual([]);
  expect(assigned.glyphs).toHaveLength(6);
  const edit = openHardware(model(), size, row[3], row[3].id);
  edit.a.y = edit.b.y = '2';
  const moved = hardwareDraft({ ...edit, rail: true }, fixture, row);
  expect(moved.items.every((m) => m.rule.a.offset.y === 2 && m.rule.b.offset.y === 2)).toBe(true);
  expect(state.grading?.fasteners?.[0].a.offset.y).toBe(1);
}, 60000);
