import {
  inSelection,
  translateSelection,
  duplicateSelection,
  arrangeSelection,
  transformSelection,
} from './desk-selection';
import {
  beginDesk,
  stageDesk,
  travelDesk,
  restoreDesk,
  draftResult,
  commitDesk,
} from './contour-session';
import type { ContourPlan } from './contour-review';
import type { ShirtDart } from './darts';
import {
  rebaseInternal,
  internalPatch,
  internalPatchSchema,
  replayInternal,
} from './internal-desk';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { pathModel, edgeRange, reshape, splitNear } from './internal-reshape';
import { pairStations, unlinkGroup } from './internal-pairs';
import {
  balancePair,
  pocketShape,
  stitchRows,
  knifePleat,
  makeDart,
  pinPocket,
} from './internal-construction';
import { applyShirtDarts } from './darts';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dist } from 'lib/grade-map/geom';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import {
  sources,
  inventory,
  internalFrame,
  validateInternal,
  put,
  bindRow,
  pairedRow,
  rowAlong,
  dependants,
  newLine,
  type Catalog,
} from './internal-model';
import {
  shift,
  splitEdge,
  bind,
  unbind,
  setCorner,
  setPathLength,
  editablePath,
  removeNode,
} from './internal-geometry';
import { markPath, applyShirtDrawnMarks, type PatternMark } from './pattern-marks';
import { shirtConstructionFeatures } from './sewing';
import {
  makeShirtProjectDownload,
  parseShirtProject,
  readShirtProjectArchive,
  type ShirtProjectState,
} from './export-project';
import {
  measuredTrack,
  applySpacing,
  evenSpacing,
  moveStation,
  rowError,
  rowsOnPiece,
} from './internal-spacing';
import { penStroke, penVectors } from './internal-pen';
import { canonicalPlacketFasteners } from './fasteners';

let f: ShirtFixture, cat: Catalog;
beforeAll(async () => {
  const file = 'allsizes-l-m-s-xl-xs.dxf';
  f = await prepareLekaloShirtFixture(
    Uint8Array.from(await readFile('public/lekalo/sample/' + file)).buffer,
    file,
    'M',
  );
  cat = sources(f);
}, 60000);
describe('Shirt M internal geometry', () => {
  it('replays 108 line edits plus a dart, retains redo and invalidates only the abandoned branch', () => {
    const pieceId = 'FP_L',
      piece = f.pieces.find((p) => p.pieceId === pieceId)!;
    const line = newLine(
      piece,
      [
        { x: 80, y: 1250 },
        { x: 80, y: 1030 },
      ],
      'line',
    );
    const dart = makeDart(f, piece, { x: 185, y: 1180 }, { x: 185, y: 1020 }, 17, false, true, 0.4);
    let applied = 0;
    function plan(marks: readonly PatternMark[] = [], darts: ShirtDart[] = []): ContourPlan {
      const data = { source: f, marks, darts };
      return {
        candidate: internalFrame(f, marks),
        apply: () => {
          applied++;
        },
        adjust: () => {
          throw Error('unexpected seam');
        },
        internal: {
          ...data,
          update: (patch) => plan(replayInternal(data, patch), patch.darts ?? darts),
        },
      };
    }
    const root = plan();
    let desk = beginDesk(f, root);
    for (let i = 0; i < 108; i++) {
      const moved = shift(f, line, { kind: 'whole' }, { x: i / 10, y: 0 });
      desk = stageDesk(desk, [
        {
          pieceId,
          internal: internalPatch(
            desk.plan.internal!,
            [moved],
            desk.plan.internal!.darts,
            undefined,
            line.id,
          ),
        },
      ]);
    }
    const end = desk.plan.internal!;
    desk = stageDesk(desk, [
      { pieceId, internal: internalPatch(end, end.marks, [dart], line.id, '') },
    ]);
    const last = draftResult(desk.plan);
    const savedDart = JSON.stringify({
      past: desk.past,
      future: [],
      result: last,
      active: pieceId,
      internal: true,
      version: 'v1',
    });
    expect(restoreDesk(savedDart, f, root, 'v1').state.plan.internal?.darts).toEqual([dart]);
    expect(desk.checkpoints.size).toBe(6);
    desk = travelDesk(desk, false);
    const raw = JSON.stringify({
      past: desk.past,
      future: desk.future,
      result: draftResult(desk.plan),
      active: pieceId,
      internal: true,
      version: 'v1',
    });
    const restored = restoreDesk(raw, f, root, 'v1').state;
    expect(restored.past.length).toBe(108);
    expect(() => restoreDesk(raw, f, root, 'v2')).toThrow('changed');
    expect(() => restoreDesk(raw.replace(line.id, 'changed'), f, root, 'v1')).toThrow();
    const redone = travelDesk(restored, true);
    expect(draftResult(redone.plan)).toBe(last);
    expect(
      stageDesk(restored, [{ pieceId, internal: { put: [], remove: [line.id] } }]).future,
    ).toEqual([]);
    expect(() => commitDesk(redone, { ...f })).toThrow('changed');
    expect(applied).toBe(0);
    commitDesk(redone, f);
    expect(applied).toBe(1);
  });

  it('updates reflected geometry with its guide and parent, rejecting cycles and missing axes', () => {
    const p = f.pieces.find((o) => o.pieceId === 'FP_L')!;
    const axis = newLine(
      p,
      [
        { x: 145, y: 1010 },
        { x: 145, y: 1210 },
      ],
      'line',
    );
    const parent = newLine(
      p,
      [
        { x: 90, y: 1100 },
        { x: 110, y: 1190 },
      ],
      'line',
    );
    const mirror = {
      ...parent,
      id: 'reflected',
      linkedMirror: { sourceId: parent.id, axisId: axis.id },
    };
    const batch = validateInternal(f, [], [axis, parent, mirror]);
    const rendered = (changes: readonly PatternMark[]) => markPath(internalFrame(f, changes), mirror);
    expect(rendered(batch)[0]!.x).toBeCloseTo(200);
    const changed = shift(f, axis, { kind: 'whole' }, { x: 10, y: 0 });
    expect(rendered(put(batch, changed))[0]!.x).toBeCloseTo(220);
    expect(() => validateInternal(f, batch, [parent, mirror])).toThrow(/mirror/i);
    const loop = { ...parent, linkedMirror: { sourceId: mirror.id, axisId: axis.id } };
    expect(() => validateInternal(f, batch, put(batch, loop))).toThrow(/cycle/i);
  });
  it('distinguishes window selection from crossing and lasso on lines with endpoints outside', () => {
    const line = [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      box = [
        { x: 2, y: 1 },
        { x: 8, y: -1 },
      ];
    expect(inSelection(line, box, false)).toBe(false);
    expect(inSelection(line, box.slice().reverse(), false)).toBe(true);
    expect(
      inSelection(
        line,
        [
          { x: 3, y: 2 },
          { x: 2, y: -1 },
          { x: 4, y: -1 },
        ],
        true,
      ),
    ).toBe(true);
    expect(
      inSelection(
        line,
        [
          { x: 3, y: 2 },
          { x: 2, y: 1 },
          { x: 4, y: 1 },
        ],
        true,
      ),
    ).toBe(false);
  });
  it('moves a grouped rail and pocket only once and gives a duplicate its own linked double row', () => {
    const pieceId = 'FP_L',
      selectionGroup = 'pocket set';
    const line = {
      ...inventory(cat, [], pieceId).find((i) => i.name.endsWith('94'))!.mark,
      selectionGroup,
    };
    const pocket = {
      ...pocketShape(
        internalFrame(f, [line]),
        { pieceId, reference: { kind: 'mark', markId: line.id } },
        300,
        65,
        100,
        115,
        15,
        0,
      ),
      selectionGroup,
    };
    const rows = stitchRows(
      internalFrame(f, [line, pocket]),
      { pieceId, reference: { kind: 'mark', markId: pocket.id } },
      5,
      3,
      2,
      4,
    );
    const before = [line, pocket, ...rows],
      frame = internalFrame(f, before),
      delta = { x: 2, y: 1 };
    const moved = translateSelection(frame, [line, pocket], delta);
    const copies = duplicateSelection(frame, [line, pocket], delta);
    expect(copies).toHaveLength(4);
    expect(copies[1]!.selectionGroup).toBe(copies[0]!.selectionGroup);
    expect(copies[1]!.selectionGroup).not.toBe(selectionGroup);
    expect(dependants(copies, copies[0]!.id)).toHaveLength(3);
    const base = { source: f, marks: before, darts: [] };
    const next = put(before, ...moved, ...copies);
    const patch = internalPatchSchema.parse(
      JSON.parse(JSON.stringify(internalPatch(base, next, [], undefined, pocket.id))),
    );
    const restored = replayInternal(base, patch);
    const replay = internalFrame(f, restored);
    for (const [i, m] of before.entries()) {
      const pt = markPath(frame, m)[0]!;
      for (const check of [restored.find((r) => r.id === m.id)!, copies[i]!]) {
        const q = markPath(replay, check)[0]!;
        expect(q.x - pt.x).toBeCloseTo(delta.x, 6);
        expect(q.y - pt.y).toBeCloseTo(delta.y, 6);
      }
    }
  });
  it('transforms in millimetres around a picked pivot and spaces by clear gap', () => {
    const p = f.pieces.find((o) => o.pieceId === 'FP_L')!;
    const marks = [90, 120, 190].map((x, i) =>
      newLine(
        p,
        [
          { x, y: 1020 },
          { x: x + 10 * (i + 1), y: 1020 },
        ],
        'line',
      ),
    );
    const spaced = arrangeSelection(f, marks, 'x', 'space');
    expect(markPath(f, spaced[1]!)[0]!.x).toBeCloseTo(135);
    const rotated = transformSelection(f, marks, { x: 90, y: 1020 }, 90, 0.5);
    expect(markPath(f, rotated[1]!)[0]!.y).toBeCloseTo(1035);
    expect(markPath(f, rotated[2]!)[1]!.x).toBeCloseTo(90);
  });
  it('keeps millimetres and both stitch rows through a moved outline and a JSON patch replay', () => {
    const pieceId = 'FP_L',
      piece = f.pieces.find((p) => p.pieceId === pieceId)!;
    const line = inventory(cat, [], pieceId).find((i) => i.name.endsWith('94'))!.mark;
    const shape = pocketShape(
      internalFrame(f, [line]),
      { pieceId, reference: { kind: 'mark', markId: line.id } },
      300,
      65,
      100,
      115,
      15,
      0,
    );
    const rows = stitchRows(
      internalFrame(f, [line, shape]),
      { pieceId, reference: { kind: 'mark', markId: shape.id } },
      5,
      3,
      2,
      4,
    );
    const dart = makeDart(f, piece, { x: 185, y: 1180 }, { x: 185, y: 1020 }, 17, false, true, 0.4);
    const base = { source: f, marks: [], darts: [] };
    const patch = internalPatchSchema.parse(
      JSON.parse(
        JSON.stringify(internalPatch(base, [line, shape, ...rows], [dart], undefined, shape.id)),
      ),
    );
    const marks = replayInternal(base, patch);
    const d = shirtPieceDimensions(piece);
    const point = piece.contours[0].vertices.reduce((a, b) => (a.pointMm.x > b.pointMm.x ? a : b));
    const next = applyShirtPieceEdits(f, {
      [pieceId]: {
        name: 'Left front',
        ...d,
        moves: [{ vertexId: point.vertexId, dx: 8, dy: 0, radius: 34 }],
      },
    });
    expect(
      shirtPieceDimensions(next.pieces.find((p) => p.pieceId === pieceId)!).widthMm,
    ).toBeCloseTo(d.widthMm + 8);
    const rebased = rebaseInternal(f, next, marks, patch.darts!);
    const fixture = applyShirtDrawnMarks(next, validateInternal(next, marks, rebased.marks));
    const ps = markPath(fixture, rebased.marks[1]!);
    expect(dist(ps[0]!, ps[1]!)).toBeCloseTo(100, 6);
    expect(ps[0]!.y - ps[3]!.y).toBeCloseTo(115, 6);
    for (const [i, m] of rebased.marks.entries()) {
      const before = markPath(internalFrame(f, marks), marks[i]!);
      const after = markPath(fixture, m);
      expect(after).toHaveLength(before.length);
      expect(Math.max(...after.map((p, j) => dist(p, before[j]!)))).toBeLessThan(1e-6);
    }
    expect(applyShirtDarts(fixture, rebased.darts, true).authoredDarts![0]!.lengthMm).toBeCloseTo(
      160,
    );
    expect(() => replayInternal({ ...base, marks }, { remove: [shape.id], put: [] })).toThrow();
  });

  it('keeps straight sides and the two cubic segments of a Pen pocket after save', () => {
    const p = f.pieces.find((p) => p.pieceId === 'FP_L')!;
    const points = [
      { x: 90, y: 1170 },
      { x: 90, y: 1090 },
      { x: 150, y: 1065 },
      { x: 210, y: 1090 },
      { x: 210, y: 1170 },
    ];
    const v = { x: 45, y: 0 };
    const grips = [{}, {}, { incoming: v, outgoing: v }, {}, {}];
    expect(penStroke(points, grips, true)).toBe(
      'M90,-1170 L90,-1090 C90,-1090 105,-1065 150,-1065 C195,-1065 210,-1090 210,-1090 L210,-1170 L90,-1170',
    );
    const mark = { ...newLine(p, points, 'polygon'), ...penVectors(p, grips) };
    const [saved] = validateInternal(f, [], JSON.parse(JSON.stringify([mark])));
    const path = markPath(f, saved!);
    expect(dist(path[0]!, path.at(-1)!)).toBeLessThan(1e-6);
    expect(dist(path[1]!, points[1]!)).toBeLessThan(1e-6);
    expect(path.some((a) => dist(a, { x: 103.125, y: 1077.5 }) < 1e-6)).toBe(true);
    expect(path.some((a) => dist(a, { x: 196.875, y: 1077.5 }) < 1e-6)).toBe(true);
  });
  it('addresses each coincident source independently, with intact drill identities', () => {
    expect([...cat.values()].filter((i) => i.mark.mode === 'drill')).toHaveLength(12);
    expect([...cat.values()].filter((i) => i.mark.mode !== 'drill')).toHaveLength(18);
    for (const id of ['CLR_3', 'CLR_4']) {
      const [a, b] = inventory(cat, [], id).map((i) => i.mark);
      expect(a!.internalSource).not.toEqual(b!.internalSource);
      const moved = shift(f, a!, { kind: 'whole' }, { x: 2, y: 0 });
      const list = validateInternal(f, [], [moved]);
      const shown = shirtConstructionFeatures(
        applyShirtDrawnMarks(f, JSON.parse(JSON.stringify(list))),
        id,
      )!;
      expect(shown.internal).toHaveLength(6);
      expect(shown.internal[1]!.pts).toEqual(shirtConstructionFeatures(f, id)!.internal[1]!.pts);
      expect(dist(shown.internal[0]!.pts[0]!, shown.internal[1]!.pts[0]!)).toBeCloseTo(2);
    }
  });
  it('rebuilds every segment of the actual collar as a new independent path', () => {
    for (const id of ['CLR_3', 'CLR_4']) {
      const p = f.pieces.find((p) => p.pieceId === id)!;
      const originals = shirtConstructionFeatures(f, id)!.internal;
      const marks = originals.map((l) => newLine(p, l.pts, 'line'));
      validateInternal(f, [], marks);
      const copy = shirtConstructionFeatures(applyShirtDrawnMarks(f, marks), id)!.internal.slice(
        originals.length,
      );
      expect(copy).toHaveLength(6);
      copy.forEach((v, i) =>
        v.pts.forEach((q, j) => expect(dist(q, originals[i]!.pts[j]!)).toBeLessThan(1e-6)),
      );
    }
  });
  it('keeps six ordered linked drills on the moved placket axis and releases them without movement', () => {
    const items = inventory(cat, [], 'FP_L');
    const line = items.find((i) => i.name.endsWith('94'))!.mark;
    const row = rowAlong(f, line, items);
    expect(row).toHaveLength(6);
    const links = bindRow(line, row, row[0]!.mm, 90);
    const moved = shift(f, line, { kind: 'whole' }, { x: 5, y: 0 });
    const all = validateInternal(f, [], put([], moved, ...links));
    const result = applyShirtDrawnMarks(f, all);
    const drills = shirtConstructionFeatures(result, 'FP_L')!.drills;
    expect(drills).toHaveLength(6);
    expect(dependants(all, line.id)).toHaveLength(6);
    expect(canonicalPlacketFasteners(result)).toHaveLength(6);
    drills.forEach((d, i) => {
      expect(d.at.x).toBeCloseTo(32.943, 3);
      expect(d.at.y).toBeCloseTo(1454.338 - 90 * i, 3);
      expect(d.form).toBe('circle');
      expect(d.sizeMm).toBe(shirtConstructionFeatures(f, 'FP_L')!.drills[i]!.sizeMm);
      expect(dist(markPath(result, unbind(result, links[i]!))[0]!, d.at)).toBeLessThan(1e-6);
    });
    expect(() => validateInternal(f, all, links)).toThrow(/anchor/i);
    expect(() => validateInternal(f, [], [line, ...bindRow(line, row, 40, 150)])).toThrow(
      /anchor/i,
    );
  });
  it('keeps individual spacing, rejects crossings and fits the reversed reference', () => {
    const [axis] = rowsOnPiece(f, inventory(cat, [], 'FP_L'));
    const a = measuredTrack(f, { ...axis!, reverse: false });
    const mate = pairedRow(f, cat, a.line, a.row)!;
    const b = measuredTrack(f, { ...mate, reverse: mate.reverse });
    const xs = moveStation(evenSpacing(35, 485, 6), 2, 222);
    expect(xs).toEqual([35, 125, 222, 305, 395, 485]);
    expect(moveStation(xs, 5, 510)).toEqual([35, 130, 225, 320, 415, 510]);
    const next = validateInternal(f, [], [...applySpacing(f, a, xs), ...applySpacing(f, b, xs)]);
    const frame = internalFrame(f, next);
    for (const t of [a, b]) {
      const row = rowAlong(frame, t.line, inventory(cat, next, t.line.pieceId));
      measuredTrack(frame, { line: t.line, row, reverse: t.reverse }).stations.forEach((v, i) =>
        expect(v).toBeCloseTo(xs[i]!, 5),
      );
    }
    const reversed = measuredTrack(f, { ...axis!, reverse: true });
    const swapped = applySpacing(f, reversed, xs);
    expect(swapped[1]!.id).toBe(a.row.at(-1)!.mark.id);
    expect(swapped[1]!.pointBindings![0]!.fromEnd).toBe(true);
    expect(rowError([1, 1], 90)).toMatch(/order/);
    expect(() => applySpacing(f, a, [1, 2, 3, 4, 5, 9999])).toThrow(/exceeds/);
  });
  it('pairs both fronts with a common pitch and saves the real DXF overrides in a project', async () => {
    const items = inventory(cat, [], 'FP_L');
    const line = items.find((i) => i.name.endsWith('94'))!.mark;
    const row = rowAlong(f, line, items);
    const mate = pairedRow(f, cat, line, row)!;
    expect(mate?.line.pieceId).toBe('FP_R');
    const marks = validateInternal(
      f,
      [],
      [
        line,
        mate.line,
        ...pairStations(
          bindRow(line, row, 45, 95),
          bindRow(mate.line, mate.row, 45, 95, mate.reverse),
          'placket',
        ),
      ],
    );
    const edited = applyShirtDrawnMarks(f, marks);
    for (const id of ['FP_L', 'FP_R']) {
      const ds = shirtConstructionFeatures(edited, id)!.drills;
      expect(ds).toHaveLength(6);
      expect(Math.abs(ds[0]!.at.y - ds.at(-1)!.at.y)).toBeCloseTo(475, 2);
    }
    const fileName = 'allsizes-l-m-s-xl-xs.dxf';
    const bytes = Uint8Array.from(await readFile('public/lekalo/sample/' + fileName)).buffer;
    const { blob } = await makeShirtProjectDownload(
      edited,
      { fileName, bytes },
      {
        placements: edited.pieces.map(
          ({ pieceId, positionM, sourceCenterMm }) =>
            ({
              pieceId,
              sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
              translationM: positionM,
              rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
            }) satisfies ShirtProjectState['placements'][number],
        ),
        patternMarks: marks,
        editable: { geometry: { removed: [], pieces: [] }, edits: {}, seams: [] },
      },
    );
    const archive = await readShirtProjectArchive(new File([blob], 'shirt.zip'));
    expect(() =>
      parseShirtProject({
        ...archive.project,
        patternMarks: [...marks, { ...marks[0]!, id: 'duplicate' }],
      }),
    ).toThrow(/duplicate internal/);
    const restored = applyShirtDrawnMarks(f, archive.project.patternMarks!);
    const ref = { pieceId: line.pieceId, reference: { kind: 'mark' as const, markId: line.id } };
    const r = {
      pieceId: mate.line.pieceId,
      reference: { kind: 'mark' as const, markId: mate.line.id },
      fromEnd: mate.reverse,
    };
    const controls = balancePair(internalFrame(f, marks), ref, r, 205);
    const extra = pocketShape(internalFrame(f, marks), ref, 300, 65, 100, 115, 15, 0);
    const stitch = stitchRows(
      internalFrame(f, [...marks, extra]),
      { ...ref, reference: { kind: 'mark', markId: extra.id } },
      4,
      3,
      2,
      4,
    );
    const pleat = knifePleat(
      f,
      f.pieces.find((o) => o.pieceId === line.pieceId)!,
      { x: 135, y: 1230 },
      { x: 135, y: 1040 },
      15,
      1,
    );
    const all = validateInternal(f, marks, [...marks, ...controls, extra, ...stitch, ...pleat]);
    const combined = parseShirtProject({ ...archive.project, patternMarks: all });
    expect(combined.patternMarks?.map((m) => m.internalRecipe)).toEqual(
      all.map((m) => m.internalRecipe),
    );
    expect(() =>
      parseShirtProject({ ...archive.project, patternMarks: all.filter((m) => m !== controls[0]) }),
    ).toThrow(/incomplete/);
    const dragged = shift(internalFrame(f, all), extra, { kind: 'whole' }, { x: 5, y: -3 });
    expect(dragged.pointBindings![0]!.station.value).toBeCloseTo(303, 1);
    expect(dragged.pointBindings![0]!.offsetMm).toBeCloseTo(70, 1);
    const synced = validateInternal(
      f,
      all,
      put(all, shift(internalFrame(f, all), controls[0]!, { kind: 'whole' }, { x: 7, y: -10 })),
    );
    expect(
      synced.find((m) => m.id === controls[1]!.id)?.pointBindings![0]!.station.value,
    ).toBeCloseTo(215, 1);
    const custom = all.map((m) => ({ ...m, internalSource: undefined }));
    const track = rowsOnPiece(
      internalFrame(f, custom),
      inventory(new Map(), custom, line.pieceId),
    )[0]!;
    expect(pairedRow(internalFrame(f, custom), new Map(), track.line, track.row)?.line.id).toBe(
      mate.line.id,
    );
    const list = archive.project.patternMarks!;
    expect(list.filter((m) => m.stationPair)).toHaveLength(12);
    const move = (m: PatternMark, value: number) =>
      bind(m, { ...m.pointBindings![0]!, station: { unit: 'mm', value } });
    const [a, b] = list.filter((m) => m.stationPair?.slot === 3);
    const next = validateInternal(f, list, put(list, move(a!, 340)));
    const peer = next.find((m) => m.id === b!.id)!;
    expect(peer.pointBindings![0]!.station.value).toBe(340);
    const reverse = validateInternal(f, next, put(next, move(peer, 345)));
    expect(reverse.find((m) => m.id === a!.id)!.pointBindings![0]!.station.value).toBe(345);
    expect(() => validateInternal(f, list, put(list, move(a!, 350), move(b!, 360)))).toThrow(
      /Conflicting/,
    );
    expect(() => validateInternal(f, list, put(list, move(a!, 20)))).toThrow(/order/);
    expect(() =>
      validateInternal(
        f,
        list,
        list.filter((m) => m !== b),
      ),
    ).toThrow(/Disconnect/);
    expect(() =>
      validateInternal(f, list, put(list, move(list.find((m) => m.stationPair?.slot === 5)!, 999))),
    ).toThrow(/beyond/);
    const free = validateInternal(f, list, put(list, ...unlinkGroup(list, a!.stationPair!.group)));
    expect(free.some((m) => m.stationPair)).toBe(false);
    expect(archive.project.patternMarks?.map((m) => m.internalSource)).toEqual(
      marks.map((m) => m.internalSource),
    );
    expect(canonicalPlacketFasteners(restored)).toEqual(canonicalPlacketFasteners(edited));
  });
  it('preserves a pocket and two dynamic stitches under anchor movement, with a folded pleat and a rounded dart', () => {
    const p = f.pieces.find((o) => o.pieceId === 'FP_L')!;
    const line = newLine(
      p,
      [
        { x: 80, y: 1250 },
        { x: 80, y: 1030 },
      ],
      'line',
    );
    const r = { pieceId: p.pieceId, reference: { kind: 'mark' as const, markId: line.id } };
    const pocket = pocketShape(internalFrame(f, [line]), r, 60, 15, 100, 115, 15, 0);
    const anchored = pinPocket(internalFrame(f, [line]), pocket, r, 80, 20);
    const stitches = stitchRows(
      internalFrame(f, [line, anchored]),
      { pieceId: p.pieceId, reference: { kind: 'mark', markId: pocket.id } },
      5,
      3,
      2,
      4,
    );
    const pleat = knifePleat(f, p, { x: 135, y: 1230 }, { x: 135, y: 1040 }, 15, 1);
    const list = validateInternal(f, [], [line, anchored, ...stitches, ...pleat]);
    const edited = applyShirtDrawnMarks(f, list);
    expect(edited.authoredTopstitches).toHaveLength(2);
    const edgeDart = makeDart(f, p, { x: 5, y: 1110 }, { x: 100, y: 1110 }, 15, true, false, 0.5);
    expect(applyShirtDarts(f, [edgeDart], true).authoredDarts).toHaveLength(1);
    const dart = makeDart(f, p, { x: 185, y: 1180 }, { x: 185, y: 1020 }, 17, false, true, 0.4);
    expect(applyShirtDarts(edited, [dart], true).authoredDarts).toHaveLength(1);
    const next = validateInternal(
      f,
      list,
      put(list, shift(f, line, { kind: 'whole' }, { x: 10, y: 2 })),
    );
    for (const stitch of stitches) {
      const a = markPath(internalFrame(f, list), stitch)[0]!;
      const b = markPath(internalFrame(f, next), stitch)[0]!;
      expect(b.x - a.x).toBeCloseTo(10);
      expect(b.y - a.y).toBeCloseTo(2);
    }
    expect(() =>
      validateInternal(
        f,
        list,
        list.filter((m) => m !== anchored),
      ),
    ).toThrow();
    expect(() => knifePleat(f, p, { x: 135, y: 1230 }, { x: 135, y: 1040 }, 200, 1)).toThrow();
    expect(() =>
      makeDart(f, p, { x: 185, y: 1180 }, { x: 185, y: 1020 }, 1, false, true, 0.5),
    ).toThrow();
  });
  it('keeps control marks on opposing axes separate from real placket rows', () => {
    const [left] = rowsOnPiece(f, inventory(cat, [], 'FP_L'));
    const mate = pairedRow(f, cat, left!.line, left!.row)!;
    const axes = [left!.line, mate.line];
    const [a, b] = axes.map((line, i) => ({
      pieceId: line.pieceId,
      reference: { kind: 'mark' as const, markId: line.id },
      fromEnd: i === 1,
    }));
    const pair = balancePair(internalFrame(f, axes), a!, b!, 235);
    const list = validateInternal(f, [], [...axes, ...pair]);
    expect(rowsOnPiece(internalFrame(f, list), inventory(cat, list, 'FP_L'))[0]!.row).toHaveLength(
      6,
    );
    const moved = bind(pair[1]!, {
      ...pair[1]!.pointBindings![0]!,
      station: { unit: 'mm', value: 125 },
    });
    const changed = validateInternal(f, list, put(list, moved));
    expect(changed[2]!.pointBindings![0]!.station.value).toBe(125);
    expect(() => balancePair(internalFrame(f, axes), a!, b!, 999)).toThrow();
  });
  it('binds two near ends, rejects cycles and moves an entire downstream chain', () => {
    const [a, b] = inventory(cat, [], 'BP_1').map((i) => i.mark);
    const link = (m: PatternMark, ref: PatternMark) =>
      bind(m, {
        index: 0,
        station: { unit: 'ratio', value: 0 },
        reference: { kind: 'mark', markId: ref.id },
        offsetMm: 0,
      });
    const moved = shift(f, a!, { kind: 'whole' }, { x: 2, y: 0 });
    const linked = link(b!, moved);
    const result = internalFrame(f, validateInternal(f, [], [moved, linked]));
    expect(dist(markPath(result, linked)[0]!, markPath(result, moved)[0]!)).toBeLessThan(1e-6);
    expect(() => validateInternal(f, [], [link(moved, b!), linked])).toThrow(/cycle/);
  });
  it('slides a rigid pocket from B, then re-anchors to a closed path and releases it', () => {
    const p = f.pieces.find((v) => v.pieceId === 'FP_L')!;
    const axis = newLine(
      p,
      [
        { x: 60, y: 1200 },
        { x: 190, y: 1200 },
      ],
      'line',
    );
    const pocket = newLine(
      p,
      [
        { x: 80, y: 1100 },
        { x: 110, y: 1100 },
        { x: 110, y: 1050 },
        { x: 95, y: 1040 },
        { x: 80, y: 1050 },
      ],
      'polygon',
    );
    const shape = bind(pocket, {
      index: 0,
      station: { unit: 'mm', value: 60 },
      fromEnd: true,
      offsetMm: -20,
      translate: true,
      reference: { kind: 'mark', markId: axis.id },
    });
    const marker = newLine(p, [{ x: 100, y: 1110 }], 'drill');
    const along = bind(marker, {
      index: 0,
      station: { unit: 'mm', value: 15 },
      offsetMm: 2,
      reference: { kind: 'mark', markId: shape.id },
    });
    const frame = internalFrame(f, validateInternal(f, [], [axis, shape, along]));
    expect(dist(markPath(frame, shape)[0]!, { x: 130, y: 1180 })).toBeLessThan(1e-6);
    expect(dist(markPath(frame, along)[0]!, { x: 145, y: 1182 })).toBeLessThan(1e-6);
    const divided = splitEdge(frame, shape, 0);
    const next = internalFrame(
      f,
      validateInternal(f, [axis, shape, along], [axis, divided, along]),
    );
    expect(dist(markPath(next, divided)[1]!, { x: 145, y: 1180 })).toBeLessThan(1e-6);
    const other = bind(along, {
      index: 0,
      station: { unit: 'ratio', value: 0.5 },
      offsetMm: -25,
      reference: { kind: 'mark', markId: axis.id },
    });
    expect(dist(markPath(next, unbind(next, other))[0]!, { x: 125, y: 1175 })).toBeLessThan(1e-6);
    const outside = shift(f, axis, { kind: 'whole' }, { x: 0, y: -340 });
    validateInternal(f, [axis], [outside]);
    expect(() => validateInternal(f, [axis, shape, along], [outside, shape, along])).toThrow(
      /inside/,
    );
    const bow = newLine(
      p,
      [
        { x: 80, y: 1100 },
        { x: 110, y: 1050 },
        { x: 110, y: 1100 },
        { x: 80, y: 1050 },
      ],
      'polygon',
    );
    expect(() => validateInternal(f, [], [bow])).toThrow(/crosses/);
  });
  it('preserves smooth paths on conversion, closed Bezier split and undo of a node', () => {
    const p = f.pieces.find((p) => p.pieceId === 'FP_L')!;
    const m = newLine(
      p,
      [
        { x: 100, y: 1100 },
        { x: 130, y: 1150 },
        { x: 180, y: 1110 },
        { x: 215, y: 1150 },
      ],
      'curve',
    );
    const c = editablePath(f, m);
    const path = markPath(f, c);
    markPath(f, m).forEach((pt, i) => expect(dist(pt, path[i]!)).toBeLessThan(1e-6));
    const split = splitEdge(f, c, 1);
    const sampled = markPath(f, split);
    path.forEach((pt, i) =>
      expect(dist(pt, sampled[i <= 12 ? i : i >= 24 ? i + 12 : 2 * i - 12]!)).toBeLessThan(1e-6),
    );
    const poly = setCorner(
      f,
      { ...m, mode: 'polygon', points: [m.points[0]!, m.points[2]!, m.points[3]!, m.points[1]!] },
      0,
      true,
    );
    const divided = splitEdge(f, poly, 3);
    expect(divided.points).toHaveLength(5);
    expect(removeNode(divided, 4).points).toEqual(poly.points);
    expect(() =>
      validateInternal(f, [], [shift(f, m, { kind: 'whole' }, { x: 500, y: 0 })]),
    ).toThrow(/inside/);
  });
});

// Additional private fixtures stay outside the repository. Supply a colon-separated
// list of local DXFs with matching .rul files to exercise actual graded imports.
const corpus = process.env.LEKALO_INTERNAL_DXF_SET?.split(':').filter(Boolean) ?? [];
for (const file of corpus) {
  it(
    'round-trips graded internal paths · ' + file.split('/').pop(),
    async () => {
      const { readShirtPatternSource } = await import('./pattern-source');
      const files = {
        file: new File([Uint8Array.from(await readFile(file))], 'pattern.dxf'),
        rul: new File(
          [Uint8Array.from(await readFile(file.replace(/\.dxf$/i, '.rul')))],
          'pattern.rul',
        ),
      };
      const { fixture: base } = await readShirtPatternSource(files);
      let count = 0,
        longest = 0,
        drills = 0;
      const sizes = new Set([
        base.projection.sizeToken,
        base.sizeOptions[0],
        base.sizeOptions.at(-1),
      ]);
      for (const size of sizes) {
        if (!size) continue;
        const frame =
          size === base.projection.sizeToken
            ? base
            : (await readShirtPatternSource(files, size)).fixture;
        const pool = sources(frame);
        const edits = [...pool.values()].filter((i) => !i.lock).map((i) => i.mark);
        const restored = applyShirtDrawnMarks(frame, JSON.parse(JSON.stringify(edits)));
        // Exercise the longest editable path as a real edit, independently of
        // the unchanged-geometry comparison below.
        const longestPath = edits
          .filter((m) => m.mode !== 'drill')
          .sort((a, b) => b.points.length - a.points.length)[0];
        if (longestPath) {
          const mid = Math.floor((longestPath.points.length - 1) / 2);
          const changed = splitEdge(frame, longestPath, mid, 0.37);
          const base = pathModel(frame, longestPath);
          if (base.stations.length >= 4 && base.path.total > 10) {
            const bend = reshape(
              frame,
              base,
              { lo: 0.15 * base.path.total, hi: 0.85 * base.path.total },
              { kind: 'bend', offset: 0.2, at: 0.47, lock: false },
            );
            expect(bend.mark.points.length).toBeLessThanOrEqual(longestPath.points.length + 3);
            expect(bend.mark.points[0]).toEqual(longestPath.points[0]);
            expect(bend.mark.points.at(-1)).toEqual(longestPath.points.at(-1));
            validateInternal(frame, [], [bend.mark]);
            const result = applyShirtDrawnMarks(frame, [bend.mark]);
            const feature = shirtConstructionFeatures(result, longestPath.pieceId)!;
            expect(
              feature.internal.some((x) => x.pts.some((p) => dist(p, bend.section.pts[4]!) < 1e-5)),
            ).toBe(true);
          }
          validateInternal(frame, [], [changed]);
          const committed = applyShirtDrawnMarks(frame, [changed]);
          const at = markPath(frame, changed)[mid + 1]!;
          const features = shirtConstructionFeatures(committed, changed.pieceId)!;
          expect(features.internal.some((line) => line.pts.some((p) => dist(p, at) < 1e-6))).toBe(
            true,
          );
        }
        for (const piece of frame.pieces) {
          const id = piece.pieceId;
          const before = shirtConstructionFeatures(frame, id);
          const after = shirtConstructionFeatures(restored, id);
          if (!before) continue;
          expect(after!.internal.length).toBe(before.internal.length);
          expect(after!.drills.length).toBe(before.drills.length);
          before.drills.forEach((v, i) => {
            expect(dist(v.at, after!.drills[i]!.at)).toBeLessThan(1e-6);
            drills++;
          });
          before.internal.forEach((v, i) => {
            if (v.authoredQuadratic) return;
            const path = after!.internal[i]!.pts;
            const n =
              v.closed && v.pts.length > 1 && dist(v.pts[0]!, v.pts.at(-1)!) < 1e-6
                ? v.pts.length - 1
                : v.pts.length;
            expect(path.length).toBeGreaterThanOrEqual(n);
            for (let j = 0; j < n; j++) expect(dist(v.pts[j]!, path[j]!)).toBeLessThan(1e-6);
            count++;
            longest = Math.max(longest, n);
          });
        }
      }
      console.log({ sizes: [...sizes], count, longest, drills });
      expect(count + drills).toBeGreaterThan(0);
    },
    120000,
  );
}

describe('Edit Contour tools on internal paths', () => {
  const line = () =>
    newLine(
      f.pieces.find((o) => o.pieceId === 'FP_L')!,
      [
        { x: 90, y: 1170 },
        { x: 200, y: 1170 },
      ],
      'line',
    );
  const bend = { kind: 'bend', offset: 12, at: 0.5, lock: false } as const;
  it('keeps pins, true cubic tangents and linked stitching through a double split', () => {
    const base = line(),
      model = pathModel(f, base);
    const a = reshape(f, model, edgeRange(model, 0), bend);
    expect(a.mark.points.length).toBe(2);
    const scaled = setPathLength(f, a.mark, 150, true);
    expect(pathModel(f, scaled).path.total).toBeCloseTo(150, 6);
    expect(scaled.points.at(-1)).toEqual(base.points.at(-1));
    const multi = pathModel(f, splitEdge(f, a.mark, 0, 0.4));
    const spread = reshape(f, multi, { lo: 0, hi: multi.path.total }, bend);
    expect(spread.mark.points.length).toBeLessThanOrEqual(4);
    expect(spread.mark.tangentFractions?.[1]).toBeTruthy();
    expect(spread.mark.incomingTangentFractions?.[1]).toBeTruthy();
    const held = reshape(
      f,
      multi,
      { lo: 0, hi: multi.path.total },
      { ...bend, lock: true, offset: -2 },
    );
    expect(Math.abs(held.change)).toBeLessThan(0.1);
    expect(a.section.pts[6]!.y).toBeCloseTo(1158, 5);
    const split = splitNear(f, a.mark, a.section.pts[4]!);
    expect(split.index).toBe(1);
    expect(dist(markPath(f, split.mark)[12]!, a.section.pts[4]!)).toBeLessThan(1e-5);
    const b = reshape(f, pathModel(f, a.mark), { lo: 14, hi: 92 }, { ...bend, offset: -5 });
    expect(b.mark.points.length).toBe(4);
    expect(b.mark.points[0]).toEqual(base.points[0]);
    expect(b.mark.points.at(-1)).toEqual(base.points.at(-1));
    const seam = stitchRows(
      internalFrame(f, [base]),
      { pieceId: base.pieceId, reference: { kind: 'mark', markId: base.id } },
      4,
      3,
      1,
      5,
    );
    const saved = validateInternal(f, [base, ...seam], [a.mark, ...seam]);
    expect(markPath(internalFrame(f, saved), seam[0]!).length).toBeGreaterThan(2);
    expect(() => validateInternal(f, saved, seam)).toThrow();
    expect(() => reshape(f, model, edgeRange(model, 0), { ...bend, lock: true })).toThrow();
  });
  it('supports Pen, Trace and closing edges while retaining every unselected vertex', () => {
    const m = pathModel(f, line());
    const pen = reshape(
      f,
      m,
      { lo: 10, hi: 90 },
      { kind: 'pen', smooth: false, knots: [{ x: 140, y: 1190, tangent: { x: 12, y: 0 } }] },
    );
    expect(pen.mark.points.length).toBe(5);
    const trace = reshape(f, m, edgeRange(m, 0), {
      kind: 'trace',
      tolerance: 0.5,
      stroke: Array.from({ length: 45 }, (_, i) => ({
        x: 90 + 2.5 * i,
        y: 1170 + Math.sin((i * Math.PI) / 44) * 15,
      })),
    });
    expect(trace.deviation).toBeLessThan(2);
    const poly = pathModel(
      f,
      newLine(
        f.pieces.find((o) => o.pieceId === 'FP_L')!,
        [
          { x: 90, y: 1170 },
          { x: 90, y: 1070 },
          { x: 200, y: 1070 },
          { x: 200, y: 1170 },
        ],
        'polygon',
      ),
    );
    const close = reshape(f, poly, edgeRange(poly, 3), bend);
    expect(close.mark.points).toEqual(poly.mark.points);
    expect(close.section.pts[6]!.y).toBeCloseTo(1182, 4);
    expect(validateInternal(f, [], [pen.mark, close.mark])).toHaveLength(2);
  });
  it('protects anchored intermediate points and reindexes anchors beyond the replaced span', () => {
    const base = line(),
      mid = splitEdge(f, { ...base, id: 'mid' }, 0, 0.5);
    const anchored = bind(mid, {
      index: 1,
      station: { unit: 'mm', value: 55 },
      offsetMm: 0,
      reference: { kind: 'mark', markId: base.id },
    });
    const frame = internalFrame(f, [base, anchored]),
      m = pathModel(frame, anchored);
    expect(() => reshape(frame, m, { lo: 5, hi: 83 }, bend)).toThrow(/anchored point/);
    const partial = reshape(frame, m, { lo: 5, hi: 42 }, bend);
    expect(partial.mark.pointBindings?.[0]?.index).toBe(3);
    expect(validateInternal(f, [base, anchored], [base, partial.mark])).toHaveLength(2);
  });
});
