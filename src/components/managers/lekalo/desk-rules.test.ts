import { draftSheetsKey, readDraftSheets, type DraftSheet } from './draft-sheets';
import { shirtCalloutsKey } from './callouts';
import { shirtMeasurementSpecKey } from './points-of-measure';
import { applyEase, easeWalk } from './desk-ease';
import { applyShirtCustomSeams } from './sewing';
import { sameCut } from './studio-check';
import { makeShirtProjectDownload, readShirtProjectArchive } from './export-project';
import {
  activeSizeEntries,
  captureSizeRange,
  installArchiveEntries,
  restoreSizeRange,
} from './grading/size-archive';
import { makeShirtCardPatternDxf, shirtPatternWriteJob } from './export-pattern';
import { readLekaloShirtCatalog, shirtFixtureFromCatalog, shirtWorkspaceIdentity } from './fixture';
import { patternMarksKey } from './pattern-marks';
import { bendPath, linePath } from './hand-geometry';
import { insertContourStations } from './contour-insert';
import { stitchPiece } from './contour-stitch';
import { gradeDrawings } from './desk-grade-lines';
import { markPath, type PatternMark } from './pattern-marks';
import { applyShirtDarts, type ShirtDart } from './darts';
import { gradeDarts, sizeDart } from './desk-grade-darts';
import { matchSizeStations } from './grade-correspondence';
import { readPieceGrading } from './grading/operations';
import { saveGradeSheet } from './grading/document';
import { gradedNotches } from './studio-grade';
import { it, expect, vi, afterEach } from 'vitest';
import { readFile } from 'node:fs/promises';
import { readShirtPatternSource } from './pattern-source';
import { gradeReferences, projectReferences, referenceLines } from './desk-grade-references';
import { waistAnchor } from './desk-landmarks';
import { checkShirtSize, readShirtSizeState } from './size-range';
import { readShirtDraftProject } from './draft-project';
import { applyWorkspacePattern } from './workspace-pieces';
import { assertRules, ruleValues } from './desk-rules';
import { stationAnchor, ringAt } from './desk-measures';
import { beginDesk, stageDesk, travelDesk, restoreDesk, draftResult } from './contour-session';
import { type ContourPlan, reviewContour } from './contour-review';
import type { Rule } from './desk-rule-schema';
import { gradeAudit, gradeCommit, inspectGrade, transfer } from './desk-grading';
import { contourWriter, recoverRange } from './contour-storage';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { materialMotion } from './contour-stitch';
import { moveStations, outwardNormal } from './contour-geometry';
import type { ShirtFixture } from './fixture';
afterEach(() => vi.unstubAllGlobals());
const rect = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 200 },
  { x: 0, y: 200 },
];
const grade = rect.map((p) => ({ x: p.x * 1.1, y: p.y * 1.2 }));
const moved = rect.map((p, i) => (i === 1 ? { x: p.x + 5, y: p.y + 4 } : p));
const geometry = {
  pieces: [{ id: 'p', name: 'Panel', outline: rect, grades: { L: grade } }],
  removed: [],
};
async function setup() {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft',
    id: crypto.randomUUID(),
    size: 'M',
    name: 'Test',
  });
  const source = applyWorkspacePattern(fixture, geometry);
  const candidate = applyWorkspacePattern(fixture, {
    ...geometry,
    pieces: [{ ...geometry.pieces[0]!, outline: moved }],
  });
  const root: ContourPlan = {
    geometry,
    candidate: source,
    apply: vi.fn(),
    adjust: () => root,
    propose: () => ({ ...root, candidate }),
  };
  return { fixture, source, root, candidate };
}
it('transfers a waist by edge fraction, protects local references and removes only a matching anchor', async () => {
  const { fixture, source, root } = await setup();
  const waist = waistAnchor(source, 'p', 80);
  const target = applyWorkspacePattern(fixture, {
    ...geometry,
    pieces: [{ ...geometry.pieces[0]!, outline: grade }],
  });
  const state = stageDesk(beginDesk(source, root), [
    { pieceId: 'p', task: waist.task, landmark: waist },
  ]);
  const entries = gradeReferences(state, new Set());
  const { result } = projectReferences(entries, source, target);
  expect(referenceLines(target, result, 'p')[0]?.map((p) => p.y)).toEqual([96, 96]);
  const remove = gradeReferences({ ...state, root: state.plan, plan: root }, new Set());
  expect(projectReferences(remove, source, target, result).result).toEqual([]);
  expect(() => projectReferences(remove, source, target, [{ ...waist, fraction: 0.1 }])).toThrow(
    'independent',
  );
  expect(() => projectReferences(entries, source, { ...target, pieces: [] })).toThrow(
    'matching points',
  );
});
function rule(f: ShirtFixture, spec: Rule['spec'], pieceId = 'p'): Rule {
  return { id: 'one', label: 'Pinned', pieceId, spec, values: ruleValues(f, pieceId, spec) };
}
const line = { pieceId: 'p', sewing: false, at: 'p:cut:0', end: 'p:cut:1' };
const specs: Rule['spec'][] = [
  { kind: 'point', sewing: false, at: line.end },
  { kind: 'corner', sewing: false, at: line.end },
  { kind: 'tangent', sewing: false, at: line.at },
  { kind: 'direction', line, relative: { ...line, at: 'p:cut:2', end: 'p:cut:3' } },
  { kind: 'direction', line, relative: { ...line, at: 'p:cut:0', end: 'p:cut:3' } },
  {
    kind: 'length',
    watch: {
      id: 'pin',
      parts: [
        {
          pieceId: 'p',
          sewing: false,
          mode: 'along',
          a: stationAnchor(line.at),
          b: stationAnchor(line.end),
        },
      ],
    },
  },
];
for (const spec of specs)
  it('protects ' + spec.kind + ' without changing a candidate', async () => {
    const { source, candidate } = await setup();
    const r = rule(source, spec);
    expect(() => assertRules(source, [r])).not.toThrow();
    expect(() => assertRules(candidate, [r])).toThrow('release');
  });
it('replays a lock, rejects conflicts, supports release and branching', async () => {
  const { source, root } = await setup();
  const lock = rule(source, specs[0]!);
  const state = stageDesk(beginDesk(source, root), [{ pieceId: 'p', rules: [lock] }]);
  const moved = {
    pieceId: 'p',
    proposal: { move: { vertexId: line.end, dx: 1, dy: 1, radius: 34 } },
  };
  const saved = JSON.stringify({
    active: 'p',
    version: '1',
    past: state.past,
    future: [],
    result: draftResult(state.plan),
  });
  const restored = restoreDesk(saved, source, root, '1').state;
  expect(() => stageDesk(restored, [moved])).toThrow('Pinned');
  const step = stageDesk(restored, [{ pieceId: 'p', rules: [] }, moved]);
  expect(travelDesk(travelDesk(step, false), false).plan.rules).toEqual([lock]);
  expect(travelDesk(travelDesk(state, false), true).plan.rules).toEqual([lock]);
  expect(stageDesk(travelDesk(state, false), [moved]).future).toEqual([]);
});
it('preserves increments, scales per axis and refuses crossed or reordered outlines', () => {
  expect(transfer(rect, moved, grade, false, true)[1]).toEqual({ x: 137, y: 4 });
  expect(transfer(rect, moved, grade, true, true)[1]).toEqual({ x: 137.5, y: 4.8 });
  expect(() => transfer(rect, moved, grade.slice(1).concat(grade[0]!), true, true)).toThrow(
    'order',
  );
  expect(() => transfer(rect, moved, grade.slice().reverse(), false, true)).toThrow('direction');
  expect(() =>
    transfer(rect, [...rect.slice(0, 1), { x: -200, y: 40 }, ...rect.slice(2)], grade, false, true),
  ).toThrow();
});
it('matches only unique corners, preserves sampling and respects studio locks', async () => {
  const { source, root, candidate } = await setup();
  const review = reviewContour(source, candidate, 'p', new Set());
  const samples = [...grade.slice(1), grade[0]!, { x: 66, y: 0 }];
  const check = (outline: typeof grade, locked = false) => {
    const g = { ...geometry, pieces: [{ ...geometry.pieces[0]!, grades: { L: outline } }] };
    const state = beginDesk(source, root);
    return inspectGrade(
      'L',
      {
        ...state,
        plan: {
          ...root,
          candidate,
          geometry: locked
            ? saveGradeSheet(g, {
                pieceId: 'p',
                sizes: ['M', 'L'],
                base: 'M',
                anchors: [],
                rows: [],
                locked: ['L'],
              })
            : g,
        },
      },
      review,
      'p',
      undefined,
      [],
    );
  };
  const out = await check(samples);
  expect(out.blocked).toBeUndefined();
  expect(out.shapes[0]!.after).toEqual([
    { x: 137, y: 4 },
    grade[2],
    grade[3],
    grade[0],
    { x: 68.5, y: 2 },
  ]);
  expect(out.shapes[0]!.mapped).toHaveLength(1);
  expect((await check(samples.slice().reverse())).blocked).toBeTruthy();
  const differing = await check([...samples.slice(0, -1), { x: 66, y: 27 }]);
  expect(differing.blocked).toContain('Different point count');
  expect(differing.shapes[0]!.problem).toEqual([differing.shapes[0]!.overlay.at(-1)]);
  expect(differing.shapes[0]!.after).toBeUndefined();
  expect((await check(samples, true)).blocked).toContain('Grading Studio');
  const a = ringAt(source, 'p', false)!,
    b = ringAt(candidate, 'p', false)!;
  const peer = [...a.slice(2), a[0]!, { vertexId: 'extra', pointMm: { x: 60, y: 0 } }, a[1]!];
  expect(matchSizeStations(a, b, peer).moved[3]!.pointMm).toEqual({ x: 62.5, y: 2 });
  expect(() =>
    matchSizeStations(
      peer,
      peer.map((v) => (v.vertexId === 'extra' ? { ...v, pointMm: { x: 60, y: 1 } } : v)),
      a,
    ),
  ).toThrow('anchors');
});

it('carries fixed and scaled dart axes and protects independent intake and removal', async () => {
  const { source, fixture } = await setup();
  const peer = applyWorkspacePattern(fixture, {
    ...geometry,
    pieces: [{ ...geometry.pieces[0]!, outline: grade }],
  });
  const dart: ShirtDart = {
    id: 'dart',
    pieceId: 'p',
    kind: 'edge',
    style: 'take-in',
    startId: 'p:cut:0',
    endId: 'p:cut:1',
    mouth: 0.5,
    widthMm: 12,
    tip: { x: 0.5, y: 0.4 },
  };
  const edited = applyShirtDarts(source, [dart], true);
  const fixed = gradeDarts(source, edited, peer, peer, [], false).darts;
  expect(fixed[0]?.widthMm).toBe(12);
  const check = applyShirtDarts(peer, fixed, true);
  expect(check.authoredDarts![0]!.lengthMm).toBeCloseTo(80);
  expect(sizeDart(dart, source, peer, true).widthMm).toBeCloseTo(13.2);
  expect(gradeDarts(edited, source, check, peer, fixed, false).darts).toEqual([]);
  expect(() =>
    gradeDarts(edited, source, check, peer, [{ ...fixed[0]!, widthMm: 10 }], false),
  ).toThrow('independent');
  expect(() => gradeDarts(edited, source, peer, peer, [], false)).toThrow('missing');
  const node = ringAt(source, 'p', false)!;
  for (const from of ['start', 'end'] as const) {
    const mark: PatternMark = {
      mode: 'notch',
      pieceId: 'p',
      id: 'measured',
      points: [{ x: 0.5, y: 0 }],
      edges: [node[0]!.vertexId, node[1]!.vertexId],
      notchDistance: { from, mm: 45 },
    };
    const next = gradedNotches([], [mark], peer, []);
    expect(markPath(peer, next[0]!)[0]!.x).toBeCloseTo(from === 'start' ? 45 : 87);
    expect(() =>
      gradedNotches([], [{ ...mark, notchDistance: { from, mm: 150 } }], peer, []),
    ).toThrow();
  }
});

it('reuses Studio point matches and keeps witnesses, exceptions and the original size intact', async () => {
  const { fixture, source, root, candidate } = await setup();
  const linked = (independent = false) =>
    saveGradeSheet(geometry, {
      pieceId: 'p',
      sizes: ['M', 'L'],
      base: 'M',
      rows: [],
      locked: [],
      anchors: rect.map((at, index) => ({
        id: 'corner-' + index,
        links: [
          { size: 'M', index, at, source: 'confirmed' },
          {
            size: 'L',
            index,
            at: grade[index]!,
            source: 'confirmed',
            exception: independent && index === 1,
          },
        ],
      })),
    });
  const inspect = (g: ReturnType<typeof linked>) =>
    inspectGrade(
      'L',
      {
        ...beginDesk(source, root),
        plan: { ...root, candidate, geometry: g },
      },
      reviewContour(source, candidate, 'p', new Set()),
      'p',
      undefined,
      [],
    );
  const g = linked(),
    r = await inspect(g);
  expect(r.blocked).toBeUndefined();
  const out = gradeCommit(g, [r]).geometry!;
  const model = readPieceGrading(applyWorkspacePattern(fixture, out), out, 'p');
  expect(model.stale.size).toBe(0);
  expect(model.rings.get('L')!.anchors.get('corner-1')).toEqual({ x: 137, y: 4 });
  expect(model.sheet.rows.find((row) => row.size === 'L')?.original).toEqual(grade);
  expect(model.sheet.anchors[1]!.links.find((l) => l.size === 'L')?.exception).toBe(true);
  expect((await inspect(linked(true))).blocked).toContain('individual correction');
  expect(() => gradeCommit(linked(), [r])).toThrow('changed');
});

function memory() {
  const data = new Map<string, string>();
  let fail = '';
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (fail && k.endsWith(fail)) throw Error('quota');
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
  return {
    store,
    data,
    block: (key: string) => {
      fail = key;
    },
  };
}
it('guards the full set, restores all sizes on a failed write, undoes and redoes together', () => {
  const { store, data, block } = memory();
  const write = contourWriter('M', store);
  const changes = ['S', 'L'].map((identity) => ({
    identity,
    before: null,
    after: '{}',
    check: () => {},
  }));
  block(':L');
  expect(() => write({ a: 1 }, [], {}, [], changes)).toThrow('restored');
  expect(data.size).toBe(0);
  block('');
  write({ a: 1 }, [], {}, [], changes);
  const after = [...data];
  const reverse = changes.map((g) => ({ ...g, before: g.after, after: null }));
  write({}, [], {}, [], reverse);
  expect(data.size).toBe(4);
  write({ a: 1 }, [], {}, [], changes);
  expect([...data]).toEqual(after);
  store.setItem('lekalo:shirt-pieces:1:L', 'other');
  expect(() => write({}, [], {}, [], reverse)).toThrow('changed');
  expect(data.get('lekalo:shirt-pieces:1:M')).toBe('{"a":1}');
});
it('recovers interrupted sizes after a persistent storage failure', () => {
  const { store, data, block } = memory();
  const key = 'lekalo:shirt-pieces:1:L';
  store.setItem(key, 'old');
  block(':L');
  expect(() =>
    contourWriter('M', store)(
      {},
      [],
      {},
      [],
      [{ identity: 'L', before: 'old', after: 'new', check: () => {} }],
    ),
  ).toThrow('interrupted');
  block('');
  recoverRange('M', store);
  expect([...data]).toEqual([[key, 'old']]);
});
const original = process.env.LEKALO_SHIRT_TEST_RUL_DXF?.replace(/\.dxf$/i, '.rul');
it.skipIf(!original)(
  'transfers a real stitch move through RUL expansion and protects independent sizes',
  async () => {
    vi.stubGlobal('localStorage', memory().store);
    const name = 'allsizes-l-m-s-xl-xs';
    const bytes = await readFile('public/lekalo/sample/' + name + '.dxf');
    const files = {
      file: new File([Uint8Array.from(bytes)], name + '.dxf'),
      rul: new File([Uint8Array.from(await readFile(original!))], name + '.rul'),
    };
    const source = (await readShirtPatternSource(files, 'M')).fixture;
    const document = readShirtSizeState((await readShirtPatternSource(files, 'L')).fixture);
    const id = 'BP_1',
      piece = source.pieces.find((v) => v.pieceId === id)!;
    const ring = ringAt(source, id, true)!;
    const n = outwardNormal(ring, 0, true)!;
    const move = moveStations(
      ring,
      [ring[0]!.vertexId, ring[1]!.vertexId],
      { x: n.x * 5, y: n.y * 5 },
      { before: 0, after: 0 },
    );
    const edits = {
      [id]: {
        name: 'Back',
        ...shirtPieceDimensions(piece),
        moves: [materialMotion(source, id, move)],
      },
    };
    const candidate = applyShirtPieceEdits(source, edits);
    const root: ContourPlan = {
      geometry: { pieces: [], removed: [] },
      candidate: source,
      apply: vi.fn(),
      adjust: () => root,
      propose: () => ({ ...root, candidate }),
    };
    const state = stageDesk(beginDesk(source, root), [{ pieceId: id, proposal: { move } }]);
    const review = reviewContour(source, candidate, id, new Set());
    const data = {
      document,
      fixture: document.fixture,
      independent: false,
      before: null,
      check: () => {},
    };
    const row = await inspectGrade('L', state, review, id, async () => data, []);
    expect(row.blocked).toBeUndefined();
    expect(row.shapes[0]!.sewing).toBe(true);
    const station = ringAt(document.fixture, id, true)![0]!;
    const shift = {
      piece: id,
      sewing: true,
      vertex: station.vertexId,
      ...station.pointMm,
      dx: 0.1,
      dy: -0.1,
    };
    const local = await inspectGrade(
      'L',
      state,
      review,
      id,
      async () => data,
      [],
      false,
      undefined,
      [shift],
    );
    expect(local.blocked).toBeUndefined();
    expect(local.editable).toBe(true);
    expect(local.shapes[0]!.after![0]!.x - row.shapes[0]!.after![0]!.x).toBeCloseTo(0.1);
    expect(local.shapes[0]!.overlay[0]!.x - row.shapes[0]!.overlay[0]!.x).toBeCloseTo(shift.dx);
    expect(local.shapes[0]!.overlay[0]!.y - row.shapes[0]!.overlay[0]!.y).toBeCloseTo(shift.dy);
    expect(local.shapes[0]!.overlay[1]).toEqual(row.shapes[0]!.overlay[1]);
    expect(local.change!.after).not.toEqual(row.change!.after);
    const untouchedBase = beginDesk(source, root);
    const onlyLocal = await inspectGrade(
      'L',
      untouchedBase,
      reviewContour(source, source, id, new Set()),
      id,
      async () => data,
      [],
      false,
      undefined,
      [shift],
    );
    expect(onlyLocal.blocked).toBeUndefined();
    expect(onlyLocal.change!.after).not.toBeNull();
    expect(untouchedBase.past).toHaveLength(0);
    const stale = await inspectGrade(
      'L',
      state,
      review,
      id,
      async () => data,
      [],
      false,
      undefined,
      [{ ...shift, x: shift.x + 2 }],
    );
    expect(stale.blocked).toMatch(/size point/);
    expect(stale.change).toBeUndefined();
    expect(row.audit?.total).toBe(document.fixture.seams.length);
    expect(row.audit?.unplanned).toBeGreaterThan(0);
    const join = source.seams.find((v) => v.name === 'Right side')!;
    const ease = {
      seam: join.id,
      sections: easeWalk(source, join).sections.map(({ key }) => ({ section: key, easeMm: 2 })),
    };
    const withEase = applyShirtCustomSeams(source, applyEase(source, [], ease));
    const easeState = beginDesk(source, { ...root, candidate: withEase, easeEdits: [ease] });
    const easeRow = await inspectGrade(
      'L',
      easeState,
      reviewContour(source, withEase, id, new Set()),
      id,
      async () => ({ ...data, seamsBefore: null }),
      [],
    );
    expect(easeRow.blocked).toBeUndefined();
    expect(easeRow.change?.columns?.map((c) => c.index)).toEqual([3]);
    expect(JSON.parse(easeRow.change!.columns![0]!.after!)[0].id).toBe(join.id);
    const all = checkShirtSize(document.fixture, review.tolerance.unit, review.tolerance.limit);
    const unplanned = all.find(
      (c) => c.report.source === 'No target' && c.report.raw !== undefined,
    )!;
    expect(gradeAudit([], [unplanned]).lost).toEqual([unplanned.seam.name]);
    const gap = { ...unplanned, report: { ...unplanned.report, raw: unplanned.report.raw! + 5 } };
    expect(gradeAudit([gap], [unplanned]).findings[0]?.detail).toContain('no planned ease');
    expect(
      gradeAudit([{ ...unplanned, notchIssue: 'Missing notch' }]).findings[0]?.detail,
    ).toContain('Missing notch');
    const anchor = {
      pieceId: id,
      task: 'depth' as const,
      sewing: true,
      from: ring[0]!.vertexId,
      to: ring[50]!.vertexId,
    };
    const remember = { pieceId: id, task: anchor.task, landmark: anchor };
    const refs = stageDesk(beginDesk(source, root), [remember]);
    const inspectReferences = (s: typeof refs, geometry = document.geometry) =>
      inspectGrade(
        'L',
        s,
        reviewContour(source, s.plan.candidate, id, new Set()),
        id,
        async () => ({
          ...data,
          geometryBefore: JSON.stringify(geometry),
          document: { ...document, geometry },
        }),
        [],
      );
    const only = await inspectReferences(refs);
    expect(only.blocked).toBeUndefined();
    expect(only.change?.after).toEqual(only.change?.before);
    expect(only.shapes[0]?.references).toHaveLength(1);
    expect(JSON.parse(only.change!.columns![0]!.after!).fitLandmarks).toEqual([anchor]);
    const combined = await inspectReferences(stageDesk(state, [remember]));
    expect(combined.blocked).toBeUndefined();
    expect(combined.change?.after).toBe(row.change?.after);
    expect(combined.change?.columns?.map((c) => c.index)).toEqual([2]);
    const conflict = await inspectReferences(refs, {
      ...document.geometry,
      fitLandmarks: [{ ...anchor, to: ring[30]!.vertexId }],
    });
    expect(conflict.blocked).toMatch(/independent reference/i);
    expect(conflict.change).toBeUndefined();
    const untouched = await inspectReferences(travelDesk(refs, false));
    expect(untouched.audit?.total).toBe(document.fixture.seams.length);
    expect(untouched.change).toBeUndefined();
    expect(() => gradeCommit(root.geometry!, [row, row])).toThrow();
    expect(() => gradeCommit(root.geometry!, [row, conflict])).toThrow();
    const line: PatternMark = {
      id: 'chest-line',
      pieceId: id,
      mode: 'line',
      points: [
        { x: 0.4, y: 0.45 },
        { x: 0.56, y: 0.45 },
      ],
      selectionGroup: 'pair',
    };
    const second = {
      ...line,
      id: 'paired-line',
      points: line.points.map((p) => ({ ...p, y: p.y + 0.07 })),
    };
    const drawn = {
      ...candidate,
      authoredPatternMarks: [...(source.authoredPatternMarks ?? []), line, second],
    };
    const drawingState = {
      ...state,
      plan: { ...state.plan, candidate: drawn },
      past: [...state.past, { pieceId: id, internal: { put: [line, second], remove: [] } }],
    };
    const graded = await inspectGrade(
      'L',
      drawingState,
      reviewContour(source, drawn, id, new Set()),
      id,
      async () => ({ ...data, marksBefore: null }),
      [],
    );
    expect(graded.blocked).toBeUndefined();
    const gradedMarks: PatternMark[] = JSON.parse(
      graded.change!.columns!.find((c) => c.index === 1)!.after!,
    );
    const stored = gradedMarks.find((m) => m.id === line.id)!;
    expect(stored.selectionGroup).toBe('pair');
    const paths = graded.shapes[0]!.drawings!;
    expect(paths[1]![0]!.y - paths[0]![0]!.y).toBeCloseTo(
      markPath(drawn, second)[0]!.y - markPath(drawn, line)[0]!.y,
      5,
    );
    const width = (pts: readonly { x: number }[]) => pts.at(-1)!.x - pts[0]!.x;
    expect(width(graded.shapes[0]!.drawings![0]!)).toBeCloseTo(width(markPath(drawn, line)), 5);
    expect(() =>
      gradeDrawings(source, drawn, document.fixture, document.fixture, gradedMarks, false),
    ).toThrow(/independent/i);
    const saved = gradeCommit(root.geometry!, [row]).range![0]!;
    expect(JSON.parse(saved.after!)[id].moves[0].stitch.offsets.length).toBeGreaterThan(0);
    const inserted = insertContourStations(
      source,
      source,
      root.geometry!,
      stitchPiece(source, piece)!,
      { name: 'Back', ...shirtPieceDimensions(piece), moves: [] },
      0,
      { kind: 'split', ratio: 0.4 },
      true,
      '61b0a7f6-26ad-4483-9bc5-6122bf6e39c8',
    );
    const base = applyWorkspacePattern(source, inserted.nextState);
    const changed = applyShirtPieceEdits(base, { [id]: inserted.edit });
    const splitState = {
      ...state,
      root: { ...root, base: source },
      plan: { ...root, base, candidate: changed, geometry: inserted.nextState },
    };
    const grade = async () => ({ ...data, geometryBefore: null, marksBefore: null });
    const splitRow = await inspectGrade(
      'L',
      splitState,
      reviewContour(source, changed, id, new Set()),
      id,
      grade,
      [],
    );
    expect(splitRow.blocked).toBeUndefined();
    expect(splitRow.change?.columns?.[0]?.index).toBe(2);
    expect(splitRow.shapes[0]!.after?.length).toBe(ring.length + 1);
    const transferred = splitRow.change!;
    const largeGeometry = JSON.parse(transferred.columns![0]!.after!);
    const largeEdits = JSON.parse(transferred.after!);
    const largeSplit = document.rebuild(
      applyWorkspacePattern(document.raw, largeGeometry),
      largeEdits,
    );
    const undoSplit = await inspectGrade(
      'L',
      {
        ...state,
        source: changed,
        root: splitState.plan,
        plan: splitState.root,
      },
      reviewContour(changed, source, id, new Set()),
      id,
      async () => ({
        ...data,
        fixture: largeSplit,
        geometryBefore: transferred.columns![0]!.after,
        before: transferred.after,
        document: { ...document, geometry: largeGeometry, fixture: largeSplit, edits: largeEdits },
      }),
      [],
    );
    expect(undoSplit.blocked).toBeUndefined();
    expect(undoSplit.shapes[0]!.after).toHaveLength(ring.length);

    const span = linePath(ring.slice(0, 2).map((v) => v.pointMm));
    const seed = '9155dd2c-8a36-4c48-b356-322d559d4de5';
    const curve = insertContourStations(
      source,
      source,
      root.geometry!,
      stitchPiece(source, piece)!,
      { name: 'Back', ...shirtPieceDimensions(piece), moves: [] },
      0,
      {
        kind: 'reshape',
        start: ring[0]!.vertexId,
        end: ring[1]!.vertexId,
        lo: 0,
        hi: span.total,
        sewing: true,
        seed,
        points: bendPath(span, span.total / 2, 4),
      },
      true,
      seed,
    );
    const curveBase = applyWorkspacePattern(source, curve.nextState);
    const curved = applyShirtPieceEdits(curveBase, { [id]: curve.edit });
    const shaped = await inspectGrade(
      'L',
      {
        ...splitState,
        plan: { ...root, base: curveBase, geometry: curve.nextState, candidate: curved },
      },
      reviewContour(source, curved, id, new Set()),
      id,
      grade,
      [],
      true,
    );
    expect(shaped.blocked).toBeUndefined();
    expect(shaped.shapes[0]!.after!.length).toBeGreaterThan(ring.length);
    expect(shaped.change?.columns?.[0]?.index).toBe(2);

    const profile = { defaultMm: 7, edges: [], corners: [] };
    const withAllowance = applyShirtPieceEdits(source, {
      [id]: { name: 'Back', ...shirtPieceDimensions(piece), moves: [], allowanceProfile: profile },
    });
    const allowance = await inspectGrade(
      'L',
      { ...state, plan: { ...root, candidate: withAllowance } },
      reviewContour(source, withAllowance, id, new Set()),
      id,
      grade,
      [],
    );
    expect(allowance.blocked).toBeUndefined();
    expect(JSON.parse(allowance.change!.after!)[id].allowanceProfile).toEqual(profile);
    expect(allowance.shapes[0]!.allowance?.length).toBeGreaterThan(2);
    const custom = await inspectGrade('L', state, review, id, grade, [], false, undefined, [
      { ...shift, allowanceMm: 8 },
    ]);
    expect(custom.blocked).toBeUndefined();
    expect(custom.shapes[0]!.width).toBe(8);
    expect(custom.shapes[0]!.stage).not.toEqual(custom.shapes[0]!.overlay);
    expect(JSON.parse(custom.change!.after!)[id].allowanceProfile.defaultMm).toBe(8);
    const cut = piece.contours[0].vertices;
    const marks = gradedNotches(
      [],
      [
        {
          mode: 'notch',
          pieceId: id,
          id: 'n1',
          points: [cut[0]!.pointMm],
          edges: [cut[0]!.vertexId, cut[1]!.vertexId],
          edgeFraction: 0.4,
        },
      ],
      source,
      [],
    );
    const notched = { ...candidate, authoredPatternMarks: marks };
    const notchRow = await inspectGrade(
      'L',
      { ...state, plan: { ...state.plan, candidate: notched } },
      reviewContour(source, notched, id, new Set()),
      id,
      grade,
      [],
    );
    expect(notchRow.blocked).toBeUndefined();
    expect(notchRow.change?.columns?.[0]?.index).toBe(1);
    expect(
      JSON.parse(notchRow.change!.columns![0]!.after!).some((m: { id: string }) => m.id === 'n1'),
    ).toBe(true);
    const locked = await inspectGrade(
      'L',
      state,
      review,
      id,
      async () => ({ ...data, independent: true }),
      [],
    );
    expect(locked.blocked).toContain('Independent');
    const obsolete = await inspectGrade(
      'L',
      state,
      review,
      id,
      async () => ({ ...data, before: JSON.stringify({ removedPiece: { moves: [] } }) }),
      [],
    );
    expect(obsolete.blocked).toContain('unresolved edits');
    expect(() => gradeCommit(root.geometry!, [row, locked])).toThrow();

    // A contour transfer writes the size's edit and drawing columns without
    // opening the separate chest measurement view or recording a chest row.
    const dart: ShirtDart = {
      kind: 'fish-eye',
      id: 'waist-dart',
      pieceId: id,
      top: { x: 0.3, y: 0.4 },
      bottom: { x: 0.3, y: 0.65 },
      widest: 0.5,
      widthMm: 12,
    };
    const withDart = applyShirtDarts(drawn, [dart], true);
    const inspectDart = (saved: string | null) =>
      inspectGrade(
        'L',
        {
          ...drawingState,
          plan: { ...drawingState.plan, candidate: withDart },
        },
        reviewContour(source, withDart, id, new Set()),
        id,
        async () => ({ ...data, marksBefore: null, dartsBefore: saved }),
        [],
      );
    const drawnDart = await inspectDart(null);
    expect(drawnDart.blocked).toBeUndefined();
    expect(drawnDart.shapes[0]!.darts).toHaveLength(1);
    expect(drawnDart.change!.columns!.map((c) => c.index)).toEqual([1, 4]);
    expect((await inspectDart(JSON.stringify([dart]))).blocked).toContain('saved darts');
    const committed = gradeCommit(root.geometry!, [drawnDart]);
    contourWriter(shirtWorkspaceIdentity(source))(
      edits,
      [line, second],
      root.geometry,
      [],
      committed.range,
    );
    const large = readShirtSizeState(document.raw).fixture;
    const points = (f: ShirtFixture) => ringAt(f, id, true)!.map((v) => v.pointMm);
    expect(points(large)).not.toEqual(points(document.fixture));
    const small = (await readShirtPatternSource(files, 'S')).fixture;
    const { source: dxf } = await readShirtPatternSource(files, 'M');
    const active = readShirtSizeState(source).fixture;
    const drawing = (size: string, width: number): DraftSheet => ({
      id: 'guide',
      name: 'Placket',
      origin: { x: 5, y: 7 },
      width,
      height: 180,
      grain: 90,
      notes: size,
      measurements: { width },
      points: [
        { id: 'a', name: 'A', rule: { type: 'fixed', at: { x: 0, y: 0 } } },
        { id: 'b', name: 'B', rule: { type: 'fixed', at: { x: width, y: 0 } } },
      ],
      lines: [{ from: 'a', to: 'b', kind: 'guideline' }],
    });
    const drawingsKey = (f: ShirtFixture) => draftSheetsKey(shirtWorkspaceIdentity(f));
    localStorage.setItem(drawingsKey(source), JSON.stringify([drawing('M', 40)]));
    localStorage.setItem(drawingsKey(document.raw), JSON.stringify([drawing('L', 45)]));
    const notes = [{ id: 'l-note', text: 'L only • check sleeve' }];
    const spec = {
      extraSizes: [],
      sampleSize: 'L',
      bodyRows: [{ key: 'chest', label: 'L chest', valuesMm: { L: 980 } }],
    };
    localStorage.setItem(shirtCalloutsKey(document.raw), JSON.stringify(notes));
    localStorage.setItem(shirtMeasurementSpecKey(document.raw), JSON.stringify(spec));
    const snapshot = await captureSizeRange(active, dxf);
    for (const f of [source, document.raw])
      for (const key of [shirtCalloutsKey(f), shirtMeasurementSpecKey(f), drawingsKey(f)]) {
        const before = localStorage.getItem(key);
        localStorage.setItem(key, '[]');
        expect(() => snapshot!.assertCurrent()).toThrow('changed');
        if (before === null) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
        snapshot!.assertCurrent();
      }
    expect(points(snapshot!.peers.get('L')!)).toEqual(points(large));
    const { blob } = await makeShirtProjectDownload(active, dxf, {
      placements: active.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
      editable: { geometry: root.geometry!, edits, seams: [] },
      gradingRules: files.rul,
      patternMarks: [line, second],
      sizeSnapshot: snapshot,
      draftSheets: readDraftSheets(shirtWorkspaceIdentity(source)),
    });
    localStorage.setItem(patternMarksKey(document.raw), '[]');
    expect(() => snapshot!.assertCurrent()).toThrow('changed');
    const fresh = memory();
    vi.stubGlobal('localStorage', fresh.store);
    const archive = await readShirtProjectArchive(new File([blob], 'graded.zip'));
    const restored = archive.document;
    if (!('file' in restored)) throw Error('Missing archived DXF');
    expect(fresh.data.size).toBe(0);
    const damage = structuredClone(archive.editable.sizeRange!);
    damage.rows.find((r) => r.size === 'L')!.cut!.sha256 = '0'.repeat(64);
    await expect(restoreSizeRange(restored, 'M', damage, () => {})).rejects.toThrow(
      'Source changed',
    );
    expect(fresh.data.size).toBe(0);
    const m = (await readShirtPatternSource(restored, 'M')).fixture;
    installArchiveEntries([
      ...archive.rangeEntries,
      ...activeSizeEntries(m, archive.project, archive.editable.edits),
    ]);
    const l = (await readShirtPatternSource(restored, 'L')).fixture;
    expect(readDraftSheets(shirtWorkspaceIdentity(l))).toEqual([drawing('L', 45)]);
    expect(readDraftSheets(shirtWorkspaceIdentity(m))).toEqual([drawing('M', 40)]);
    expect(JSON.parse(localStorage.getItem(shirtCalloutsKey(l))!)).toEqual(notes);
    expect(JSON.parse(localStorage.getItem(shirtMeasurementSpecKey(l))!)).toMatchObject(spec);
    const s = (await readShirtPatternSource(restored, 'S')).fixture;
    expect(points(readShirtSizeState(s).fixture)).toEqual(points(small));
    expect(points(readShirtSizeState(m).fixture)).toEqual(points(active));
    expect(points(readShirtSizeState(l).fixture)).toEqual(points(large));
    expect(readShirtSizeState(l).darts).toMatchObject([{ id: dart.id, widthMm: 12 }]);
    expect(readShirtSizeState(s).darts).toEqual([]);
    expect(
      readShirtSizeState(l)
        .marks.filter((v) => v.selectionGroup === 'pair')
        .map((v) => v.id),
    ).toEqual([line.id, second.id]);
    // Save again in L. M explicitly cleared its notes, S never had a record.
    localStorage.setItem(shirtCalloutsKey(m), '[]');
    const reverse = await captureSizeRange(l, (await readShirtPatternSource(restored, 'L')).source);
    expect(reverse!.archive!.rows.find((r) => r.size === 'M')!.cut!.draftSheets).toEqual([
      drawing('M', 40),
    ]);
    expect(reverse!.archive!.rows.find((r) => r.size === 'M')!.cut!.callouts).toEqual([]);
    expect(reverse!.archive!.rows.find((r) => r.size === 'S')?.cut?.callouts).toBeUndefined();
    localStorage.removeItem(shirtCalloutsKey(m));
    expect(() => reverse!.assertCurrent()).toThrow('changed');
    const deleted = await captureSizeRange(l, (await readShirtPatternSource(restored, 'L')).source);
    expect(deleted!.archive!.rows.find((r) => r.size === 'M')!.cut!.callouts).toBeUndefined();
    let referenceBlocks: string | undefined;
    for (const token of ['M', 'L']) {
      const current = await readShirtPatternSource(restored, token);
      const live = readShirtSizeState(current.fixture).fixture;
      const out = await makeShirtCardPatternDxf(live, current.source, {
        techCardId: 271,
        scope: shirtPatternWriteJob(live, current.source).scope,
        fileName: 'range.dxf',
      });
      if (!out) throw Error('No card output from ' + token);
      // The manifest may vary. Every DXF block, including its label, must stay identical.
      const blocks = (await out.blob.text())
        .split(/\r?\nBLOCKS\r?\n/)[1]
        ?.split(/\r?\nENDSEC\r?\n/)[0];
      expect(blocks).toBeTruthy();
      referenceBlocks ??= blocks;
      expect(blocks).toBe(referenceBlocks);
      const catalog = await readLekaloShirtCatalog(await out.blob.arrayBuffer(), out.fileName);
      expect(catalog.sizeOptions).toEqual(source.sizeOptions);
      for (const size of source.sizeOptions) {
        const expected = readShirtSizeState(
          (await readShirtPatternSource(restored, size)).fixture,
        ).fixture;
        const actual = shirtFixtureFromCatalog(catalog, out.fileName, size);
        const counts = (f: ShirtFixture) =>
          shirtPatternWriteJob(f, dxf)
            .pieces.map((p) => {
              const a = p.sizes[0]!;
              return [
                p.identity,
                !!a.seam,
                !!a.grain,
                a.notches.length,
                a.internal.length,
                a.drills.length,
              ];
            })
            .sort();
        expect(counts(actual), size).toEqual(counts(expected));
        const back = (f: ShirtFixture) =>
          shirtPatternWriteJob(f, dxf).pieces.find((p) => p.identity === id)!.sizes[0]!;
        // Card layout may translate an entire block. Use a single cut origin for
        // both contours so a shift of the sewing line alone cannot go unnoticed.
        function local(f: ShirtFixture, kind: 'cut' | 'seam') {
          const shape = back(f);
          return shape[kind]!.map((p) => ({ x: p.x - shape.bbox.minX, y: p.y - shape.bbox.minY }));
        }
        for (const kind of ['cut', 'seam'] as const)
          expect(
            sameCut(local(expected, kind), local(actual, kind)),
            token + ' → ' + size + ' ' + kind,
          ).toBe(true);
      }
    }
  },
  90000,
);

it('restores previous columns when a size archive hits storage quota', () => {
  const { store, data, block } = memory();
  store.setItem('one', 'old');
  block('three');
  expect(() =>
    installArchiveEntries(
      [
        ['one', 1],
        ['two', 2],
        ['three', 3],
      ],
      store,
    ),
  ).toThrow('quota');
  expect([...data]).toEqual([['one', 'old']]);
});
