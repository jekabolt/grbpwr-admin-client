import { describe, expect, it } from 'vitest';
import {
  garmentSnapshotFromEditor,
  type EditorProjection,
  type EditorSnapshotInput,
} from './from-editor';
import { manualClock, stubTransport } from './garment-edit.test-fixture';
import { createGarmentEditLink } from './link';
import type { GarmentPartMap, GarmentPartMapPanel } from './part-map';
import { garmentKey } from './protocol';
import type { GarmentSnapshot } from './snapshot';

type Role = 'cut-boundary' | 'sewing-boundary' | 'hole';

function contour(contourId: string, role: Role, pointsMm: [number, number][], closed = true) {
  return {
    contourId,
    role,
    closed,
    vertices: pointsMm.map(([x, y], ordinal) => ({
      ordinal,
      vertexId: `${contourId}-v${ordinal}`,
      normalizedArc: ordinal / pointsMm.length,
      pointMm: { x, y },
    })),
  };
}

/** A sleeve drawn counter-clockwise and a front drawn clockwise with its first point repeated. */
const projection: EditorProjection = {
  sizeToken: 'M',
  pieces: [
    {
      pieceId: 'piece-sleeve',
      pieceLineKey: 'line-sleeve',
      contours: [
        contour('sleeve-cut', 'cut-boundary', [
          [0, 0],
          [400, 0],
          [400, 600],
          [0, 600],
        ]),
        contour('sleeve-sew', 'sewing-boundary', [
          [10, 10],
          [390, 10],
          [390, 590],
          [10, 590],
        ]),
        contour('sleeve-hole', 'hole', [
          [100, 100],
          [100, 120],
          [120, 120],
        ]),
      ],
    },
    {
      pieceId: 'piece-front',
      pieceLineKey: 'line-front',
      contours: [
        contour('front-cut', 'cut-boundary', [
          [0, 0],
          [0, 500],
          [300, 500],
          [300, 0],
          [0, 0],
        ]),
      ],
    },
  ],
};

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const MIRROR_AT_1M = { a: -1, b: 0, c: 0, d: 1, e: 1, f: 0 };

const panels: GarmentPartMapPanel[] = [
  {
    panel: 'SL_R',
    pieceId: 'piece-sleeve',
    contour: 'cut-boundary',
    fabric: 'cotton',
    placement: IDENTITY,
  },
  {
    panel: 'SL_L',
    pieceId: 'piece-sleeve',
    contour: 'cut-boundary',
    fabric: 'cotton',
    placement: MIRROR_AT_1M,
  },
  {
    panel: 'FP_R',
    pieceId: 'piece-front',
    pieceLineKey: 'line-front',
    contour: 'cut-boundary',
    fabric: 'cotton',
    placement: IDENTITY,
  },
];

const map: GarmentPartMap = {
  garment: 'shirt-test',
  size: 'M',
  source: 'builder',
  panels,
  seams: [{ key: 'seam-a', stitch: 'a-b', tuning: 'w1' }],
  darts: ['dart-a'],
  closures: ['button-1'],
};

const withPanels = (list: GarmentPartMapPanel[]): GarmentPartMap => ({ ...map, panels: list });

function result(input: Partial<EditorSnapshotInput>) {
  return garmentSnapshotFromEditor({ projection, map, ...input });
}

function read(input: Partial<EditorSnapshotInput> = {}): GarmentSnapshot {
  const outcome = result(input);
  if (!outcome.ok) throw new Error(outcome.problem);
  return outcome.snapshot;
}

function problem(input: Partial<EditorSnapshotInput>): string {
  const outcome = result(input);
  if (outcome.ok) throw new Error('expected a problem');
  return outcome.problem;
}

const outline = (snapshot: GarmentSnapshot, id: string) =>
  snapshot.panels.find((panel) => panel.id === id)?.outline;

describe('garmentSnapshotFromEditor', () => {
  it('turns editor millimetres into metres in piece coordinates, one loop per scene panel', () => {
    const snapshot = read();
    expect(snapshot.panels.map(({ id, fabric }) => [id, fabric])).toEqual([
      ['SL_R', 'cotton'],
      ['SL_L', 'cotton'],
      ['FP_R', 'cotton'],
    ]);
    expect(outline(snapshot, 'SL_R')).toEqual([
      [0, 0],
      [0.4, 0],
      [0.4, 0.6],
      [0, 0.6],
    ]);
    expect(snapshot.seams).toEqual([{ key: 'seam-a', stitch: 'a-b', tuning: 'w1' }]);
    expect(snapshot.darts).toEqual(['dart-a']);
    expect(snapshot.closures).toEqual(['button-1']);
  });

  it('takes seams, darts, closures and fabrics the editor changed after the map was built', () => {
    const snapshot = read({
      seams: [{ key: 'seam-a', stitch: 'a-b', tuning: 'w2' }],
      darts: [],
      closures: ['button-1', 'button-2'],
      fabrics: { SL_L: 'denim-12oz' },
    });
    expect(snapshot.seams).toEqual([{ key: 'seam-a', stitch: 'a-b', tuning: 'w2' }]);
    expect(snapshot.darts).toEqual([]);
    expect(snapshot.closures).toEqual(['button-1', 'button-2']);
    expect(snapshot.panels.map(({ fabric }) => fabric)).toEqual(['cotton', 'denim-12oz', 'cotton']);
  });

  it('drops a repeated closing point and turns a clockwise loop round, first point first', () => {
    expect(outline(read(), 'FP_R')).toEqual([
      [0, 0],
      [0.3, 0],
      [0.3, 0.5],
      [0, 0.5],
    ]);
  });

  it('sends a mirrored copy as its piece: the fit side places and reflects it (rule 9)', () => {
    const snapshot = read();
    expect(outline(snapshot, 'SL_L')).toEqual(outline(snapshot, 'SL_R'));
  });

  it('reads the contour the map names for each panel', () => {
    const snapshot = read({
      map: withPanels([{ ...panels[0], contour: 'sewing-boundary' }, panels[2]]),
    });
    expect(outline(snapshot, 'SL_R')).toEqual([
      [0.01, 0.01],
      [0.39, 0.01],
      [0.39, 0.59],
      [0.01, 0.59],
    ]);
    expect(outline(snapshot, 'FP_R')?.[2]).toEqual([0.3, 0.5]);
  });

  it('applies point moves in order, by contour and vertex', () => {
    const snapshot = read({
      moves: [
        { contourId: 'sleeve-cut', vertexId: 'sleeve-cut-v2', pointMm: { x: 410, y: 600 } },
        { contourId: 'sleeve-cut', vertexId: 'sleeve-cut-v2', pointMm: { x: 420, y: 610 } },
        { contourId: 'sleeve-sew', vertexId: 'sleeve-cut-v1', pointMm: { x: 999, y: 999 } },
      ],
    });
    expect(outline(snapshot, 'SL_R')).toEqual([
      [0, 0],
      [0.4, 0],
      [0.42, 0.61],
      [0, 0.6],
    ]);
    expect(outline(snapshot, 'SL_L')).toEqual(outline(snapshot, 'SL_R'));
  });

  it('names what it cannot read', () => {
    expect(problem({ map: withPanels([{ ...panels[0], pieceId: 'piece-back' }]) })).toContain(
      'piece not in the projection',
    );
    expect(problem({ map: withPanels([{ ...panels[2], pieceLineKey: 'line-sleeve' }]) })).toContain(
      'piece not in the projection',
    );
    expect(problem({ map: withPanels([{ ...panels[2], contour: 'sewing-boundary' }]) })).toContain(
      'found 0',
    );
    const twoCuts: EditorProjection = {
      sizeToken: 'M',
      pieces: [
        {
          ...projection.pieces[1],
          contours: [...projection.pieces[1].contours, projection.pieces[1].contours[0]],
        },
      ],
    };
    expect(problem({ projection: twoCuts, map: withPanels([panels[2]]) })).toContain('found 2');
    const open: EditorProjection = {
      sizeToken: 'M',
      pieces: [
        {
          ...projection.pieces[1],
          contours: [{ ...projection.pieces[1].contours[0], closed: false }],
        },
      ],
    };
    expect(problem({ projection: open, map: withPanels([panels[2]]) })).toContain('open');
    expect(problem({ map: withPanels([panels[0], { ...panels[2], panel: 'SL_R' }]) })).toBe(
      'part map: panel SL_R appears twice',
    );
    expect(problem({ map: { ...map, size: 'L' } })).toBe(
      'the editor shows size M, the part map is for L',
    );
    expect(problem({ fabrics: { FP_R: '' } })).toBe('panel FP_R has no fabric');
  });
});

describe('editor → link', () => {
  function setup() {
    const clock = manualClock();
    const garment = garmentKey(map.garment, map.size);
    const transport = stubTransport(garment);
    const link = createGarmentEditLink({
      garment,
      transport,
      initial: read(),
      clock,
    });
    return { clock, transport, link };
  }

  it('a dragged point of a single piece changes that panel only, in metres', () => {
    const { transport, link } = setup();
    const drag = { contourId: 'front-cut', vertexId: 'front-cut-v2', pointMm: { x: 310, y: 520 } };
    link.preview(read({ moves: [drag] }));
    link.commit(read({ moves: [drag] }));
    expect(
      transport.sent.map(({ garment, phase, revision, base }) => [garment, phase, revision, base]),
    ).toEqual([
      ['shirt-test@M', 'preview', 1, 0],
      ['shirt-test@M', 'commit', 2, 1],
    ]);
    expect(transport.sent[0].changes).toEqual([
      {
        kind: 'outline',
        panel: 'FP_R',
        outline: [
          [0, 0],
          [0.3, 0],
          [0.31, 0.52],
          [0, 0.5],
        ],
      },
    ]);
    // The commit repeats the preview, so the fit side may skip the preview (rule 13).
    expect(transport.sent[1].changes).toEqual(transport.sent[0].changes);
  });

  it('a dragged point of a mirrored piece changes both of its panels, one outline', () => {
    const { transport, link } = setup();
    link.commit(
      read({
        moves: [{ contourId: 'sleeve-cut', vertexId: 'sleeve-cut-v1', pointMm: { x: 405, y: 0 } }],
      }),
    );
    const [right, left] = transport.sent[0].changes;
    expect([
      right.kind === 'outline' && right.panel,
      left.kind === 'outline' && left.panel,
    ]).toEqual(['SL_R', 'SL_L']);
    if (right.kind !== 'outline' || left.kind !== 'outline') throw new Error('expected outlines');
    expect(left.outline).toEqual(right.outline);
    expect(right.outline[1]).toEqual([0.405, 0]);
  });
});
