import { describe, expect, it } from 'vitest';
import { mapJam } from './map-jam';
import type { JamFile, JamNode } from './read-jam';
import { strokesOf } from './strokes';

const id = (localID: number, sessionID = 1) => ({ sessionID, localID });
const at = (x: number, y: number, degrees = 0) => {
  const a = (degrees * Math.PI) / 180;
  return {
    m00: Math.cos(a),
    m01: -Math.sin(a),
    m02: x,
    m10: Math.sin(a),
    m11: Math.cos(a),
    m12: y,
  };
};
const paint = (hex: string, opacity = 1) => ({
  type: 'SOLID',
  visible: true,
  opacity,
  color: {
    r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255,
    b: parseInt(hex.slice(5, 7), 16) / 255,
    a: 1,
  },
});
const inner = (part: number, look: object) => ({
  guidPath: { guids: [id(part, 40000000)] },
  ...look,
});
const PAGE = 1;
let order = 0;
const node = (n: number, type: string, fields: object = {}, parent = PAGE): JamNode => ({
  guid: id(n),
  type,
  parentIndex: { guid: id(parent), position: String.fromCharCode(33 + order++) },
  size: { x: 100, y: 100 },
  transform: at(0, 0),
  ...fields,
});
const file = (nodes: JamNode[], blobs: Uint8Array[] = []): JamFile => ({
  version: 110,
  title: '',
  nodes: [
    { guid: id(0), type: 'DOCUMENT' },
    { guid: id(PAGE), type: 'CANVAS', parentIndex: { guid: id(0), position: '!' } },
    ...nodes,
  ],
  blobs,
  pictures: new Map(),
});
const map = (nodes: JamNode[], blobs?: Uint8Array[]) => mapJam(file(nodes, blobs), 'me');

/** A vector network: vertices, then segments with tangents. */
function network(vertices: number[][], segments: number[][]) {
  const data = new DataView(new ArrayBuffer(12 + vertices.length * 12 + segments.length * 28));
  data.setUint32(0, vertices.length, true);
  data.setUint32(4, segments.length, true);
  let p = 12;
  for (const [x, y] of vertices) {
    data.setFloat32(p + 4, x, true);
    data.setFloat32(p + 8, y, true);
    p += 12;
  }
  for (const [a, b] of segments) {
    data.setUint32(p + 4, a, true);
    data.setUint32(p + 16, b, true);
    p += 28;
  }
  return new Uint8Array(data.buffer);
}

describe('mapJam', () => {
  it('places nested objects in board coordinates and keeps their section', () => {
    const { objects } = map([
      node(2, 'SECTION', { name: 'Outer', transform: at(1000, 500), size: { x: 800, y: 800 } }),
      node(3, 'SECTION', { name: 'Inner', transform: at(100, 50), size: { x: 400, y: 400 } }, 2),
      node(4, 'STICKY', { transform: at(10, 20), size: { x: 240, y: 240 } }, 3),
    ]);
    const [outer, within, note] = objects;
    expect(note).toMatchObject({ kind: 'sticky', x: 1110, y: 570, sectionId: within.id });
    expect(within).toMatchObject({ text: 'Inner', x: 1100, y: 550, sectionId: outer.id });
  });

  it('reads a sticky: text, nearest colour, size and its author', () => {
    const { objects } = map([
      node(2, 'STICKY', {
        nodeGenerationData: {
          overrides: [
            inner(0, { fillPaints: [paint('#ffafa0')] }),
            inner(1, {
              fontSize: 32,
              textAlignHorizontal: 'CENTER',
              textData: { characters: 'hi' },
            }),
            inner(2, { textData: { characters: 'Ann' } }),
          ],
        },
      }),
      node(3, 'STICKY'),
    ]);
    expect(objects[0]).toMatchObject({
      text: 'hi',
      color: 'Red',
      fontSize: 32,
      alignment: 'center',
      author: 'Ann',
      authorHidden: false,
    });
    expect(objects[1]).toMatchObject({ text: '', authorHidden: true });
  });

  it('writes list markers into the text and moves the marks with the words', () => {
    const { objects } = map([
      node(2, 'TEXT', {
        fontSize: 16,
        textData: {
          characters: 'one\ntwo',
          lines: [{ lineType: 'UNORDERED_LIST' }, { lineType: 'ORDERED_LIST' }],
          characterStyleIDs: [0, 0, 0, 0, 1, 1, 1],
          styleOverrideTable: [{ styleID: 1, fontName: { style: 'Bold' } }],
        },
      }),
    ]);
    expect(objects[0].text).toBe('• one\n1. two');
    expect(objects[0].marks).toEqual([{ kind: 'bold', from: 9, to: 12 }]);
  });

  it('keeps a turn about the centre', () => {
    const { objects } = map([
      node(2, 'ROUNDED_RECTANGLE', { transform: at(100, 0, 90), fillPaints: [paint('#ff0000')] }),
    ]);
    expect(objects[0].x).toBeCloseTo(0);
    expect(objects[0].y).toBeCloseTo(0);
    expect(objects[0].rotation).toBeCloseTo(90);
  });

  it('paints siblings by position, whatever order the file lists them in', () => {
    const back = node(2, 'STICKY', { name: 'back' });
    const front = node(3, 'SHAPE_WITH_TEXT', { shapeWithTextType: 'DIAMOND' });
    expect(map([front, back]).objects.map((o) => o.kind)).toEqual(['sticky', 'shape']);
  });

  it('holds connector ends on objects and leaves the rest free', () => {
    const { objects } = map([
      node(2, 'SECTION', { transform: at(1000, 0), size: { x: 900, y: 900 } }),
      node(3, 'SHAPE_WITH_TEXT', { transform: at(100, 100) }, 2),
      node(
        4,
        'CONNECTOR',
        {
          connectorStart: { endpointNodeID: id(3), magnet: 'RIGHT', position: { x: 0, y: 0 } },
          connectorEnd: { endpointNodeID: id(2), magnet: 'NONE', position: { x: 600, y: 150 } },
          connectorLineStyle: 'STRAIGHT',
          connectorEndCap: 'ARROW_LINES',
        },
        2,
      ),
    ]);
    const line = objects.find((o) => o.kind === 'drawing')!;
    expect(line).toMatchObject({ drawing: 'line', startCap: 'None', endCap: 'Arrow' });
    expect(line.startAnchor).toMatchObject({ id: objects[1].id, magnet: 'side', x: 1, y: 0.5 });
    expect(line.endAnchor).toBeUndefined();
    expect(line.x + line.width).toBeCloseTo(1600);
    expect(line.y).toBeCloseTo(150);
  });

  it('turns a picture fill into an image with its crop, and names both copies', () => {
    const fill = {
      type: 'IMAGE',
      visible: true,
      imageScaleMode: 'STRETCH',
      transform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 1, m12: 0 },
      image: { hash: new Uint8Array([1, 2]) },
      imageThumbnail: { hash: new Uint8Array([3, 4]) },
    };
    const { objects, pictures } = map([node(2, 'ELLIPSE', { fillPaints: [fill] })]);
    expect(objects[0]).toMatchObject({
      kind: 'image',
      imageShape: 'circle',
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 },
    });
    expect(pictures).toEqual([{ id: objects[0].id, hash: '0102', thumbnail: '0304' }]);
  });

  it('unpacks a frame into its background and contents, as one group', () => {
    const { objects } = map([
      node(2, 'FRAME', { transform: at(50, 50), fillPaints: [paint('#ffffff')] }),
      node(3, 'TEXT', { transform: at(10, 10), textData: { characters: 'a' } }, 2),
    ]);
    expect(objects.map((o) => o.kind)).toEqual(['shape', 'text']);
    expect(objects[1].x + 8).toBe(60);
    expect(objects[0].groupId).toBeTruthy();
    expect(objects[1].groupId).toBe(objects[0].groupId);
  });

  it('leaves out what a frame hides', () => {
    const inside = node(3, 'STICKY', { transform: at(50, 50) }, 2);
    const outside = node(4, 'STICKY', { transform: at(300, 0) }, 2);
    expect(map([node(2, 'FRAME'), inside, outside]).objects).toHaveLength(1);
    expect(
      map([node(2, 'FRAME', { frameMaskDisabled: true }), inside, outside]).objects,
    ).toHaveLength(2);
  });

  it('centres text in a shape and keeps breaks made inside a paragraph', () => {
    const text = inner(1, {
      textAlignVertical: 'TOP',
      textData: { characters: 'one\u2028two' },
    });
    const { objects } = map([
      node(2, 'SHAPE_WITH_TEXT', { nodeGenerationData: { overrides: [text] } }),
    ]);
    expect(objects[0]).toMatchObject({ text: 'one\ntwo', verticalAlignment: 'middle' });
  });

  it('drops a connector whose ends share one point', () => {
    const end = { endpointNodeID: id(PAGE), magnet: 'NONE', position: { x: 5, y: 5 } };
    expect(map([node(2, 'CONNECTOR', { connectorStart: end, connectorEnd: end })])).toMatchObject({
      objects: [],
      skipped: {},
    });
  });

  it('reads a table in the order of its rows and columns', () => {
    const cell = (r: number, c: number, look: object, root = 1) => ({
      guidPath: { guids: [id(root, 40000000), id(r), id(c)] },
      ...look,
    });
    const { objects } = map([
      node(2, 'TABLE', {
        tableRowPositions: {
          entries: [
            { id: id(11), position: 'b' },
            { id: id(10), position: 'a' },
          ],
        },
        tableColumnPositions: {
          entries: [
            { id: id(20), position: 'a' },
            { id: id(21), position: 'b' },
          ],
        },
        nodeGenerationData: {
          overrides: [cell(10, 21, { fontSize: 40, textData: { characters: 'top right' } })],
        },
        derivedImmutableFrameData: {
          overrides: [
            cell(10, 20, { size: { x: 30, y: 60 } }, 0),
            cell(10, 21, { size: { x: 70, y: 60 } }, 0),
            cell(11, 20, { size: { x: 30, y: 40 } }, 0),
            // The text inside a cell has a size too. It must not replace the cell's.
            cell(10, 20, { size: { x: 9, y: 9 } }, 1),
            cell(11, 20, { size: { x: 9, y: 9 } }, 1),
          ],
        },
      }),
    ]);
    expect(objects[0].fontSize).toBe(40);
    expect(objects[0].table).toEqual({
      cells: [
        ['', 'top right'],
        ['', ''],
      ],
      widths: [30, 70],
      heights: [60, 40],
    });
  });

  it('opens a link preview as a link and counts what it cannot place', () => {
    const state = (value: unknown) => ({
      widgetSyncedState: { entries: [{ key: 'syncedState:url', value: JSON.stringify(value) }] },
    });
    const { objects, skipped } = map([
      node(2, 'WIDGET', state('https%3A%2F%2Fexample.com%2Fa')),
      node(3, 'WIDGET', state('javascript:alert(1)')),
      node(4, 'CODE_BLOCK'),
      node(5, 'STICKY', { visible: false }),
    ]);
    expect(objects.map((o) => o.text)).toEqual(['https://example.com/a']);
    expect(skipped).toEqual({ WIDGET: 1, CODE_BLOCK: 1 });
  });

  it('draws a pen line through its points', () => {
    const { objects } = map(
      [
        node(2, 'VECTOR', {
          transform: at(500, 0),
          size: { x: 20, y: 10 },
          strokeWeight: 4,
          strokePaints: [paint('#66d575')],
          vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 10, y: 10 } },
        }),
      ],
      [
        network(
          [
            [0, 0],
            [10, 10],
          ],
          [[0, 1]],
        ),
      ],
    );
    expect(objects[0]).toMatchObject({ drawing: 'marker', stroke: '#66d575', strokeWidth: 4 });
    expect(objects[0]).toMatchObject({ x: 500, y: 0, width: 20, height: 10 });
  });
});

describe('strokesOf', () => {
  it('walks an open line whole, whatever the order of its segments', () => {
    const lines = strokesOf(
      network(
        [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        [
          [2, 1],
          [0, 1],
        ],
      ),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].map((p) => p.x)).toEqual([0, 1, 2]);
  });
  it('closes a loop, splits a branch and ignores a broken blob', () => {
    const square = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    expect(
      strokesOf(
        network(square, [
          [0, 1],
          [1, 2],
          [2, 0],
        ]),
      )[0],
    ).toHaveLength(4);
    expect(
      strokesOf(
        network(
          [...square, [5, 5]],
          [
            [0, 1],
            [1, 2],
            [1, 3],
          ],
        ),
      ),
    ).toHaveLength(2);
    expect(strokesOf(new Uint8Array([9, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0]))).toEqual([]);
  });
});
