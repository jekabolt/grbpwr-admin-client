import type { Point, Rect } from '../model/camera';
import type { Anchor, Cap } from '../model/connectors';
import { coverCrop } from '../model/image';
import {
  boardPaints,
  colors,
  createObject,
  intersects,
  normaliseLink,
  outline,
  resolveConnections,
  sectionPaints,
  type BoardObject,
  type ObjectKind,
  type Shape,
  type TableData,
} from '../model/objects';
import { signs, stampContent, stickers } from '../model/stamps';
import { readAlignment, readText, type JamTextStyle } from './jam-text';
import { apply, IDENTITY, multiply, place, type Matrix } from './matrix';
import type { JamFile, JamGuid, JamNode } from './read-jam';
import { strokesOf } from './strokes';

// FigJam's nodes as our objects. Parents only position their children: a section stays a section,
// a frame or a component on the board turns into its background and its contents, kept as a group.

type Paint = {
  type: string;
  visible?: boolean;
  opacity?: number;
  color?: { r: number; g: number; b: number; a: number };
  stops?: { color: { r: number; g: number; b: number; a: number } }[];
  transform?: Matrix;
  imageScaleMode?: string;
  originalImageWidth?: number;
  originalImageHeight?: number;
  image?: { hash?: Uint8Array };
  imageThumbnail?: { hash?: Uint8Array };
};
type Look = JamTextStyle & {
  fillPaints?: Paint[];
  strokePaints?: Paint[];
  strokeWeight?: number;
  dashPattern?: number[];
};
type Override = Look & { guidPath?: { guids?: JamGuid[] }; size?: Point };
type End = { endpointNodeID?: JamGuid; position?: Point; magnet?: string };
type Entries<T> = { entries?: ({ id: JamGuid } & T)[] };
type Node = JamNode &
  Look & {
    visible?: boolean;
    size?: Point;
    transform?: Matrix;
    nodeGenerationData?: { overrides?: Override[] };
    derivedImmutableFrameData?: { overrides?: Override[] };
    textAutoResize?: string;
    sectionContentsHidden?: boolean;
    internalOnly?: boolean;
    frameMaskDisabled?: boolean;
    shapeWithTextType?: string;
    connectorStart?: End;
    connectorEnd?: End;
    connectorStartCap?: string;
    connectorEndCap?: string;
    connectorLineStyle?: string;
    vectorData?: { vectorNetworkBlob?: number; normalizedSize?: Point };
    widgetSyncedState?: { entries?: { key: string; value: string }[] };
    tableRowPositions?: Entries<{ position: string }>;
    tableColumnPositions?: Entries<{ position: string }>;
  };

/** A picture an object shows: the original, and FigJam's small copy when the original is absent. */
export type PictureUse = { id: string; hash: string; thumbnail?: string };
export type MappedJam = {
  objects: BoardObject[];
  pictures: PictureUse[];
  /** What the board cannot hold, by FigJam's type. */
  skipped: Record<string, number>;
};

const key = (guid?: JamGuid) => (guid ? `${guid.sessionID}:${guid.localID}` : '');
const hashOf = (bytes?: Uint8Array) =>
  bytes?.length ? Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') : undefined;

const shown = (paints?: Paint[]) => paints?.filter((p) => p.visible !== false) ?? [];
/** The top flat colour. A gradient gives its first stop. */
function solid(paints?: Paint[]) {
  for (const paint of shown(paints).reverse()) {
    const color = paint.color ?? paint.stops?.[0]?.color;
    if (!color || paint.type === 'IMAGE') continue;
    const hex = [color.r, color.g, color.b]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
    return { hex: '#' + hex, opacity: (paint.opacity ?? 1) * color.a };
  }
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function stickyColor(hex: string) {
  const target = channels(hex);
  const far = (name: keyof typeof colors) =>
    channels(colors[name]).reduce((sum, v, i) => sum + (v - target[i]) ** 2, 0);
  return (Object.keys(colors) as (keyof typeof colors)[]).reduce((a, b) =>
    far(b) < far(a) ? b : a,
  );
}

const shapeNames: Record<string, Shape> = {
  SQUARE: 'Rectangle',
  ELLIPSE: 'Ellipse',
  DIAMOND: 'Diamond',
  TRIANGLE_UP: 'Triangle',
  TRIANGLE_DOWN: 'Downward triangle',
  ROUNDED_RECTANGLE: 'Rounded rectangle',
  PARALLELOGRAM_RIGHT: 'Parallelogram',
  PARALLELOGRAM_LEFT: 'Left parallelogram',
  ENG_DATABASE: 'Cylinder',
  ENG_QUEUE: 'Horizontal cylinder',
  ENG_FILE: 'File',
  ENG_FOLDER: 'Folder',
  TRAPEZOID: 'Trapezoid',
  PREDEFINED_PROCESS: 'Predefined process',
  SHIELD: 'Shield',
  DOCUMENT_SINGLE: 'Document',
  DOCUMENT_MULTIPLE: 'Multiple documents',
  MANUAL_INPUT: 'Manual input',
  HEXAGON: 'Hexagon',
  CHEVRON: 'Chevron',
  PENTAGON: 'Pentagon',
  OCTAGON: 'Octagon',
  STAR: 'Star',
  PLUS: 'Plus',
  ARROW_LEFT: 'Left arrow',
  ARROW_RIGHT: 'Arrow',
  SUMMING_JUNCTION: 'Summing junction',
  OR: 'Or',
  SPEECH_BUBBLE: 'Speech bubble',
  INTERNAL_STORAGE: 'Internal storage',
};
const capNames: Record<string, Cap> = {
  ARROW_LINES: 'Arrow',
  ARROW_EQUILATERAL: 'Triangle',
  TRIANGLE_FILLED: 'Triangle',
  DIAMOND_FILLED: 'Diamond',
  CIRCLE_FILLED: 'Circle',
};
const lineTools = { ELBOWED: 'elbow', STRAIGHT: 'line', CURVED: 'curve' } as const;
const sides: Record<string, Point> = {
  TOP: { x: 0.5, y: 0 },
  BOTTOM: { x: 0.5, y: 1 },
  LEFT: { x: 0, y: 0.5 },
  RIGHT: { x: 1, y: 0.5 },
};
const FRAMES = ['FRAME', 'GROUP', 'SYMBOL'];
const BOXES = ['ROUNDED_RECTANGLE', 'RECTANGLE', 'ELLIPSE'];
const PENS: Record<string, 'marker' | 'highlighter' | 'tape'> = {
  VECTOR: 'marker',
  HIGHLIGHT: 'highlighter',
  WASHI_TAPE: 'tape',
};

/** The part of a sticky, shape, connector or table that a path of ids inside it points to. */
const part = (node: Node, ...path: number[]) =>
  node.nodeGenerationData?.overrides?.find((o) => {
    const ids = o.guidPath?.guids ?? [];
    return ids.length === path.length && ids.every((id, i) => id.localID === path[i]);
  });

const lineStyle = (look: Look) => {
  if (!look.strokeWeight || !solid(look.strokePaints)) return 'None';
  return look.dashPattern?.length ? 'Dashed' : 'Solid';
};
function paintOf(look: Look) {
  const fill = solid(look.fillPaints);
  return {
    fill: fill?.hex ?? boardPaints.White,
    fillOpacity: fill?.opacity ?? 0,
    stroke: solid(look.strokePaints)?.hex,
    strokeStyle: lineStyle(look),
  } as const;
}

const upright = ({ x, y, width, height }: Rect) => ({ x, y, width, height });
/** Only pictures carry mirrors on our board. */
const turned = (box: ReturnType<typeof place>) => ({ ...upright(box), rotation: box.rotation });

/** Points in board units as an object: its box, and the points as fractions of it. */
function fromPoints(points: Point[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - x);
  const height = Math.max(1, Math.max(...ys) - y);
  return {
    x,
    y,
    width,
    height,
    points: points.map((p) => ({ x: (p.x - x) / width, y: (p.y - y) / height })),
  };
}

function sectionLook(node: Node) {
  const fill = solid(node.fillPaints)?.hex;
  // Our swatches are named by the strong colour and derive the pale fill from it.
  const swatch = Object.keys(sectionPaints).find((k) => sectionPaints[k].fill === fill);
  return { fill: swatch ?? fill, stroke: solid(node.strokePaints)?.hex };
}

function readTable(node: Node): TableData | undefined {
  const order = (list?: Entries<{ position: string }>) =>
    [...(list?.entries ?? [])]
      .sort((a, b) => (a.position < b.position ? -1 : 1))
      .map((e) => key(e.id));
  const rows = order(node.tableRowPositions);
  const columns = order(node.tableColumnPositions);
  if (!rows.length || !columns.length) return;
  const cellOf = (o: Override) => o.guidPath?.guids?.slice(1).map(key).join('/') ?? '';
  const texts = new Map(
    node.nodeGenerationData?.overrides?.flatMap((o) => (o.textData ? [[cellOf(o), o]] : [])),
  );
  const sizes = new Map(
    node.derivedImmutableFrameData?.overrides?.flatMap((o) =>
      // A path that starts with 0 is the cell, with 1 the text inside it.
      o.size && o.guidPath?.guids?.length === 3 && o.guidPath.guids[0].localID === 0
        ? [[cellOf(o), o.size]]
        : [],
    ),
  );
  const { x = 0, y = 0 } = node.size ?? {};
  return {
    cells: rows.map((r) =>
      columns.map((c) => {
        const cell = texts.get(`${r}/${c}`);
        return cell ? readText(cell).text : '';
      }),
    ),
    widths: columns.map((c) => sizes.get(`${rows[0]}/${c}`)?.x ?? x / columns.length),
    heights: rows.map((r) => sizes.get(`${r}/${columns[0]}`)?.y ?? y / rows.length),
  };
}

/** Our table has one text size: the one most of its written cells use. */
function tableTextSize(node: Node) {
  const uses = new Map<number, number>();
  for (const { fontSize, textData } of node.nodeGenerationData?.overrides ?? [])
    if (fontSize && textData?.characters) uses.set(fontSize, (uses.get(fontSize) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function widgetLink(node: Node) {
  const raw = node.widgetSyncedState?.entries?.find((e) => e.key === 'syncedState:url')?.value;
  if (!raw) return null;
  try {
    const url: unknown = JSON.parse(raw);
    return typeof url === 'string'
      ? normaliseLink(/^https?%3A/i.test(url) ? decodeURIComponent(url) : url)
      : null;
  } catch {
    return null;
  }
}

function stampOf(name = '') {
  const known =
    stickers.find((s) => s.emoji === name) ??
    signs.find((s) => s.label.toLowerCase() === name.toLowerCase());
  return stampContent(known?.id ?? name);
}

export function mapJam({ nodes, blobs }: JamFile, author: string): MappedJam {
  const byId = new Map<string, Node>();
  const children = new Map<string, Node[]>();
  for (const node of nodes as Node[]) {
    byId.set(key(node.guid), node);
    const parent = key(node.parentIndex?.guid);
    const siblings = children.get(parent);
    if (siblings) siblings.push(node);
    else children.set(parent, [node]);
  }
  // Fractional positions order siblings from back to front, compared as plain strings.
  for (const siblings of children.values())
    siblings.sort((a, b) =>
      (a.parentIndex?.position ?? '') < (b.parentIndex?.position ?? '') ? -1 : 1,
    );

  const objects: BoardObject[] = [];
  const pictures: PictureUse[] = [];
  const skipped: Record<string, number> = {};
  const connectors: { node: Node; world: Matrix; owner: Owner }[] = [];
  const worlds = new Map<string, Matrix>();
  /** The object a connector may hold on to, by node. */
  const made = new Map<string, BoardObject>();

  type Owner = { sectionId?: string; groupId?: string };
  const skip = (node: Node) => (skipped[node.type] = (skipped[node.type] ?? 0) + 1);

  function add(kind: ObjectKind, node: Node, owner: Owner, fields: Partial<BoardObject>) {
    const base = createObject(kind, { x: 0, y: 0 }, author);
    const object: BoardObject = { ...base, ...owner, ...fields };
    objects.push(object);
    if (!made.has(key(node.guid))) made.set(key(node.guid), object);
    return object;
  }

  function addPicture(node: Node, world: Matrix, owner: Owner, paint: Paint) {
    const size = node.size!;
    const t = paint.transform ?? IDENTITY;
    const whole =
      Math.abs(t.m00 - 1) + Math.abs(t.m11 - 1) + Math.abs(t.m02) + Math.abs(t.m12) < 1e-3;
    const { originalImageWidth: w, originalImageHeight: h } = paint;
    const crop =
      paint.imageScaleMode !== 'STRETCH' && w && h
        ? coverCrop(size.x / size.y, w / h)
        : whole || !t.m00 || !t.m11
          ? undefined
          : { x: t.m02, y: t.m12, width: t.m00, height: t.m11 };
    const object = add('image', node, owner, {
      ...place(world, size),
      ...(crop && { crop }),
      ...(node.type === 'ELLIPSE' && { imageShape: 'circle' }),
    });
    const thumbnail = hashOf(paint.imageThumbnail?.hash);
    const hash = hashOf(paint.image?.hash) ?? thumbnail;
    if (hash) pictures.push({ id: object.id, hash, ...(thumbnail && { thumbnail }) });
  }

  function addBox(node: Node, world: Matrix, owner: Owner) {
    const picture = shown(node.fillPaints).findLast((p) => p.type === 'IMAGE');
    if (picture) return addPicture(node, world, owner, picture);
    const paint = paintOf(node);
    // An unpainted box only holds a layout together.
    if (!paint.fillOpacity && paint.strokeStyle === 'None') return;
    add('shape', node, owner, {
      ...turned(place(world, node.size!)),
      ...paint,
      shape: node.type === 'ELLIPSE' ? 'Ellipse' : 'Rectangle',
    });
  }

  function addDrawing(node: Node, world: Matrix, owner: Owner) {
    const { vectorNetworkBlob: index, normalizedSize: from } = node.vectorData ?? {};
    const stroke = solid(node.strokePaints);
    const lines = index === undefined || !stroke || !blobs[index] ? [] : strokesOf(blobs[index]);
    if (!lines.length) return skip(node);
    const sx = from?.x ? node.size!.x / from.x : 1;
    const sy = from?.y ? node.size!.y / from.y : 1;
    const groupId = owner.groupId ?? (lines.length > 1 ? crypto.randomUUID() : undefined);
    for (const line of lines)
      add(
        'drawing',
        node,
        { ...owner, groupId },
        {
          ...fromPoints(line.map((p) => apply(world, { x: p.x * sx, y: p.y * sy }))),
          drawing: PENS[node.type],
          stroke: stroke!.hex,
          strokeWidth: node.strokeWeight,
        },
      );
  }

  function addNode(node: Node, world: Matrix, owner: Owner) {
    const size = node.size;
    if (!size) return skip(node);
    const box = turned(place(world, size));
    switch (node.type) {
      case 'STICKY': {
        const body = part(node, 1) ?? {};
        const signature = part(node, 2)?.textData?.characters?.trim() ?? '';
        const paper = solid(part(node, 0)?.fillPaints);
        return add('sticky', node, owner, {
          ...upright(box),
          ...readText(body),
          fontSize: body.fontSize,
          alignment: readAlignment(body),
          textColor: solid(body.fillPaints)?.hex,
          color: paper ? stickyColor(paper.hex) : 'Yellow',
          author: signature,
          authorHidden: !signature,
        });
      }
      case 'SHAPE_WITH_TEXT': {
        const body = part(node, 1) ?? {};
        return add('shape', node, owner, {
          ...box,
          ...readText(body),
          alignment: readAlignment(body),
          // FigJam centres the text's own box in every shape, whatever the text says.
          verticalAlignment: 'middle',
          ...paintOf(part(node, 0) ?? {}),
          fontSize: body.fontSize,
          textColor: solid(body.fillPaints)?.hex,
          shape: shapeNames[node.shapeWithTextType ?? ''] ?? 'Rectangle',
        });
      }
      case 'TEXT':
        return add('text', node, owner, {
          ...box,
          // Our text sits 8 units inside its box, FigJam's fills it.
          x: box.x - 8,
          y: box.y - 8,
          width: box.width + 16,
          height: box.height + 16,
          ...readText(node),
          fontSize: node.fontSize,
          alignment: readAlignment(node),
          textColor: solid(node.fillPaints)?.hex,
          autoWidth: node.textAutoResize === 'WIDTH_AND_HEIGHT',
        });
      case 'TABLE': {
        const table = readTable(node);
        if (!table) return skip(node);
        return add('table', node, owner, {
          ...upright(box),
          table,
          fontSize: tableTextSize(node),
        });
      }
      case 'STAMP':
        return add('stamp', node, owner, { ...box, ...stampOf(node.name) });
      case 'WIDGET': {
        const url = widgetLink(node);
        if (!url) return skip(node);
        return add('link', node, owner, { x: box.x, y: box.y, text: url });
      }
      case 'LINE': {
        const ends = [apply(world, { x: 0, y: 0 }), apply(world, { x: size.x, y: 0 })];
        const stroke = solid(node.strokePaints);
        if (!stroke) return;
        return add('drawing', node, owner, {
          ...fromPoints(ends),
          drawing: 'plain',
          stroke: stroke.hex,
          strokeWidth: node.strokeWeight,
        });
      }
      default:
        if (BOXES.includes(node.type)) return addBox(node, world, owner);
        if (node.type in PENS) return addDrawing(node, world, owner);
        return skip(node);
    }
  }

  function walk(node: Node, parent: Matrix, owner: Owner, clip?: Rect) {
    if (node.visible === false) return;
    const world = multiply(parent, node.transform ?? IDENTITY);
    worlds.set(key(node.guid), world);
    // A frame hides what lies outside it. Our board has no masks, so only what is wholly out goes.
    if (clip && node.size && !intersects(outline(place(world, node.size)), clip)) return;
    let inside = owner;
    let mask = clip;
    if (node.type === 'CONNECTOR') return void connectors.push({ node, world, owner });
    if (node.type === 'SECTION') {
      const section = add('section', node, owner, {
        ...upright(place(world, node.size!)),
        ...sectionLook(node),
        text: node.name ?? '',
        ...(node.sectionContentsHidden && { contentsHidden: true }),
      });
      inside = { sectionId: section.id };
    } else if (FRAMES.includes(node.type)) {
      inside = { ...owner, groupId: owner.groupId ?? crypto.randomUUID() };
      if (node.size) {
        addBox(node, world, inside);
        if (!node.frameMaskDisabled) mask = outline(place(world, node.size));
      }
    } else if (node.type !== 'CANVAS') return void addNode(node, world, owner);
    for (const child of children.get(key(node.guid)) ?? []) walk(child, world, inside, mask);
  }

  /** FigJam keeps an end in the coordinates of whatever it points to, a section or the page too. */
  function readEnd(end: End | undefined): { point: Point; anchor?: Anchor } {
    const target = key(end?.endpointNodeID);
    const world = worlds.get(target) ?? IDENTITY;
    const host = made.get(target);
    const size = byId.get(target)?.size;
    const side = sides[end?.magnet ?? ''];
    const at = end?.position ?? { x: 0, y: 0 };
    const holds = host && size && host.kind !== 'section' && host.kind !== 'drawing';
    if (!size) return { point: apply(world, at) };
    if (side)
      return {
        point: apply(world, { x: side.x * size.x, y: side.y * size.y }),
        ...(holds && { anchor: { id: host.id, magnet: 'side', ...side } }),
      };
    if (end?.magnet?.startsWith('AUTO') || end?.magnet === 'CENTER')
      return {
        point: apply(world, { x: size.x / 2, y: size.y / 2 }),
        ...(holds && { anchor: { id: host.id, magnet: 'auto', x: 0.5, y: 0.5 } }),
      };
    return {
      point: apply(world, at),
      ...(holds && { anchor: { id: host.id, x: at.x / size.x, y: at.y / size.y } }),
    };
  }

  for (const page of children.get(
    key((nodes as Node[]).find((n) => n.type === 'DOCUMENT')?.guid),
  ) ?? [])
    if (page.type === 'CANVAS' && !page.internalOnly) walk(page, IDENTITY, {});

  // Connectors last: an end can point at an object that comes after the connector.
  for (const { node, owner } of connectors) {
    const start = readEnd(node.connectorStart);
    const end = readEnd(node.connectorEnd);
    // A stray click leaves a line whose ends share one point. FigJam shows nothing there.
    if (Math.hypot(end.point.x - start.point.x, end.point.y - start.point.y) < 1) continue;
    const look = part(node, 0) ?? node;
    const label = node.nodeGenerationData?.overrides?.find((o) => o.textData?.characters);
    add('drawing', node, owner, {
      ...fromPoints([start.point, end.point]),
      drawing:
        lineTools[(node.connectorLineStyle ?? 'STRAIGHT') as keyof typeof lineTools] ?? 'line',
      startAnchor: start.anchor,
      endAnchor: end.anchor,
      startCap: capNames[node.connectorStartCap ?? ''] ?? 'None',
      endCap: capNames[node.connectorEndCap ?? ''] ?? 'None',
      stroke: solid(look.strokePaints)?.hex,
      strokeWidth: look.strokeWeight,
      strokeStyle: look.dashPattern?.length ? 'Dashed' : 'Solid',
      text: label ? readText(label).text : '',
    });
  }
  return { objects: resolveConnections(objects), pictures, skipped };
}
