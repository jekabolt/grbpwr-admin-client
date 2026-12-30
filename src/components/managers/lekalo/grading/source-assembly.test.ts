import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { emptyMeasurementSpec } from '../points-of-measure';
import { pairReadings, pairStatus, pieceSeams } from './pairs';
import { makeGradeWalk, walkSample } from './walk-model';
import { checkShirtSize, comparisonSeams, readShirtSizeState } from '../size-range';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';
import { readPieceGrading, commitGradeEdit } from './operations';
import { measurementChecks, measurementChoices } from './measurement';
import { previewMeasurement } from './fit-measurement';
import { gradeScene, gradeReadings } from './view';
import { projectFittingGrade } from './fitting';
import { fittingIssue, fittingSpan } from './comparison';
import { commitMatch, matchEdit } from './match-edit';
import { pairShirtPatternSeam } from '../fashioncraft-pattern-seams';
import {
  workspacePatternSchema,
  workspacePatternKey,
  readWorkspacePattern,
} from '../workspace-pieces';
import { shirtWorkspaceIdentity } from '../fixture';
import { captureRange } from './range-storage';

const path = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = path?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!path || !rules || !existsSync(rules))(
  'follows the same sleeve cut into five assembled sizes and only updates L after a length edit',
  async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const files = {
      file: new File([Uint8Array.from(await readFile(path!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rules!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: source, source: originalFile } = await readShirtPatternSource(files, 'M');
    const id = 'SL_R';
    const inspect = (workspace: WorkspacePatternGeometry) => {
      const owner = applyWorkspacePattern(source, workspace);
      const model = readPieceGrading(owner, workspace, id);
      const scene = gradeScene(model);
      expect(scene.points).toHaveLength(482);
      expect(scene.base.outline).toHaveLength(484);
      const readings = gradeReadings(scene, 'P1');
      const choice = measurementChoices([], id, 'P1', readings.lengths.get('L'))[0];
      const checks = measurementChecks(
        model,
        owner,
        emptyMeasurementSpec,
        scene,
        readings,
        choice,
        'L',
      );
      const focus = {
        piece: id,
        cut: { label: choice.label, sizes: new Map(checks.map((r) => [r.key, r.cut])) },
      };
      return { owner, model, choice, checks, focus };
    };
    // Keep an editable span on the base sleeve. Use actual DXF station IDs
    // and two independent collinear controls on its longest straight segment.
    const ring = source.tableProjection.pieces
      .find((p) => p.pieceId === id)!
      .contours.find((c) => c.role === 'cut-boundary')!.vertices;
    const [a, b] = ring
      .slice(1)
      .map((v, i) => [ring[i], v] as const)
      .sort(
        ([a, b], [c, d]) =>
          Math.hypot(d.pointMm.x - c.pointMm.x, d.pointMm.y - c.pointMm.y) -
          Math.hypot(b.pointMm.x - a.pointMm.x, b.pointMm.y - a.pointMm.y),
      )[0];
    const control = (k: number) => ({
      x: (b.pointMm.x - a.pointMm.x) * k,
      y: (b.pointMm.y - a.pointMm.y) * k,
    });
    const paths = [
      {
        pieceId: id,
        sewing: false,
        start: a.vertexId,
        end: b.vertexId,
        nodes: [
          { x: a.pointMm.x, y: a.pointMm.y, outgoing: control(0.28) },
          { x: b.pointMm.x, y: b.pointMm.y, incoming: control(0.41) },
        ],
      },
    ];
    const key = workspacePatternKey(source);
    const original = JSON.stringify({ pieces: [], removed: [], editablePaths: paths });
    const storage = new Map([[key, original]]);
    const store = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    };
    vi.stubGlobal('localStorage', store);
    const state = readWorkspacePattern(source);
    expect(state.editablePaths).toEqual(paths);
    const before = inspect(state);
    expect(before.checks.map((r) => r.key)).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    const actual = before.checks[3].actual!;
    expect(actual).toBeCloseTo(416.94, 2);
    const plan = previewMeasurement(
      {
        source,
        fixture: before.owner,
        model: before.model,
        selected: 'P1',
        choice: before.choice,
        size: 'L',
      },
      actual + 5,
      [{ point: 'P1', axis: 'chord', weight: 1 }],
    );
    const geometry = commitGradeEdit(state, plan.draft);
    const save = captureRange(
      { identity: shirtWorkspaceIdentity(source), size: 'M' },
      [],
      store,
    ).plan([[key, geometry]]);
    save(true);
    expect(readWorkspacePattern(source).editablePaths).toEqual(paths);
    save(false);
    expect(store.getItem(key)).toBe(original);
    save(true);
    const reloaded = readWorkspacePattern(source);
    expect(reloaded.editablePaths).toEqual(paths);
    const after = inspect(reloaded);
    for (const [i, row] of after.checks.entries()) {
      const size = row.key;
      const raw = size === 'M' ? source : (await readShirtPatternSource(files, size)).fixture;
      const originalFixture = size === 'M' ? before.owner : readShirtSizeState(raw).fixture;
      const review = checkShirtSize(originalFixture);
      const issues = review.filter((r) => r.unpairedNotches);
      const yoke = review.find((r) => r.seam.operationNumber === 50)!;
      // The unassembled M source has no fold guides. The size assemblies do.
      if (size === 'M') expect(yoke.pleatIntakeMm).toBeUndefined();
      else expect(yoke.pleatIntakeMm, size).toBeGreaterThan(40);
      const foldedM =
        size === 'M'
          ? checkShirtSize(readShirtSizeState(raw).fixture).find(
              (r) => r.seam.operationNumber === 50,
            )
          : undefined;
      if (foldedM) expect(foldedM.pleatIntakeMm).toBeCloseTo(50.206, 2);
      expect(
        issues.map((r) => r.seam.operationNumber),
        size,
      ).toEqual(
        size === 'S'
          ? [110, 150, 180]
          : size === 'M'
            ? [50, 110, 120, 140, 150, 180]
            : [110, 120, 140, 150, 180],
      );
      const count = size === 'L' ? 1 : 2;
      expect(issues.find((r) => r.seam.operationNumber === 110)?.notchCounts).toEqual([count, 0]);
      const map = new Map([[size, { fixture: originalFixture, size }]]);
      const read = (number: number) =>
        pairReadings(
          before.owner,
          before.model,
          gradeScene(before.model),
          pieceSeams(before.owner, id).find((s) => s.operationNumber === number)!,
          undefined,
          undefined,
          size,
          map,
        )[0];
      const first = read(100);
      expect(first.a, size).toBeCloseTo([240.62, 249.43, 258.32, 267.23, 276.35][i], 2);
      expect(first.b, size).toBeCloseTo([240.61, 249.34, 258.11, 266.91, 275.73][i], 2);
      expect(pairStatus(first, 'mm', 10)).toBe('NOT CHECKED');
      const walk = makeGradeWalk(first)!;
      expect(walk.plan?.sections).toHaveLength(2);
      expect(walkSample(walk, 0.5)?.contacts.map((c) => c.pieceId)).toContain(id);
      const second = read(110);
      expect(second.notchIssue).toContain('Notches A ' + count + ' · B 0');
      expect(makeGradeWalk(second)?.plan).toBeUndefined();
      const edit = matchEdit(before.model, second)!.edit!;
      expect(edit.input?.a.ends.length, size).toBe(size === 'S' ? 1 : count);
      expect(edit.input?.a.interior.length, size).toBe(size === 'S' ? 1 : 0);
      const pairs = size === 'S' ? [{ a: edit.input!.a.interior[0].arcMm, b: 3 }] : [];
      const matched = workspacePatternSchema.parse(
        JSON.parse(JSON.stringify(commitMatch(edit, pairs))),
      );
      const working = applyWorkspacePattern(source, matched);
      const assembled =
        size === 'M'
          ? working
          : readShirtSizeState(projectFittingGrade(raw, { base: 'M', geometry: matched })).fixture;
      const active = assembled.seams.find((s) => s.id === edit.seam.id)!;
      const registered = pairShirtPatternSeam(assembled, active, 14);
      expect(registered.status, size).toBe('matched');
      expect(checkShirtSize(assembled).find((r) => r.seam.id === active.id)?.manualPairs).toBe(
        pairs.length,
      );
      expect(checkShirtSize(assembled).filter((r) => r.unpairedNotches)).toHaveLength(
        issues.length - 1,
      );
      const updated = readPieceGrading(working, matched, id);
      const reading = pairReadings(
        working,
        updated,
        gradeScene(updated),
        edit.seam,
        undefined,
        undefined,
        size,
        new Map([[size, { size, fixture: assembled }]]),
      )[0];
      expect(reading.notchIssue).toBeUndefined();
      expect(makeGradeWalk(reading)?.plan?.sections, size).toHaveLength(pairs.length + 1);
      expect(pairShirtPatternSeam(originalFixture, edit.seam, 14).status).toBe('ambiguous');
      if (size === 'S') {
        expect(
          registered.status === 'matched' && registered.pairs.find((p) => p.notch)?.b.arcMm,
        ).toBeCloseTo(3, 5);
        expect(fittingIssue(working, matched, size, raw, state)).toMatch(/matches changed/);
        const { blob } = await makeShirtProjectDownload(working, originalFile, {
          placements: working.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
            pieceId,
            sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
            translationM: positionM,
            rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
          })),
          gradingRules: files.rul,
          editable: { geometry: matched, edits: {}, seams: [] },
        });
        const archive = await readShirtProjectArchive(new File([blob], 'matches.zip'));
        expect(archive.editable.geometry.editablePaths).toEqual(paths);
        const reopened = archive.document;
        if (!('file' in reopened)) throw Error('Missing archived pattern.');
        const updatedSource = await readShirtPatternSource(reopened, size);
        const restored = readShirtSizeState(
          projectFittingGrade(updatedSource.fixture, {
            base: 'M',
            geometry: archive.editable.geometry,
          }),
        ).fixture;
        const { prepared, flagged } = comparisonSeams(restored);
        expect(restored.authoredPatternMarks?.some((m) => m.clothFold?.preFold)).toBeFalsy();
        expect(flagged.map((r) => r.seam.operationNumber)).toEqual([50, 150, 180]);
        const operation = prepared.seams.find((s) => s.id === active.id)!;
        expect(pairShirtPatternSeam(prepared, operation, 14)).toEqual(registered);
      }
      if (size === 'L') {
        const neck = originalFixture.seams.find((s) => s.operationNumber === 180)!;
        const collar = readPieceGrading(before.owner, state, neck.sideA.pieceId);
        const neckRow = pairReadings(
          before.owner,
          collar,
          gradeScene(collar),
          neck,
          undefined,
          undefined,
          size,
          map,
        )[0];
        const neckEdit = matchEdit(collar, neckRow)!.edit!;
        expect(neckEdit.input?.a.interior[0].arcMm).toBeCloseTo(104.64, 2);
        expect(() => commitMatch(neckEdit, [])).toThrow(/interior/);
        const revised = commitMatch(neckEdit, [{ a: neckEdit.input!.a.interior[0].arcMm, b: 105 }]);
        const sized = readShirtSizeState(
          projectFittingGrade(raw, { base: 'M', geometry: revised }),
        ).fixture;
        const plan = pairShirtPatternSeam(sized, sized.seams.find((s) => s.id === neck.id)!, 2);
        expect(plan.status === 'matched' && plan.pairs.find((p) => p.notch)?.b.arcMm).toBeCloseTo(
          105,
          5,
        );
      }
      const expected = before.checks[i].actual!;
      const original = fittingSpan({ size, fixture: raw }, before.focus);
      expect(original?.mm, size).toBeCloseTo(expected, 4);
      const projected =
        size === 'M' ? after.owner : projectFittingGrade(raw, { base: 'M', geometry });
      const fixture = size === 'M' ? after.owner : readShirtSizeState(projected).fixture;
      expect(fittingIssue(after.owner, geometry, size, fixture, state), size).toBeUndefined();
      const fitted = fittingSpan({ size, fixture }, after.focus);
      expect(fitted?.mm, size).toBeCloseTo(expected + (size === 'L' ? 5 : 0), 3);
      if (size === 'L') {
        expect(fittingSpan({ size, fixture: raw }, after.focus)).toBeUndefined();
        expect(fittingIssue(after.owner, geometry, size, raw, state)).toMatch(/cut changed/);
      } else expect(fitted?.points).toEqual(original?.points);
    }
  },
  180000,
);
