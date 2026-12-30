import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState } from '../size-range';
import { readShirtChest, chestPomId } from '../chest-adjustment';
import { stationAnchor } from '../desk-measures';
import { edgeMeasures, finishMeasure, readEdgeMeasure, edgeAnchor } from './edge-measure';
import { FitHistory, fitConditions, patternVersion } from './fit-history';
import { previewSeamOffset, seamEdges } from './seam-offset';
const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rules || !existsSync(rules))(
  'follows measurements and real stitching stations in an independent L, without saving a preview',
  async () => {
    const write = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: write, removeItem: write });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const base = readShirtSizeState((await readShirtPatternSource(files, 'M')).fixture);
    const doc = readShirtSizeState((await readShirtPatternSource(files, 'L')).fixture);
    const f = doc.fixture;
    const right = f.seams.find((s) => s.name === 'Right side')!;
    const edges = seamEdges(f, right.id);
    const book = {
      owner: base.fixture,
      poms: base.poms,
      spec: { extraSizes: [] },
      series: { sizes: f.sizeOptions, base: 'M', locked: [] },
    };
    const labels = edgeMeasures(
      book,
      doc.poms,
      edges.map((e) => e.piece),
    );
    const move = previewSeamOffset({ doc, save: write }, right.id, 0, 'stitch', 5);
    const next = move.candidate;
    expect(patternVersion(f) === patternVersion(next)).toBe(false);
    expect(patternVersion(f) === patternVersion(base.fixture)).toBe(false);
    expect(patternVersion(f) === patternVersion({ ...f, gradeSource: next })).toBe(true);
    const history = new FitHistory();
    const version = {
      pattern: patternVersion(f),
      conditions: fitConditions('body', 'pose', {
        cotton: 'fabric',
        materialId: 'cotton',
        buttoned: true,
        useDefaultTorso: true,
      }),
    };
    history.pin({ size: 'S', fixture: f });
    expect(history.reference).toBeUndefined();
    history.pin({ size: 'L', fixture: f });
    const frame = {
      positionsM: new Float32Array(),
      frame: 1,
      maximumSeamGapMm: 0,
      skippedNotches: [],
      pieces: [],
    };
    history.save(version, frame);
    history.save(version, { ...frame, frame: 2 });
    expect(history.find(version, true)?.snapshot.frame).toBe(1);
    expect(history.find(version)?.snapshot.frame).toBe(2);
    for (let i = 0; i < 5; i++)
      history.save({ ...version, conditions: { ...version.conditions, pose: String(i) } }, frame);
    expect(history.find(version, true)?.snapshot.frame).toBe(1);
    expect(history.find(version)?.snapshot.frame).toBe(1);
    expect(history.find({ ...version, pattern: patternVersion(next) }, true)).toBeUndefined();
    const read = (id: string) => readEdgeMeasure(book, f, next, { id, pom: id, parts: [] }, labels);
    for (const { id } of labels) {
      const value = read(id);
      console.log(id, value.label, value.before?.mm, value.after?.mm, value.issue);
    }
    const chest = read('pom:' + chestPomId);
    const mm = readShirtChest(next);
    expect(chest.after?.mm).toBeCloseTo(mm.front + mm.back, 6);
    expect(chest.before?.mm).toBeCloseTo(621.64, 2);
    expect(chest.after?.segments.length).toBe(3);
    expect(chest.gap).toBeUndefined();
    expect(read('removed').issue).toMatch(/removed/);
    const marked = labels.map((row) =>
      row.pom.id !== chestPomId
        ? row
        : { ...row, pom: { ...row.pom, specMm: { L: 621 }, lowerMm: 1, upperMm: 1 } },
    );
    expect(
      readEdgeMeasure(book, f, next, { id: 'goal', pom: 'pom:' + chestPomId, parts: [] }, marked)
        .gap?.within,
    ).toBe(false);
    const spec = labels.find((c) => c.pom.id === chestPomId)!;
    const trial = { id: 'trial', pom: spec.id, parts: [] };
    const predicted = {
      ...spec,
      pom: {
        ...spec.pom,
        specMm: { M: 605 },
        grade: { type: 'linear' as const, baseSize: 'M', stepMm: 20 },
        lowerMm: 1,
        upperMm: 0.5,
      },
    };
    const actual = readEdgeMeasure(book, f, next, trial, [predicted]);
    expect(actual.target).toBe(625);
    expect(actual.calculated).toBe(true);
    expect(actual.gap?.within).toBe(true);
    const blank = readEdgeMeasure(book, f, next, trial, [
      { ...spec, pom: { ...spec.pom, specMm: { L: 0 } } },
    ]);
    expect(blank.invalidTarget).toBe(true);
    expect(blank.after?.mm).toBe(chest.after?.mm);
    expect(blank.gap).toBeUndefined();
    const captured = {
      ...spec,
      pom: { ...spec.pom, torsoSection: { size: 'L', capturedMm: 1200, paths: [] } },
    };
    const stored = readEdgeMeasure(book, f, next, trial, [captured]);
    expect(stored.stored).toBe(1200);
    expect(stored.after).toBeUndefined();
    expect(readEdgeMeasure(book, base.fixture, base.fixture, trial, [captured]).issue).toMatch(
      /L only/,
    );
    const e = edges[0];
    const anchor = (index: number) =>
      edgeAnchor(f, e.piece, true, e.stitch!.at(index)!.pointMm, 1, [
        e.stitch!.at(index)!.vertexId,
      ])!;
    const watch = finishMeasure(f, anchor(0), anchor(-1), true)!;
    expect(watch).toBeDefined();
    const length = readEdgeMeasure(book, f, next, watch, labels);
    console.log('Material', length.before?.mm, length.after?.mm, e.length, move.after[0].length);
    expect(length.before?.mm).toBeCloseTo(e.length, 4);
    expect(length.after?.mm).toBeCloseTo(move.after[0].length, 4);
    expect(finishMeasure(f, anchor(0), anchor(0), true)).toBeUndefined();
    expect(
      finishMeasure(f, anchor(0), { ...anchor(-1), pieceId: edges[1].piece }, true),
    ).toBeUndefined();
    expect(
      readEdgeMeasure(
        book,
        f,
        next,
        { ...watch, parts: [{ ...watch.parts[0], a: stationAnchor('missing') }] },
        labels,
      ).issue,
    ).toBeTruthy();
    const [a, b] = [e.cut[0], e.cut.at(-1)!].map((v) => ({
      pieceId: e.piece,
      sewing: false,
      a: stationAnchor(v.vertexId),
    }));
    const across = finishMeasure(f, a, b, false)!;
    const first = { ...across.parts[0], reverse: true };
    const back = finishMeasure(f, first, b, true)!;
    expect(back).toEqual(finishMeasure(f, a, b, true));
    const floating = edgeAnchor(f, e.piece, true, { x: 1e6, y: 1e6 }, 1, []);
    expect(floating).toBeUndefined();
    const depth = previewSeamOffset({ doc, save: write }, right.id, 0, 'cut', 5);
    const fixed = readEdgeMeasure(book, f, depth.candidate, watch, labels);
    expect(fixed.after!.mm).toBeCloseTo(fixed.before!.mm, 5);
    expect(readEdgeMeasure(book, f, base.fixture, watch, labels).issue).toMatch(/size/);
    expect(write).not.toHaveBeenCalled();
  },
  90000,
);
