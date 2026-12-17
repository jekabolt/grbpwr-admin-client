import { describe, expect, it, vi } from 'vitest';
import { readSkippedSeamIds } from './fitting-operations';
import { projectElastic, readElastic, sheetElastic } from './elastic';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { pathOf } from 'lib/grade-map/geom';
import { anchorOf, outlineAnchor } from 'lib/seams/anchor';
import { runsOfPiece } from 'lib/seams/frame';
import type { AnchorHit } from 'lib/seams/types';
import { occupiedJoins } from './sheet-seams';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { sheetStitchIntervals, walkSheetSeams } from './sheet-walk';
import { orientUnitJoins, registeredIntervals } from './sheet-joins';
import { facingIron, sheetIronMarks, sheetStacks } from './sheet-press';
import {
  cardSchema,
  hasMixedSheetFabrics,
  layerSettings,
  unresolvedSheetSeams,
  sheetAttachment,
  type LayerCard,
} from './sheet-layers';
import { sheetInterfacings } from './sheet-fusing';
import { projectShirtInterfacing } from './interfacing';
import { lowerWeltLine, sheetSurfaceGuides, surfaceJunction } from './sheet-surfaces';
import { patchSewingLine } from './sheet-patch';
import {
  posedDirection,
  pairPocketMounts,
  pocketEdges,
  registeredEnd,
  type PocketMount,
} from './sheet-pockets';
import { registeredRanges, resolveSheetRuns, sewingRun } from './sheet-runs';
import { sewingTwin } from './pattern-sheets';

const empty: LayerCard = { sheets: [], pieces: [], operations: [], seams: [] };
const cut = [
  { x: 25, y: 7 },
  { x: 205, y: 7 },
  { x: 168, y: 118 },
  { x: 25, y: 130 },
];

describe('pattern sheet import', () => {
  it('uses the sewing line for elastic and preserves edits and removal', () => {
    const piece = {
      pieceId: 'p',
      pieceLineKey: 'first',
      contours: [
        {
          vertices: [
            { x: -9, y: -9 },
            { x: 178, y: -9 },
            { x: 178, y: 29 },
            { x: -9, y: 29 },
          ].map((pointMm) => ({ pointMm })),
        },
      ],
    };
    const samples = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 162, y: 0 },
    ];
    const line = { pieceId: 'p', samples, fitSewingSamples: samples, walkBackward: true };
    const fixture = {
      pieces: [piece],
      tableProjection: { pieces: [piece] },
      pieceFeatures: new Map(),
      seams: [
        {
          id: 'edge',
          sideA: line,
          sideB: { ...line, pieceId: 'b' },
          direction: 'same',
          stitchOn: 'sewing',
          proportional: true,
        },
      ],
      sheetLayers: {
        lineByPiece: new Map([['p', 'first']]),
        card: {
          seams: [{ seam_key: 'edge', status: 'confirmed' }],
          operations: [
            {
              operationNumber: 1,
              seamKeys: ['edge'],
              pieceLineKeys: ['first'],
              outputUnitKey: 'joined',
            },
            {
              operationNumber: 2,
              inputKeys: ['joined'],
              elastic: {
                pieceLineKey: 'first',
                widthMm: 15,
                seamKey: 'edge',
                trimStartMm: 2,
                trimEndMm: 10,
                takeUpMm: 30,
              },
            },
          ],
        },
      },
    } as unknown as ShirtFixture;
    let value: string | null = null;
    vi.stubGlobal('localStorage', { getItem: () => value });
    try {
      const imported = sheetElastic(fixture);
      expect(readElastic('first', fixture)).toEqual(imported);
      const [op] = imported;
      expect(op?.ratio).toBe(1.25);
      const path = projectElastic(fixture, [], op!);
      expect(path.cutLengthMm).toBeCloseTo(120);
      const points = path.rows[0]!;
      expect(points[0]!.x).toBeCloseTo(2);
      expect(points.at(-1)!.x).toBeCloseTo(152);
      expect(points).toHaveLength(13);
      for (let i = 1; i < points.length - 1; i++) expect(points[i]!.x).toBeCloseTo(i * 13.5);
      const layers = fixture.sheetLayers!,
        card = layers.card!;
      expect(
        sheetElastic({
          ...fixture,
          sheetLayers: {
            ...layers,
            card: {
              ...card,
              seams: [{ ...card.seams[0]!, review: true }],
            },
          },
        }),
      ).toEqual([]);
      expect(
        sheetElastic({
          ...fixture,
          sheetLayers: {
            ...layers,
            card: {
              ...card,
              operations: card.operations.slice(1),
            },
          },
        }),
      ).toEqual([]);
      value = JSON.stringify([{ ...op, ratio: 1.5 }]);
      expect(readElastic('first', fixture)[0]?.ratio).toBe(1.5);
      value = '[]';
      expect(readElastic('first', fixture)).toEqual([]);
      expect(sheetElastic({ ...fixture, seams: [] })).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts with the owner review list and honours a saved empty selection', () => {
    const fixture = {
      sha256: 'local',
      projection: { sizeToken: 'sample' },
      sheetLayers: {
        card: {
          seams: [{ seam_key: 'kept' }, { seam_key: 'later', review: true }],
        },
      },
    } as unknown as ShirtFixture;
    let value: string | null = null;
    vi.stubGlobal('localStorage', { getItem: () => value });
    try {
      expect(readSkippedSeamIds(fixture)).toEqual(['later']);
      value = '[]';
      expect(readSkippedSeamIds(fixture)).toEqual([]);
      value = '["kept"]';
      expect(readSkippedSeamIds(fixture)).toEqual(['kept']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rechecks only approved outdated rows with a live match on both sides in this size', () => {
    const panel = (key: string, w: number) => ({
      key,
      grain: 90,
      notches: [],
      contour: [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: 90 },
        { x: 0, y: 90 },
      ],
    });
    const panels = [panel('a', 136), panel('b', 136)];
    const base = resolveSheetRuns(empty, panels, 'source');
    const edge = (key: string) => {
      const piece = base.byKey.get(key)!;
      const a = anchorOf(piece, runsOfPiece(piece).find((r) => Math.abs(r.lenMm - 136) < 1e-5)!);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: 0,
        range_to: 1,
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        notches: a.notches,
        turn_deg: a.turnDeg,
        perim_share: a.perimShare,
      };
    };
    const seam = {
      seam_key: 'one',
      kind: 'edge',
      status: 'confirmed',
      direction: 'reversed',
      stale: true,
      side_a: [edge('a')],
      side_b: [edge('b')],
    };
    const original = cardSchema.parse({ ...empty, seams: [seam] });
    const local = cardSchema.parse({ ...empty, seams: [{ ...seam, fitting: 'verify' }] });
    expect(resolveSheetRuns(original, panels, 'source').applied).toEqual([]);
    const matched = resolveSheetRuns(local, panels, 'source');
    expect([...matched.verified]).toEqual(['one']);
    expect(matched.applied).toHaveLength(1);
    for (const key of ['a', 'b']) {
      const other = panels.filter((p) => p.key !== key);
      expect(resolveSheetRuns(local, other, 'target').applied).toEqual([]);
      expect(resolveSheetRuns(local, [...other, panel(key, 350)], 'target').applied).toEqual([]);
    }
    expect(local.seams[0]?.stale).toBe(true);
  });

  it('counts an unresolved join once on each affected panel, leaving the other panels alone', () => {
    const side = { piece_line_key: 'left' },
      mate = { piece_line_key: 'right' };
    const seams = [
      { seam_key: 'a', side_a: [side, side], side_b: [mate] },
      { seam_key: 'b', side_a: [side], side_b: [side] },
      { seam_key: 'c', side_a: [mate], side_b: [mate] },
    ] as LayerCard['seams'];
    const sheets = {
      lineByPiece: new Map([
        ['1', 'left'],
        ['2', 'right'],
        ['3', 'other'],
      ]),
      card: { ...empty, seams },
      fabrics: new Map(),
      fusing: [],
      unresolved: { stale: ['a'], stillFits: ['a'], skipped: [], surfaces: ['b'], missing: [] },
    };
    expect(unresolvedSheetSeams(sheets, '1')).toBe(2);
    expect(unresolvedSheetSeams(sheets, '2')).toBe(1);
    expect(unresolvedSheetSeams(sheets, '3')).toBe(0);
    expect(unresolvedSheetSeams(undefined, '1')).toBe(0);
  });

  it('distinguishes isolated cloth from edge and surface attachments in the current fit', () => {
    const side = (pieceId: string) => ({ pieceId });
    const fixture = {
      sheetLayers: { card: empty },
      pieces: ['a', 'b', 'c', 'd', 'e'].map(side),
      seams: [
        { sideA: side('a'), sideB: side('a') },
        { sideA: side('b'), sideB: side('c'), sideBTail: [side('d')] },
      ],
      layerGuides: [{ a: side('c'), b: side('e') }],
    } as unknown as ShirtFixture;
    expect(sheetAttachment(fixture, 'a')).toBe('no joining seam');
    for (const id of ['b', 'c', 'd', 'e', 'excluded'])
      expect(sheetAttachment(fixture, id)).toBeUndefined();
    expect(sheetAttachment({ ...fixture, sheetLayers: undefined }, 'a')).toBeUndefined();
  });

  it('distinguishes a placed group from a group stitched to its host', () => {
    const side = (pieceId: string) => ({ pieceId });
    const placed = {
      status: 'confirmed',
      kind: 'pose',
      side_a: [{ piece_line_key: 'lining', placement: {} }],
      side_b: [{ piece_line_key: 'back' }],
    };
    const fixture = (stale: boolean) =>
      ({
        sheetLayers: {
          card: { ...empty, seams: [{ ...placed, stale }] },
          lineByPiece: new Map([
            ['a', 'lining'],
            ['b', 'mate'],
            ['c', 'other'],
            ['d', 'back'],
            ['e', 'front'],
          ]),
        },
        pieces: ['a', 'b', 'c', 'd', 'e'].map(side),
        seams: [
          { sideA: side('a'), sideB: side('b') },
          { sideA: side('d'), sideB: side('e') },
        ],
        layerGuides: [{ a: side('c'), b: side('b') }],
      }) as unknown as ShirtFixture;
    const f = fixture(false);
    for (const id of ['a', 'b', 'c']) expect(sheetAttachment(f, id)).toBe('unattached group');
    expect(sheetAttachment(f, 'd')).toBeUndefined();
    expect(sheetAttachment(fixture(true), 'a')).toBeUndefined();
    const link = { a: side('c'), b: side('e') };
    const joined = { ...f, layerGuides: [...f.layerGuides!, link] } as unknown as ShirtFixture;
    expect(sheetAttachment(joined, 'a')).toBeUndefined();
    const closed = { ...f, authoredFasteners: [link] } as unknown as ShirtFixture;
    expect(sheetAttachment(closed, 'a')).toBeUndefined();
    const open = {
      ...f,
      authoredFasteners: [{ ...link, initiallyOpen: true }],
    } as unknown as ShirtFixture;
    expect(sheetAttachment(open, 'a')).toBe('unattached group');
  });

  it('checks both ends and the interior of a pocket against its placement in the step', () => {
    const shape = {
      rs: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    } as Parameters<typeof posedDirection>[2];
    const edge = pathOf(
      [
        { x: 0, y: 80 },
        { x: 10, y: 60 },
        { x: 0, y: 40 },
      ],
      false,
    )!;
    const base = pathOf(
      edge.pts.map((p) => ({ x: p.x + 20, y: p.y - 5 })),
      false,
    )!;
    const at = { x_mm: 20, y_mm: 5, rot_deg: 0, flip: false };
    expect(posedDirection(edge, base, shape, shape, at)).toBe('same');
    expect(posedDirection(pathOf([...edge.pts].reverse(), false)!, base, shape, shape, at)).toBe(
      'reversed',
    );
    expect(posedDirection(edge, base, shape, shape, { ...at, x_mm: 0 })).toBeUndefined();
    const different = pathOf(
      edge.pts.map((p) => ({ ...p, x: -p.x })),
      false,
    )!;
    expect(posedDirection(different, base, shape, shape, at)).toBeUndefined();
  });

  it('orders a two-panel join along the registered pocket wall without moving its stitch path', () => {
    const shape = {
      rs: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    } as Parameters<typeof posedDirection>[2];
    const vertical = (a: number, b: number) =>
      pathOf(
        [
          { x: 0, y: a },
          { x: 0, y: b },
        ],
        false,
      )!;
    const seat = { x_mm: 12, y_mm: 0, rot_deg: 0, flip: false };
    const end = (low: number, reversed: boolean, rest = 30) =>
      registeredEnd(vertical(0, 90), vertical(low, low + 60), rest, reversed, shape, shape, seat);
    expect(end(0, false)).toBe('first');
    expect(end(30, false)).toBe('last');
    expect(end(15, false)).toBeUndefined();
    expect(end(30, true)).toBeUndefined();
    expect(end(0, false, 10)).toBeUndefined();
    expect(registeredEnd(vertical(90, 0), vertical(0, 60), 30, true, shape, shape, seat)).toBe(
      'first',
    );
    expect(
      registeredEnd(vertical(0, 61), vertical(0, 60), 1, false, shape, shape, seat),
    ).toBeUndefined();
  });

  it('flags paired partial edges that gather different panels on the same surface line', () => {
    const visit = occupiedJoins([new Set(['x', 'y']), new Set(['w', 'z'])]);
    const run = (id: string, piece = id, range = [0.2, 0.6]) =>
      ({
        run: id,
        lenMm: 100,
        anchor: { range, piece },
      }) as AnchorHit;
    expect(visit([run('y')], [run('x')], false)).toBe(true);
    expect(visit([run('y')], [run('x', 'y')], false)).toBe(false);
    expect(visit([run('y')], [run('z')], false)).toBe(false);
    expect(visit([run('x')], [run('y', 'y', [0, 1])], false)).toBe(false);
  });

  it('flags mismatched joins only after both sides have been used in full', () => {
    const visit = occupiedJoins();
    const run = (id: string, lenMm: number, start = 0) =>
      ({
        run: id,
        lenMm,
        anchor: { range: [start, 1] },
      }) as AnchorHit;
    const a = run('a', 100),
      b = run('b', 60),
      c = run('c', 40);
    expect(visit([a], [run('d', 100)], false)).toBe(false);
    expect(visit([a], [b], true)).toBe(false);
    expect(visit([a], [b, c], true)).toBe(false);
    expect(visit([a], [run('b', 60, 0.1)], true)).toBe(false);
    expect(visit([a], [b, run('e', 100)], true)).toBe(true);
  });

  it('aligns finished units at corresponding body locations and follows previously sewn corners', () => {
    const side = (pieceId: string): ShirtSide => ({
      pieceId,
      lengthMm: 10,
      contourId: 'boundary',
      range: [0, 1],
      vertexIds: ['a', 'b'],
      samples: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
    });
    function stitch(id: string, a: string[], b: string[], order: number): ShirtSeam {
      return {
        id,
        name: 'seam',
        operationNumber: order,
        direction: 'reversed',
        sideA: side(a[0]!),
        sideATail: a.slice(1).map(side),
        sideB: side(b[0]!),
        sideBTail: b.slice(1).map(side),
      };
    }
    const seams = [
      stitch('inside', ['u'], ['inner-x', 'inner-y'], 1),
      stitch('outside', ['v'], ['outer-x', 'outer-y'], 2),
      stitch('left', ['inner-x', 'inner-b'], ['outer-x', 'outer-b'], 3),
      stitch('right', ['inner-c', 'inner-y'], ['outer-y', 'outer-c'], 4),
      stitch('edge', ['u'], ['v'], 5),
      stitch('loop', ['inner-x', 'inner-y'], ['outer-x', 'outer-y'], 6),
    ];
    const steps = new Map(seams.slice(2).map((s) => [s.id, 100]));
    const mounts = new Map(
      ['inner', 'outer'].flatMap((layer) =>
        ['x', 'y', 'b', 'c'].map(
          (suffix, index) => [layer + '-' + suffix, { back: index >= 2 }] as const,
        ),
      ),
    );
    const aligned = orientUnitJoins(seams, steps, mounts);
    expect(aligned.filter((s, i) => s !== seams[i]).map((s) => s.id)).toEqual(['left', 'edge']);
    expect(aligned[4]!.direction).toBe('same');
    expect(seams[4]!.direction).toBe('reversed');
    expect(orientUnitJoins(seams, new Map(), mounts)).toBe(seams);
    steps.set('edge', 110);
    expect(orientUnitJoins(seams, steps, mounts)[4]).toBe(seams[4]);
    steps.set('edge', 100);
    expect(orientUnitJoins(seams.slice(1), steps, mounts)[3]).toBe(seams[4]);
    expect(orientUnitJoins(seams, steps, new Map())).toBe(seams);
  });

  it('uses the two partial ends in each interval and retains all material paths', () => {
    const marks = new Map<
      ShirtSide,
      { from?: { x: number; y: number }; to?: { x: number; y: number } }
    >();
    function part(pieceId: string, start: boolean, len: number): ShirtSide {
      const samples = [
        { x: 0, y: 0 },
        { x: len, y: 0 },
      ];
      const side: ShirtSide = {
        pieceId,
        lengthMm: len,
        samples,
        fitSewingSamples: samples,
        contourId: 'boundary',
        range: [0, 1],
        vertexIds: ['a', 'b'],
      };
      marks.set(side, start ? { from: { x: -1, y: 0 } } : { to: { x: len + 1, y: 0 } });
      return side;
    }
    const a = [
      part('a', true, 50),
      part('a', false, 70),
      part('b', true, 60),
      part('b', false, 70),
    ];
    const b = [
      part('c', false, 70),
      part('c', true, 60),
      part('d', false, 70),
      part('d', true, 50),
    ];
    const seam: ShirtSeam = {
      id: 'one',
      name: 'seam',
      operationNumber: 1,
      proportional: true,
      direction: 'reversed',
      sideA: a[0]!,
      sideATail: a.slice(1),
      sideB: b[0]!,
      sideBTail: b.slice(1),
    };
    const aligned = registeredIntervals(seam, marks)!;
    expect(aligned.sideB).toBe(b[3]);
    expect(aligned.sideBTail).toEqual([b[2], b[1], b[0]]);
    expect(aligned.direction).toBe('same');
    expect(seam.sideB).toBe(b[0]);
    marks.delete(b[1]!);
    expect(registeredIntervals(seam, marks)).toBeUndefined();
  });

  it('starts matching closed rings at their upper joint only when both rings close', () => {
    function side(pieceId: string, high: boolean): ShirtSide {
      const points = [
        { x: 0, y: 0 },
        { x: 0, y: 80 },
      ];
      return {
        pieceId,
        lengthMm: 80,
        samples: high ? points.reverse() : points,
        contourId: 'boundary',
        range: [0, 1],
        vertexIds: ['a', 'b'],
      };
    }
    const join = (a: string, b: string): ShirtSeam => ({
      id: a + b,
      name: 'seam',
      operationNumber: 1,
      direction: 'reversed',
      sideA: side(a, false),
      sideB: side(b, true),
    });
    const left = join('a', 'b'),
      right = join('c', 'd');
    const ring = { ...join('a', 'd'), sideATail: [left.sideB], sideBTail: [right.sideA] };
    const aligned = walkSheetSeams([left, right, ring]).at(-1)!;
    expect(aligned.sideA.pieceId).toBe('b');
    expect(aligned.sideB.pieceId).toBe('d');
    expect(aligned.direction).toBe(ring.direction);
    expect(walkSheetSeams([left, ring]).at(-1)!.sideA.pieceId).toBe('a');
    expect(walkSheetSeams([right, ring]).at(-1)!.sideA.pieceId).toBe('a');
  });

  it('stitches a shaped patch only along the unique marked path and leaves its mouth open', () => {
    const points = [
      { x: 6, y: 120 },
      { x: 6, y: 12 },
      { x: 24, y: 0 },
      { x: 70, y: 0 },
      { x: 90, y: 16 },
      { x: 90, y: 120 },
    ];
    const ring = pathOf([...points.slice(3), ...points.slice(0, 4)], false)!;
    const edge = points.map(({ x, y }) => ({ x: x + 250, y: y - 100 }));
    const chain = [pathOf(edge.slice(0, 3), false)!, pathOf(edge.slice(2), false)!];
    const hit = patchSewingLine(ring, chain, 'unknown');
    expect(hit?.line.pts).toEqual(points);
    expect(hit?.reversed).toBe(false);
    expect(
      patchSewingLine(ring, [pathOf(edge.slice().reverse(), false)!], 'unknown')?.reversed,
    ).toBe(true);
    expect(patchSewingLine(ring, chain, 'reversed')).toBeUndefined();
    expect(patchSewingLine(ring, [...chain].reverse(), 'same')).toBeUndefined();
    expect(
      patchSewingLine(ring, [pathOf([edge[0]!, edge.at(-1)!], false)!], 'unknown'),
    ).toBeUndefined();
    const wrong = edge.map((p, i) => (i === 3 ? { ...p, y: p.y + 8 } : p));
    expect(patchSewingLine(ring, [pathOf(wrong, false)!], 'unknown')).toBeUndefined();
  });

  it('keeps mirrored panels apart at rounded coincident joints, without rewriting the operation', () => {
    const s = (pieceId: string, lengthMm: number): ShirtSide => {
      const samples = [
        { x: 0, y: 0 },
        { x: 0, y: lengthMm },
      ];
      return {
        pieceId,
        lengthMm,
        samples,
        fitSewingSamples: samples,
        contourId: 'boundary',
        range: [0, 1],
        vertexIds: ['a', 'b'],
      };
    };
    const source: ShirtSeam = {
      id: 'one',
      name: 'seam',
      operationNumber: 1,
      direction: 'reversed',
      proportional: true,
      sideA: s('a', 60),
      sideATail: [s('a', 40), s('b', 100)],
      sideB: s('c', 99.99999),
      sideBTail: [s('d', 75), s('e', 25)],
    };
    const parts = sheetStitchIntervals(source);
    expect(parts.map((p) => [p.sideA.pieceId, p.sideB.pieceId])).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ]);
    expect(parts[0]!.sideBTail?.[0]?.pieceId).toBe('e');
    expect(parts[1]!.id).toBe(source.id);
    expect(parts[0]!.operationNumber).toBe(source.operationNumber);
    expect(source.sideBTail).toHaveLength(2);
    expect(sheetStitchIntervals({ ...source, sideB: s('c', 98) })).toHaveLength(1);
    expect(sheetStitchIntervals({ ...source, sideATail: [s('b', 40), s('a', 100)] })).toHaveLength(
      1,
    );
    expect(sheetStitchIntervals({ ...source, proportional: undefined })).toHaveLength(1);
  });

  it('uses the iron only for an explicitly pressed pair with a current overlapping placement', () => {
    const piece = (pieceId: string) =>
      ({
        pieceId,
        sourceCenterMm: { x: 50, y: 0 },
        rotationRad: [0, 0, 0],
        positionM: [0, 0, 0],
      }) as unknown as ShirtFixture['pieces'][number];
    const pieces = new Map(['left', 'right'].map((id) => [id, piece(id)]));
    const side = (pieceId: string) => ({
      pieceId,
      fitSewingSamples: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
    });
    const seam = { id: 'pair', sideA: side('left'), sideB: side('right') } as unknown as ShirtSeam;
    const anchor = {
      len_mm: 100,
      samples: [],
      edge_hint: '',
      notches: 0,
      contour_sig: '',
      range_from: 0,
      range_to: 1,
      perim_share: 0,
      turn_deg: 0,
    };
    const edge = {
      seam_key: 'pair',
      status: 'confirmed',
      kind: 'edge',
      direction: 'reversed',
      side_a: [{ ...anchor, piece_line_key: 'left', layer: 'under' as const }],
      side_b: [{ ...anchor, piece_line_key: 'right' }],
    };
    const pose = {
      ...edge,
      seam_key: 'layout',
      kind: 'pose',
      direction: 'unknown',
      side_a: [{ ...edge.side_a[0]!, placement: { x_mm: 0, y_mm: 0, rot_deg: 0, flip: false } }],
    };
    const join = {
      operationNumber: 1,
      operationType: 'sew',
      inputKeys: ['left', 'right'],
      seamKeys: ['pair', 'layout'],
      outputUnitKey: 'unit',
    };
    const press = {
      operationNumber: 2,
      operationType: 'press',
      inputKeys: ['unit'],
      pressAction: 'TECH_CARD_PRESS_ACTION_PRESS_FLAT',
    };
    const card = { ...empty, seams: [edge, pose], operations: [join, press] };
    const stacks = sheetStacks(card, pieces, [seam]);
    expect(stacks).toEqual([{ seamId: 'pair', upper: 'right', lower: 'left', pressed: true }]);
    expect(sheetIronMarks(stacks, pieces)[0]?.iron?.lower.pieceId).toBe('left');
    const ironing = { ...press, operationType: 'TECH_CARD_OPERATION_TYPE_PRESS' };
    const turn = {
      operationNumber: 3,
      operationType: 'sew',
      inputKeys: ['unit', 'body'],
      seamKeys: ['turn'],
    };
    const turned = {
      ...card,
      seams: [{ ...edge, turnUnderAt: 'turn' }, pose, { ...edge, seam_key: 'turn' }],
      operations: [turn, ironing, join],
    };
    expect(sheetIronMarks(stacks, pieces, turned)[0]?.iron?.beforePlay).toBe(true);
    expect(sheetIronMarks(stacks, pieces, card)[0]?.iron?.beforePlay).toBeUndefined();
    for (const operations of [
      [join, turn],
      [join, turn, { ...ironing, operationNumber: 4 }],
      [join, ironing, { ...turn, inputKeys: ['other'] }],
      [join, ironing, turn, turn],
      [join, ironing, { ...ironing, operationType: 'sew' }, turn],
    ])
      expect(
        sheetIronMarks(stacks, pieces, { ...turned, operations })[0]?.iron?.beforePlay,
      ).toBeUndefined();
    const free = sheetStacks({ ...card, operations: [join] }, pieces, [seam]);
    expect(sheetIronMarks(free, pieces)).toEqual([]);
    // A flat press on a sewn pair says nothing about which ply faces out.
    // Even an explicit placement cannot substitute for the missing order.
    const unordered = { ...edge, side_a: [{ ...anchor, piece_line_key: 'left' }] };
    const pending = sheetStacks({ ...card, seams: [unordered, pose] }, pieces, [seam]);
    expect(pending).toEqual([]);
    expect(sheetIronMarks(pending, pieces)).toEqual([]);
    expect(
      sheetStacks({ ...card, seams: [edge, { ...pose, stale: true }] }, pieces, [seam]),
    ).toEqual([]);
    expect(
      sheetStacks(card, pieces, [{ ...seam, sideA: { ...seam.sideA, walkBackward: true } }]),
    ).toEqual([]);
  });

  it('uses the single seam to place the same span within a compound walk', () => {
    const run = (pieceId: string, a: number, b: number): ShirtSide => ({
      pieceId,
      contourId: 'boundary',
      range: [0, 1],
      vertexIds: ['a', 'b'],
      samples: [
        { x: a, y: 0 },
        { x: b, y: 0 },
      ],
      lengthMm: Math.abs(b - a),
    });
    const direct: ShirtSeam = {
      id: 'one',
      name: 'seam',
      operationNumber: 2,
      direction: 'reversed',
      sideA: run('a', 0, 70),
      sideB: run('b', 0, 70),
    };
    const x = run('x', 10, 25),
      y = run('y', 0, 15);
    const both = { ...direct, id: 'both', operationNumber: 1, sideATail: [x], sideBTail: [y] };
    expect(walkSheetSeams([both, direct])[0]!.sideB).toBe(y);
    expect(walkSheetSeams([both])[0]!.sideB).toBe(direct.sideB);
    expect(walkSheetSeams([both, { ...direct, sideB: run('b', 1, 71) }])[0]!.sideB).toBe(
      direct.sideB,
    );
    expect(both.sideB).toBe(direct.sideB);
    const left = { ...direct, sideA: run('x', 25, 30), sideB: run('y', 50, 0) };
    const right = { ...direct, sideA: run('z', 60, 65), sideB: run('w', 20, 0) };
    const z = run('z', 0, 60),
      w = run('w', 0, 50);
    const waist = { ...direct, id: 'waist', sideA: w, sideATail: [z, y, x] };
    expect(walkSheetSeams([left, right, waist]).at(-1)!.sideA).toBe(x);
    expect(walkSheetSeams([left, waist]).at(-1)!.sideA).toBe(w);
  });

  it('uses the sewing copy only for a paired DXF notch on two distinct contours', () => {
    const at = { x: 37, y: 0 },
      twin = { x: 37, y: 8 };
    const contour = [twin, { x: 85, y: 8 }, { x: 85, y: 43 }, { x: 11, y: 43 }, { x: 11, y: 8 }];
    const points = new Map([
      [1, at],
      [2, twin],
    ]);
    const notch = { at, ranges: [{ path: 1 }, { path: 2 }] } as unknown as Parameters<
      typeof sewingTwin
    >[0];
    expect(sewingTwin(notch, points, contour)).toEqual(twin);
    expect(sewingTwin({ ...notch, ranges: [...notch.ranges].reverse() }, points, contour)).toEqual(
      twin,
    );
    expect(sewingTwin({ ...notch, graded: { from: ['prior'] } }, points, contour)).toBeUndefined();
    expect(
      sewingTwin({ ...notch, ranges: notch.ranges.slice(0, 1) }, points, contour),
    ).toBeUndefined();
    expect(sewingTwin({ ...notch, at: { x: 17, y: 0 } }, points, contour)).toBeUndefined();
    points.set(2, { x: 37, y: 12 });
    expect(sewingTwin(notch, points, contour)).toBeUndefined();
  });

  it('carries both ends of a marked composite by their cut notches only with a unique source on both sides', () => {
    const panel = (key: string, size: string) => {
      const h = size === 'target' ? 212 : 200;
      const notches = [40, h - 40].map((y) => ({ x: 74, y }));
      return {
        key,
        grain: 90,
        notches,
        contour: [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: h },
          { x: 0, y: h },
        ],
      };
    };
    const keys = ['one', 'two'];
    const base = resolveSheetRuns(
      empty,
      keys.map((k) => panel(k, 'base')),
      'base',
    );
    function record(key: string, turn: boolean) {
      const piece = base.byKey.get(key)!;
      const run = runsOfPiece(piece).find((r) =>
        r.pts.every((p) => (turn ? p[1] === 200 : p[0] === 64)),
      )!;
      const a = anchorOf(piece, run, base.grainDeg.get(key), turn ? [0, 1] : [0.2, 1]);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: a.range[0],
        range_to: a.range[1],
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        perim_share: a.perimShare,
        turn_deg: a.turnDeg,
        notches: a.notches,
      };
    }
    const chain = (k: string) => [record(k, false), record(k, true)];
    const row = {
      seam_key: 'pair',
      status: 'confirmed',
      kind: 'composite',
      direction: 'same',
      gradeNotchEnds: true,
      side_a: chain('one'),
      side_b: chain('two'),
    };
    const run = (change = '') => {
      const read = (key: string, size: string) => {
        const p = panel(key, size);
        if (key === 'two' && size === 'target' && change === 'lost') p.notches.pop();
        return p;
      };
      const sizes = ['base', 'target', ...(change === 'ambiguous' ? ['copy'] : [])];
      const card = cardSchema.parse({
        ...empty,
        seams: [
          {
            ...row,
            gradeNotchEnds: change === 'saved' ? undefined : true,
            review: change === 'review' ? true : undefined,
          },
        ],
      });
      if (change === 'manual') card.seams[0]!.side_b[0]!.range_from = 0.21;
      const hits = resolveSheetRuns(
        card,
        keys.map((k) => read(k, 'target')),
        'target',
        { sizes, read },
      );
      const adjust = registeredRanges(hits, card, sizes, 'target', read);
      return hits.applied.flatMap((r) =>
        [r.a[0]!, r.b[0]!].flatMap((h) => {
          const next = adjust(h);
          if (next === h) return [];
          const shared: AnchorHit = { ...h, anchor: { ...h.anchor, range: [0, 0.2] } };
          expect(adjust(shared).anchor.range[1]).toBe(next.anchor.range[0]);
          return [next.anchor.range[0]];
        }),
      );
    };
    expect(run()).toEqual([40 / 212, 40 / 212]);
    for (const change of ['lost', 'ambiguous', 'saved', 'manual', 'review'])
      expect(run(change)).toEqual([]);
  });

  it('keeps matched notch ends and a shared boundary across sizes without shifting manual selections', () => {
    const read = (key: string, size: string) => {
      const length = size === 'large' ? 158 : 150;
      const h = key === 'long' ? length + 50 : length;
      const ys = key === 'long' ? [25, 80, 25 + length] : [55];
      const notches = ys.map((y) => ({ x: 64, y }));
      return {
        key,
        grain: 90,
        notches,
        sewingMarks: notches,
        contour: [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: h },
          { x: 0, y: h },
        ],
      };
    };
    const panels = (size: string) => ['short', 'long'].map((key) => read(key, size));
    const base = resolveSheetRuns(empty, panels('original'), 'original');
    function record(key: string) {
      const piece = base.byKey.get(key)!;
      const run = runsOfPiece(piece).find((r) => r.pts.every((p) => p[0] === 64))!;
      const range: [number, number] = key === 'long' ? [0.125, 0.875] : [0, 1];
      const a = anchorOf(piece, run, 0, range);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: a.range[0],
        range_to: a.range[1],
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        perim_share: a.perimShare,
        turn_deg: a.turnDeg,
        notches: a.notches,
      };
    }
    const row = {
      seam_key: 'pair',
      status: 'confirmed',
      kind: 'partial',
      direction: 'same',
      side_a: [record('short')],
      side_b: [record('long')],
    };
    const card = cardSchema.parse({ ...empty, seams: [row] });
    const target = resolveSheetRuns(card, panels('large'), 'large');
    const hit = target.applied[0]!.b[0]!;
    const sizes = ['original', 'large'];
    const adjust = registeredRanges(target, card, sizes, 'large', read);
    const edge = (from: number, to: number): AnchorHit => ({
      ...hit,
      anchor: { ...hit.anchor, range: [from, to] },
    });
    expect(adjust(hit).anchor.range).toEqual([25 / 208, 183 / 208]);
    expect(adjust(edge(0, 0.125)).anchor.range).toEqual([0, 25 / 208]);
    expect(adjust(edge(0, 0.128)).anchor.range).toEqual([0, 0.128]);
    expect(hit.anchor.range).toEqual([0.125, 0.875]);
    expect(registeredRanges(target, card, [...sizes, 'copy'], 'large', read)(hit)).toBe(hit);
    expect(
      registeredRanges(target, card, sizes, 'large', (key, size) => {
        const p = read(key, size);
        if (size === 'large' && key === 'long') p.sewingMarks[1]!.y += 4;
        return p;
      })(hit),
    ).toBe(hit);
    const held = { ...card, seams: [{ ...card.seams[0]!, review: true }] };
    expect(registeredRanges(target, held, sizes, 'large', read)(hit)).toBe(hit);
  });

  it('keeps an unmarked end inside a fixed section only when the entire join is unchanged', () => {
    const sizes = ['sample', 'graded', 'drift'];
    const read = (key: string, size: string) => {
      const height = size === 'graded' ? 208 : size === 'drift' ? 210 : 200;
      const h = key === 'long' ? height : key === 'cap' ? 28 : 98;
      return {
        key,
        grain: 90,
        notches: [],
        sewingMarks: [] as { x: number; y: number }[],
        openMarks:
          key === 'long'
            ? [
                [
                  { x: 64, y: 87 },
                  { x: 24, y: 84 },
                ],
              ]
            : [],
        contour: [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: h },
          { x: 0, y: h },
        ],
      };
    };
    const panels = (size: string) => ['mate', 'long', 'cap'].map((key) => read(key, size));
    const base = resolveSheetRuns(empty, panels('sample'), 'sample');
    function record(key: string) {
      const piece = base.byKey.get(key)!;
      const run = runsOfPiece(piece).find((r) => r.pts.every((p) => p[0] === 64))!;
      const a = anchorOf(piece, run, base.grainDeg.get(key), key === 'long' ? [0, 0.35] : [0, 1]);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: a.range[0],
        range_to: a.range[1],
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        perim_share: a.perimShare,
        turn_deg: a.turnDeg,
        notches: a.notches,
      };
    }
    const row = {
      seam_key: 'join',
      status: 'confirmed',
      kind: 'composite',
      direction: 'same',
      side_a: [record('mate')],
      side_b: [record('long'), record('cap')],
      preserveSectionOn: 'long',
    };
    const card = cardSchema.parse({ ...empty, seams: [row] });
    const target = resolveSheetRuns(card, panels('graded'), 'graded');
    expect(target.stale).toEqual([]);
    expect(target.orphan).toEqual([]);
    const hit = target.applied[0]!.b[0]!;
    expect(registeredRanges(target, card, sizes, 'graded', read)(hit).anchor.range[1]).toBeCloseTo(
      70 / 208,
      8,
    );
    const drift = resolveSheetRuns(card, panels('drift'), 'drift');
    expect(drift.stale[0]?.reason).toBe('drift');
    expect(registeredRanges(drift, card, sizes, 'drift', read)(hit)).toBe(hit);
    expect(hit.anchor.range[1]).toBe(0.35);
    expect(registeredRanges(target, card, [...sizes, 'copy'], 'graded', read)(hit)).toBe(hit);
    for (const edit of [{ review: true }, { stale: true }, { preserveSectionOn: undefined }]) {
      const changed = { ...card, seams: [{ ...card.seams[0]!, ...edit }] };
      expect(registeredRanges(target, changed, sizes, 'graded', read)(hit)).toBe(hit);
    }
    for (const trial of ['missing', 'shift', 'extra', 'mate', 'mark']) {
      const adjust = registeredRanges(target, card, sizes, 'graded', (key, size) => {
        const panel = read(key, size);
        if (key === 'long' && size === 'graded') {
          if (trial === 'missing') panel.openMarks = [];
          if (trial === 'shift') panel.openMarks[0]![0]!.y += 1;
          if (trial === 'extra') panel.openMarks.push(panel.openMarks[0]!);
        }
        if (key === 'mate' && size === 'sample' && trial === 'mate') panel.contour[2]!.y += 1;
        if (key === 'mate' && size === 'graded' && trial === 'mark')
          panel.sewingMarks.push({ x: 64, y: 51 });
        return panel;
      });
      expect(adjust(hit), trial).toBe(hit);
    }
  });

  it('keeps both matching partial ends at a notch and never trims by length alone', () => {
    const read = (key: string, size: string) => {
      const h = key === 'small' ? 135 : size === 'large' ? 228 : 210;
      const notches = [32, 96].map((y) => ({ x: 64, y }));
      return {
        key,
        grain: 90,
        notches,
        sewingMarks: notches,
        contour: [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: h },
          { x: 0, y: h },
        ],
      };
    };
    const panels = (size: string) => ['small', 'tall'].map((key) => read(key, size));
    const base = resolveSheetRuns(empty, panels('original'), 'original');
    function record(key: string, from = false) {
      const piece = base.byKey.get(key)!;
      const run = runsOfPiece(piece).find((r) => r.pts.every((p) => p[0] === 64))!;
      const range: [number, number] = from ? [96 / run.lenMm, 1] : [0, 96 / run.lenMm];
      const a = anchorOf(piece, run, 0, range);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: a.range[0],
        range_to: a.range[1],
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        perim_share: a.perimShare,
        turn_deg: a.turnDeg,
        notches: a.notches,
      };
    }
    const middle = {
      seam_key: 'middle',
      status: 'confirmed',
      kind: 'partial',
      direction: 'same',
      side_a: [record('tall', true)],
      side_b: [{ ...record('tall', true), piece_line_key: 'other' }],
    };
    const pair = cardSchema.parse({ ...empty, seams: [middle] });
    const mirror = (key: string, size: string) => {
      const panel = read(key, size);
      return { ...panel, sewingMarks: [...panel.notches, { x: 64, y: 0 }] };
    };
    const halves = resolveSheetRuns(
      pair,
      ['tall', 'other'].map((key) => mirror(key, 'large')),
      'large',
    );
    const left = halves.applied[0]!.a[0]!;
    const sizes = ['original', 'large'];
    const resize = registeredRanges(halves, pair, sizes, 'large', mirror);
    expect(resize(left).anchor.range[0]).toBeCloseTo(96 / 228, 10);
    const next: AnchorHit = {
      ...left,
      anchor: { ...left.anchor, range: [0, left.anchor.range[0]] },
    };
    expect(resize(next).anchor.range[1]).toBeCloseTo(96 / 228, 10);

    const row = {
      seam_key: 'pair',
      status: 'confirmed',
      kind: 'partial',
      direction: 'same',
      side_a: [record('small')],
      side_b: [record('tall')],
    };
    const card = cardSchema.parse({ ...empty, seams: [row] });
    const target = resolveSheetRuns(card, panels('large'), 'large');
    const hit = target.applied[0]!.b[0]!;
    const adjust = registeredRanges(target, card, sizes, 'large', read);
    expect(adjust(hit).anchor.range[1]).toBeCloseTo(96 / 228, 10);
    expect(adjust(target.applied[0]!.a[0]!).anchor.range[1]).toBeCloseTo(96 / 135, 10);
    expect(registeredRanges(target, card, [...sizes, 'copy'], 'large', read)(hit)).toBe(hit);
    for (const move of [0, 1]) {
      const changed = registeredRanges(target, card, sizes, 'large', (key, size) => {
        const panel = read(key, size);
        if (key === 'tall' && size === 'large') panel.sewingMarks[move]!.y += 4;
        return panel;
      });
      expect(changed(hit)).toBe(hit);
    }
  });

  it('joins a partial edge to the matching end of a previously sewn internal line', () => {
    const line = pathOf(
      [
        { x: 0, y: 0 },
        { x: 230, y: 0 },
      ],
      false,
    )!;
    const edge = pathOf(
      [
        { x: 40, y: 70 },
        { x: 40, y: 120 },
      ],
      false,
    )!;
    const a = [
      { x: 121, y: 50 },
      { x: 180, y: 0.1 },
    ];
    const b = [
      { x: 112, y: 12 },
      { x: 40, y: 70 },
    ];
    const chosen = [0, 0.75] as const;
    expect(surfaceJunction(line, chosen, 200, edge, a, b)).toEqual([0, 180 / 230]);
    expect(surfaceJunction(line, chosen, 200, edge, [...a].reverse(), [...b].reverse())).toEqual([
      0,
      180 / 230,
    ]);
    expect(surfaceJunction(line, [0.25, 1], 200, edge, [a[0]!, { x: 50, y: 0 }], b)).toEqual([
      50 / 230,
      1,
    ]);
    expect(surfaceJunction(line, chosen, 200, edge, a, [...b].reverse())).toBeUndefined();
    expect(surfaceJunction(line, chosen, 200, edge, [a[0]!, { x: 180, y: 3 }], b)).toBeUndefined();
    expect(surfaceJunction(line, [0, 0.6], 200, edge, a, b)).toBeUndefined();
    expect(surfaceJunction(line, [0, 1], 200, edge, a, b)).toBeUndefined();
    expect(
      surfaceJunction(line, chosen, 200, edge, [a[1]!, a[1]!], [b[1]!, b[1]!]),
    ).toBeUndefined();
  });

  it('transfers pocket direction only from an unambiguous placement in a different size', () => {
    const read = (key: string, size: string) => {
      const w = key === 'bag' ? 63 : size === 'large' ? 332 : 290;
      const h = key === 'bag' ? 148 : 296;
      return {
        key,
        grain: 90,
        notches: [],
        contour: [
          { x: 0, y: 0 },
          { x: w, y: 0 },
          { x: w, y: h },
          { x: 0, y: h },
        ],
      };
    };
    const pieces = ['bag', 'leg'];
    const reference = resolveSheetRuns(
      empty,
      pieces.map((key) => read(key, 'original')),
      'original',
    );
    function record(key: string, outline: boolean) {
      const piece = reference.byKey.get(key)!;
      const run = runsOfPiece(piece).find((r) =>
        r.pts.every((p) => p[0] === Math.max(...piece.rs.map((q) => q[0]))),
      )!;
      const range: [number, number] = key === 'bag' ? [0, 1] : [0.25, 0.75];
      const a = outline ? outlineAnchor(piece) : anchorOf(piece, run, 0, range);
      return {
        piece_line_key: key,
        samples: a.samples.map(([u, v]) => ({ u, v })),
        len_mm: a.lenMm,
        range_from: a.range[0],
        range_to: a.range[1],
        edge_hint: a.edgeHint,
        contour_sig: a.contourSig,
        perim_share: a.perimShare,
        turn_deg: a.turnDeg,
        notches: a.notches,
      };
    }
    const row = {
      seam_key: 'join',
      status: 'confirmed',
      kind: 'partial',
      direction: 'reversed',
      side_a: [record('bag', false)],
      side_b: [record('leg', false)],
    };
    const placement = { x_mm: 227, y_mm: 74, rot_deg: 0, flip: false };
    const pose = {
      seam_key: 'seat',
      status: 'confirmed',
      kind: 'pose',
      direction: 'same',
      side_a: [{ ...record('bag', true), placement }],
      side_b: [record('leg', true)],
    };
    const card = cardSchema.parse({
      ...empty,
      seams: [row, pose],
      operations: [{ operationNumber: 1, operationType: 'join', seamKeys: ['join', 'seat'] }],
    });
    const target = resolveSheetRuns(
      card,
      pieces.map((key) => read(key, 'large')),
      'large',
    );
    const source = target.applied[0]!;
    function side(hit: AnchorHit) {
      const pieceId = hit.anchor.piece;
      return { pieceId, fitSewingSamples: sewingRun(target.byKey.get(pieceId)!, hit, false) };
    }
    const seam = {
      id: 'join',
      direction: 'reversed',
      sideA: side(source.a[0]!),
      sideB: side(source.b[0]!),
    } as ShirtSeam;
    const run = (sizes: string[]) => {
      const fixture = {
        sheetLayers: { card, lineByPiece: new Map(pieces.map((k) => [k, k])) },
        projection: { sizeToken: 'large' },
        sizeOptions: sizes,
        pieces: pieces.map((pieceId) => ({ pieceId, sourceCenterMm: { x: 0, y: 0 } })),
        patternSlots: new Map([['bag', PURPOSE.pocketing]]),
      } as unknown as ShirtFixture;
      const starts: PocketMount[] = [];
      const [next] = pocketEdges(fixture, [seam], target.byKey, starts, read);
      return { next, starts };
    };
    const placed = run(['large', 'original']);
    expect(placed.next?.direction).toBe('same');
    expect(placed.next?.sideB).toBe(seam.sideB);
    expect(placed.starts[0]?.offset.x).toBeCloseTo(269);
    expect(run(['large']).starts).toEqual([]);
    expect(run(['large', 'original', 'other']).next).toBe(seam);
    expect(seam.direction).toBe('reversed');
  });

  it('keeps the sewn corner when a flat placement swaps the ends of the pocket opening', () => {
    const ids = ['bag', 'shell', 'other', 'top'];
    const shape = {
      rs: [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    } as Parameters<typeof posedDirection>[2];
    const byKey = new Map(ids.map((id) => [id, shape]));
    const pieces = ids.map((pieceId) => ({
      pieceId,
      sourceCenterMm: { x: 50, y: 50 },
      cameraMm: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
    }));
    const side = (pieceId: string, ...points: [number, number][]) =>
      ({ pieceId, fitSewingSamples: points.map(([x, y]) => ({ x, y })) }) as unknown as ShirtSide;
    const seam = (
      id: string,
      sideA: ShirtSide,
      sideB: ShirtSide,
      direction: ShirtSeam['direction'],
    ) => ({ id, sideA, sideB, direction }) as ShirtSeam;
    const opening = seam(
      'mouth',
      side('bag', [0, 100], [100, 100]),
      side('shell', [0, 100], [100, 100]),
      'reversed',
    );
    const corner = seam(
      'short',
      side('shell', [100, 100], [80, 100]),
      side('top', [100, 100], [80, 100]),
      'same',
    );
    const wall = seam(
      'curve',
      side('bag', [0, 100], [0, 0], [100, 0], [100, 100]),
      side('other', [100, 100], [100, 0], [0, 0], [0, 100]),
      'same',
    );
    const placement = { x_mm: 0, y_mm: 0, rot_deg: 0, flip: false };
    const pose = {
      seam_key: 'place',
      kind: 'pose',
      status: 'confirmed',
      side_a: [{ piece_line_key: 'bag', placement }],
      side_b: [{ piece_line_key: 'shell' }],
    };
    const line = (pieceId: string) => ({
      pieceId,
      points: [
        { x: 0.8, y: 1 },
        { x: 1, y: 1 },
      ],
    });
    const run = (review = '', overlap = false) => {
      const seams = [opening, corner, wall];
      if (overlap)
        seams.push(seam('other-end', side('shell', [0, 100], [20, 100]), corner.sideB, 'same'));
      const rows = seams.map((s) => ({
        seam_key: s.id,
        kind: s === opening ? 'edge' : 'partial',
        status: 'confirmed',
        direction: s.direction,
        review: s.id === review,
      }));
      const guide = { id: 'mark-0', a: line('top'), b: line('other') };
      const card = {
        operations: [{ seamKeys: ['mouth', 'place'] }],
        seams: [
          ...rows,
          pose,
          { seam_key: 'mark', kind: 'surface', status: 'confirmed', review: review === 'mark' },
        ],
      };
      const fixture = {
        sheetLayers: { card, guides: [guide], lineByPiece: new Map(ids.map((id) => [id, id])) },
        pieces,
        patternSlots: new Map(['bag', 'other'].map((id) => [id, PURPOSE.pocketing])),
      } as unknown as ShirtFixture;
      const starts: PocketMount[] = [];
      const next = pocketEdges(fixture, seams, byKey, starts);
      return [next[0]?.direction, starts[0]?.flip, starts[0]?.offset];
    };
    expect(run()).toEqual(['reversed', true, { x: 0, y: 0 }]);
    for (const id of ['mouth', 'short', 'curve', 'mark'])
      expect(run(id)).toEqual(['same', false, { x: 0, y: 0 }]);
    expect(run('', true)).toEqual(['same', false, { x: 0, y: 0 }]);
    expect(opening.direction).toBe('reversed');
  });

  it('places a mirrored second pocket wall only beside a registered, matching first wall', () => {
    const sourceCenterMm = { x: 0, y: 0 };
    const f = {
      pieces: ['a', 'b'].map((pieceId) => ({ pieceId, sourceCenterMm })),
      patternSlots: new Map(['a', 'b'].map((id) => [id, PURPOSE.pocketing])),
    } as unknown as ShirtFixture;
    const points = [
      { x: 0, y: 65 },
      { x: 0, y: 10 },
      { x: 14, y: 0 },
      { x: 70, y: 0 },
      { x: 70, y: 70 },
    ];
    const other = points.map((p) => ({ x: 12 - p.x, y: p.y - 20 })).reverse();
    const seam = {
      sideA: { pieceId: 'a', fitSewingSamples: points },
      sideB: { pieceId: 'b', fitSewingSamples: other },
      direction: 'reversed',
    } as unknown as ShirtSeam;
    const base = { part: 'a', host: 'c', offset: sourceCenterMm, angle: 0, flip: false };
    expect(pairPocketMounts(f, [seam], [])).toEqual([]);
    expect(pairPocketMounts(f, [seam], [base])).toEqual([
      base,
      { part: 'b', host: 'a', offset: { x: 12, y: 20 }, angle: 0, flip: true },
    ]);
    expect(pairPocketMounts(f, [seam], [base, base])).toEqual([]);
    other[2]!.x += 10;
    expect(pairPocketMounts(f, [seam], [base])).toEqual([base]);
  });

  it('walks an inserted panel between both sewn corners, leaving an unregistered edge alone', () => {
    const side = (pieceId: string, a: number, b: number): ShirtSide => ({
      pieceId,
      contourId: 'boundary',
      range: [0, 1],
      vertexIds: ['a', 'b'],
      samples: [
        { x: a, y: 0 },
        { x: b, y: 0 },
      ],
      lengthMm: Math.abs(b - a),
    });
    const first: ShirtSeam = {
      id: 'one',
      name: 'seam',
      operationNumber: 1,
      direction: 'same',
      sideA: side('a', 10, 20),
      sideB: side('b', 60, 70),
    };
    const middle = side('b', 70, 60);
    const second: ShirtSeam = {
      id: 'two',
      name: 'seam',
      operationNumber: 2,
      direction: 'reversed',
      sideA: side('a', 0, 10),
      sideATail: [middle, side('a', 20, 40)],
      sideB: side('c', 0, 40),
    };
    const inserted = (earlier: ShirtSeam) => walkSheetSeams([earlier, second])[1]!.sideATail![0]!;
    expect(inserted(first).walkBackward).toBe(true);
    expect(inserted({ ...first, direction: 'reversed' })).toBe(middle);
    expect(inserted({ ...first, sideB: side('b', 60, 90) })).toBe(middle);
    expect(middle.walkBackward).toBeUndefined();
  });

  it('walks an unambiguous stitched junction without reversing the runs or bridging detached panels', () => {
    const side = (pieceId: string, a: number, b: number): ShirtSide => ({
      pieceId,
      contourId: 'boundary',
      range: [0, 1],
      vertexIds: ['a', 'b'],
      samples: [
        { x: a, y: 0 },
        { x: b, y: 0 },
      ],
      lengthMm: Math.abs(b - a),
    });
    const prior: ShirtSeam = {
      id: 'first',
      name: 'seam',
      operationNumber: 1,
      direction: 'reversed',
      sideA: side('a', 100, 140),
      sideB: side('b', 60, 20),
    };
    const start = side('a', 10, 100),
      end = side('b', 20, 120);
    const across: ShirtSeam = {
      id: 'second',
      name: 'seam',
      operationNumber: 2,
      direction: 'reversed',
      sideA: end,
      sideATail: [start],
      sideB: side('c', 35, 225),
    };
    expect(walkSheetSeams([across])[0]?.sideA).toBe(end);
    const sewn = walkSheetSeams([prior, across])[1]!;
    expect(sewn.sideA).toBe(start);
    expect(sewn.sideATail).toEqual([end]);
    expect(sewn.direction).toBe(across.direction);
    expect(across.sideA).toBe(end);
    const short = side('a', 10, 78);
    const interrupted = { ...across, sideATail: [short] };
    expect(walkSheetSeams([prior, interrupted])[1]!.sideA).toBe(short);
    expect(walkSheetSeams([prior, { ...interrupted, sideB: side('c', 35, 203) }])[1]!.sideA).toBe(
      end,
    );
    const shortMate = { ...interrupted, sideB: side('c', 35, 203) };
    const boundaries = new Map([[prior.sideA, { from: { x: 78, y: 0 } }]]);
    const ordered = walkSheetSeams([prior, shortMate], boundaries);
    expect(ordered[1]!.sideA).toBe(short);
    expect(ordered[0]!.sideA.samples[0]?.x).toBe(100);
  });

  it('keeps two different rolls of lining distinct without guessing a roll for an edited piece', () => {
    const pieces = ['a', 'b', 'c'].map((pieceId) => ({
      pieceId,
      grainDegrees: 0,
    })) as unknown as ShirtFixture['pieces'];
    const lining = (stockCode: string) => ({
      slot: PURPOSE.lining as typeof PURPOSE.lining,
      fabric: { stockCode, weightGsm: 90, composition: [] },
    });
    const originByPiece = new Map([
      ['a', lining('first')],
      ['b', lining('second')],
    ]);
    const settings = layerSettings(
      pieces,
      new Map(pieces.map((p) => [p.pieceId, PURPOSE.lining])),
      { lineByPiece: new Map(), fusing: [], originByPiece, fabrics: new Map() },
    );
    expect(settings.fabricByPiece?.get('a')?.stockCode).toBe('first');
    expect(settings.fabricByPiece?.get('b')?.stockCode).toBe('second');
    expect(settings.fabricByPiece?.has('c')).toBe(false);
    expect(hasMixedSheetFabrics({ pieces, ...settings })).toBe(true);
    expect(hasMixedSheetFabrics({ pieces: pieces.slice(1), ...settings })).toBe(false);
    const same = new Map([
      ['a', settings.fabricByPiece!.get('b')!],
      ['b', settings.fabricByPiece!.get('b')!],
    ]);
    expect(hasMixedSheetFabrics({ pieces, fabricByPiece: same })).toBe(false);
  });

  it('keeps the input order for each operation separate from the editable layer order', () => {
    const join = {
      operationNumber: 1,
      operationType: 'join',
      inputKeys: ['a', 'b'],
      layerOrder: ['b', 'a'],
    };
    const card = cardSchema.parse({
      ...empty,
      operations: [
        join,
        { ...join, operationNumber: 2, layerOrder: ['a', 'b'] },
        { ...join, operationNumber: 3, layerOrder: null },
      ],
    });
    expect(card.operations.map((o) => o.layerOrder)).toEqual([['b', 'a'], ['a', 'b'], undefined]);
    expect(card.operations[0]?.inputKeys).toEqual(['a', 'b']);
    const pieces = ['a', 'b'].map((pieceId) => ({ pieceId })) as unknown as ShirtFixture['pieces'];
    const sheet = {
      lineByPiece: new Map([
        ['a', 'a'],
        ['b', 'b'],
      ]),
      fabrics: new Map(),
      fusing: [],
      card,
    };
    expect(layerSettings(pieces, new Map(), sheet).layerByPiece).toBeUndefined();
    const changed = layerSettings(pieces, new Map(), sheet, { b: { layerOrder: 1 } });
    expect(changed.layerByPiece?.get('b')).toBe(1);
    expect(card.operations[0]?.layerOrder).toEqual(['b', 'a']);
  });

  it('keeps global ordering opt-in even on lining and carries the chosen stock and grain', () => {
    const pieces = [
      { pieceId: 'independent', grainDegrees: 27 },
    ] as unknown as ShirtFixture['pieces'];
    const fabric = { stockCode: 'test', weightGsm: 98, composition: [] };
    const sheet = {
      lineByPiece: new Map(),
      fusing: [],
      fabrics: new Map([[PURPOSE.lining, fabric]]),
    };
    const slots = new Map([['independent', PURPOSE.lining]]);
    const initial = layerSettings(pieces, slots, sheet);
    expect(initial.layerByPiece).toBeUndefined();
    expect(initial.fabricByPiece?.get('independent')).toEqual({ ...fabric, grainDegrees: 27 });
    const next = layerSettings(pieces, slots, sheet, { independent: { layerOrder: 0 } });
    expect(next.layerByPiece?.get('independent')).toBe(0);
    expect(layerSettings(pieces, new Map(), sheet).fabricByPiece).toBeUndefined();
  });

  it('binds a partial line after sheet reordering and keeps stale decisions out of sewing', () => {
    const panels = ['left', 'right'].map((key) => ({ key, contour: cut, grain: 90, notches: [] }));
    const base = resolveSheetRuns(empty, panels, 'test');
    function side(key: string) {
      const piece = base.byKey.get(key)!;
      const anchor = anchorOf(piece, runsOfPiece(piece)[0]!, 0, [0.2, 0.8]);
      return [
        {
          piece_line_key: key,
          samples: anchor.samples.map(([u, v]) => ({ u, v })),
          len_mm: anchor.lenMm,
          range_from: 0.2,
          range_to: 0.8,
          edge_hint: anchor.edgeHint,
          contour_sig: anchor.contourSig,
          perim_share: anchor.perimShare,
          turn_deg: anchor.turnDeg,
          notches: anchor.notches,
        },
      ];
    }
    const row = {
      seam_key: 'active',
      status: 'confirmed',
      kind: 'partial',
      direction: 'reversed',
      side_a: side('left'),
      side_b: side('right'),
    };
    const card = cardSchema.parse({
      ...empty,
      seams: [row, { ...row, seam_key: 'old', stale: true }],
    });
    const resolved = resolveSheetRuns(card, panels.reverse(), 'test');
    const tag = { ...row, side_b: side('right').map((a) => ({ ...a, piece_line_key: 'tag' })) };
    const tagCard = cardSchema.parse({ ...empty, labelKeys: ['tag'], seams: [tag] });
    expect(resolveSheetRuns(tagCard, panels, 'test').orphan).toHaveLength(0);
    expect(resolveSheetRuns({ ...tagCard, labelKeys: [] }, panels, 'test').orphan).toHaveLength(1);
    expect(resolved.stale).toHaveLength(1);
    expect(resolved.applied).toHaveLength(1);
    const hit = resolved.applied[0]!.a[0]!;
    const samples = sewingRun(resolved.byKey.get('left')!, hit, false)!;
    expect(pathOf(samples, false)?.total).toBeCloseTo(hit.lenMm * 0.6);
  });

  it('compares prospective internal marks with the graded edge before ranking their shape', () => {
    const rect = (w: number, h: number) => [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
    const panels = [
      { key: 'host', contour: rect(500, 300) },
      { key: 'tab', contour: rect(86, 40) },
    ].map((p) => ({ ...p, grain: 90, notches: [] }));
    const runs = resolveSheetRuns(empty, panels, 'test');
    const tab = runs.byKey.get('tab')!;
    const anchor = anchorOf(tab, runsOfPiece(tab).find((r) => Math.abs(r.lenMm - 86) < 1e-5)!);
    const edge = {
      piece_line_key: 'tab',
      samples: anchor.samples.map(([u, v]) => ({ u, v })),
      len_mm: anchor.lenMm,
      range_from: 0,
      range_to: 1,
      edge_hint: anchor.edgeHint,
      contour_sig: anchor.contourSig,
      perim_share: anchor.perimShare,
      turn_deg: anchor.turnDeg,
      notches: anchor.notches,
    };
    const mark = {
      ...edge,
      piece_line_key: 'host',
      edge_hint: 'i0',
      samples: [0, 1, 2, 3, 4].map((i) => ({ u: (150 + (i * 86) / 4) / 500, v: 0.5 })),
    };
    const row = {
      seam_key: 'tab-join',
      status: 'confirmed',
      kind: 'surface',
      direction: 'same',
      side_a: [mark],
      side_b: [edge],
    };
    const card = cardSchema.parse({ ...empty, seams: [row] });
    const pieces = panels.map(({ key, contour }) => ({
      pieceId: key,
      pieceLineKey: key,
      cameraMm: { minX: 0, minY: 0, maxX: contour[2]!.x, maxY: contour[2]!.y },
      contours: [{ vertices: contour.map((pointMm) => ({ pointMm })) }],
    })) as unknown as ShirtFixture['pieces'];
    const line = (x: number, length: number) => ({
      closed: false,
      pts: [
        { x, y: 150 },
        { x: x + length, y: 150 },
      ],
    });
    function stitch(...internal: ReturnType<typeof line>[]) {
      const fixture = {
        pieces,
        pieceFeatures: new Map([['host::host', { internal }]]),
      } as unknown as ShirtFixture;
      return sheetSurfaceGuides(fixture, card, new Map(pieces.map((p) => [p.pieceId, p])), runs);
    }
    const longer = line(147, 92);
    const match = line(156, 86);
    const result = stitch(longer, match);
    expect(result.unresolved).toEqual([]);
    expect(result.guides[0]!.b.points[0]!.x).toBeCloseTo(156 / 500);
    expect(stitch(match, longer)).toEqual(result);
    expect(stitch(longer).unresolved).toEqual(['tab-join']);
    expect(stitch(match, line(144, 86)).unresolved).toEqual(['tab-join']);
    expect(stitch(line(180, 86)).unresolved).toEqual(['tab-join']);
  });

  it('keeps a graded welt on its own mark only when both pose outlines and all five stations still match', () => {
    const rect = (w: number, h: number) => [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
    const read = (key: string, size: string) => ({
      key,
      grain: 90,
      notches: [],
      contour: key === 'tab' ? rect(90, 33) : size === 'target' ? rect(250, 470) : rect(200, 400),
    });
    const panels = (size: string) => ['tab', 'host'].map((key) => read(key, size));
    const source = resolveSheetRuns(empty, panels('base'), 'base');
    const tab = source.byKey.get('tab')!,
      host = source.byKey.get('host')!;
    const record = (a: ReturnType<typeof anchorOf>) => ({
      piece_line_key: a.piece,
      samples: a.samples.map(([u, v]) => ({ u, v })),
      len_mm: a.lenMm,
      range_from: 0,
      range_to: 1,
      edge_hint: a.edgeHint,
      contour_sig: a.contourSig,
      notches: a.notches,
      turn_deg: a.turnDeg,
      perim_share: a.perimShare,
    });
    const edge = record(
      anchorOf(tab, runsOfPiece(tab).find((r) => Math.abs(r.lenMm - 90) < 1e-5)!),
    );
    const mark = {
      ...record(outlineAnchor(host)),
      len_mm: 200,
      edge_hint: 'i2',
      perim_share: 0.1667,
      samples: [
        [130, 170],
        [80, 170],
        [40, 160],
        [90, 160],
        [130, 170],
      ].map(([x, y]) => ({ u: x! / 200, v: y! / 400 })),
    };
    const placement = { x_mm: 40, y_mm: 240, rot_deg: 0, flip: false };
    const pose = {
      seam_key: 'seat',
      status: 'confirmed',
      kind: 'pose',
      direction: 'same',
      side_a: [{ ...record(outlineAnchor(tab)), placement }],
      side_b: [record(outlineAnchor(host))],
    };
    const row = {
      seam_key: 'placed',
      status: 'confirmed',
      kind: 'surface',
      direction: 'same',
      side_a: [mark],
      side_b: [edge],
    };
    const pieces = panels('target').map(({ key, contour }) => ({
      pieceId: key,
      pieceLineKey: key,
      cameraMm: { minX: 0, minY: 0, maxX: contour[2]!.x, maxY: contour[2]!.y },
      contours: [{ vertices: contour.map((pointMm) => ({ pointMm })) }],
    })) as unknown as ShirtFixture['pieces'];
    function sew(offset: number[], stale = false, sizes = ['target', 'base']) {
      const card = cardSchema.parse({ ...empty, seams: [row, { ...pose, stale }] });
      const runs = resolveSheetRuns(card, panels('target'), 'target');
      const internal = offset.map((delta) => ({
        closed: true,
        pts: rect(90, 10).map((p) => ({ x: p.x + 40 + delta, y: p.y + 160 })),
      }));
      const fixture = {
        pieces,
        pieceFeatures: new Map([['host::host', { internal }]]),
        sheetLayers: { card },
        projection: { sizeToken: 'target' },
        sizeOptions: sizes,
      } as unknown as ShirtFixture;
      return sheetSurfaceGuides(
        fixture,
        card,
        new Map(pieces.map((p) => [p.pieceId, p])),
        runs,
        read,
      );
    }
    const result = sew([0]);
    expect(result.unresolved).toEqual([]);
    const points = result.guides[0]!.b.points;
    expect(points[0]!.x).toBeCloseTo(40 / 250);
    expect(points.at(-1)!.x).toBeCloseTo(130 / 250);
    expect(sew([0, 0]).unresolved).toEqual(['placed']);
    expect(sew([7]).unresolved).toEqual(['placed']);
    expect(sew([0], true).unresolved).toEqual(['placed']);
    expect(sew([0], false, ['target', 'base', 'twin']).unresolved).toEqual(['placed']);
  });

  it('takes only the matching long side of a welt, regardless of the starting corner', () => {
    const corners = [
      { x: 13, y: 5 },
      { x: 117, y: 5 },
      { x: 117, y: 17 },
      { x: 13, y: 17 },
    ];
    for (let i = 0; i < corners.length; i++) {
      const ring = pathOf([...corners.slice(i), ...corners.slice(0, i + 1)], false)!;
      expect(lowerWeltLine(ring, 104)?.pts).toEqual(corners.slice(0, 2));
      expect(lowerWeltLine(ring, 12)).toBeUndefined();
    }
  });

  it('moves a local fusing zone into the material frame and retains its region for each stiffness', () => {
    const decimal = (n: number) => ({ value: String(n) });
    const card = cardSchema.parse({
      ...empty,
      pieces: [
        {
          lineKey: 'key',
          piecesPerGarment: 1,
          fused: true,
          fusingMode: 'TECH_CARD_PIECE_FUSING_MODE_ZONE',
          fusingZone: {
            rect: { x0: decimal(5), y0: decimal(7), x1: decimal(65), y1: decimal(38) },
          },
        },
      ],
    });
    const host = {
      pieces: [{ pieceId: 'host', contours: [{ vertices: cut.map((pointMm) => ({ pointMm })) }] }],
      gradeContours: new Map([['host', new Map([['base', cut]])]]),
    } as unknown as ShirtFixture;
    const fuse = sheetInterfacings(host, card, new Map([['host', 'key']])).get('host')!;
    expect(fuse.weight).toBeUndefined();
    for (const weight of ['Light', 'Medium', 'Heavy'] as const) {
      const result = projectShirtInterfacing({ ...fuse, weight }, cut, 1);
      expect(result.weight).toBe(weight);
      expect(result.areaMm2).toBeCloseTo(60 * 31);
      expect(Math.min(...result.regions[0]!.outer.map((p) => p.x))).toBeCloseTo(30);
    }
  });
});

describe('the iron on a registered facing', () => {
  const join = {
    operationNumber: 1,
    operationType: 'sew',
    seamKeys: ['join'],
    outputUnitKey: 'both',
  };
  const press = {
    operationNumber: 2,
    operationType: 'TECH_CARD_OPERATION_TYPE_PRESS',
    inputKeys: ['both'],
    pressAction: 'TECH_CARD_PRESS_ACTION_PRESS_FLAT',
  };
  const row = {
    seam_key: 'join',
    status: 'confirmed',
    kind: 'surface',
    direction: 'same',
    side_a: [],
    side_b: [
      {
        piece_line_key: 'b',
        len_mm: 100,
        samples: [],
        edge_hint: '',
        notches: 0,
        contour_sig: '',
        range_from: 0,
        range_to: 1,
        perim_share: 0,
        turn_deg: 0,
      },
    ],
  };
  const card = { ...empty, seams: [row], operations: [press, join] };
  const guide = {
    id: 'join-0',
    name: 'join',
    stations: 4,
    a: {
      pieceId: 'inside',
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
    },
    b: {
      pieceId: 'outside',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.8 },
      ],
    },
  };
  it('uses the flat press of this unit within the two sewing paths', () => {
    const mark = facingIron(card, guide);
    expect(mark?.iron?.upper).toEqual({
      pieceId: 'outside',
      kind: 'area',
      points: [...guide.b.points, { x: 0.1, y: 0.8 }],
    });
    expect(mark?.iron?.lower.pieceId).toBe('inside');
    expect(mark?.points).toEqual(mark?.iron?.upper.points);
    expect(mark?.iron?.beforePlay).toBe(true);
  });
  it('leaves other treatments, ambiguous steps and stale sewing alone', () => {
    for (const operations of [
      [join],
      [join, { ...press, inputKeys: ['different'] }],
      [join, { ...press, inputKeys: ['both', 'more'] }],
      [join, { ...press, pressAction: 'other' }],
      [join, press, { ...press, pressAction: 'other' }],
      [join, { ...press, pressAction: 'other' }, { ...press, operationNumber: 3 }],
    ])
      expect(facingIron({ ...card, operations }, guide)).toBeUndefined();
    expect(facingIron({ ...card, seams: [{ ...row, stale: true }] }, guide)).toBeUndefined();
    expect(facingIron(card, { ...guide, id: 'another' })).toBeUndefined();
    expect(facingIron(card, { ...guide, b: guide.a })).toBeUndefined();
  });
});
