import { resumeWalk, walkMaterial, materialPoint } from './walk-anchor';
import { makeGradeWalk, locateOnWalk } from './walk-model';
import { seamLengthDiagnostics } from '../seam-length-check';
import type { ShirtFixture } from '../fixture';
import { armholeFrames, depthAxis, depthSide } from './armhole-depth';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { readShirtSizeState, readSizeRangeEdits } from '../size-range';
import { shirtStitchingContour } from '../sewing';
import { readShirtChest } from '../chest-adjustment';
import { shirtPieceStorageKey } from '../piece-edits';
import { workspacePatternKey } from '../workspace-pieces';
import { sideChest, offsetDraft, previewSeamOffset, seamEdges } from './seam-offset';
import { edgeHistory } from './edge-history';
import { sizeOffsetProject } from './offset-project';
import { captureSizeRange, collectSizeRange, restoreSizeRange } from './grade-archive';

const source = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = source?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!source || !rules || !existsSync(rules))(
  'moves only verified material stations in L, then reopens, exports, restores and undoes one change',
  async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    const file = async (path: string) =>
      new File([Uint8Array.from(await readFile(path))], path.split('/').at(-1)!);
    const files = { file: await file(source!), rul: await file(rules!) };
    const { fixture: owner } = await readShirtPatternSource(files, 'M');
    const { fixture: raw } = await readShirtPatternSource(files, 'L');
    const doc = readShirtSizeState(raw);
    const f = doc.fixture;
    const right = f.seams.find((s) => s.name === 'Right side')!;
    const arm = f.seams.find((s) => s.name === 'R armhole 2')!;
    expect(seamEdges(f, arm.id)[0].stitch).toBeUndefined();
    expect(seamEdges(f, arm.id)[1].stitch).toBeDefined();
    expect(() => seamEdges({ ...f, seams: [...f.seams, right] }, right.id)).toThrow();
    expect(() =>
      seamEdges(
        { ...f, seams: [{ ...right, sideA: { ...right.sideA, trim: [0.1, 0] } }] },
        right.id,
      ),
    ).toThrow();
    const id = right.sideA.pieceId;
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
    const before = readShirtChest(f);
    const cut = previewSeamOffset({ doc, save }, right.id, 0, 'cut', 5);
    expect(shirtStitchingContour(cut.candidate, id)).toEqual(shirtStitchingContour(f, id));
    expect(readShirtChest(cut.candidate).front).toBeCloseTo(before.front, 6);
    expect(() => previewSeamOffset({ doc, save }, right.id, 0, 'stitch', 0)).toThrow();
    expect(() => previewSeamOffset({ doc, save }, right.id, 1, 'stitch', -3)).toThrow(/seam end/);
    const transfer = { side: 0, line: 'stitch' as const, mm: 5, blend: 20, keepChest: true };
    const paired = offsetDraft({ doc, save }, right.id, [transfer])!;
    const walkthrough = (fixture: ShirtFixture, seamId = right.id) => {
      const diagnostic = seamLengthDiagnostics(fixture).measured.find((d) => d.seam.id === seamId)!;
      const walk = makeGradeWalk({
        walkSource: fixture,
        size: 'L',
        line: 'Sewing',
        source: 'No target',
        paths: [],
        diagnostic,
      })!;
      expect(walk.plan, walk.message).toBeDefined();
      return walk;
    };
    const walk = walkthrough(f),
      movedWalk = walkthrough(paired.candidate);
    for (const axis of ['a', 'b'] as const) {
      const progress = locateOnWalk(walk.plan!, axis, 0, 60)!;
      const location = { walk, axis, progress };
      const mark = walkMaterial(location)!;
      expect(mark).toBeDefined();
      const p = resumeWalk(location, movedWalk)!;
      expect(p).toBeDefined();
      const material = walkMaterial({ walk: movedWalk, axis, progress: p })!;
      expect(material.from).toBe(mark.from);
      expect(material.to).toBe(mark.to);
      expect(material.t).toBeCloseTo(mark.t, 6);
      expect(materialPoint(paired.candidate, mark)).not.toEqual(materialPoint(f, mark));
      expect(materialPoint(f, { ...mark, from: 'missing' })).toBeUndefined();
      expect(resumeWalk({ walk: movedWalk, axis, progress: p }, walk)).toBeCloseTo(progress, 7);
      expect(
        resumeWalk(location, { ...movedWalk, row: { ...movedWalk.row, size: 'S' } }),
      ).toBeUndefined();
      expect(resumeWalk({ ...location, progress: 0 }, movedWalk)).toBe(0);
      expect(resumeWalk({ ...location, progress: 1 }, movedWalk)).toBe(1);
      const walked =
        movedWalk.plan!.sections.reduce((mm, s) => mm + (axis === 'a' ? s.aMm : s.bMm), 0) * p;
      expect(walked).toBeCloseTo(60, 5);
    }
    const full = sideChest(f, right.id)!;
    const updated = sideChest(paired.candidate, right.id)!;
    expect(updated.front - full.front).toBeCloseTo(5, 1);
    expect(updated.back - full.back).toBeCloseTo(-5, 1);
    expect(updated.full).toBeCloseTo(full.full, 2);
    expect(paired.moves).toHaveLength(2);
    expect(paired.moves[1].mm).toBeLessThan(0);
    expect(() =>
      offsetDraft({ doc, save, locked: new Set([right.sideB.pieceId]) }, right.id, [transfer]),
    ).toThrow('Unlock');
    expect(() => offsetDraft({ doc, save }, right.id, [{ ...transfer, line: 'cut' }])).toThrow();
    expect(store.size).toBe(0);
    const pairedHistory = edgeHistory({ doc, save }, right.id);
    pairedHistory.keep(paired, [transfer], [], 0);
    const retrieved = pairedHistory.restore();
    expect(retrieved.past).toHaveLength(1);
    expect(retrieved.draft?.moves).toEqual(paired.moves);
    pairedHistory.clear();
    retrieved.draft!.apply();
    expect(sideChest(readShirtSizeState(raw).fixture, right.id)!.full).toBeCloseTo(full.full, 2);
    undo!();
    expect(store.size).toBe(0);
    const left = f.seams.find((s) => s.name === 'Left side')!;
    const reverse = offsetDraft({ doc, save }, left.id, [{ ...transfer, side: 1, mm: -3 }])!;
    const leftBefore = sideChest(f, left.id)!;
    const leftAfter = sideChest(reverse.candidate, left.id)!;
    expect(leftAfter.full).toBeCloseTo(leftBefore.full, 2);
    expect(leftAfter.other).toBeCloseTo(leftBefore.other, 7);
    expect(leftAfter.back - leftBefore.back).toBeCloseTo(-3, 1);
    expect(leftAfter.front - leftBefore.front).toBeCloseTo(3, 1);
    const resolve = (id: string) => seamEdges(f, id);
    expect(depthSide(f, arm.id, resolve)?.id).toBe(right.id);
    expect(depthSide(f, right.id, resolve)).toBeUndefined();
    expect(depthSide(f, f.seams.find((s) => s.name === 'L armhole 3')!.id, resolve)?.id).toBe(
      left.id,
    );
    const lower = { side: 0, line: 'stitch' as const, depth: true, mm: 8, blend: 60 };
    for (const seam of [right, left]) {
      const initial = armholeFrames(f, seam.id, seamEdges(f, seam.id))!;
      expect(initial).toBeDefined();
      const depth = offsetDraft({ doc, save }, seam.id, [lower])!;
      if (seam === right) {
        const lowerWalk = walkthrough(depth.candidate);
        const here = { walk, axis: 'a' as const, progress: locateOnWalk(walk.plan!, 'a', 0, 60)! };
        const restored = resumeWalk(here, lowerWalk)!;
        const mark = walkMaterial(here)!;
        const after = walkMaterial({ walk: lowerWalk, axis: 'a', progress: restored })!;
        expect(after.from).toBe(mark.from);
        expect(after.to).toBe(mark.to);
        expect(after.t).toBeCloseTo(mark.t, 6);
        expect(lowerWalk.plan!.sections[0].aMm).not.toBeCloseTo(walk.plan!.sections[0].aMm, 2);
        expect(lowerWalk.plan!.sections[0].aMm * restored).toBeCloseTo(58.98665, 4);
        const armId = f.seams.find((s) => s.name === 'R armhole 1')!.id;
        const oldArm = walkthrough(f, armId);
        const newArm = walkthrough(depth.candidate, armId);
        const spot = {
          walk: oldArm,
          axis: 'b' as const,
          progress: locateOnWalk(oldArm.plan!, 'b', 0, 60)!,
        };
        const progress = resumeWalk(spot, newArm)!;
        expect(progress).toBeDefined();
        expect(Math.abs(progress - spot.progress)).toBeGreaterThan(1e-5);
        const original = walkMaterial(spot)!;
        const changed = walkMaterial({ walk: newArm, axis: 'b', progress })!;
        expect(changed.from).toBe(original.from);
        expect(changed.to).toBe(original.to);
        expect(changed.t).toBeCloseTo(original.t, 6);
        expect(resumeWalk(spot, lowerWalk)).toBeUndefined();
      }
      const end = armholeFrames(depth.candidate, seam.id, depth.after)!;
      expect(end.shoulder).toEqual(initial.shoulder);
      for (const [i, p] of initial.panels.entries()) {
        const q = end.panels[i];
        const at = p.station.pointMm,
          next = q.station.pointMm;
        expect((next.x - at.x) * p.axis.x + (next.y - at.y) * p.axis.y).toBeCloseTo(8, 5);
        expect(q.cap).toEqual(p.cap);
        expect(q.length).not.toBeCloseTo(p.length, 3);
      }
    }
    expect(store.size).toBe(0);
    const steps = [
      { side: 0, line: 'stitch', mm: 5 },
      { side: 1, line: 'stitch', mm: -3, blend: 20 },
    ] as const;
    const plan = offsetDraft({ doc, save }, right.id, steps)!;
    expect(readShirtChest(plan.candidate).back - before.back).toBeCloseTo(-1.5, 1);
    expect(readShirtChest(plan.candidate).front - before.front).toBeCloseTo(2.49, 1);
    expect(store.size).toBe(0);
    const history = edgeHistory({ doc, save }, right.id);
    const other = edgeHistory({ doc, save }, right.id);
    history.keep(plan, [...steps], [], 1);
    expect(() => other.keep(plan, [...steps], [], 1)).toThrow('another tab');
    const resumed = edgeHistory({ doc: readShirtSizeState(raw), save }, right.id).restore();
    expect(resumed.active).toBe(1);
    expect(resumed.draft?.candidate.pieces).toEqual(plan.candidate.pieces);
    resumed.draft!.apply();
    expect(() => edgeHistory({ doc: readShirtSizeState(raw), save }, right.id).restore()).toThrow(
      'changed',
    );
    history.clear();
    expect(readSizeRangeEdits(owner)).toEqual({ L: { independent: true } });
    expect(store.has(shirtPieceStorageKey(owner))).toBe(false);
    const reopen = readShirtSizeState(raw);
    expect(reopen.fixture.pieces).toEqual(plan.candidate.pieces);
    // Exporting M must not flatten an independent L saved by a newer editor.
    const workspace = workspacePatternKey(raw);
    const saved = store.get(workspace)!;
    const captured = await captureSizeRange(files, owner);
    store.set(workspace, JSON.stringify({ ...JSON.parse(saved), contourConstraints: [] }));
    const beforeExport = new Map(store);
    await expect(collectSizeRange(files, owner)).rejects.toThrow(/size L.*version that saved it/);
    const fromTab = await captured!();
    expect(fromTab?.rows[0].cut?.geometry).toEqual(JSON.parse(saved));
    expect(store).toEqual(beforeExport);
    store.set(workspace, saved);
    const archive = await collectSizeRange(files, owner);
    expect(fromTab).toEqual(archive);
    expect(archive?.rows).toHaveLength(1);
    const copy = { ...files, archiveId: 'restored' };
    const entries = await restoreSizeRange(copy, 'M', archive!);
    undo!();
    expect(store.size).toBe(0);
    redo!();
    expect(readShirtSizeState(raw).fixture.pieces).toEqual(plan.candidate.pieces);
    for (const [k, v] of entries) store.set(k, JSON.stringify(v));
    const restored = readShirtSizeState((await readShirtPatternSource(copy, 'L')).fixture);
    expect(shirtStitchingContour(restored.fixture, id)).toEqual(
      shirtStitchingContour(plan.candidate, id),
    );
  },
  180000,
);

it('keeps depth local under rotation and reflection', () => {
  for (const flip of [1, -1])
    for (const angle of [0, 0.5, Math.PI, 4.7]) {
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const v = depthAxis(
        { x: flip * c, y: flip * s },
        { x: 44, y: 67 },
        { x: 44 + 120 * s + 5 * c, y: 67 - 120 * c + 5 * s },
      )!;
      expect(v.x).toBeCloseTo(s, 7);
      expect(v.y).toBeCloseTo(-c, 7);
    }
});
