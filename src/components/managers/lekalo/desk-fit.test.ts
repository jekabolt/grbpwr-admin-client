import { applyShirtCustomSeams, seamSpanFromSide } from './sewing';
import { previewCopy } from './desk-copy-curve';
import { protectCorrection } from './desk-protect';
import { verifiedPatternDxf, checkProductionLayers } from './desk-export-check';
import { shirtPatternWriteJob } from './export-pattern';
import { applyEase, easeWalk, splitEase } from './desk-ease';
import { checkDxf, inspectPattern } from './studio-check';
import { cascade, matchPeer } from './studio-solve';
import { readFile } from 'node:fs/promises';
import { it, describe, beforeAll, expect } from 'vitest';
import { prepareLekaloShirtFixture, type ShirtFixture } from './fixture';
import {
  waistIntake,
  construct,
  material,
  matchFold,
  rankCorrections,
  seeSeam,
  landmarks,
  trueEnd,
  balance,
  type Task,
} from './desk-fit';
import { traceLinks, linkWarnings, linkedFindings } from './desk-links';
import { resolveLandmark, waistAnchor } from './desk-landmarks';
import { workspacePatternSchema } from './workspace-pieces';
import { reviewContour } from './contour-review';
import {
  beginDesk,
  stageDesk,
  commitDesk,
  travelDesk,
  restoreDesk,
  draftResult,
} from './contour-session';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from './workspace-pieces';
import { insertContourStations } from './contour-insert';
import { materialMotion, stitchPiece } from './contour-stitch';
import { appendContourMove } from './contour-geometry';
import { applyShirtPieceEdits, shirtPieceDimensions, type ShirtPieceEdits } from './piece-edits';
import type { ContourPlan } from './contour-review';

const path = process.env.LEKALO_SHIRT_TEST_DXF ?? 'public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf';
describe('Fitting on the shirt stitch line', () => {
  let raw: ShirtFixture;
  beforeAll(async () => {
    raw = await prepareLekaloShirtFixture(Uint8Array.from(await readFile(path!)).buffer);
  }, 60000);
  function plan(
    geometry: WorkspacePatternGeometry = { pieces: [], removed: [] },
    edits: ShirtPieceEdits = {},
    source: ShirtFixture = raw,
  ): ContourPlan {
    const base = applyWorkspacePattern(source, geometry);
    const candidate = applyShirtPieceEdits(base, edits);
    const edit = (id: string) =>
      edits[id] ?? {
        name: id,
        ...shirtPieceDimensions(base.pieces.find((p) => p.pieceId === id)!),
        moves: [],
      };
    const state: ContourPlan = {
      geometry,
      edits,
      candidate,
      apply: () => {
        throw Error('unexpected write');
      },
      propose: (id, p) =>
        plan(
          geometry,
          {
            ...edits,
            [id]: appendContourMove(edit(id), materialMotion(candidate, id, p.move)),
          },
          source,
        ),
      adjust: (step) => {
        if ('repair' in step) throw Error('notch');
        return state.propose!(step.pieceId, step);
      },
      operate: (id, op) => {
        if (op.kind === 'allowance')
          return plan(
            geometry,
            { ...edits, [id]: { ...edit(id), allowanceProfile: op.profile } },
            source,
          );
        if (op.kind !== 'reshape') throw Error('unsupported');
        const piece = candidate.pieces.find((v) => v.pieceId === id)!;
        const displayed = op.sewing ? stitchPiece(candidate, piece)! : piece;
        const c = insertContourStations(
          source,
          base,
          geometry,
          displayed,
          edit(id),
          displayed.contours[0].vertices.findIndex((v) => v.vertexId === op.start),
          op,
          op.sewing,
          op.seed,
        );
        return plan(c.nextState, { ...edits, [id]: c.edit }, source);
      },
    };
    return state;
  }
  const start = () => beginDesk(raw, plan());
  it('resolves ambiguous names with explicit roles on imports and resolves only the armhole side', () => {
    const seam = raw.seams.find(
      (s) => /armhole/i.test(s.name) && [s.sideA, s.sideB].some((side) => side.pieceId === 'BP_1'),
    )!;
    const imported = {
      ...raw,
      canonicalShirt: false,
      gradedShirt: false,
      seams: [{ ...seam, name: 'Join 4' }],
    };
    expect(landmarks(imported, 'BP_1', 'armhole')).toEqual([]);
    const a = seam.sideA.pieceId === 'BP_1';
    const confirmed = applyShirtCustomSeams(imported, [
      {
        id: seam.id,
        name: 'Join 4',
        direction: seam.direction,
        constructionRole: a ? 'armhole-a' : 'armhole-b',
        preserveBaseGeometry: true,
        a: seamSpanFromSide(seam.sideA),
        b: seamSpanFromSide(seam.sideB),
      },
    ]);
    expect(landmarks(confirmed, 'BP_1', 'armhole')).toHaveLength(1);
    expect(landmarks(confirmed, (a ? seam.sideB : seam.sideA).pieceId, 'armhole')).toHaveLength(0);
    expect(
      inspectPattern({ ...plan(), candidate: { ...imported, seams: [] } }, new Set(), {
        unit: 'mm',
        limit: 3,
      }).some((v) => v.title === 'Assembly not checked'),
    ).toBe(true);
  });
  it('finds named seams on imports and reuses confirmed material references through edits and reopening', () => {
    const imported = {
      ...raw,
      canonicalShirt: false,
      gradedShirt: false,
      seams: raw.seams.map((s) => ({ ...s, name: s.name.replace(/armhole/i, 'Пройма') })),
    };
    const id = 'FP_L';
    const refs = landmarks(imported, id, 'armhole')[0]!;
    expect(refs).toEqual(landmarks(raw, id, 'armhole')[0]);
    expect(landmarks({ ...imported, seams: [] }, id, 'armhole')).toEqual([]);
    const anchor = { ...refs, task: 'armhole' as const, pieceId: id, sewing: true };
    const saved = stageDesk(start(), [{ pieceId: id, task: 'armhole', landmark: anchor }]);
    replay(saved);
    const changed = construct(saved, id, 'armhole', 8, refs);
    replay(changed.next);
    const committed = changed.next.plan.geometry!;
    const restored = workspacePatternSchema.parse(JSON.parse(JSON.stringify(committed)));
    expect(resolveLandmark(changed.next.plan.candidate, restored.fitLandmarks![0]!)).toMatchObject(
      refs,
    );
    const removed = stageDesk(changed.next, [{ pieceId: id, task: 'armhole', landmark: null }]);
    expect(removed.plan.geometry?.fitLandmarks).toEqual([]);
    expect(travelDesk(removed, false).plan.geometry?.fitLandmarks).toEqual([anchor]);
    expect(() =>
      stageDesk(saved, [{ pieceId: id, task: 'armhole', landmark: { ...anchor, sewing: false } }]),
    ).toThrow();
    expect(() =>
      stageDesk(saved, [{ pieceId: id, task: 'armhole', landmark: { ...anchor, to: 'missing' } }]),
    ).toThrow();
    const commits: (import('./contour-review').DeskCommit | undefined)[] = [];
    for (const version of [undefined, 'grade draft'])
      commitDesk(
        {
          ...changed.next,
          plan: {
            ...changed.next.plan,
            apply: (o) => {
              commits.push(o);
            },
          },
        },
        raw,
        version,
      );
    expect(commits).toEqual([
      { fitLandmarks: committed.fitLandmarks },
      { draft: 'grade draft', fitLandmarks: committed.fitLandmarks },
    ]);
    expect(() => commitDesk(saved, imported)).toThrow(/changed/);
  });
  it.each(['olympia-c-control.dxf', 'silverstone-4xl-control.dxf'])(
    'replays a hand-picked depth on %s',
    async (file) => {
      const source = await prepareLekaloShirtFixture(
        Uint8Array.from(await readFile('docs/pattern-import/' + file)).buffer,
        file,
      );
      expect(source.canonicalShirt).toBe(false);
      const root = plan(undefined, {}, source);
      const id = root.candidate.pieces[0]!.pieceId;
      const { ring, sewing } = material(root.candidate, id);
      const ordered = [...ring].sort((a, b) => a.pointMm.y - b.pointMm.y);
      const refs = { from: ordered[0]!.vertexId, to: ordered[ordered.length - 1]!.vertexId };
      const task = 'depth' as const;
      const landmark = { pieceId: id, task, sewing, ...refs };
      const saved = stageDesk(beginDesk(source, root), [{ pieceId: id, task, landmark }]);
      const next = construct(saved, id, task, 8, refs).next;
      const snapshot = JSON.stringify({
        active: id,
        version: 'import',
        past: next.past,
        future: [],
        result: draftResult(next.plan),
      });
      const reopened = restoreDesk(snapshot, source, root, 'import').state;
      expect(
        resolveLandmark(reopened.plan.candidate, reopened.plan.geometry!.fitLandmarks![0]!),
      ).toMatchObject(refs);
      const moved = material(reopened.plan.candidate, id).ring.find((v) => v.vertexId === refs.to)!;
      expect(moved.pointMm.y - ordered[ordered.length - 1]!.pointMm.y).toBeCloseTo(8, 1);
    },
    60000,
  );
  it('previews a matched lining in the same step and respects its locked points', () => {
    const outline = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 200 },
      { x: 0, y: 200 },
    ];
    const root = plan({
      removed: [],
      pieces: [
        { id: 'body', name: 'Body', outline },
        {
          id: 'inside',
          name: 'Lining',
          outline: outline.map((p) => ({ ...p, x: p.x + 200 })),
          layer: { sourceId: 'body', side: 'under' },
        },
      ],
    });
    const state = beginDesk(root.candidate, root);
    const change = construct(state, 'body', 'side', 8, {
      from: 'body:cut:2',
      to: 'body:cut:1',
    }).next;
    expect(change.past.length).toBe(1);
    expect(material(change.plan.candidate, 'inside').ring[1]!.pointMm.y).toBe(-8);
    expect(draftResult(travelDesk(change, false).plan)).toBe(draftResult(state.plan));
    const fixed = stageDesk(state, [
      {
        pieceId: 'inside',
        rules: [
          {
            id: 'one',
            label: 'Lining point',
            pieceId: 'inside',
            spec: { kind: 'point', sewing: false, at: 'inside:cut:1' },
            values: [320, 0],
          },
        ],
      },
    ]);
    expect(() =>
      construct(fixed, 'body', 'side', 8, { from: 'body:cut:2', to: 'body:cut:1' }),
    ).toThrow(/Lock/);
  });
  it('binds a waist level on the outline and detects invalidated anchors', () => {
    const id = 'BP_1';
    const ys = material(raw, id).ring.map((v) => v.pointMm.y);
    const level = (Math.max(...ys) + Math.min(...ys)) / 2;
    const mark = waistAnchor(raw, id, level);
    expect(resolveLandmark(raw, mark)?.level).toBeCloseTo(level);
    const p = plan();
    expect(
      linkWarnings(
        { ...p, geometry: { ...p.geometry!, fitLandmarks: [{ ...mark, from: 'missing' }] } },
        new Set([id]),
        new Set(),
      ),
    ).toMatchObject([{ id, level: 'check' }]);
    expect(() => waistAnchor(raw, id, Math.max(...ys) + 1)).toThrow();
  });
  it('walks cyclic graphs, tails, layers and facing links once and excludes skipped seams', () => {
    const p = plan();
    const [a, b, c, d, e] = raw.pieces.map((v) => v.pieceId);
    const seam = raw.seams[0]!;
    const connect = (id: string, x: string, y: string) => ({
      ...seam,
      id,
      sideA: { ...seam.sideA, pieceId: x },
      sideB: { ...seam.sideB, pieceId: y },
      sideATail: undefined,
      sideBTail: undefined,
    });
    const candidate = {
      ...raw,
      panelLayout: undefined,
      authoredLayers: [{ pieceId: b!, sourceId: a!, side: 'under' as const }],
      seams: [
        { ...connect('joint', b!, c!), sideATail: [{ ...seam.sideA, pieceId: d! }] },
        connect('cycle', d!, b!),
        connect('skip', a!, e!),
      ],
    };
    const scoped = {
      ...p,
      candidate,
      geometry: { ...p.geometry!, pieces: [{ id: e!, name: 'Facing', outline: [], facingOf: d! }] },
    };
    const roots = new Set([a!]),
      skipped = new Set(['skip']);
    const links = traceLinks(scoped, roots, skipped);
    expect(links).toHaveLength(4);
    expect(links.find((l) => l.link.title === 'Facing')?.route).toEqual([a, b, d, e]);
    expect(linkWarnings(scoped, roots, skipped).map((v) => v.title)).toEqual(['Lining']);
    expect(linkWarnings(scoped, new Set([d!]), skipped).map((v) => v.title)).toEqual(['Facing']);
  });
  it('shows affected peers and keeps excluded connections out of the fix route', () => {
    const id = 'FP_L',
      initial = start(),
      tolerance = { unit: 'mm' as const, limit: 3 };
    const changed = construct(initial, id, 'armhole', 8, landmarks(raw, id, 'armhole')[0]);
    const skipped = new Set<string>();
    const impact = reviewContour(raw, changed.next.plan.candidate, id, skipped, tolerance);
    const rows = linkedFindings(
      changed.next.plan,
      impact,
      inspectPattern(changed.next.plan, skipped, tolerance),
      skipped,
      (s) => s.name,
    );
    expect(
      rows.some((v) => v.route?.includes(id) && v.title === 'Left side' && v.level === 'check'),
    ).toBe(true);
    expect(rows.find((v) => v.title === 'Left side')?.why).toContain('no ease target');
    expect(new Set(rows.filter((v) => v.seam).map((v) => v.seam)).size).toBe(
      rows.filter((v) => v.seam).length,
    );
  });

  it('transfers a real edge curve without changing its source and replays its material anchors', () => {
    const state = start();
    const failures: string[] = [];
    for (const seam of raw.seams.filter((s) => /side|armhole|shoulder|yoke/i.test(s.name))) {
      for (const mirror of [false, true]) {
        let result;
        try {
          result = previewCopy(state, seam.id, seam.sideA.pieceId, mirror, 'free');
        } catch (e) {
          failures.push(seam.name + ' ' + (e as Error).message);
          continue;
        }
        const get = (f: ShirtFixture) => material(f, seam.sideA.pieceId).ring;
        expect(get(result.next.plan.candidate)).toEqual(get(raw));
        expect(travelDesk(result.next, false).plan).toBe(state.plan);
        replay(result.next);
        return;
      }
    }
    throw Error(failures.join(' | '));
  }, 120000);
  it('preserves planned ease across undo, restore and the section boundaries', () => {
    const seam = raw.seams.find((v) => {
      try {
        return easeWalk(raw, v).sections.length > 1;
      } catch {
        return false;
      }
    })!;
    expect(seam).toBeDefined();
    const walk = easeWalk(raw, seam);
    const amounts = splitEase(walk, -4.5);
    expect(amounts.reduce((sum, n) => sum + n, 0)).toBeCloseTo(-4.5);
    const change = {
      seam: seam.id,
      sections: walk.sections.map((s, i) => ({ section: s.key, easeMm: amounts[i]! })),
    };
    const root: ContourPlan = {
      ...plan(),
      ease: (v) => plan(undefined, {}, applyShirtCustomSeams(raw, applyEase(raw, [], v))),
    };
    const pieceId = seam.sideB.pieceId;
    const updated = stageDesk(beginDesk(raw, root), [{ pieceId, ease: change }]);
    expect(updated.plan.candidate.seams.find((s) => s.id === seam.id)?.sectionEase).toEqual(
      change.sections,
    );
    expect(
      reviewContour(raw, updated.plan.candidate, pieceId, new Set()).changedIds.has(pieceId),
    ).toBe(true);
    expect(travelDesk(updated, false).plan).toBe(root);
    expect(
      restoreDesk(
        JSON.stringify({
          version: 'test',
          result: draftResult(updated.plan),
          active: pieceId,
          past: updated.past,
          future: [],
        }),
        raw,
        root,
        'test',
      ).state.plan.easeEdits,
    ).toEqual([change]);
    expect(() =>
      applyEase(raw, [], { ...change, sections: [...change.sections].reverse() }),
    ).toThrow(/order/);
    expect(() => applyEase(raw, [], { ...change, sections: [] })).toThrow();
  });
  it('rejects a shifted notch or grain and a removed sewing line in the written file', async () => {
    const { plan: output, dxfText } = verifiedPatternDxf(
      shirtPatternWriteJob(raw, {
        bytes: Uint8Array.from(await readFile(path)).buffer,
        fileName: 'shirt.dxf',
      }),
    );
    for (const [layer, label] of [
      ['4', 'notch'],
      ['7', 'grain'],
      ['14', 'stitch'],
    ] as const) {
      const changed = dxfText.replace(
        new RegExp('(\\n *8\\r?\\n)' + layer + '(\\r?\\n)'),
        '$1invalid$2',
      );
      expect(changed).not.toEqual(dxfText);
      expect(() => checkProductionLayers(changed, output.blocks)).toThrow(new RegExp(label));
    }
  });
  it('writes and reads all cut outlines after a real armhole move', async () => {
    const action = construct(start(), 'BP_1', 'armhole', 8, landmarks(raw, 'BP_1', 'armhole')[0]);
    expect(() => protectCorrection(start().plan, action.next.plan, 'notches')).not.toThrow();
    expect(() => protectCorrection(start().plan, action.next.plan, 'measures')).toThrow(
      'measurements',
    );
    const changed = construct(start(), 'BP_1', 'chest', 8);
    expect(() => protectCorrection(start().plan, changed.next.plan, 'width')).toThrow(/width/);
    const report = inspectPattern(action.next.plan, new Set(), { unit: 'mm', limit: 3 });
    expect(report.some((v) => v.level === 'check' && v.seam)).toBe(true);
    const count = checkDxf(action.next.plan.candidate, {
      bytes: Uint8Array.from(await readFile(path)).buffer,
      fileName: 'shirt.dxf',
    });
    expect(count).toBe(raw.pieces.length);
  }, 60000);
  it('replays linked fixes together with the initiating edit', () => {
    const initial = start(),
      id = 'FP_L';
    const action = construct(initial, id, 'armhole', 8, landmarks(raw, id, 'armhole')[0]);
    const skipped = new Set(raw.seams.filter((s) => s.name !== 'Left side').map((s) => s.id));
    const fixed = cascade(initial, action.next, id, skipped, { unit: 'mm', limit: 3 });
    const seam = raw.seams.find((v) => v.name === 'Left side')!.id;
    const peer = matchPeer(action.next, id, seam, skipped, { unit: 'mm', limit: 3 });
    expect(peer.peer).not.toBe(id);
    expect(material(peer.next.plan.candidate, id).ring).toEqual(
      material(action.next.plan.candidate, id).ring,
    );
    expect(() => matchPeer(peer.next, id, seam, skipped, { unit: 'mm', limit: 3 })).toThrow();
    replay(peer.next);
    expect(fixed.changes).toContain('Left side');
    expect(material(fixed.next.plan.candidate, id).ring).toEqual(
      material(action.next.plan.candidate, id).ring,
    );
    expect(fixed.next.past.length).toBe(1);
    replay(fixed.next);
  }, 60000);
  function replay(next: ReturnType<typeof start>) {
    const result = draftResult(next.plan);
    const saved = JSON.stringify({
      active: 'FP_L',
      version: 'a',
      past: next.past,
      future: [],
      result,
    });
    expect(draftResult(restoreDesk(saved, raw, next.root, 'a').state.plan)).toEqual(result);
    const undo = travelDesk(next, false);
    expect(undo.past.length).toBe(next.past.length - 1);
    expect(draftResult(travelDesk(undo, true).plan)).toBe(result);
  }
  for (const [id, task, delta] of [
    ['FP_L', 'armhole', 8],
    ['BP_1', 'armhole', 8],
    ['FP_R', 'neck', 4],
    ['BP_1', 'hem', 10],
    ['FP_L', 'shoulder', 2],
    ['SL_R', 'sleeve', 12],
    ['SL_R', 'sleeveLength', 15],
    ['SL_L', 'sleeveLength', -8],
    ['FP_L', 'shoulderLength', 7],
    ['BP_1', 'waist', -10],
    ['BP_1', 'chest', 20],
  ] as [string, Task, number][]) {
    it(
      task + ' ' + id,
      () => {
        const result = construct(start(), id, task, delta, landmarks(raw, id, task)[0]);
        expect(Math.abs(result.after - result.before - delta)).toBeLessThan(0.051);
        replay(result.next);
      },
      60000,
    );
  }
  it('changes shoulder span along the original slope and holds the neck point', () => {
    const id = 'FP_L';
    const refs = landmarks(raw, id, 'shoulderLength')[0]!;
    const out = construct(start(), id, 'shoulderLength', 7, refs);
    const ends = (f: ShirtFixture) => {
      const ring = material(f, id).ring;
      const at = (key: string) => ring.find((n) => n.vertexId === key)!.pointMm;
      const a = at(refs.from),
        b = at(refs.to);
      return {
        a,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        length: Math.hypot(b.x - a.x, b.y - a.y),
      };
    };
    const before = ends(raw),
      after = ends(out.next.plan.candidate);
    expect(after.length - before.length).toBeCloseTo(7, 2);
    expect(after.angle).toBeCloseTo(before.angle, 4);
    expect(after.a.x).toBeCloseTo(before.a.x, 3);
    expect(after.a.y).toBeCloseTo(before.a.y, 3);
  });
  it('rejects invalid targets and preserves the original state', () => {
    const s = start(),
      id = 'FP_L',
      refs = landmarks(raw, id, 'armhole')[0]!;
    for (const n of [0, Infinity, NaN, -201, 201])
      expect(() => construct(s, id, 'armhole', n, refs)).toThrow();
    expect(() => construct(s, id, 'depth', 3, { from: refs.to, to: refs.to })).toThrow();
    expect(() => construct(s, id, 'width', 3, { from: 'missing', to: refs.to })).toThrow();
    expect(() => construct(s, id, 'waist', -3, undefined, 99999)).toThrow();
    expect(s.past).toHaveLength(0);
  });
  it('subtracts the dart width where the level crosses the legs and rejects overlap', () => {
    const tip = { x: 50, y: 100 };
    const dart = {
      dart: {
        id: 'd',
        pieceId: 'BP_1',
        kind: 'edge',
        style: 'take-in',
        widthMm: 20,
        startId: 'a',
        endId: 'b',
        mouth: 0.5,
        tip,
      },
      guide: [tip],
      drills: [],
      lengthMm: 100,
      left: [{ x: 40, y: 0 }, tip],
      right: [{ x: 60, y: 0 }, tip],
    } as const;
    const at = (y: number, twice = false) =>
      waistIntake(
        { ...raw, authoredDarts: twice ? [dart, dart] : [dart] },
        'BP_1',
        { x: 0, y },
        { x: 120, y },
      );
    expect(at(50)).toBeCloseTo(10);
    expect(at(25)).toBeCloseTo(15);
    expect(at(105)).toBe(0);
    expect(() => at(50, true)).toThrow('overlap');
  });
  it('keeps the stitch line of the back when only the front receives the chest change', () => {
    const result = construct(start(), 'BP_1', 'chest', 12, undefined, undefined, 'first');
    expect(result.after - result.before).toBeCloseTo(12, 1);
    expect(material(result.next.plan.candidate, 'BP_1').ring).toEqual(material(raw, 'BP_1').ring);
    replay(result.next);
  });
  it('does not widen the cuff', () => {
    const id = 'SL_R';
    const cuff = (f: ShirtFixture) =>
      material(f, id).ring.reduce((a, b) => (a.pointMm.y < b.pointMm.y ? a : b));
    const before = cuff(raw);
    const after = construct(start(), id, 'sleeve', 12, landmarks(raw, id, 'sleeve')[0]);
    expect(cuff(after.next.plan.candidate).pointMm).toEqual(before.pointMm);
  });
  it('keeps a locked point through direct and grouped edits', () => {
    const s = start(),
      id = 'FP_L',
      refs = landmarks(raw, id, 'armhole')[0]!;
    const p = material(raw, id).ring.find((v) => v.vertexId === refs.to)!.pointMm;
    s.plan.rules = [
      {
        id: 'p',
        pieceId: id,
        label: 'Underarm',
        spec: { kind: 'point', sewing: true, at: refs.to },
        values: [p.x, p.y],
      },
    ];
    expect(() => construct(s, id, 'armhole', 8, refs)).toThrow(/Underarm|fixed/);
    expect(s.past).toHaveLength(0);
  });
  for (const mode of ['keep-a', 'keep-b'] as const)
    it('holds the chosen side · ' + mode, () => {
      const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
      const locked = mode === 'keep-a' ? seam.sideA.pieceId : seam.sideB.pieceId;
      const r = trueEnd(start(), seam.id, 'start', mode, 25);
      expect(material(r.next.plan.candidate, locked).ring).toEqual(material(raw, locked).ring);
      expect(r.after).toBeLessThan(1);
      replay(r.next);
    });
  it('refuses to rebuild the whole imported cut to fix a corner', () => {
    const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
    expect(() => matchFold(start(), seam.id, 'end', 'BP')).toThrow(/another edge/);
  });
  it('folds the shoulder on a panel with an authored allowance and restores it', () => {
    const seam = raw.seams.find((v) => v.name === 'Right shoulder')!;
    const configured = plan().operate!('BP', {
      kind: 'allowance',
      profile: { defaultMm: 5, edges: [], corners: [] },
    });
    const result = matchFold(beginDesk(configured.candidate, configured), seam.id, 'end', 'BP');
    expect(result.before).toBeGreaterThan(0.05);
    expect(result.after).toBeLessThanOrEqual(0.05);
    replay(result.next);
  });
  for (const end of ['start', 'end'] as const)
    it(
      'trues shoulder ' + end,
      () => {
        const id = raw.seams.find((v) => v.name === 'Right shoulder')!.id;
        const result = trueEnd(start(), id, end, 'blend', 25);
        expect(result.after).toBeLessThan(1);
        replay(result.next);
      },
      60000,
    );
  for (const side of ['first', 'second', 'both'] as const)
    it(
      'offers correction ' + side,
      () => {
        const id = 'FP_L',
          seam = raw.seams.find((v) => v.name === 'Left side')!.id;
        const initial = construct(start(), id, 'armhole', 8, landmarks(raw, id, 'armhole')[0]);
        const before = draftResult(initial.next.plan);
        const tolerance = { unit: 'mm' as const, limit: 3 };
        const result = balance(initial.next, id, seam, side, new Set(), tolerance);
        const verified = seeSeam(result.next, id, seam, new Set(), tolerance).change!.row!;
        expect(draftResult(initial.next.plan)).toEqual(before);
        expect(result.correction!.ease).toBeCloseTo(verified.expectedB - verified.a, 5);
        expect(result.correction!.residual).toBeCloseTo(
          Math.abs(verified.b - verified.expectedB),
          5,
        );
        expect(result.correction!.newGaps).toBe(result.correction!.adjacent.length);
        const highRisk = {
          ...result,
          correction: { ...result.correction!, risk: result.correction!.risk + 1 },
        };
        expect(rankCorrections({ first: highRisk, second: result })[0]?.choice).toBe('second');
        expect(result.after).toBeLessThan(0.05);
        expect(rankCorrections({ [side]: result })[0]?.movement).toBeGreaterThan(0);
        if (side === 'both')
          expect(result.correction!.changes.every((n) => Math.abs(n) > 0.05)).toBe(true);
        replay(result.next);
      },
      60000,
    );
});
