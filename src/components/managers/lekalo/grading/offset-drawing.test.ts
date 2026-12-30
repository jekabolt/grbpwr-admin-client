import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { dist, pathOf } from 'lib/grade-map/geom';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState, readSizeRangeEdits } from '../size-range';
import {
  boundaryReferenceOptions,
  boundaryReferencePath,
  resolvePointLineBinding,
} from '../point-line-binding';
import {
  patternMarksKey,
  patternMarkControls,
  markPath,
  toPieceFraction,
  type PatternMark,
} from '../pattern-marks';
import { offsetDraft, seamEdges } from './seam-offset';
import { placeDrawing, positionAnchor, switchGuide } from './edge-position';
import { edgeHistory } from './edge-history';
import { sizeOffsetProject } from './offset-project';
import { offsetReadings, drawingCandidates } from './offset-readings';
import { collectSizeRange } from './grade-archive';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
it.skipIf(!source || !rules || !existsSync(rules))(
  'keeps a free pocket fixed and follows a side seam 7 mm inside L through history and archive',
  async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    try {
      const file = async (path: string) =>
        new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
      const files = { file: await file(source!), rul: await file(rules!) };
      const { fixture: owner, source: original } = await readShirtPatternSource(files, 'M');
      const { fixture: raw } = await readShirtPatternSource(files, 'L');
      const f = readShirtSizeState(raw).fixture;
      const right = f.seams.find((s) => s.name === 'Right side')!;
      const [front, back] = seamEdges(f, right.id);
      const pieceId = front.piece;
      const piece = f.pieces.find((p) => p.pieceId === pieceId)!;
      const ends = new Set([front.stitch![0]!.vertexId, front.stitch!.at(-1)!.vertexId]);
      const { reference } = boundaryReferenceOptions(f, pieceId).find(
        (o) =>
          o.reference.role === 'sewing-boundary' &&
          ends.has(o.reference.from) &&
          ends.has(o.reference.to),
      )!;
      const path = boundaryReferencePath(f, pieceId, reference)!;
      const at = (mm: number, offset: number) => ({
        reference,
        station: { unit: 'mm' as const, value: mm },
        offsetMm: path.insideSign! * offset,
      });
      const point = (mm: number, offset: number) =>
        toPieceFraction(piece, resolvePointLineBinding(path, at(mm, offset))!.target);
      const pocket: PatternMark = {
        id: 'pocket',
        pieceId,
        mode: 'polygon',
        points: [point(120, 60), point(210, 60), point(210, 145), point(120, 145)],
      };
      const stitch: PatternMark = {
        id: 'stitch',
        pieceId,
        mode: 'line',
        points: [point(100, 7), point(260, 7)],
        pointBindings: [
          { index: 0, ...at(100, 7) },
          { index: 1, ...at(260, 7) },
        ],
      };
      const located: PatternMark = {
        ...pocket,
        id: 'located',
        pointBindings: [{ index: 0, ...at(120, 60), translate: true }],
      };
      const guide: PatternMark = {
        id: 'cross',
        text: 'Pocket guide',
        pieceId,
        mode: 'line',
        points: [point(140, 50), point(140, 10)],
        pointBindings: [
          {
            ...at(140, 10),
            index: 1,
            translate: true,
            direction: 'perpendicular',
            reverseDirection: path.insideSign! < 0 ? true : undefined,
          },
        ],
      };
      const key = patternMarksKey(raw);
      const linkedStitch: PatternMark = {
        id: 'pocket-stitch',
        pieceId,
        mode: 'line',
        points: stitch.points,
        text: 'Pocket stitching',
        stitchMm: 3,
        internalRecipe: {
          kind: 'topstitch',
          reference: { kind: 'mark', markId: 'located' },
          distance: 3,
          group: 'hem',
          order: 0,
        },
      };
      store.set(key, JSON.stringify([pocket, stitch, located, guide, linkedStitch]));
      const doc = readShirtSizeState(raw);
      expect(doc.marks).toHaveLength(5);
      const initial = new Map(store);
      let undo: () => void, redo: () => void;
      const save = sizeOffsetProject(
        owner,
        doc,
        {},
        (a, b, write) => {
          write(b);
          undo = () => write(a);
          redo = () => write(b);
        },
        () => {},
      );
      const cmd = { side: 0, line: 'stitch' as const, mm: 5 };
      const plan = offsetDraft({ doc, save }, right.id, [cmd])!;
      const drawn = (fixture: typeof f, id: string) =>
        markPath(fixture, fixture.authoredPatternMarks!.find((m) => m.id === id)!);
      const check = (fixture: typeof f, placed = false) => {
        const hints = offsetReadings(doc.fixture, fixture, pieceId);
        expect(hints.slice(0, 4).map((h) => h.label)).toEqual([
          'Internal shape · edge',
          'Internal line',
          'Internal shape · edge',
          'Pocket guide',
        ]);
        const cross = fixture.authoredPatternMarks!.find((m) => m.id === guide.id)!;
        expect(cross.pointBindings).toEqual(guide.pointBindings);
        const [end, anchor] = drawn(fixture, guide.id);
        const rail = boundaryReferencePath(fixture, pieceId, reference)!;
        expect(dist(end, anchor)).toBeCloseTo(40, 6);
        expect(dist(anchor, resolvePointLineBinding(rail, at(140, 10))!.target)).toBeLessThan(1e-6);
        expect(dist(end, resolvePointLineBinding(rail, at(140, 50))!.target)).toBeLessThan(1e-6);
        expect(hints[0].change).toBe('Unchanged');
        expect(hints[1].change).toBeCloseTo(5, 6);
        if (!placed) expect(hints[2].change).toBeCloseTo(5, 6);
        expect(hints[1].stroke).toEqual({ label: 'Ends from stitching', lengthMm: 7 });
        expect(hints[2].id).toBe('located');
        expect(hints[2].stroke).toEqual({
          label: 'Anchor from stitching',
          lengthMm: placed ? 65 : 60,
        });
        if (placed) {
          expect(
            dist(hints[2].points[0], resolvePointLineBinding(rail, at(130.5, 65))!.target),
          ).toBeLessThan(1e-6);
          const previous = drawn(doc.fixture, linkedStitch.id);
          expect(previous.length).toBeGreaterThan(2);
          const vector = (id: string) =>
            drawn(fixture, id).map((p, i) => {
              const base = drawn(doc.fixture, id)[i];
              return { x: p.x - base.x, y: p.y - base.y };
            });
          for (const p of vector(linkedStitch.id))
            expect(dist(p, vector(located.id)[0])).toBeLessThan(1e-6);
        }
        expect(hints[2].previous).toEqual(drawn(doc.fixture, 'located'));
        // Moving the inset by the seam shift superimposes the first corner
        // on the free pocket. Pick the exposed end, never guess at an overlap.
        const atPocket = hints[2].points[placed ? 1 : 0];
        if (placed) {
          for (const [radius, unit] of [
            [6, 1],
            [14, 1],
            [14, 0.25],
          ]) {
            const ids = drawingCandidates(hints, hints[2].points[0], unit, radius).map((h) => h.id);
            const expected = [pocket.id, located.id];
            // Zoom separates the 3 mm stitching but not the two overlapping edges.
            if (radius === 14 && unit === 1) expected.push(linkedStitch.id);
            expect(ids.sort()).toEqual(expected.sort());
          }
        }
        expect(drawingCandidates(hints, atPocket, 1, 6)).toEqual([hints[2]]);
        expect(drawingCandidates(hints, { x: 1e6, y: 1e6 }, 1, 14)).toEqual([]);
        const delta = (id: string) =>
          drawn(fixture, id).map((p, i) => dist(p, drawn(doc.fixture, id)[i]!));
        const free = delta('pocket');
        const linked = delta('located');
        const shifted = delta('stitch');
        console.log(
          'L · side 5 mm | free pocket | linked pocket | stitching',
          free,
          linked,
          shifted,
        );
        expect(Math.max(...free)).toBeLessThan(1e-6);
        expect(Math.min(...linked)).toBeGreaterThan(4.9);
        expect(Math.max(...linked) - Math.min(...linked)).toBeLessThan(1e-6);
        expect(Math.min(...shifted)).toBeGreaterThan(4.9);
        const line = fixture.authoredPatternMarks!.find((m) => m.id === stitch.id)!;
        for (const { geometry } of patternMarkControls(fixture, line).results)
          expect(dist(geometry!.base, geometry!.target)).toBeCloseTo(7, 6);
        const after = seamEdges(fixture, right.id);
        expect(after[1].path).toEqual(back.path);
        expect(after[0].path).not.toEqual(front.path);
      };
      check(plan.candidate);
      const second = offsetDraft({ doc, save }, right.id, [
        { ...cmd, mm: 2 },
        { ...cmd, mm: 3 },
      ])!;
      check(second.candidate);
      const paired = offsetDraft({ doc, save }, right.id, [
        cmd,
        { side: 1, line: 'stitch', mm: -3, blend: 20 },
      ])!;
      const savedMarks = paired.candidate.authoredPatternMarks!.filter(
        (m) => m.pieceId === pieceId,
      );
      expect(savedMarks).toEqual(
        plan.candidate.authoredPatternMarks!.filter((m) => m.pieceId === pieceId),
      );
      expect(store).toEqual(initial);
      const history = edgeHistory({ doc, save }, right.id);
      const positionOnSide = positionAnchor(plan.candidate, pieceId, 'located', plan.after[0])!;
      const { edit, lengthMm } = positionOnSide;
      const withAnchor = (binding: typeof edit.before) => ({
        ...plan.candidate,
        authoredPatternMarks: plan.candidate.authoredPatternMarks!.map((m) =>
          m.id === edit.id ? { ...m, pointBindings: [binding] } : m,
        ),
      });
      const fractional = withAnchor({ ...edit.before, station: { unit: 'ratio', value: 0.25 } });
      const fraction = positionAnchor(fractional, pieceId, edit.id, plan.after[0])!;
      const swapFraction = switchGuide(fraction, fraction.edit, 'distances');
      const asCut = placeDrawing(fractional, fractional.authoredPatternMarks, pieceId, [
        swapFraction,
      ]);
      const fractionalCut = positionAnchor(
        { ...fractional, authoredPatternMarks: asCut },
        pieceId,
        edit.id,
      )!;
      expect(fractionalCut.edit.before.station.unit).toBe('ratio');
      expect(fractionalCut.edit.before.station.value).not.toBeCloseTo(0.25, 4);
      expect(fractionalCut.edit.along).toBeCloseTo(fraction.edit.along, 6);
      const fractionMarks = placeDrawing(fractional, fractional.authoredPatternMarks, pieceId, [
        { ...fraction.edit, along: lengthMm * 0.3 },
      ]);
      expect(fractionMarks.find((m) => m.id === edit.id)!.pointBindings![0].station).toEqual({
        unit: 'ratio',
        value: 0.3,
      });
      const levelled = withAnchor({
        ...edit.before,
        offsetMm: 60,
        level: { reference: { kind: 'mark', markId: guide.id }, dropMm: 10 },
      });
      const levelAnchor = positionAnchor(levelled, pieceId, edit.id, plan.after[0])!;
      expect(levelAnchor.guideName).toBe(guide.text);
      const levelCut = switchGuide(levelAnchor, levelAnchor.edit, 'corner');
      const levelSaved = placeDrawing(levelled, levelled.authoredPatternMarks, pieceId, [levelCut]);
      const levelReopened = positionAnchor(
        { ...levelled, authoredPatternMarks: levelSaved },
        pieceId,
        edit.id,
      )!;
      expect(levelReopened.edit.before.level).toEqual(levelAnchor.edit.before.level);
      expect(dist(levelReopened.geometry.target, levelAnchor.geometry.target)).toBeLessThan(1e-6);
      expect(levelReopened.boundary).toBe('cut');
      const lower = placeDrawing(levelled, levelled.authoredPatternMarks, pieceId, [
        { ...levelAnchor.edit, along: 18.5, inset: 65 },
      ]);
      const adjusted = { ...levelled, authoredPatternMarks: lower };
      const atHeight = drawn(adjusted, edit.id)[0];
      expect(drawn(adjusted, guide.id)[0].y - atHeight.y).toBeCloseTo(18.5, 6);
      expect(positionAnchor(adjusted, pieceId, edit.id)!.edit.inset).toBe(65);
      expect(() =>
        placeDrawing(levelled, levelled.authoredPatternMarks, pieceId, [
          { ...levelAnchor.edit, along: 999 },
        ]),
      ).toThrow();
      const preview = (entry: typeof edit) =>
        offsetDraft({ doc, save }, right.id, [{ ...cmd, positions: [entry] }])!;
      expect(positionOnSide.alternative?.boundary).toBe('cut');
      const keepCorner = switchGuide(positionOnSide, edit, 'corner');
      const keepMeasures = switchGuide(positionOnSide, edit, 'distances');
      // Reversing the traversal of just the cut in a DXF must not move
      // the measurement origin from the armhole to the hem.
      const target = positionOnSide.alternative!;
      const points = [...target.rail.points].reverse();
      const reversed = {
        ...positionOnSide,
        alternative: {
          ...target,
          reverse: !target.reverse,
          path: pathOf(points, false)!,
          rail: { points, insideSign: -target.rail.insideSign! },
        },
      };
      const opposite = switchGuide(reversed, edit, 'corner');
      expect(opposite.end).toBe(!keepCorner.end);
      expect(opposite.along).toBeCloseTo(keepCorner.along, 6);
      expect(opposite.inset).toBeCloseTo(keepCorner.inset, 6);
      const hem = switchGuide(
        positionOnSide,
        { ...edit, end: true, along: lengthMm - edit.along },
        'corner',
      );
      expect(hem.end).toBe(!keepCorner.end);
      expect(hem.along + keepCorner.along).toBeCloseTo(target.lengthMm, 6);
      expect(hem.inset).toBeCloseTo(keepCorner.inset, 6);
      expect(() => switchGuide(positionOnSide, { ...edit, along: lengthMm + 1 }, 'corner')).toThrow(
        /Cannot keep/,
      );
      console.log(
        'L · stitching → cut · same corner',
        keepCorner.along,
        keepCorner.inset,
        'same distances',
        keepMeasures.along,
        keepMeasures.inset,
      );
      expect(keepMeasures.along).toBe(120);
      expect(keepMeasures.inset).toBe(60);
      const unchanged = preview(keepCorner);
      const translated = preview(keepMeasures);
      const corner = (p: typeof plan) => positionAnchor(p.candidate, pieceId, edit.id, p.after[0])!;
      expect(corner(unchanged).boundary).toBe('cut');
      const vector = (id: string, p: typeof plan) =>
        drawn(p.candidate, id).map((v, i) => {
          const a = drawn(plan.candidate, id)[i];
          return { x: v.x - a.x, y: v.y - a.y };
        });
      const delta = vector(edit.id, translated)[0];
      expect(Math.hypot(delta.x, delta.y)).toBeGreaterThan(1);
      for (const id of [edit.id, linkedStitch.id]) {
        for (const v of vector(id, unchanged)) expect(Math.hypot(v.x, v.y)).toBeLessThan(1e-6);
        for (const v of vector(id, translated)) expect(dist(v, delta)).toBeLessThan(1e-6);
      }
      const swapped = corner(unchanged);
      const backToStitch = switchGuide(swapped, swapped.edit, 'corner');
      expect(backToStitch.along).toBeCloseTo(edit.along, 6);
      expect(backToStitch.inset).toBeCloseTo(edit.inset, 6);
      const together = offsetDraft({ doc, save }, right.id, [
        { ...cmd, positions: [keepCorner, backToStitch] },
      ])!;
      expect(corner(together).boundary).toBe('stitching');
      expect(() =>
        preview({ ...keepCorner, opposite: { ...keepCorner.opposite!, from: 'unknown' } }),
      ).toThrow();
      expect(
        positionAnchor(plan.candidate, pieceId, edit.id, plan.after[1])!.alternative,
      ).toBeUndefined();
      expect(store).toEqual(initial);
      expect(positionAnchor(plan.candidate, pieceId, 'pocket')).toBeUndefined();
      expect(() => preview({ ...edit, piece: back.piece })).toThrow(/anchor changed/);
      expect(() => preview({ ...edit, before: { ...edit.before, index: 2 } })).toThrow(
        /anchor changed/,
      );
      expect(() => preview({ ...edit, along: lengthMm + 1 })).toThrow(/distance/);
      expect(() => preview({ ...edit, inset: 700 })).toThrow();
      const flipped = preview({ ...edit, end: true, along: lengthMm - edit.along });
      expect(
        dist(drawn(flipped.candidate, 'located')[0], drawn(plan.candidate, 'located')[0]),
      ).toBeLessThan(1e-6);
      const position = { ...edit, end: true, along: lengthMm - 130.5, inset: 65 };
      const placed = preview(position);
      expect(() =>
        offsetDraft({ doc, save, locked: new Set([pieceId]) }, right.id, [
          { ...cmd, positions: [position] },
        ]),
      ).toThrow(/Unlock/);
      const secondEdit = positionAnchor(placed.candidate, pieceId, edit.id)!.edit;
      const repeated = offsetDraft({ doc, save }, right.id, [
        { ...cmd, positions: [position, { ...secondEdit, inset: 70 }] },
      ])!;
      expect(positionAnchor(repeated.candidate, pieceId, edit.id)!.edit.inset).toBe(70);
      expect(() =>
        offsetDraft({ doc, save }, right.id, [{ ...cmd, positions: [position, position] }]),
      ).toThrow(/anchor changed/);
      check(placed.candidate, true);
      expect(store).toEqual(initial);
      history.keep(placed, [{ ...cmd, positions: [position] }], [], 0, undefined, {
        drawing: 'located',
        zoom: true,
      });
      const session = edgeHistory({ doc: readShirtSizeState(raw), save }, right.id).restore();
      expect(session.drawing).toBe('located');
      expect(session.zoom).toBe(true);
      check(session.draft!.candidate, true);
      history.clear();
      session.draft!.apply();
      expect(readSizeRangeEdits(owner)).toEqual({ L: { independent: true } });
      expect(store.has(patternMarksKey(owner))).toBe(false);
      check(readShirtSizeState(raw).fixture, true);
      undo!();
      expect(store).toEqual(initial);
      redo!();
      check(readShirtSizeState(raw).fixture, true);
      async function reopen() {
        const { blob } = await makeShirtProjectDownload(owner, original, {
          placements: owner.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
            pieceId,
            sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
            translationM: positionM,
            rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          })),
          gradingRules: files.rul,
          editable: { geometry: readShirtSizeState(owner).geometry, edits: {}, seams: [] },
          collectSizeRange: () => collectSizeRange(files, owner),
        });
        // Reopen without the editor's saved L, so a missing archive entry fails.
        store.clear();
        const copy = await readShirtProjectArchive(new File([blob], 'side-seam.zip'));
        if (!('file' in copy.document)) throw Error('Missing archived DXF');
        for (const [k, v] of copy.sizeEntries) store.set(k, JSON.stringify(v));
        return readShirtSizeState((await readShirtPatternSource(copy.document, 'L')).fixture)
          .fixture;
      }
      const previousStore = new Map(store);
      check(await reopen(), true);
      console.log(
        'Reopened L from M project ZIP with pocket, translated shape and stitch bindings',
      );
      store.clear();
      previousStore.forEach((value, k) => store.set(k, value));
      undo!();
      expect(store).toEqual(initial);
      history.keep(unchanged, [{ ...cmd, positions: [keepCorner] }], [], 0);
      const cutDraft = edgeHistory({ doc: readShirtSizeState(raw), save }, right.id).restore();
      history.clear();
      cutDraft.draft!.apply();
      expect(positionAnchor(readShirtSizeState(raw).fixture, pieceId, edit.id)!.boundary).toBe(
        'cut',
      );
      undo!();
      expect(store).toEqual(initial);
      redo!();
      const reopened = await reopen();
      const restored = positionAnchor(
        reopened,
        pieceId,
        edit.id,
        seamEdges(reopened, right.id)[0],
      )!;
      expect(restored.edit.before).toEqual(swapped.edit.before);
      expect(restored.alternative?.boundary).toBe('stitching');
      for (const id of [edit.id, linkedStitch.id, pocket.id, stitch.id]) {
        const prior = drawn(unchanged.candidate, id);
        const current = drawn(reopened, id);
        expect(current).toHaveLength(prior.length);
        current.forEach((point, i) => expect(dist(point, prior[i])).toBeLessThan(1e-6));
      }
      console.log(
        'Reopened L from M ZIP with cut reference, same pocket, topstitch and separate guide.',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  },
  180000,
);
