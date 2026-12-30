import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState, projectShirtSizeChest } from '../size-range';
import { shirtConstructionFeatures, shirtSeamCheckGeometry } from '../sewing';
import { notchNear } from '../notch-mark-tool';
import { seamChains } from '../seam-chain';
import { piecePreview } from './piece-preview';
import { frontLandmarks, labelledEdge, gradeFrontLabels, stationOrigin } from './front-landmarks';
import { boundaryReferenceOptions, type PointLineBinding } from '../point-line-binding';
import { readPieceGrading } from './operations';
import { gradeScene, gradeSpan, gradeReadings } from './view';
import { frontRulerOrigins, alongRun } from './front-ruler';
import { internalRulers, internalRoute } from './internal-ruler';
import { internalLandmark, landmarkLines, landmarkReview } from './internal-landmark';
import {
  applyShirtDrawnMarks,
  patternMarkControls,
  markPath,
  type PatternMark,
} from '../pattern-marks';
import { preserveGradeDrawing } from './internal-frame';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
  type ShirtProjectState,
} from '../export-project';
import { unstacked } from './stack';
import { gradeArtwork } from './layers';
import { markOverlay, markPreview, pathStation } from './marks';
import { keepGradedNotches } from './measured-rules';
import { pointAlongCut } from './stations';
import { contourRuler, rulerAtNotch } from './contour-ruler';
import { measuredNotch, rulerNotchIssue, rulerReference } from './ruler-notch';
import { moveMeasuredNotch, notchAtReading, openMeasuredNotch } from './measured-notch';
import { locateOnRun } from '../contour-relative';
import { edgeLengthSpan } from '../edge-length';
import { dist, pathOf, project } from 'lib/grade-map/geom';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());
it.skipIf(!source || !rules || !existsSync(rules))(
  'finds front seam landmarks on the source DXF, before and after the L adjustment',
  async () => {
    const write = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: write,
      removeItem: write,
      clear: write,
    });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const rulerLengths = new Map<string, number>();
    const sourceLengths = new Map<string, number>();
    const rawLines = new Map<string, number>();
    const deskLines = new Map<string, number>();
    for (const size of ['S', 'L', 'M', 'XS', 'XL']) {
      const input = await readShirtPatternSource(files, size);
      const doc = readShirtSizeState(input.fixture);
      for (const piece of ['FP_R', 'FP_L']) {
        const art = gradeArtwork(doc.fixture, piece, size).get(size);
        for (const [i, m] of art!.features!.internal.entries())
          rawLines.set([piece, size, i].join('/'), pathOf(m.pts, !!m.closed)!.total);
      }
      if (size === 'M') {
        for (const piece of ['SL_R', 'SL_L']) {
          const scene = gradeScene(readPieceGrading(doc.fixture, doc.geometry, piece));
          const art = gradeArtwork(doc.fixture, piece, 'M');
          expect(
            gradeFrontLabels({ ...scene, fixture: { ...scene.fixture, seams: [] } }, size),
          ).toBeUndefined();
          for (const current of ['XS', 'S', 'M', 'L', 'XL']) {
            const labels = gradeFrontLabels(scene, current);
            const origins = frontRulerOrigins(scene, current, labels, art.get(current)?.sewing);
            console.log(
              piece,
              current,
              labels && [...labels.names.values()],
              origins.map((o) => o.name),
            );
            expect(origins).toHaveLength(4);
            for (const origin of origins.filter((o) => o.name.endsWith('underarm'))) {
              const readings = gradeReadings(scene, origin.id);
              const names = (['before', 'after'] as const).map((side) =>
                labels?.segment(gradeSpan(scene, readings, { side, size: current })!.points),
              );
              console.log(piece, current, origin.id, names);
              expect(origin.id).toBe(
                (piece === 'SL_R') === origin.name.startsWith('Front') ? 'P481' : 'P2',
              );
              expect(names).toContain(origin.name.startsWith('Front') ? 'Front edge' : 'Back edge');
              expect(names).toContain('Sleeve cap part');
              const arc = alongRun(origin[origin.preferred].cut, 60);
              expect(pathOf(arc.points, false)!.total).toBeCloseTo(60, 6);
              const seam = alongRun(origin[origin.preferred].sewing!, 60);
              expect(pathOf(seam.points, false)!.total).toBeCloseTo(60, 6);
              expect(dist(arc.at, seam.at)).toBeGreaterThan(1);
            }
          }
        }
        for (const piece of ['FP_R', 'FP_L']) {
          const candidates = boundaryReferenceOptions(doc.fixture, piece)
            .filter(({ reference }) => reference.role === 'cut-boundary')
            .map(
              ({ reference }): PointLineBinding => ({
                index: 0,
                reference,
                station: { unit: 'mm', value: 100 },
                offsetMm: 0,
              }),
            );
          const side = candidates.find(
            (b) => stationOrigin(doc.fixture, piece, b)?.line === 'Side seam',
          );
          expect(side).toBeDefined();
          expect(stationOrigin(doc.fixture, piece, side)?.from).toBe(
            piece === 'FP_R' ? 'Armhole' : 'Hem',
          );
          expect(stationOrigin(doc.fixture, piece, { ...side!, fromEnd: true })?.from).toBe(
            piece === 'FP_R' ? 'Hem' : 'Armhole',
          );
          expect(stationOrigin({ ...doc.fixture, seams: [] }, piece, side)).toBeUndefined();
          const model = readPieceGrading(doc.fixture, doc.geometry, piece);
          const scene = gradeScene(model);
          const art = gradeArtwork(doc.fixture, piece, 'M');
          const readings = gradeReadings(scene, 'P1');
          for (const current of ['XS', 'S', 'M', 'L', 'XL']) {
            const labels = gradeFrontLabels(scene, current);
            const lines = internalRulers(art.get(current), unstacked, labels);
            console.log(
              'Inside',
              piece,
              current,
              lines.map((l) => [l.name, l.path.total]),
            );
            expect(lines).toHaveLength(2);
            expect(lines.map((l) => l.name)).toEqual([
              '35 mm from front edge',
              '22.5 mm from front edge',
            ]);
            for (const l of lines) {
              const down = internalRoute(l, 'before');
              const up = internalRoute(l, 'after');
              if (current === 'M') {
                const at = alongRun(up, 60).at;
                const mark: PatternMark = {
                  ...internalLandmark(doc.fixture, piece, l, up, 60, at),
                  id: crypto.randomUUID(),
                };
                const link = mark.pointBindings![0]!;
                expect(link.reference.kind).toBe('internal');
                const controls = (fixture: typeof doc.fixture, m = mark) =>
                  patternMarkControls(fixture, m).results[0]?.geometry;
                expect(dist(controls(doc.fixture)!.target, at)).toBeLessThan(1e-6);
                const reorder = (duplicate: boolean) => ({
                  ...doc.fixture,
                  pieceFeatures: new Map(
                    [...doc.fixture.pieceFeatures].map(([key, f]) => [
                      key,
                      {
                        ...f,
                        internal: duplicate
                          ? [...f.internal, ...f.internal]
                          : f.internal.slice().reverse(),
                      },
                    ]),
                  ),
                });
                expect(dist(controls(reorder(false))!.target, at)).toBeLessThan(1e-6);
                expect(controls(reorder(true))).toBeUndefined();
                expect(controls({ ...doc.fixture, sha256: 'other' })).toBeUndefined();
                const marked = applyShirtDrawnMarks(doc.fixture, [mark]);
                const options = landmarkLines(marked, lines);
                const review = landmarkReview(marked, piece, options, unstacked, mark.id);
                expect(review.origin).toBe('from bottom');
                expect(review.distance).toBe(60);
                expect(review.update).toBeUndefined();
                const other = options.find((o) => o.key !== review.key)!;
                const changed = landmarkReview(
                  marked,
                  piece,
                  options,
                  unstacked,
                  mark.id,
                  other.key,
                );
                const updated = changed.update!;
                expect(updated.id).toBe(mark.id);
                expect(updated.points).toEqual(mark.points);
                expect(changed.offsetMm).toBeCloseTo(12.5, 2);
                expect(changed.offsetMm).toBeCloseTo(project(other.line.path, at).d, 7);
                expect(changed.origin).toBe('from bottom');
                expect(dist(controls(reorder(false), updated)!.target, at)).toBeLessThan(1e-6);
                expect(controls(reorder(true), updated)).toBeUndefined();
                expect(() =>
                  landmarkReview(marked, piece, [...options, other], unstacked, mark.id, other.key),
                ).toThrow(/single open/);
                expect(() =>
                  landmarkReview(marked, piece, [other], unstacked, mark.id, other.key),
                ).toThrow(/missing/);
                const moved = applyShirtDrawnMarks(doc.fixture, [updated]);
                expect(() => internalLandmark(moved, piece, l, up, 60, at)).toThrow(
                  /already linked/,
                );
                const rotated = { cos: 0, sin: 1, x: 57, y: 20 };
                const rotatedOptions = landmarkLines(
                  moved,
                  internalRulers(art.get(current), rotated, labels),
                );
                const turned = landmarkReview(moved, piece, rotatedOptions, rotated, mark.id);
                expect(turned.origin).toMatch(/from (left|right)/);
                expect(turned.offset).toMatch(/above|below/);
                expect(dist(turned.geometry.target, at)).toBeLessThan(1e-6);
                expect(pathOf(turned.segment, false)!.total).toBeCloseTo(changed.distance, 6);
                const back = landmarkReview(moved, piece, options, unstacked, mark.id, review.key);
                expect(back.offsetMm).toBeCloseTo(0, 6);
                expect(back.distance).toBeCloseTo(60, 6);
                expect(dist(back.geometry.target, at)).toBeLessThan(1e-6);
                console.log(
                  'Relink',
                  piece,
                  l.name,
                  changed.distance,
                  changed.origin,
                  changed.offsetMm,
                  changed.offset,
                );
                expect(() => internalLandmark(marked, piece, l, up, 60, at)).toThrow(
                  /already linked/,
                );
                if (piece === 'FP_R' && l.index === 1) {
                  const origins = frontRulerOrigins(
                    scene,
                    current,
                    labels,
                    art.get(current)?.sewing,
                  );
                  const front = doc.fixture.pieces.find((p) => p.pieceId === piece)!;
                  const notches = [false, true].map((stitching) => {
                    const start = origins.find(
                      (o) => o.name === (stitching ? 'Underarm' : 'Shoulder tip'),
                    )!;
                    const side =
                      start.before.name === 'Armhole' ? ('before' as const) : ('after' as const);
                    const route = start[side];
                    expect(route.name).toBe('Armhole');
                    const mm = stitching ? 45 : 35;
                    const reading = { side, mm, stitching };
                    const station = alongRun(stitching ? route.sewing! : route.cut, mm).at;
                    const measured = contourRuler(
                      model,
                      doc.fixture,
                      current,
                      origins,
                      start,
                      reading,
                      station,
                    );
                    expect(rulerNotchIssue(marked, piece, measured)).toBeUndefined();
                    const notch = measuredNotch(
                      marked,
                      piece,
                      measured.notchAt!,
                      rulerReference(measured),
                      crypto.randomUUID(),
                    );
                    return { notch, measured, route };
                  });
                  const resized = (scale: number, split: boolean) => {
                    const fixture = doc.fixture;
                    const xy = (p: { x: number; y: number }) => ({
                      x: p.x * scale,
                      y: p.y * scale,
                    });
                    const resizedPiece = structuredClone(front);
                    const vertices = front.contours[0].vertices;
                    const insertAt = vertices.findIndex(
                      (v) => v.vertexId === notches[0]!.measured.ids[0],
                    );
                    const reshaped = vertices.flatMap((v, i) => {
                      const p = xy(v.pointMm);
                      const q = xy(vertices[(i + 1) % vertices.length]!.pointMm);
                      return [
                        { ...v, pointMm: p },
                        ...(!split || i !== insertAt
                          ? []
                          : [
                              {
                                ...v,
                                vertexId: 'inserted-in-arc',
                                pointMm: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 },
                              },
                            ]),
                      ];
                    });
                    resizedPiece.contours[0].vertices.splice(0, vertices.length, ...reshaped);
                    const features = shirtConstructionFeatures(fixture, piece);
                    const tableProjection = structuredClone(fixture.tableProjection);
                    for (const contour of tableProjection.pieces.find((p) => p.pieceId === piece)!
                      .contours)
                      for (const v of contour.vertices) Object.assign(v.pointMm, xy(v.pointMm));
                    return {
                      ...fixture,
                      tableProjection,
                      pieces: fixture.pieces.map((p) => (p === front ? resizedPiece : p)),
                      pieceFeatures: new Map(
                        [...fixture.pieceFeatures].map(([k, f]) => [
                          k,
                          f === features && f.seamAllowance
                            ? {
                                ...f,
                                seamAllowance: {
                                  ...f.seamAllowance,
                                  cut: f.seamAllowance.cut.map(xy),
                                  sewing: f.seamAllowance.sewing.map(xy),
                                },
                              }
                            : f,
                        ]),
                      ),
                    };
                  };
                  const enlarged = resized(1.05, false);
                  const split = resized(1.05, true);
                  for (const { notch, measured, route } of notches) {
                    const { mm, stitching } = measured.reading;
                    const path = pathOf(
                      (stitching ? route.sewing! : route.cut).map((p) => ({
                        x: p.x * 1.05,
                        y: p.y * 1.05,
                      })),
                      false,
                    )!;
                    const old = notchNear(front, measured.notchAt!)!;
                    const previous = project(path, markPath(enlarged, old)[0]!).s;
                    expect(Math.abs(previous - mm)).toBeGreaterThan(1);
                    for (const f of [enlarged, split]) {
                      const at = markPath(f, notch)[0]!;
                      expect(at).toBeDefined();
                      const current = project(path, at).s;
                      console.log(
                        'Armhole 105%',
                        stitching ? 'sewing' : 'cut',
                        f === split ? 'split' : 'original vertices',
                        'by fraction',
                        previous,
                        'fixed',
                        current,
                      );
                      expect(current).toBeCloseTo(mm, 4);
                    }
                    const shortened = resized(0.06, false);
                    expect(markPath(shortened, notch)).toEqual([]);
                    expect(() => preserveGradeDrawing(doc.fixture, shortened, [notch], [])).toThrow(
                      /Check the notch/,
                    );
                  }
                  const patternMarks = [updated, ...notches.map((n) => n.notch)];
                  const drawing = applyShirtDrawnMarks(doc.fixture, patternMarks);
                  const { blob } = await makeShirtProjectDownload(drawing, input.source, {
                    placements: marked.pieces.map(
                      ({ pieceId, positionM, sourceCenterMm }) =>
                        ({
                          pieceId,
                          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
                          translationM: positionM,
                          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
                        }) satisfies ShirtProjectState['placements'][number],
                    ),
                    gradingRules: files.rul,
                    patternMarks,
                    editable: { geometry: doc.geometry, edits: {}, seams: [] },
                  });
                  const rawProject = async (zip: Blob) =>
                    JSON.parse(
                      strFromU8(
                        unzipSync(new Uint8Array(await zip.arrayBuffer()))['project.json']!,
                      ),
                    );
                  const wire = await rawProject(blob);
                  expect(wire.patternMarks[1].notchDistance).toEqual({ from: 'start', mm: 35 });
                  expect(wire.patternMarks[2].notchDistance).toEqual({
                    from: 'stitching-end',
                    mm: 45,
                  });
                  const archive = await readShirtProjectArchive(new File([blob], 'shirt.zip'));
                  const reopened = archive.document;
                  if (!('file' in reopened)) throw Error('Expected DXF source');
                  const restored = await readShirtPatternSource(reopened, 'M');
                  const saved = archive.project.patternMarks![0]!;
                  expect(saved.id).toBe(mark.id);
                  expect(saved.pointBindings).toEqual(updated.pointBindings);
                  expect(dist(controls(restored.fixture, saved)!.target, at)).toBeLessThan(1e-6);
                  const loaded = applyShirtDrawnMarks(
                    restored.fixture,
                    archive.project.patternMarks!,
                  );
                  for (const { notch, measured } of notches) {
                    expect(
                      archive.project.patternMarks!.find((m) => m.id === notch.id)?.notchDistance,
                    ).toEqual(notch.notchDistance);
                    const getStroke = (f: typeof drawing) =>
                      shirtConstructionFeatures(f, piece)!.notches.find(
                        (n) => n.markId === notch.id,
                      )!.seg;
                    expect(getStroke(loaded)).toEqual(getStroke(drawing));
                    expect(dist(getStroke(loaded)[0], measured.notchAt!)).toBeLessThan(1e-5);
                    expect(rulerNotchIssue(loaded, piece, measured)).toContain('already a notch');
                    const matched = notchAtReading(loaded, piece, measured);
                    expect(matched).toBe(notch.id);
                    const picked = openMeasuredNotch(model, loaded, origins, matched!)!;
                    expect(picked.mm).toBe(measured.reading.mm);
                    expect(picked.stitching).toBe(measured.reading.stitching);
                    const start = origins.find((o) => o.id === picked.origin)!;
                    expect(start.name).toBe(picked.stitching ? 'Underarm' : 'Shoulder tip');
                    expect(
                      openMeasuredNotch(
                        model,
                        loaded,
                        origins.filter((o) => o !== start),
                        matched!,
                      ),
                    ).toBeUndefined();
                    const route = start[picked.side];
                    const path = picked.stitching ? route.sewing! : route.cut;
                    const target = contourRuler(
                      model,
                      loaded,
                      current,
                      origins,
                      start,
                      { ...measured.reading, mm: 40 },
                      alongRun(path, 40).at,
                    );
                    const move = moveMeasuredNotch(loaded, piece, picked.mark, target);
                    expect(move.updated.id).toBe(notch.id);
                    expect(move.updated.edges).toEqual(notch.edges);
                    expect(move.updated.notchDistance).toEqual({ ...notch.notchDistance, mm: 40 });
                    const changed = applyShirtDrawnMarks(
                      restored.fixture,
                      archive.project.patternMarks!.map((m) =>
                        m.id === notch.id ? move.updated : m,
                      ),
                    );
                    expect(getStroke(changed)).toEqual(move.stroke);
                    expect(keepGradedNotches(model, loaded, changed, notch.id)).toBe(
                      model.workspace,
                    );
                    const before = gradeArtwork(loaded, piece, 'M');
                    const index = before
                      .get('M')!
                      .features!.notches.findIndex((n) => n.markId === notch.id);
                    const ref = before.get('M')!.features!.notches[index]!;
                    const dests = frontRulerOrigins(
                      scene,
                      'L',
                      gradeFrontLabels(scene, 'L'),
                      before.get('L')?.sewing,
                    );
                    const dest = dests.find((o) => o.name === start.name)!;
                    const end = dests.find(
                      (o) => o.name === (picked.stitching ? 'Shoulder tip' : 'Underarm'),
                    )!;
                    const arm = dest.before.name === 'Armhole' ? dest.before : dest.after;
                    const at = alongRun(arm.cut, 50).at;
                    const ring = scene.rows.get('L')!.ring;
                    const corner = ring.anchors.get(dest.id)!;
                    const station = {
                      mode: 'path',
                      start: dest.id,
                      end: end.id,
                      measure: 'start',
                      value: 50,
                      clockwise: true,
                    } as const;
                    const clockwise = dist(pathStation(ring, station).at, at) < 1e-6;
                    for (const placement of [
                      { mode: 'xy', offset: { x: at.x - ref.at.x, y: at.y - ref.at.y } },
                      {
                        mode: 'point',
                        start: dest.id,
                        offset: { x: at.x - corner.x, y: at.y - corner.y },
                      },
                      { ...station, clockwise },
                    ] as const) {
                      const prior = markPreview(
                        model,
                        scene,
                        before,
                        { kind: 'notches', index, size: 'L' },
                        placement,
                        placement.mode === 'point' ? 0 : undefined,
                      );
                      const linked = readPieceGrading(doc.fixture, prior.state, piece);
                      const nextState = keepGradedNotches(linked, loaded, changed, notch.id);
                      const refreshed = readPieceGrading(doc.fixture, nextState, piece);
                      const newArt = markOverlay(
                        gradeScene(refreshed),
                        gradeArtwork(changed, piece, 'M'),
                      );
                      expect(newArt.errors.size).toBe(0);
                      expect(dist(refreshed.sheet.marks![0].from.at, move.stroke[0])).toBeLessThan(
                        1e-5,
                      );
                      expect(dist(prior.position!.at, at)).toBeLessThan(1e-6);
                      const oldMarks = prior.artwork.get('L')!.features!.notches;
                      const newMarks = newArt.artwork.get('L')!.features!.notches;
                      expect(newMarks.length).toBe(oldMarks.length);
                      oldMarks.forEach((n, i) =>
                        n.seg.forEach((p, j) =>
                          expect(dist(p, newMarks[i].seg[j])).toBeLessThan(1e-6),
                        ),
                      );
                      expect(() =>
                        keepGradedNotches(
                          { ...linked, sheet: { ...linked.sheet, locked: ['L'] } },
                          loaded,
                          changed,
                          notch.id,
                        ),
                      ).toThrow(/linked notch/);
                      expect(() => keepGradedNotches(linked, changed, loaded, notch.id)).toThrow(
                        /linked notch/,
                      );
                    }
                    console.log(
                      'Verified L notch on XY, point replacement and armhole path. Locked and stale rules rejected.',
                    );
                    expect(openMeasuredNotch(model, changed, origins, notch.id)?.mm).toBe(40);
                    expect(() => moveMeasuredNotch(changed, piece, picked.mark, target)).toThrow(
                      /changed/,
                    );
                    const extra = { ...move.updated, id: crypto.randomUUID() };
                    const taken = applyShirtDrawnMarks(restored.fixture, [
                      ...archive.project.patternMarks!,
                      extra,
                    ]);
                    expect(() => moveMeasuredNotch(taken, piece, picked.mark, target)).toThrow(
                      /already a notch/,
                    );
                    expect(() =>
                      moveMeasuredNotch(
                        loaded,
                        piece,
                        picked.mark,
                        notches.find((n) => n.notch.id !== notch.id)!.measured,
                      ),
                    ).toThrow(/starting corner/);
                    expect(openMeasuredNotch(model, loaded, origins, saved.id)).toBeUndefined();
                    console.log(
                      'Reopened measured notch',
                      start.name,
                      picked.mm,
                      'to 40, same ID and stroke. Stale, collision and wrong corner rejected.',
                    );
                  }
                  console.log(
                    'ZIP with both notches at 35 mm on cut, 45 mm on stitching and relinked landmark reopened without drift',
                  );
                  const other = await readShirtPatternSource(files, 'L');
                  const companion = await makeShirtProjectDownload(other.fixture, other.source, {
                    placements: other.fixture.pieces.map(
                      ({ pieceId, positionM, sourceCenterMm }) => ({
                        pieceId,
                        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
                        translationM: positionM,
                        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
                      }),
                    ),
                    gradingRules: files.rul,
                    editable: { geometry: { pieces: [], removed: [] }, edits: {}, seams: [] },
                    collectSizeRange: async () => ({
                      base: 'M',
                      rows: [],
                      construction: [
                        {
                          size: 'M',
                          sha256: input.fixture.sha256,
                          marks: archive.project.patternMarks!,
                        },
                      ],
                    }),
                  });
                  const secondary = await rawProject(companion.blob);
                  expect(secondary.editable.sizeRange.construction[0].marks).toEqual(
                    wire.patternMarks,
                  );
                  const range = await readShirtProjectArchive(
                    new File([companion.blob], 'shirt-l.zip'),
                  );
                  expect(
                    range.sizeEntries.find(([key]) => key.includes('shirt-pattern-marks'))?.[1],
                  ).toEqual(archive.project.patternMarks);
                  console.log(
                    'Reopened L with original M drawing. Both measured notches and internal landmark retained.',
                  );
                  console.log(
                    'DXF and RUL: 60 mm from bottom restored after ZIP import',
                    link.reference,
                    link.fromEnd,
                  );
                }
              }
              expect(down[0].y).toBeGreaterThan(up[0].y);
              expect(dist(alongRun(down, 60).at, alongRun(up, l.path.total - 60).at)).toBeLessThan(
                1e-6,
              );
              deskLines.set([piece, current, l.index].join('/'), l.path.total);
            }
            const origins = frontRulerOrigins(scene, current, labels, art.get(current)?.sewing);
            expect(frontRulerOrigins(scene, current, undefined, art.get(current)?.sewing)).toEqual(
              [],
            );
            expect(
              frontRulerOrigins(scene, current, labels).every(
                (o) => !o.before.sewing && !o.after.sewing,
              ),
            ).toBe(true);
            expect(origins).toHaveLength(6);
            const tip = origins[0];
            const arm = tip[tip.preferred];
            for (const origin of origins)
              for (const route of [origin.before, origin.after]) {
                const via = pointAlongCut(
                  model,
                  current,
                  origin.id,
                  origin.before === route ? 'before' : 'after',
                  60,
                );
                expect(dist(via.at, alongRun(route.cut, 60).at)).toBeLessThan(1e-6);
                for (const [k, p] of [
                  ['cut', route.cut],
                  ['sewing', route.sewing!],
                ] as const) {
                  const key = [piece, current, k, route.name].join('/');
                  const length = pathOf(p, false)!.total;
                  if (current === 'M') {
                    const reading = {
                      side: origin.before === route ? ('before' as const) : ('after' as const),
                      mm: 60,
                      stitching: k === 'sewing',
                    };
                    const at = alongRun(p, 60).at;
                    const link = contourRuler(
                      model,
                      doc.fixture,
                      current,
                      origins,
                      origin,
                      reading,
                      at,
                    );
                    expect((link.fromEnd ? link.end : link.start).name).toBe(origin.name);
                    if (route.name === 'Armhole') {
                      const distance = origin.name === 'Underarm' ? 45 : 60;
                      const selected = { ...reading, mm: distance };
                      const target = alongRun(p, distance).at;
                      const saved = contourRuler(
                        model,
                        doc.fixture,
                        current,
                        origins,
                        origin,
                        selected,
                        target,
                      );
                      expect(saved.notchAt).toBeDefined();
                      expect(rulerNotchIssue(doc.fixture, piece, saved)).toBeUndefined();
                      if (selected.stitching) {
                        expect(
                          rulerNotchIssue(doc.fixture, piece, {
                            ...saved,
                            reading: { ...selected, mm: distance + 1 },
                          }),
                        ).toContain('miss');
                      }
                      const resume = (r: typeof selected) =>
                        rulerAtNotch(model, doc.fixture, origins, origin.id, r, saved.notchAt!);
                      const match = resume(selected);
                      expect(match?.start).toBe(origin.name);
                      expect(dist(match!.trace.at(-1)!, target)).toBeLessThan(1e-6);
                      expect(pathOf(match!.trace, false)?.total).toBeCloseTo(distance, 5);
                      expect(resume({ ...selected, mm: distance + 2 })).toBeUndefined();
                      expect(resume({ ...selected, mm: 9999 })).toBeUndefined();
                      expect(
                        resume({
                          ...selected,
                          side: selected.side === 'before' ? 'after' : 'before',
                        }),
                      ).toBeUndefined();
                      expect(
                        resume({ ...selected, stitching: !selected.stitching }),
                      ).toBeUndefined();
                    }
                    if (reading.stitching && route.name === 'Armhole') {
                      const vertices = doc.fixture.pieces.find((v) => v.pieceId === piece)!
                        .contours[0].vertices;
                      const run = edgeLengthSpan(vertices, link.start.vertex, link.end.vertex)!;
                      const hit = locateOnRun(vertices, run, link.stitch!, link.fromEnd, 60)!;
                      console.log(
                        '60 mm from',
                        piece,
                        origin.name,
                        'on stitching',
                        hit.point,
                        'cut',
                        hit.cut,
                        hit.precise,
                      );
                      const line = link.stitch!;
                      const arc = link.fromEnd ? line.total - 60 : 60;
                      const miss = Math.abs(project(line, hit.cut).s - arc);
                      console.log('Round trip', miss, 'mm');
                      if (origin.name === 'Shoulder tip') {
                        expect(hit.precise).toBe(true);
                        expect(miss).toBeLessThan(0.001);
                      } else {
                        expect(hit.precise).toBe(false);
                        expect(link.notchAt).toBeUndefined();
                        expect(rulerNotchIssue(doc.fixture, piece, link)).toContain('1.14 mm');
                        expect(miss).toBeCloseTo(1.14, 2);
                      }
                    }
                    expect(link.stitch?.total).toBeCloseTo(pathOf(route.sewing!, false)!.total, 6);
                    expect(() =>
                      contourRuler(model, doc.fixture, current, origins, origin, reading, {
                        ...at,
                        x: at.x + 0.01,
                      }),
                    ).toThrow('position changed');
                    expect(() =>
                      contourRuler(model, doc.fixture, 'L', origins, origin, reading, at),
                    ).toThrow('working size');
                  }
                  if (rulerLengths.has(key))
                    expect(rulerLengths.get(key), key).toBeCloseTo(length, 5);
                  rulerLengths.set(key, length);
                }
              }
            expect(arm.name).toBe('Armhole');
            console.log(
              'ruler',
              piece,
              current,
              tip.id,
              tip.preferred,
              arm.sewing?.length,
              art.get(current)?.sewing?.length,
            );
            const viaAnchor = pointAlongCut(model, current, tip.id, tip.preferred, 60);
            const viaEdge = alongRun(arm.cut, 60);
            expect(dist(viaAnchor.at, viaEdge.at)).toBeLessThan(1e-6);
            expect(pathOf(viaEdge.points, false)!.total).toBeCloseTo(60, 6);
            expect(() => alongRun(arm.cut, 500)).toThrow(/ends/);
            expect(arm.sewing).toBeDefined();
            const seam = alongRun(arm.sewing!, 60);
            expect(pathOf(seam.points, false)!.total).toBeCloseTo(60, 6);
            expect(dist(viaEdge.at, seam.at)).toBeGreaterThan(1);
            const adjacent = (['before', 'after'] as const)
              .map((side) => gradeSpan(scene, readings, { side, size: current })!)
              .map((span) => [span.mm, labels?.segment(span.points)]);
            console.log('desk', piece, current, labels && [...labels.names.values()], adjacent);
            expect(labels?.names.size).toBe(6);
            if (piece === 'FP_R')
              expect(adjacent.map((a) => a[1])).toEqual(['Armhole part', 'Side cut']);
          }
        }
      }
      for (const fixture of [
        doc.fixture,
        ...(size === 'L' ? [projectShirtSizeChest(doc, 10, 60).fixture] : []),
      ]) {
        for (const piece of ['FP_R', 'FP_L']) {
          const drawing = piecePreview(fixture, piece)!;

          for (const stitching of [false, true]) {
            const ring = stitching ? drawing.sewing! : drawing.cut;
            const points = frontLandmarks(fixture, piece, ring, stitching);
            if (fixture === doc.fixture)
              for (const edge of points!.edges) {
                const key = [
                  piece,
                  size,
                  stitching ? 'sewing' : 'cut',
                  edge.name === 'Side seam' ? 'Side cut' : edge.name,
                ].join('/');
                sourceLengths.set(key, pathOf(edge.points, false)!.total);
              }
            const detail = [
              size,
              piece,
              stitching ? 'sewing' : 'cut',
              points?.edges.map((e) => e.name).join('/'),
            ].join(' ');
            console.log(detail, points?.shoulder, points?.hem);
            expect(points?.shoulder, detail).toBeDefined();
            expect(points?.hem, detail).toBeDefined();
            const sideFor = (name: string) => {
              const seam = fixture.seams.find((s) => s.name === name)!;
              const sides = stitching
                ? shirtSeamCheckGeometry(fixture, seam)!.sides
                : seamChains(seam);
              return sides.flat().find((s) => s.pieceId === piece)!.samples;
            };
            const hand = piece === 'FP_R' ? 'Right' : 'Left';
            const shoulder = sideFor(hand + ' shoulder');
            const side = sideFor(hand + ' side');
            expect(points?.shoulder).toEqual(hand === 'Right' ? shoulder.at(-1) : shoulder[0]);
            expect(labelledEdge(points?.edges, side)).toBe('Side seam');
            expect(labelledEdge(points?.edges, [...shoulder].reverse())).toBe('Shoulder');
            const hem = points!.hem!;
            const bottom = hand === 'Right' ? side.at(-1)! : side[0];
            expect(Math.abs(bottom.y - hem.y)).toBeLessThan(0.1);
            expect(Math.abs(bottom.x - hem.x)).toBeGreaterThan(200);
            expect(frontLandmarks(fixture, piece, [...ring].reverse(), stitching)?.hem).toEqual(
              hem,
            );
            expect(
              frontLandmarks(fixture, piece, [...ring.slice(8), ...ring.slice(0, 8)], stitching)
                ?.shoulder,
            ).toEqual(points?.shoulder);
            expect(
              frontLandmarks({ ...fixture, seams: [] }, piece, ring, stitching)?.shoulder,
            ).toBeUndefined();
            expect(
              frontLandmarks(
                { ...fixture, seams: fixture.seams.filter((s) => s.name !== hand + ' side') },
                piece,
                ring,
                stitching,
              )?.hem,
            ).toBeUndefined();
          }
        }
      }
    }
    expect(sourceLengths.size).toBe(120);
    expect(deskLines.size).toBe(20);
    expect(rawLines.size).toBe(20);
    for (const [key, mm] of rawLines) expect(deskLines.get(key), key).toBeCloseTo(mm, 2);
    for (const [key, mm] of sourceLengths) expect(rulerLengths.get(key), key).toBeCloseTo(mm, 2);
    console.log('Desk vs native size DXF lengths, cut and stitching', sourceLengths.size);
    expect(write).not.toHaveBeenCalled();
  },
);
