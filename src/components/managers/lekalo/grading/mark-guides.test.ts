import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi, afterEach } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState } from '../size-range';
import { applyShirtDrawnMarks, toPieceFraction, type PatternMark } from '../pattern-marks';
import {
  makeShirtProjectDownload,
  parseShirtProject,
  readShirtProjectArchive,
  type ShirtProjectState,
} from '../export-project';
import { readPieceGrading } from './operations';
import { gradeScene } from './view';
import { gradeArtwork } from './layers';
import { markPreview, markOverlay } from './marks';
import { drawingId, followDrawing, frontGuideRule, guidePosition } from './mark-guides';
import { rigidLine } from './internal';
import { keepGradedLines } from './measured-rules';
import { preserveGradeDrawing } from './internal-frame';
import {
  applyWorkspacePattern,
  readWorkspacePattern,
  workspacePatternKey,
  workspacePatternSchema,
  withWorkspaceBoundary,
} from '../workspace-pieces';
import { boundaryReferenceOptions } from '../point-line-binding';
import { materialMotion } from '../contour-stitch';
import { moveStations } from '../contour-geometry';
import { applyShirtPieceEdits, shirtPieceDimensions } from '../piece-edits';
import { saveContourChange } from './contour-change';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());
it.skipIf(!source || !rules || !existsSync(rules))(
  'grades one measured pocket on two real fronts without overwriting an exception, through ZIP',
  async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const input = await readShirtPatternSource(files, 'M');
    const doc = readShirtSizeState(input.fixture);
    const pieceId = 'FP_R';
    const piece = doc.fixture.pieces.find((p) => p.pieceId === pieceId)!;
    const model = readPieceGrading(doc.fixture, doc.geometry, pieceId);
    const scene = gradeScene(model);
    const p = {
      ...frontGuideRule(scene, piece.sourceCenterMm, 'neck')!,
      across: -140.5,
      down: 270,
    };
    const { at } = guidePosition(scene, 'M', p);
    const xy = (x: number, y: number) => toPieceFraction(piece, { x: at.x + x, y: at.y + y });
    const pocket: PatternMark = {
      id: 'pocket',
      text: 'Pocket',
      pieceId,
      mode: 'polygon',
      points: [xy(0, 0), xy(-70, 0), xy(-70, -85), xy(0, -85)],
    };
    const drawing = applyShirtDrawnMarks(doc.fixture, [pocket]);
    const art = gradeArtwork(drawing, pieceId, 'M');
    const index = art.get('M')!.features!.internal.findIndex((m) => m.label === 'Pocket');
    expect(index).toBeGreaterThanOrEqual(0);
    const selection = { kind: 'internal' as const, size: 'L', index };
    const shape = { ...rigidLine, pivot: 'first' as const };
    const apply = (m: typeof model, additional = ['S']) =>
      markPreview(
        m,
        gradeScene(m),
        art,
        selection,
        p,
        undefined,
        shape,
        undefined,
        undefined,
        additional,
      );
    const batch = apply(model);
    const updated = readPieceGrading(doc.fixture, batch.state, pieceId);
    expect(updated.sheet.marks?.map((m) => m.size)).toEqual(['L', 'S']);
    expect(() => apply(updated)).toThrow(/Has rule/);
    expect(() => apply(model, ['M'])).toThrow(/Source/);
    expect(() => apply(model, ['S', 'S'])).toThrow(/distinct/);
    expect(() => apply({ ...model, sheet: { ...model.sheet, locked: ['S'] } })).toThrow(/Locked/);
    expect(() => apply({ ...model, stale: new Set(['S']) })).toThrow(/Check cut/);
    expect(() =>
      markPreview(model, scene, art, selection, p, 0, shape, undefined, undefined, ['S']),
    ).toThrow(/replacement/);
    expect(model.sheet.marks ?? []).toEqual([]);
    const shift = applyShirtDrawnMarks(doc.fixture, [
      { ...pocket, points: [xy(0, -10), xy(-70, -10), xy(-70, -95), xy(0, -95)] },
    ]);
    const revised = keepGradedLines(updated, drawing, shift);
    const rebased = readPieceGrading(doc.fixture, revised, pieceId);
    const check = markOverlay(gradeScene(rebased), gradeArtwork(shift, pieceId, 'M'));
    expect(check.errors.size).toBe(0);
    expect(check.review.size).toBe(2);
    for (const [rule, r] of check.review)
      expect(dist(r.at, guidePosition(scene, rule.size, p).at)).toBeLessThan(1e-6);
    expect(() =>
      keepGradedLines({ ...updated, sheet: { ...updated.sheet, locked: ['S'] } }, drawing, shift),
    ).toThrow(/Unlock S/);
    const distorted = applyShirtDrawnMarks(doc.fixture, [
      { ...pocket, points: [xy(0, 0), xy(-71, 0), xy(-70, -85), xy(0, -85)] },
    ]);
    expect(() => keepGradedLines(updated, drawing, distorted)).toThrow(/would alter/);
    // The same corner can also move as a consequence of an outer-contour edit.
    const vertex = (id: string) => scene.rows.get('M')!.ring.bindings.get(id)!;
    const cut = boundaryReferenceOptions(doc.fixture, pieceId)
      .map((o) => o.reference)
      .filter((r) => r.role === 'cut-boundary');
    const edge = cut.find(
      (r) => [r.from, r.to].includes(vertex(p.start)) && [r.from, r.to].includes(vertex(p.end)),
    )!;
    const shoulder = cut.find(
      (r) =>
        [r.from, r.to].includes(vertex(p.shoulder)) && ![r.from, r.to].includes(vertex(p.start)),
    )!;
    const linked: PatternMark = {
      ...pocket,
      pointBindings: [
        {
          index: 0,
          station: { unit: 'mm', value: 0 },
          reference: edge,
          translate: true,
          offsetMm: p.across,
          level: {
            reference: shoulder,
            dropMm: p.down,
            end: shoulder.to === vertex(p.shoulder) ? true : undefined,
          },
        },
      ],
    };
    const before = applyShirtDrawnMarks(doc.fixture, [linked]);
    // Measure the selected end rather than the centre of a rotated line in L.
    const guide: PatternMark = {
      id: 'guide',
      pieceId,
      mode: 'line',
      points: [xy(0, -10), xy(40, -10)],
      pointBindings: [
        {
          index: 1,
          translate: true,
          direction: 'parallel',
          offsetMm: 20,
          reference: { kind: 'mark', markId: 'rail' },
          station: { unit: 'mm', value: 60 },
        },
      ],
    };
    const rail: PatternMark = {
      id: 'rail',
      pieceId,
      mode: 'line',
      points: [xy(-40, 80), xy(-40, -80)],
    };
    const withGuide = applyShirtDrawnMarks(doc.fixture, [rail, guide]);
    const lines = gradeArtwork(withGuide, pieceId, 'M');
    const slot = lines.get('M')!.features!.internal.findIndex((m) => drawingId(m) === 'guide');
    const directed = markPreview(
      model,
      scene,
      lines,
      { ...selection, index: slot },
      { mode: 'xy', offset: { x: 0, y: 0 } },
      undefined,
      { ...rigidLine, angle: 15 },
    );
    const directScene = gradeScene(readPieceGrading(doc.fixture, directed.state, pieceId));
    const display = markOverlay(directScene, lines);
    for (const size of ['M', 'L']) {
      const actual = followDrawing(directScene, withGuide, lines, display.review, size, 'guide');
      const rendered = display.artwork
        .get(size)!
        .features!.internal.find((m) => drawingId(m) === 'guide')!;
      expect(actual?.at).toEqual(rendered.pts[1]);
      expect(dist(rendered.pts[0]!, rendered.pts[1]!)).toBeCloseTo(40, 6);
    }
    expect(followDrawing(directScene, withGuide, lines, display.review, 'S', 'guide')?.status).toBe(
      'missing',
    );
    expect(
      followDrawing(directScene, withGuide, lines, display.review, 'M', 'rail'),
    ).toBeUndefined();
    const linkedArt = gradeArtwork(before, pieceId, 'M');
    const savedScene = gradeScene(updated);
    const overlay = markOverlay(savedScene, linkedArt);
    const follow = (size: string) =>
      followDrawing(savedScene, before, linkedArt, overlay.review, size, linked.id);
    expect(follow('M')).toMatchObject({ status: 'source', name: 'Pocket', at });
    for (const size of ['L', 'S']) {
      expect(follow(size)).toMatchObject({
        status: 'graded',
        index,
        at: guidePosition(scene, size, p).at,
      });
      expect(
        overlay.artwork.get(size)?.features?.internal.some((l) => drawingId(l) === linked.id),
      ).toBe(true);
    }
    expect(follow('XS')?.status).toBe('missing');
    expect(follow('XS')?.at).toBeUndefined();
    expect(followDrawing(savedScene, before, linkedArt, new Map(), 'S', linked.id)?.status).toBe(
      'invalid',
    );
    expect(
      followDrawing(savedScene, before, linkedArt, overlay.review, 'S', 'Pocket'),
    ).toBeUndefined();
    const ambiguous = new Map(linkedArt);
    const sourceArt = ambiguous.get('M')!;
    const features = sourceArt.features!;
    ambiguous.set('M', {
      ...sourceArt,
      features: { ...features, internal: [...features.internal, features.internal[index]] },
    });
    expect(
      followDrawing(savedScene, before, ambiguous, overlay.review, 'S', linked.id),
    ).toBeUndefined();
    const move = materialMotion(
      doc.fixture,
      pieceId,
      moveStations(
        piece.contours[0].vertices,
        [vertex(p.shoulder)],
        { x: 0, y: -2 },
        { before: 65, after: 65 },
      ),
    );
    const edited = applyShirtPieceEdits(doc.fixture, {
      [pieceId]: { name: pieceId, ...shirtPieceDimensions(piece), moves: [move] },
    });
    const state = saveContourChange(doc.fixture, batch.state, edited, pieceId);
    const next = applyWorkspacePattern(input.fixture, state);
    const adjusted = preserveGradeDrawing(doc.fixture, next, [linked], []);
    const candidate = applyShirtDrawnMarks(next, adjusted.marks);
    const after = keepGradedLines(
      updated,
      before,
      candidate,
      readPieceGrading(next, state, pieceId),
    );
    const outline = readPieceGrading(next, after, pieceId);
    const resultArt = gradeArtwork(candidate, pieceId, 'M');
    const moved = resultArt.get('M')!.features!.internal[index].pts[0];
    expect(moved.y - at.y).toBeCloseTo(-2, 6);
    const targets = markOverlay(gradeScene(outline), resultArt);
    expect(targets.errors.size).toBe(0);
    expect(targets.review.size).toBe(2);
    for (const [rule, r] of targets.review)
      expect(dist(r.at, guidePosition(scene, rule.size, p).at)).toBeLessThan(1e-6);
    expect(after.boundaryEdits).toEqual(state.boundaryEdits);
    const stateToSave: ShirtProjectState = {
      placements: drawing.pieces.map(
        ({ pieceId, positionM, sourceCenterMm }) =>
          ({
            pieceId,
            sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
            translationM: positionM,
            rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          }) satisfies ShirtProjectState['placements'][number],
      ),
      gradingRules: files.rul,
      patternMarks: [pocket],
      editable: { geometry: batch.state, edits: {}, seams: [] },
    };
    const { blob } = await makeShirtProjectDownload(drawing, input.source, stateToSave);
    const { project, document } = await readShirtProjectArchive(new File([blob], 'shirt.zip'));
    const backup = await makeShirtProjectDownload(drawing, input.source, stateToSave, 'recovery');
    const copy = await readShirtProjectArchive(new File([backup.blob], 'backup.zip'));
    expect(copy.project.editable).toEqual(project.editable);
    expect(copy.project.patternMarks).toEqual(project.patternMarks);
    expect(copy.project.gradingRules).toEqual(project.gradingRules);
    expect(copy.project.source).toEqual(project.source);
    expect(
      unzipSync(new Uint8Array(await backup.blob.arrayBuffer()))['patterns/current.dxf'],
    ).toBeUndefined();
    if (!('file' in document)) throw Error('Missing source');
    const restored = await readShirtPatternSource(document, 'M');
    const savedGeometry = project.editable!.geometry;
    // A newer position rule can arrive in an otherwise familiar v1 archive.
    // Loading just its known fields would change the next edit silently.
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(entries['patterns/current.dxf']).toBeDefined();
    const snapshot = JSON.parse(strFromU8(entries['project.json']));
    expect(snapshot.requiredFeatures).toEqual(['grade-rules', 'size-range']);
    expect(snapshot.editable.sizeRange.construction.length).toBeGreaterThan(0);
    const legacy = structuredClone(snapshot);
    delete legacy.editable.sizeRange;
    delete legacy.requiredFeatures;
    expect(parseShirtProject(legacy).editable?.geometry.grading).toEqual(savedGeometry.grading);
    const newFormat = structuredClone(snapshot);
    newFormat.editable.geometry.contourConstraints = [{ pieceId, followStitching: true }];
    entries['project.json'] = strToU8(JSON.stringify(newFormat));
    const newerCut = new File([Uint8Array.from(zipSync(entries))], 'updated-cut.zip');
    await expect(readShirtProjectArchive(newerCut).then(() => true)).rejects.toThrow(
      /version that saved it/i,
    );
    const front = snapshot.editable.geometry.grading.sheets.find(
      (s: { pieceId: string }) => s.pieceId === pieceId,
    );
    front.marks[0].placement.followStitching = true;
    entries['project.json'] = strToU8(JSON.stringify(snapshot));
    const future = new File([Uint8Array.from(zipSync(entries))], 'future.zip');
    await expect(readShirtProjectArchive(future).then(() => true)).rejects.toThrow(
      /unsupported grading/i,
    );
    const raw = JSON.stringify(snapshot.editable.geometry);
    const setItem = vi.fn(),
      removeItem = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === workspacePatternKey(restored.fixture) ? raw : null),
      setItem,
      removeItem,
    });
    expect(() => readWorkspacePattern(restored.fixture)).toThrow(/grading version/);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    const contour = restored.fixture.tableProjection.pieces
      .find((x) => x.pieceId === pieceId)!
      .contours.find((x) => x.role === 'cut-boundary')!;
    const rewritten = withWorkspaceBoundary(
      workspacePatternSchema.parse(savedGeometry),
      restored.fixture,
      {
        pieceId,
        role: 'cut-boundary',
        points: contour.vertices.map((v) => v.pointMm),
        vertexIds: contour.vertices.map((v) => v.vertexId),
      },
    );
    expect(workspacePatternSchema.parse(JSON.parse(JSON.stringify(rewritten))).grading).toEqual(
      savedGeometry.grading,
    );
    const corrupted = JSON.parse(JSON.stringify(savedGeometry));
    const assignment = corrupted.grading.sheets.find(
      (s: { pieceId: string }) => s.pieceId === pieceId,
    ).marks[0].placement;
    assignment.shoulder = assignment.start;
    expect(workspacePatternSchema.safeParse(corrupted).success).toBe(false);
    const reopened = readPieceGrading(restored.fixture, project.editable!.geometry, pieceId);
    const saved = gradeScene(reopened);
    const result = markOverlay(
      saved,
      gradeArtwork(applyShirtDrawnMarks(restored.fixture, project.patternMarks!), pieceId, 'M'),
    );
    expect(result.errors.size).toBe(0);
    expect(result.review.size).toBe(2);
    for (const [rule, r] of result.review) {
      const ref = guidePosition(saved, rule.size, p);
      expect(r.at.x - ref.base.x).toBeCloseTo(-140.5, 6);
      expect(ref.shoulder.y - r.at.y).toBeCloseTo(270, 6);
      const line = result.artwork
        .get(rule.size)!
        .features!.internal.find((m) => m.label === 'Pocket')!;
      expect(dist(line.pts[0]!, r.at)).toBeLessThan(1e-6);
      expect(dist(line.pts[1]!, r.at)).toBeCloseTo(70, 6);
    }
  },
);
