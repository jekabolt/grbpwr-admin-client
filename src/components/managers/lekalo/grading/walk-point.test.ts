import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { readShirtSizeState } from '../size-range';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import {
  applyWorkspacePattern,
  workspacePatternSchema,
  symmetryCompatible,
  syncSymmetryContours,
} from '../workspace-pieces';
import { saveGradeSheet } from './document';
import { symmetryMatch } from '../symmetry';
import { rebaseSeries } from './size-change';
import { projectFittingGrade } from './fitting';
import { fittingIssue } from './comparison';
import { inspectInsertion, walkInsertion } from './walk-insert';
import { readShirtPatternSource } from '../pattern-source';
import { readPieceGrading, commitGradeEdit, pointValues, previewGradeEdit } from './operations';
import { pairReadings, sheetPoint } from './pairs';
import { gradeScene } from './view';
import { makeGradeWalk, walkCut } from './walk-model';
import { inspectWalkPoint, walkPoint, contactAlternative } from './walk-point';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
afterEach(() => vi.unstubAllGlobals());
it.skipIf(!source)('checks the cut at the walked contact on the imported shirt', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const file = async (path: string) =>
    new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
  const files = { file: await file(source!), rul: await file(source!.replace(/\.dxf$/i, '.rul')) };
  const { fixture: owner, source: originalFile } = await readShirtPatternSource(files, 'M');
  const { fixture } = await readShirtPatternSource(files, 'L');
  const size = 'L';
  const seam = owner.seams.find((s) => s.name === 'R armhole 1')!;
  for (const id of ['FP_R', 'SL_R']) {
    const model = readPieceGrading(owner, { removed: [], pieces: [] }, id);
    const other = id.replace('_R', '_L');
    const left = owner.pieces.find((p) => p.pieceId === other)!;
    const right = owner.pieces.find((p) => p.pieceId === id)!;
    const scene = gradeScene(model);
    const [row] = pairReadings(
      owner,
      model,
      scene,
      seam,
      undefined,
      undefined,
      size,
      new Map([[size, { fixture, size }]]),
    );
    const walk = makeGradeWalk(row)!;
    expect(walk?.plan, walk?.message ?? row.reason).toBeDefined();
    const axis = id === 'FP_R' ? 'b' : 'a';
    const cut = walkCut(row, axis)!;
    const path = pathOf(
      cut.points.map((p) => sheetPoint(row, id, p)),
      false,
    )!;
    const plan = walk.plan!;
    const mid = (1 + plan.stops[1].progress) / 2;
    const anchor = walkPoint(walk, mid, model)!;
    const linked = { ...model.workspace, symmetryLinks: [{ a: id, b: other, sewing: true }] };
    const primary = readPieceGrading(owner, linked, id);
    const paired = walkInsertion(primary, walkPoint(walk, mid, primary)!);
    if (id === 'SL_R') {
      expect(symmetryCompatible(owner, id, other)).toBe(false);
      expect(paired).toBeUndefined();
    } else {
      expect(symmetryCompatible(owner, id, other)).toBe(true);
      const partner = readPieceGrading(owner, linked, other);
      const locked = saveGradeSheet(linked, { ...partner.sheet, locked: [size] });
      const readOnly = readPieceGrading(owner, locked, id);
      expect(inspectInsertion(readOnly, walkPoint(walk, mid, readOnly)!)).toBe('partner');
      expect(walkInsertion(readOnly, walkPoint(walk, mid, readOnly)!)).toBeUndefined();
      const map = symmetryMatch(right, left)!.map;
      for (const base of ['M', 'S']) {
        const state = rebaseSeries(primary, base);
        const part = readPieceGrading(owner, state, id);
        const add = walkInsertion(part, walkPoint(walk, mid, part)!)!('New');
        expect(add.sizes).toEqual([base, size]);
        expect(add.mirror).toBe(other);
        const next = applyWorkspacePattern(owner, add.next);
        const saved = workspacePatternSchema.parse(
          syncSymmetryContours(owner, next, add.next, linked.symmetryLinks, state),
        );
        expect(symmetryCompatible(next, id, other)).toBe(true);
        const one = readPieceGrading(next, saved, id),
          two = readPieceGrading(next, saved, other);
        for (const m of [one, two]) expect(m.stale.size).toBe(0);
        for (const s of add.sizes) {
          const a = one.rings.get(s)!.anchors.get('New')!;
          const b = two.rings.get(s)!.anchors.get('New')!;
          expect(dist(map(a), b)).toBeLessThan(0.1);
        }
        const doc = readShirtSizeState(
          projectFittingGrade(fixture, { base: 'M', geometry: saved }),
        );
        expect(fittingIssue(next, saved, size, doc.fixture, doc.geometry)).toBeUndefined();
        const [checked] = pairReadings(
          next,
          one,
          gradeScene(one),
          seam,
          undefined,
          undefined,
          size,
          new Map([[size, { fixture: doc.fixture, size, document: doc }]]),
        );
        expect(makeGradeWalk(checked)?.plan?.sections).toEqual(plan.sections);
      }
    }
    // The working pattern M is now a target. Its new station must live
    // on the virtual ring and must not become an override of the desk.
    const rebased = rebaseSeries(model, 'S');
    const alt = readPieceGrading(owner, rebased, id);
    const [deskRow] = pairReadings(owner, alt, gradeScene(alt), seam, undefined, undefined, 'M');
    const deskWalk = makeGradeWalk(deskRow)!;
    expect(deskWalk?.plan, deskRow.reason).toBeDefined();
    const position = (deskWalk.plan!.stops[1].progress + 1) / 2;
    const found = walkPoint(deskWalk, position, alt)!;
    const addToDesk = walkInsertion(alt, found)!('Working');
    expect(addToDesk.sizes).toEqual(['S', 'M']);
    const stored = workspacePatternSchema.parse(addToDesk.next);
    const desk = applyWorkspacePattern(owner, stored);
    const result = readPieceGrading(desk, stored, id);
    expect(result.stale.size).toBe(0);
    expect(result.sheet.rows.find((r) => r.size === 'M')?.override).toBeUndefined();
    expect(result.sheet.stations).toHaveLength(1);
    expect(result.sheet.rows.find((r) => r.size === 'S')?.splits).toHaveLength(1);
    expect(desk.pieces.find((p) => p.pieceId === id)?.contours).toEqual(right.contours);
    expect(walkPoint(deskWalk, position, result)?.id).toBe('Working');
    const restoredBase = rebaseSeries(result, 'M');
    const originalBase = readPieceGrading(
      applyWorkspacePattern(owner, restoredBase),
      restoredBase,
      id,
    );
    expect(originalBase.stale.size).toBe(0);
    expect(originalBase.rings.get('M')?.anchors.get('Working')).toEqual(
      result.rings.get('M')?.anchors.get('Working'),
    );
    expect(anchor.id).toBe(id === 'FP_R' ? 'P405' : 'P432');
    expect(anchor.from).toBe(1);
    expect(anchor.mm).toBeCloseTo(id === 'FP_R' ? 50.737 : 57.816, 3);
    expect(walkPoint(walk, mid, model, undefined, axis === 'a' ? 'b' : 'a')?.id).toBe(anchor.id);
    expect(walkPoint(walk, mid, model, { kind: 'xy', anchor: anchor.id })).toBeUndefined();
    expect(walkPoint(walk, mid, model, { kind: 'xy', anchor: 'missing' })).toBeUndefined();
    const stack = { kind: 'direction', anchor: 'P1', second: 'P100' } as const;
    const rotated = gradeScene(model, stack);
    expect(Math.abs(rotated.rows.get(size)!.frame!.sin)).toBeGreaterThan(1e-5);
    const projected = walkPoint(walk, mid, model, stack)!;
    expect(projected.projection).toEqual(anchor.projection);
    expect(walkInsertion(model, projected)!('Rotated').projection).toEqual(anchor.projection);
    if (id === 'FP_R') {
      const fixed = { kind: 'segment', anchor: 'P404', second: 'P405' } as const;
      expect(inspectWalkPoint(walk, mid, model, fixed)).toBe('held');
      expect(walkPoint(walk, mid, model, fixed)).toBeUndefined();
      const segment = { kind: 'segment', anchor: 'P1', second: 'P2' } as const;
      const aligned = gradeScene(model, segment);
      const contact = walkPoint(walk, mid, model, segment)!;
      expect(contact?.projection).toEqual(anchor.projection);
      expect(inspectInsertion(model, { ...contact, segment: fixed })).toBe('held');
      const add = walkInsertion(model, contact)!('Underarm');
      const restore = readPieceGrading(applyWorkspacePattern(owner, add.next), add.next, id);
      const revised = gradeScene(restore, segment);
      expect(restore.stale.size).toBe(0);
      for (const [label, prior] of aligned.rows) {
        expect(prior.frame, label).toBeDefined();
        expect(revised.rows.get(label)?.frame, label).toEqual(prior.frame);
      }
      expect(walkPoint(walk, mid, restore, segment)?.id).toBe('Underarm');
      const move = previewGradeEdit(model, anchor.id, {
        size,
        scope: 'only',
        mode: 'base',
        value: { y: pointValues(model, anchor.id).get(size)!.y + 0.1 },
      });
      const changed = commitGradeEdit(model.workspace, move);
      const next = applyWorkspacePattern(owner, changed);
      const part = readPieceGrading(next, changed, id);
      const doc = readShirtSizeState(
        projectFittingGrade(fixture, { base: 'M', geometry: changed }),
      );
      const [moved] = pairReadings(
        next,
        part,
        gradeScene(part),
        seam,
        undefined,
        undefined,
        size,
        new Map([[size, { fixture: doc.fixture, size, document: doc }]]),
      );
      const walked = makeGradeWalk(moved)!;
      const focus = walkPoint(walked, mid, part, undefined, axis, anchor.id)!;
      expect(focus.mm).toBeCloseTo(50.7, 2);
      expect(inspectInsertion(part, focus)).toBeUndefined();
      const selected = { ...focus, contact: false };
      const alternative = contactAlternative(focus, selected, walked, mid, part)!;
      expect(alternative.point.id).toBe('P406');
      expect(alternative.distance).toBeCloseTo(0.397, 3);
      expect(alternative.point.mm).toBeCloseTo(focus.projection!.mm, 6);
      expect(
        contactAlternative(focus, selected, walked, mid, part, { kind: 'xy', anchor: 'P406' }),
      ).toBeUndefined();
      const back = contactAlternative(
        alternative.point,
        { ...alternative.point, contact: false, previous: focus.id },
        walked,
        mid,
        part,
      )!;
      expect(back.point.id).toBe(focus.id);
      expect(back.back).toBe(true);
      expect(
        inspectInsertion(part, {
          ...focus,
          projection: anchor.projection && {
            ...anchor.projection,
            at: pointAt(pathOf(part.rings.get(size)!.outline.slice(403, 405), false)!, 0.5),
          },
        }),
      ).toBe('exception');
    }
    expect(walkPoint(walk, mid, { ...model, stale: new Set([size]) })).toBeUndefined();
    expect(
      walkPoint(walk, mid, { ...model, sheet: { ...model.sheet, locked: [size] } }),
    ).toBeUndefined();
    for (const bad of [NaN, -1, 1.1]) expect(walkPoint(walk, bad, model)).toBeUndefined();
    for (const flags of [{ independent: true }, { localStitching: 'test' }, { size: 'M' }]) {
      expect(walkPoint({ ...walk, row: { ...row, ...flags } }, mid, model)).toBeUndefined();
    }
    const lost = { ...plan, stops: plan.stops.map(({ progress }) => ({ progress })) };
    expect(walkPoint({ row, plan: lost }, mid, model)).toBeUndefined();
    expect(anchor.mm + anchor.remaining).toBeCloseTo(
      walkPoint(walk, 1, model)!.mm + walkPoint(walk, 1, model)!.remaining,
      6,
    );
    const first = walkPoint(walk, 0, model)!;
    expect(first.from).toBe(0);
    expect(first.id).toBe(id === 'FP_R' ? 'P184' : 'P237');
    expect(first.mm).toBeCloseTo(0, 4);
    expect(walkPoint(walk, mid, model, undefined, axis, first.id)).toBeUndefined();
    expect(walkPoint(walk, 1, model, undefined, axis, anchor.id)?.mm).toBeCloseTo(anchor.mm, 6);
    expect(walkPoint(walk, 1, model)?.from).toBe(1);
    const ring = model.rings.get(size)!;
    expect(walkInsertion(model, first)).toBeUndefined();
    const broken = {
      ...model,
      sheet: { ...model.sheet, anchors: model.sheet.anchors.filter((a) => a.id !== anchor.id) },
    };
    expect(walkInsertion(broken, anchor)).toBeUndefined();
    expect(
      walkInsertion({ ...model, sheet: { ...model.sheet, locked: [size] } }, anchor),
    ).toBeUndefined();
    expect(walkInsertion({ ...model, stale: new Set([size]) }, anchor)).toBeUndefined();
    const mismatch = {
      ...model.sheet,
      anchors: model.sheet.anchors.map((a) =>
        a.id !== anchor.id
          ? a
          : {
              ...a,
              links: a.links.map((link) =>
                link.size === size ? { ...link, ruleId: 'other' } : link,
              ),
            },
      ),
    };
    expect(walkInsertion({ ...model, sheet: mismatch }, anchor)).toBeUndefined();
    expect(inspectInsertion({ ...model, sheet: mismatch }, anchor)).toBe('links');
    const insert = walkInsertion(model, anchor)!('new');
    expect(insert.sizes).toEqual(['M', 'L']);
    expect(model.workspace).toEqual({ removed: [], pieces: [] });
    const geometry = workspacePatternSchema.parse(insert.next);
    const changed = applyWorkspacePattern(owner, geometry);
    const updated = readPieceGrading(changed, geometry, id);
    expect(updated.stale.size).toBe(0);
    expect(dist(updated.rings.get(size)!.anchors.get('new')!, insert.projection.at)).toBeLessThan(
      1e-8,
    );
    for (const [label, old] of model.rings) {
      const current = updated.rings.get(label)!;
      if (label === 'M' || label === size) {
        const index = current.vertices.indexOf(current.bindings.get('new')!);
        expect(index).toBe(id === 'FP_R' ? 404 : label === 'M' ? 434 : 432);
        expect(current.outline.filter((_, i) => i !== index)).toEqual(old.outline);
      } else expect(current.outline).toEqual(old.outline);
    }
    const doc = readShirtSizeState(projectFittingGrade(fixture, { base: 'M', geometry }));
    expect(fittingIssue(changed, geometry, size, doc.fixture, doc.geometry)).toBeUndefined();
    const [recheck] = pairReadings(
      changed,
      updated,
      gradeScene(updated),
      seam,
      undefined,
      undefined,
      size,
      new Map([[size, { fixture: doc.fixture, size, document: doc }]]),
    );
    const after = makeGradeWalk(recheck)!;
    expect(after?.plan, recheck.reason ?? after?.message).toBeDefined();
    expect(walkPoint(after, mid, updated)?.id).toBe('new');
    expect(after.plan!.sections).toEqual(plan.sections);
    expect(walkInsertion(updated, walkPoint(after, mid, updated)!)).toBeUndefined();
    if (id === 'SL_R') {
      const { blob } = await makeShirtProjectDownload(changed, originalFile, {
        placements: changed.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
        })),
        gradingRules: files.rul,
        editable: { geometry, edits: {}, seams: [] },
      });
      const archive = await readShirtProjectArchive(new File([blob], 'point.zip'));
      if (!('file' in archive.document)) throw Error('Missing archived pattern.');
      const saved = archive.editable.geometry;
      const raw = (await readShirtPatternSource(archive.document, size)).fixture;
      const restored = readShirtSizeState(projectFittingGrade(raw, { base: 'M', geometry: saved }));
      const reloaded = applyWorkspacePattern(
        (await readShirtPatternSource(archive.document, 'M')).fixture,
        saved,
      );
      const grade = readPieceGrading(reloaded, saved, id);
      expect(grade.stale.size).toBe(0);
      expect(grade.rings.get(size)?.anchors.get('new')).toEqual(
        updated.rings.get(size)?.anchors.get('new'),
      );
      const [pair] = pairReadings(
        reloaded,
        grade,
        gradeScene(grade),
        seam,
        undefined,
        undefined,
        size,
        new Map([[size, { fixture: restored.fixture, size, document: restored }]]),
      );
      expect(makeGradeWalk(pair)?.plan?.sections).toEqual(plan.sections);
    }
    const shifted = new Map(
      [...ring.anchors].map(([key, p]) => [key, { x: p.x + 123, y: p.y - 76 }] as const),
    );
    const translated = {
      ...model,
      rings: new Map(model.rings).set(size, { ...ring, anchors: shifted }),
    };
    const otherOrigin = { ...walk, row: { ...row, offsets: new Map([[id, { x: 123, y: -76 }]]) } };
    expect(walkPoint(otherOrigin, mid, translated)?.id).toBe(anchor.id);
    expect(walkPoint(otherOrigin, mid, translated)?.mm).toBeCloseTo(anchor.mm, 6);
    // Neither a point across the notch nor an off-cut point is a fallback.
    const missing = new Map([
      [first.id, pointAt(path, 10)],
      [anchor.id, { x: 0, y: 0 }],
    ]);
    expect(
      walkPoint(walk, mid, {
        ...model,
        rings: new Map(model.rings).set(size, { ...ring, anchors: missing }),
      }),
    ).toBeUndefined();
  }
});
