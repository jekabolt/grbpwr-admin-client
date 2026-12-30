import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { it, expect, vi } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState } from '../size-range';
import { applyWorkspacePattern } from '../workspace-pieces';
import { applyShirtDrawnMarks } from '../pattern-marks';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
  type ShirtProjectState,
} from '../export-project';
import { applyShirtPieceEdits, shirtPieceDimensions } from '../piece-edits';
import { materialMotion, stitchStations } from '../contour-stitch';
import { moveStations } from '../contour-geometry';
import { readPieceGrading } from './operations';
import { gradeScene } from './view';
import { gradeArtwork } from './layers';
import { markOverlay, markPreview, pathStation } from './marks';
import { gradeFrontLabels } from './front-landmarks';
import { frontRulerOrigins, alongRun } from './front-ruler';
import { contourRuler, stitchCorner } from './contour-ruler';
import { measuredNotch, rulerReference } from './ruler-notch';
import { assertContourPreview, saveContourChange } from './contour-change';
import { keepContourNotches } from './measured-rules';
import { workingAllowance } from './contour-allowance';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
it.skipIf(!source || !rules || !existsSync(rules)).each([0, 2, -1])(
  'keeps linked L notches after moving both armhole ends in M, changing the allowance by %i mm and reopening',
  async (delta) => {
    const write = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: write,
      removeItem: write,
      clear: write,
    });
    try {
      const file = async (path: string) =>
        new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
      const files = { file: await file(source!), rul: await file(rules!) };
      const raw = await readShirtPatternSource(files, 'M');
      const doc = readShirtSizeState(raw.fixture);
      const id = 'FP_R';
      const base = doc.fixture;
      const piece = base.pieces.find((p) => p.pieceId === id)!;
      const model = readPieceGrading(base, doc.geometry, id);
      const scene = gradeScene(model);
      const art = (f: typeof base) => gradeArtwork(f, id, 'M');
      const corners = (size: string) =>
        frontRulerOrigins(scene, size, gradeFrontLabels(scene, size), art(base).get(size)?.sewing);
      const origins = corners('M');
      const lines = ['Shoulder tip', 'Underarm'].map((name, i) => {
        const start = origins.find((o) => o.name === name)!;
        const side = start.before.name === 'Armhole' ? 'before' : 'after';
        const route = start[side],
          mm = i ? 45 : 35;
        const path = i ? route.sewing! : route.cut;
        return contourRuler(
          model,
          base,
          'M',
          origins,
          start,
          { side, mm, stitching: !!i },
          alongRun(path, mm).at,
        );
      });
      const marks = lines.map((line) =>
        measuredNotch(base, id, line.notchAt!, rulerReference(line), crypto.randomUUID()),
      );
      const draw = (fixture: typeof base) => applyShirtDrawnMarks(fixture, marks);
      const before = draw(base);
      const features = art(before);
      let state = doc.geometry;
      for (const [i, mark] of marks.entries()) {
        const from = features.get('M')!.features!.notches.findIndex((n) => n.markId === mark.id);
        const target = corners('L').find((o) => o.name === (i ? 'Underarm' : 'Shoulder tip'))!;
        const opposite = corners('L').find((o) => o.name === (i ? 'Shoulder tip' : 'Underarm'))!;
        const run = target.before.name === 'Armhole' ? target.before : target.after;
        const at = alongRun(run.cut, 50).at;
        const prior = readPieceGrading(base, state, id);
        const path = {
          mode: 'path',
          start: target.id,
          end: opposite.id,
          measure: 'start',
          value: 50,
          clockwise: true,
        } as const;
        const clockwise = dist(pathStation(scene.rows.get('L')!.ring, path).at, at) < 1e-6;
        const placement = i
          ? { ...path, clockwise }
          : {
              mode: 'xy' as const,
              offset: { x: at.x - lines[i]!.notchAt!.x, y: at.y - lines[i]!.notchAt!.y },
            };
        state = markPreview(
          prior,
          gradeScene(prior),
          features,
          { kind: 'notches', size: 'L', index: from },
          placement,
          i ? 0 : undefined,
        ).state;
      }
      const prior = readPieceGrading(base, state, id);
      const old = markOverlay(gradeScene(prior), features);
      expect(old.errors.size).toBe(0);
      const stations = stitchStations(base, piece)!;
      const cut = piece.contours[0].vertices;
      const keys = lines.map(
        (line) =>
          stitchCorner(line, (line.fromEnd ? line.end : line.start).vertex, stations, cut)!
            .vertexId,
      );
      const move = materialMotion(
        base,
        id,
        moveStations(stations, keys, { x: 0, y: -2 }, { before: 100, after: 100 }),
      );
      let edited = applyShirtPieceEdits(base, {
        [id]: { name: id, ...shirtPieceDimensions(piece), moves: [move] },
      });
      if (delta) {
        const [line] = lines;
        const edge = workingAllowance(edited, id, {
          start: line.start.vertex,
          end: line.end.vertex,
        });
        expect(edge.current.max - edge.current.min).toBeGreaterThan(0.1);
        const change = edge.change(delta);
        expect(() => edge.verify(edited, change.outline)).toThrow(/preview/);
        expect(() => edge.change(-20)).toThrow(/above 0/);
        expect(change.result.min - edge.current.min).toBeCloseTo(delta, 1);
        expect(change.result.max - edge.current.max).toBeCloseTo(delta, 1);
        const width = materialMotion(edited, id, change.move);
        expect(width.stitch?.offsets).toEqual([]);
        edited = applyShirtPieceEdits(base, {
          [id]: { name: id, ...shirtPieceDimensions(piece), moves: [move, width] },
        });
        edge.verify(edited, change.outline);
      }
      const changed = saveContourChange(base, state, edited, id);
      const projected = applyWorkspacePattern(raw.fixture, changed);
      assertContourPreview(edited, projected);
      const candidate = draw(projected);
      const updated = readPieceGrading(projected, changed, id);
      // Reusing a slot for a different stroke must not silently take over its rules.
      const replaced = applyShirtDrawnMarks(projected, [
        marks[0]!,
        { ...marks[1]!, id: crypto.randomUUID() },
      ]);
      expect(() => keepContourNotches(prior, before, updated, replaced)).toThrow(/linked notch/);
      expect(() => keepContourNotches(prior, before, updated, projected)).toThrow(/selected mark/);
      const next = keepContourNotches(prior, before, updated, candidate);
      expect(keepContourNotches(prior, before, prior, before)).toBe(state);
      expect(() =>
        keepContourNotches(
          prior,
          before,
          { ...updated, sheet: { ...updated.sheet, locked: ['L'] } },
          candidate,
        ),
      ).toThrow(/Unlock L/);
      expect(() => keepContourNotches(prior, candidate, updated, before)).toThrow(/linked notch/);
      expect(() =>
        keepContourNotches(prior, before, { ...updated, stale: new Set(['L']) }, candidate),
      ).toThrow(/linked notch/);
      const verify = (working: typeof base, drawing: typeof base, workspace: typeof state) => {
        const after = readPieceGrading(working, workspace, id);
        const result = markOverlay(gradeScene(after), art(drawing));
        expect([...result.errors.values()]).toEqual([]);
        const moved = art(drawing).get('M')!.features!.notches;
        for (const [i, m] of marks.entries()) {
          const n = moved.find((n) => n.markId === m.id)!;
          expect(dist(n.at, lines[i]!.notchAt!)).toBeGreaterThan(0.1);
          const rule = after.sheet.marks!.find((r) => r.from.markId === m.id)!;
          expect(rule.from.segment).toEqual(n.seg);
          expect(rule.placement.mode).toBe(i ? 'path' : 'xy');
        }
        for (const size of ['XS', 'S', 'L', 'XL']) {
          const a = old.artwork.get(size)!.features!.notches,
            b = result.artwork.get(size)!.features!.notches;
          expect(b.length).toBe(a.length);
          for (const [i, n] of a.entries()) {
            expect(b[i]!.markId).toBe(n.markId);
            n.seg.forEach((p, j) => expect(dist(b[i]!.seg[j]!, p)).toBeLessThan(1e-6));
          }
          expect(after.rings.get(size)!.outline).toEqual(prior.rings.get(size)!.outline);
        }
      };
      verify(projected, candidate, next);
      const { blob } = await makeShirtProjectDownload(candidate, raw.source, {
        placements: base.pieces.map(
          ({ pieceId, positionM, sourceCenterMm }) =>
            ({
              pieceId,
              sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
              translationM: positionM,
              rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
            }) satisfies ShirtProjectState['placements'][number],
        ),
        gradingRules: files.rul,
        patternMarks: marks,
        editable: { geometry: next, edits: {}, seams: [] },
      });
      const saved = await readShirtProjectArchive(new File([blob], 'armhole.zip'));
      if (!('file' in saved.document)) throw Error('Missing archived DXF');
      const restored = await readShirtPatternSource(saved.document, 'M');
      const working = applyWorkspacePattern(restored.fixture, saved.editable.geometry);
      assertContourPreview(edited, working);
      const drawing = applyShirtDrawnMarks(working, saved.project.patternMarks!);
      verify(working, drawing, saved.editable.geometry);
      expect(write).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  },
  120000,
);
