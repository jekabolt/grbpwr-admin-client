import { samePieceEdges, seamEndNames } from './edge-names';
import { resumeWalk } from './walk-anchor';
import { walkExtensions } from './walk-extension';
import { dist, pathOf, pointAt } from 'lib/grade-map/geom';
import { joinAt, nearestWalkStation } from './walk-join';
import type { SeamWalkPlan } from '../seam-walk';
import assembly from '../assembly.json';
import { patternImportDxfPhaseECadTablePieceKeyV1 as pieceKey } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { applyShirtDrawnMarks } from '../pattern-marks';
import { foldedCourses } from '../seam-course-measurements';
import { checkShirtSize, comparisonSeams } from '../size-range';
import { matchEdit } from './match-edit';
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { prepareLekaloShirtFixture } from '../fixture';
import { pairReadings, pairStatus } from './pairs';
import { gradeScene } from './view';
import { readPieceGrading } from './operations';
import { makeGradeWalk, walkSample, locateOnWalk, walkCut, pleatIntakes } from './walk-model';

function verifyContact(plan: SeamWalkPlan) {
  const snapshot = JSON.stringify(plan);
  for (const [i, section] of plan.sections.entries()) {
    for (const f of [0, 0.17, 0.5, 0.97, 1]) {
      const { a, b, pose } = joinAt(section, f)!;
      const at = pose.movePoint(b.at);
      expect(at.x).toBeCloseTo(a.at.x, 7);
      expect(at.y).toBeCloseTo(a.at.y, 7);
      const ahead = pose.movePoint({ x: b.at.x + b.tangent.x, y: b.at.y + b.tangent.y });
      const dx = ahead.x - at.x,
        dy = ahead.y - at.y;
      expect(Math.hypot(dx, dy)).toBeCloseTo(Math.hypot(b.tangent.x, b.tangent.y), 7);
      expect(dx * a.tangent.y - dy * a.tangent.x).toBeCloseTo(0, 6);
      expect(dx * a.tangent.x + dy * a.tangent.y).toBeGreaterThan(0);
      const progress =
        plan.stops[i].progress + f * (plan.stops[i + 1].progress - plan.stops[i].progress);
      for (const axis of ['a', 'b'] as const) {
        const contact = axis === 'a' ? a : b;
        const hit = nearestWalkStation(plan, axis, contact.run.pieceId, contact.at, progress)!;
        expect(hit.distance).toBeCloseTo(0, 7);
        expect(hit.progress).toBeCloseTo(progress, 7);
      }
    }
  }
  expect(joinAt(plan.sections[0], NaN)).toBeUndefined();
  expect(nearestWalkStation(plan, 'a', 'missing', { x: 0, y: 0 }, 0)).toBeUndefined();
  expect(JSON.stringify(plan)).toBe(snapshot);
}

it('walks both front cap sectors on the native shirt, without carrying assembly lengths into an unknown size', async () => {
  const file = await readFile('public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf');
  const fixture = await prepareLekaloShirtFixture(Uint8Array.from(file).buffer);
  const model = readPieceGrading(fixture, { removed: [], pieces: [] }, 'SL_R');
  const seam = fixture.seams.find((s) => s.name === 'R armhole 1')!;
  const row = pairReadings(fixture, model, gradeScene(model), seam).find((r) => r.size === 'M')!;
  const walk = makeGradeWalk(row);
  expect(walk?.plan?.sections.length, walk?.message ?? row.reason).toBe(2);
  for (const section of walk!.plan!.sections)
    for (const side of ['a', 'b'] as const) {
      const length = section[side].reduce(
        (sum, run) =>
          sum +
          pathOf(
            run.stations.map((s) => s.pointMm),
            false,
          )!.total,
        0,
      );
      expect(length).toBeCloseTo(side === 'a' ? section.aMm : section.bMm, 6);
      const fraction = 0.53;
      const hit = joinAt(section, fraction)![side];
      const path = pathOf(
        hit.run.stations.map((s) => s.pointMm),
        false,
      )!;
      expect(dist(hit.at, pointAt(path, fraction * path.total))).toBeLessThan(1e-6);
    }
  expect(makeGradeWalk({ ...row, size: 'L' })).toBeUndefined();
  const stop = walk!.plan!.stops[1].progress;
  const here = { walk: walk!, axis: 'a' as const, progress: stop };
  const verified = makeGradeWalk({ ...row })!;
  expect(resumeWalk(here, verified)).toBeCloseTo(stop, 8);
  const missing = {
    row: verified.row,
    plan: { ...verified.plan!, stops: verified.plan!.stops.map((s) => ({ progress: s.progress })) },
  };
  expect(resumeWalk(here, missing)).toBeUndefined();
  for (const name of ['R sleeve underarm', 'L sleeve underarm']) {
    const sleeve = fixture.seams.find((s) => s.name === name)!;
    const labels = samePieceEdges(fixture, sleeve)!;
    expect(seamEndNames(fixture, sleeve)?.slice().sort()).toEqual(['Hem', 'Sleeve cap']);
    expect(
      seamEndNames(fixture, {
        ...sleeve,
        direction: sleeve.direction === 'reversed' ? 'same' : 'reversed',
      }),
    ).toBeUndefined();
    expect(labels.slice().sort()).toEqual(['Back edge', 'Front edge']);
    expect(
      samePieceEdges(fixture, { ...sleeve, sideA: sleeve.sideB, sideB: sleeve.sideA }),
    ).toEqual(labels.slice().reverse());
    expect(samePieceEdges({ seams: [sleeve] }, sleeve)!.sort()).toEqual([
      'Left edge',
      'Right edge',
    ]);
  }
  expect(samePieceEdges(fixture, seam)).toBeUndefined();
  const first = walkSample(walk!, 0)!;
  const last = walkSample(walk!, 1)!;
  const plan = walk!.plan!;
  verifyContact(plan);
  for (const cut of [false, true]) {
    const total = cut ? walkCut(row, 'a')!.length : row.a!;
    const both = [false, true].flatMap((reverse) =>
      walkExtensions(walk!, 'a', cut, reverse ? 2 : 0, reverse, total + 8),
    );
    expect(both.map((e) => e.seam.name)).toEqual(['R sleeve underarm', 'R armhole 2']);

    for (const extension of both) {
      expect(extension.pieceId).toBe('SL_R');
      expect(extension.remaining).toBeCloseTo(8, 5);
      const full = pathOf(extension.points, false)!;
      expect(dist(pointAt(full, total + 8), extension.point)).toBeLessThan(0.01);
    }
    if (!cut) {
      const afterMark = walkExtensions(walk!, 'a', false, 1, false, plan.sections[1].aMm + 8);
      const beforeMark = walkExtensions(walk!, 'a', false, 1, true, plan.sections[0].aMm + 8);
      expect(dist(afterMark[0].point, both[0].point)).toBeLessThan(1e-8);
      expect(dist(beforeMark[0].point, both[1].point)).toBeLessThan(1e-8);
    }
    const stale = { ...walk!, row: { ...row, size: 'XL' } };
    expect(walkExtensions(stale, 'a', cut, 0, false, total + 8)).toEqual([]);
    for (const value of [0, total, -1, NaN, 1e5])
      expect(walkExtensions(walk!, 'a', cut, 0, false, value)).toEqual([]);
  }
  for (const side of ['a', 'b'] as const) {
    const cut = walkCut(row, side)!;
    expect(cut).toBeDefined();
    expect(cut.at(60)!.x).toBeCloseTo(cut.at(cut.length - 60, true)!.x, 6);
    expect(cut.at(60)!.y).toBeCloseTo(cut.at(cut.length - 60, true)!.y, 6);
    expect(cut.at(cut.length + 0.001)).toBeUndefined();
    expect(cut.at(-1)).toBeUndefined();
    expect(cut.at(NaN)).toBeUndefined();
    expect(walkCut({ ...row, size: 'L' }, side)).toBeUndefined();
    const key = side === 'a' ? 'aMm' : 'bMm';
    const end = plan.sections.reduce((sum, item) => sum + item[key], 0);
    const at = locateOnWalk(plan, side, 0, 60)!;
    const here = walkSample(walk!, at)!;
    expect(
      plan.sections.slice(0, here.index).reduce((sum, item) => sum + item[key], 0) +
        here.section[key] * here.fraction,
    ).toBeCloseTo(60, 7);
    expect(locateOnWalk(plan, side, 2, 60 - end)).toBeCloseTo(at, 8);
    expect(locateOnWalk(plan, side, 1, 60 - first.section[key])).toBeCloseTo(at, 8);
    expect(locateOnWalk(plan, side, 1, -first.section[key])).toBe(0);
    expect(locateOnWalk(plan, side, 0, end)).toBe(1);
    expect(locateOnWalk(plan, side, 0, end + 0.01)).toBeUndefined();
    expect(locateOnWalk(plan, side, 0, -1)).toBeUndefined();
    expect(locateOnWalk(plan, side, 3, 1)).toBeUndefined();
    expect(locateOnWalk(plan, side, 0, NaN)).toBeUndefined();
  }
  expect(first.index).toBe(0);
  expect(last.index).toBe(1);
  expect(Math.abs(first.section.deltaMm)).toBeCloseTo(1.04, 2);
  expect(first.contacts.map((q) => q.pieceId).sort()).toEqual(['FP_R', 'SL_R']);
  expect(first.contacts).not.toEqual(last.contacts);
  const notch = walkSample(walk!, walk!.plan!.stops[1].progress)!;
  expect(notch.fraction).toBeCloseTo(1);
  expect(notch.index).toBe(0);
  expect(first.section.aMm + last.section.aMm).toBeCloseTo(row.a!, 1);
  expect(first.section.bMm + last.section.bMm).toBeCloseTo(row.b!, 1);
  // Use the same physical seam, explicitly set a 1:1 target in the test.
  const equal = { ...seam, plannedRatio: 1, sectionEase: undefined };
  const checked = { ...fixture, seams: fixture.seams.map((s) => (s === seam ? equal : s)) };
  const match = pairReadings(checked, model, gradeScene(model), equal).find((r) => r.size === 'M')!;
  expect(Math.abs(match.differenceMm!)).toBeLessThan(0.5);
  expect(pairStatus(match, 'mm', 0.5)).toBe('CHECK NOTCHES');
  expect(pairStatus(match, 'mm', 1.5)).toBe('WITHIN');
}, 60000);

it('walks only the two stitched runs of the saved back pleat, in either side order', async () => {
  const file = await readFile('public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf');
  const raw = await prepareLekaloShirtFixture(Uint8Array.from(file).buffer);
  const marks = assembly.patternMarks as Parameters<typeof applyShirtDrawnMarks>[1];
  const sewn = applyShirtDrawnMarks(raw, marks);
  const op = sewn.seams.find((s) => s.name === 'Back yoke')!;
  const read = (f: typeof sewn, s: typeof op) => {
    const m = readPieceGrading(f, { removed: [], pieces: [] }, 'BP_1');
    return { model: m, row: pairReadings(f, m, gradeScene(m), s).find((r) => r.size === 'M')! };
  };
  for (const swap of [false, true]) {
    const seam = swap ? { ...op, sideA: op.sideB, sideB: op.sideA } : op;
    const fixture = { ...sewn, seams: [seam] };
    const joint = foldedCourses(fixture).get(seam.id)!;
    const { row, model } = read(fixture, seam);
    expect(row.pleat?.intakeMm, row.notchIssue ?? row.reason).toBeCloseTo(50.206, 2);
    expect(row.pleat?.side).toBe(swap ? 0 : 1);
    const spans = pleatIntakes(row.pleat!);
    expect(spans).toHaveLength(1);
    expect(spans[0].pieceId).toBe('BP_1');
    expect(pathOf(spans[0].samples, false)!.total).toBeCloseTo(row.pleat!.intakeMm, 5);
    expect(row.notchIssue).toBeUndefined();
    expect(row.diagnostic?.notches?.message).toBeUndefined();
    expect(matchEdit(model, row)).toBeUndefined();
    expect(checkShirtSize(fixture)[0].unpairedNotches).toBe(false);
    expect(comparisonSeams(fixture).prepared.seams[0].proportional).toBeFalsy();
    const walk = makeGradeWalk(row)!;
    const plan = walk.plan!;
    verifyContact(plan);
    expect(walkExtensions(walk, 'b', false, 0, false, row.b! + 1)).toEqual([]);
    expect(plan.sections).toHaveLength(2);
    expect(plan.sections.reduce((sum, s) => sum + s.aMm, 0)).toBeCloseTo(row.a!, 5);
    expect(plan.sections.reduce((sum, s) => sum + s.bMm, 0)).toBeCloseTo(row.b!, 5);
    const stop = plan.stops[1].progress;
    const left = walkSample(walk, stop)!;
    const right = walkSample(walk, stop + 1e-8)!;
    const at = (s: typeof left, p: string) => s.contacts.find((c) => c.pieceId === p)!.at;
    const gap = (p: string) =>
      Math.hypot(at(left, p).x - at(right, p).x, at(left, p).y - at(right, p).y);
    expect(gap('BP')).toBeLessThan(0.001);
    expect(gap('BP_1')).toBeGreaterThan(50);
    expect(dist(at(left, 'BP_1'), spans[0].samples[0])).toBeLessThan(0.001);
    expect(dist(at(right, 'BP_1'), spans[0].samples.at(-1)!)).toBeLessThan(0.001);
    for (const [sample, index] of [
      [walkSample(walk, 0)!, 0],
      [walkSample(walk, 1)!, -1],
    ] as const) {
      const pair = joint.pairs.at(index)!;
      for (const key of ['a', 'b'] as const) {
        const p = sample.contacts[key === 'a' ? 0 : 1].at;
        expect(p.x).toBeCloseTo(pair[key].point.x, 5);
        expect(p.y).toBeCloseTo(pair[key].point.y, 5);
      }
    }
  }
  // A fourth mark on a sewn run is not explained by the three fold marks.
  // Keep the issue even when the solver still finds a valid pleat.
  const part = sewn.pieces.find((p) => p.pieceId === 'BP_1')!;
  const key = pieceKey('BP_1', part.pieceLineKey);
  const features = sewn.pieceFeatures.get(key)!;
  const at = op.sideB.samples[Math.floor(op.sideB.samples.length / 4)];
  const pieceFeatures = new Map(sewn.pieceFeatures).set(key, {
    ...features,
    notches: [
      ...features.notches,
      {
        kind: 'notch',
        origin: 'operator',
        markId: 'extra',
        at,
        seg: [at, { x: at.x, y: at.y + 3 }],
        confidence: 1,
        ranges: [],
        depthMm: 3,
      },
    ],
  });
  const extra = { ...sewn, pieceFeatures };
  expect(foldedCourses(extra).get(op.id)?.backing).toBeDefined();
  const checked = read(extra, op);
  expect(checked.row.notchIssue).toContain('Notches A 0 · B 4');
  expect(checked.row.pleat).toBeUndefined();
  expect(makeGradeWalk(checked.row)?.plan).toBeUndefined();
  expect(matchEdit(checked.model, checked.row)?.issue?.side).toBe('B');
  const cleared = applyShirtDrawnMarks(sewn, []);
  const { row } = read(cleared, op);
  expect(row.pleat).toBeUndefined();
  expect(row.notchIssue).toContain('Check pairs');
  expect(makeGradeWalk(row)?.plan).toBeUndefined();
}, 60000);
