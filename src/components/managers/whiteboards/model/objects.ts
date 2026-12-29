import { v4 as uuidv4 } from 'uuid';
import { stickyDefaults } from '../objects/sticky';
import { shapeDefaults } from '../objects/shape';
import { linkDefaults } from '../objects/link';
import { textDefaults } from '../objects/text';
import { sectionDefaults } from '../objects/section';
import { drawingDefaults } from '../objects/drawing';
import { codeDefaults } from '../objects/code';
import { tableDefaults } from '../objects/table/defaults';
import { stampDefaults, type StampLook } from './stamps';
import { commentDefaults } from '../objects/comment';
import { mindmapDefaults } from '../objects/mindmap';
import { imageDefaults } from '../objects/image';
import { timerDefaults } from '../objects/timer/defaults';
import type { Point, Rect } from './camera';

// Full file and clipboard vocabulary, including shapes from earlier boards.
export const shapes = [
  'Rectangle',
  'Rounded rectangle',
  'Ellipse',
  'Diamond',
  'Triangle',
  'Hexagon',
  'Pentagon',
  'Octagon',
  'Parallelogram',
  'Trapezoid',
  'Star',
  'Arrow',
  'Cylinder',
  'Document',
  // FigJam's More shapes panel, Basic and Flowchart (read 22 Dec 2026).
  'Downward triangle',
  'Plus',
  'Left arrow',
  'Chevron',
  'Speech bubble',
  'Left parallelogram',
  'Horizontal cylinder',
  'File',
  'Folder',
  'Multiple documents',
  'Predefined process',
  'Shield',
  'Manual input',
  'Internal storage',
  'Or',
  'Summing junction',
] as const;
export type Shape = (typeof shapes)[number];

// Use the same short list for insertion, replacement and the command palette.
export const basicShapes = [
  'Rectangle',
  'Ellipse',
  'Diamond',
  'Triangle',
  'Arrow',
  'Speech bubble',
] as const satisfies readonly Shape[];
// Sticky fills, in FigJam's swatch order (read from its editor, 22 Dec 2026). Documents store
// the name, so a stored sticky follows a later change of these values.
export const colors = {
  White: '#ffffff',
  Gray: '#e6e6e6',
  Red: '#ffafa3',
  Orange: '#ffd3a8',
  Yellow: '#ffe299',
  Green: '#b3efbd',
  Teal: '#b3f4ef',
  Blue: '#a8daff',
  Violet: '#d3bdff',
  Pink: '#ffa8db',
};
// FigJam's shape, line and text palette: the strong row, then the light row. Paint values belong
// to the document and its exports, independently of the admin theme.
export const boardPaints = {
  Black: '#1e1e1e',
  'Dark gray': '#757575',
  Red: '#f24822',
  Orange: '#ff9e42',
  Yellow: '#ffc943',
  Green: '#66d575',
  Teal: '#5ad8cc',
  Blue: '#3dadff',
  Violet: '#874fff',
  Pink: '#f849c1',
  White: '#ffffff',
  Gray: '#b3b3b3',
  'Light gray': '#d9d9d9',
  'Light red': '#ffc7c2',
  'Light orange': '#ffe0c2',
  'Light yellow': '#ffecbd',
  'Light green': '#cdf4d3',
  'Light teal': '#c6faf6',
  'Light blue': '#c2e5ff',
  'Light violet': '#dcccff',
  'Light pink': '#ffc2ec',
};
// FigJam's section swatches (read from its editor, 22 Dec 2026): each swatch, by its place in
// boardPaints, gives the section a pale fill and a border that also paints the title tag.
export const sectionPaints: Record<string, { fill: string; stroke: string }> = {
  [boardPaints.Black]: { fill: '#dddddd', stroke: '#2c2c2c' },
  [boardPaints['Dark gray']]: { fill: '#eaeaea', stroke: '#757575' },
  [boardPaints.Red]: { fill: '#ffe2e0', stroke: '#f24822' },
  [boardPaints.Orange]: { fill: '#ffead6', stroke: '#ff9e42' },
  [boardPaints.Yellow]: { fill: '#fff3d6', stroke: '#ffc943' },
  [boardPaints.Green]: { fill: '#ddf8e2', stroke: '#66d575' },
  [boardPaints.Teal]: { fill: '#defcfa', stroke: '#5ad8cc' },
  [boardPaints.Blue]: { fill: '#dbf0ff', stroke: '#3dadff' },
  [boardPaints.Violet]: { fill: '#eae1ff', stroke: '#874fff' },
  [boardPaints.Pink]: { fill: '#ffd6f2', stroke: '#f849c1' },
  [boardPaints.White]: { fill: '#ffffff', stroke: '#e6e6e6' },
  [boardPaints.Gray]: { fill: '#f4f4f4', stroke: '#b3b3b3' },
  [boardPaints['Light gray']]: { fill: '#f9f9f9', stroke: '#d9d9d9' },
  [boardPaints['Light red']]: { fill: '#fff5f5', stroke: '#ffc7c2' },
  [boardPaints['Light orange']]: { fill: '#fff7f0', stroke: '#ffe0c2' },
  [boardPaints['Light yellow']]: { fill: '#fffbf0', stroke: '#ffecbd' },
  [boardPaints['Light green']]: { fill: '#ebffee', stroke: '#cdf4d3' },
  [boardPaints['Light teal']]: { fill: '#f1fefd', stroke: '#c6faf6' },
  [boardPaints['Light blue']]: { fill: '#f5fbff', stroke: '#c2e5ff' },
  [boardPaints['Light violet']]: { fill: '#f8f5ff', stroke: '#dcccff' },
  [boardPaints['Light pink']]: { fill: '#fff0fa', stroke: '#ffc2ec' },
};
export type DrawingTool = 'marker' | 'highlighter' | 'tape' | 'line' | 'elbow' | 'curve' | 'plain';
/** FigJam's four connectors: bent, curved, straight, and a line with no endpoints. */
export const connectorTools = ['elbow', 'curve', 'line', 'plain'] as const;
export const isConnector = (tool: string | undefined) =>
  (connectorTools as readonly string[]).includes(tool ?? '');

export const isFreehand = (o: BoardObject) => o.kind === 'drawing' && !isConnector(o.drawing);

// FigJam's drawing tray (read 22 Dec 2026): stroke widths in board units and the swatches.
export const strokeWidths = {
  marker: { Thin: 4, Thick: 8 },
  highlighter: { Thin: 24, Thick: 40 },
} as const;
export const TAPE_WIDTH = 56;
export const markerPaints = {
  Black: boardPaints.Black,
  Red: boardPaints.Red,
  Orange: boardPaints.Orange,
  Yellow: boardPaints.Yellow,
  Green: boardPaints.Green,
  Blue: boardPaints.Blue,
  Violet: boardPaints.Violet,
  White: boardPaints.White,
};
export const highlighterPaints = {
  Gray: '#afafaf',
  Pink: '#ffa0f9',
  Orange: '#ffb868',
  Yellow: '#fff234',
  Green: '#aeff61',
  Teal: '#7efff7',
  Violet: '#bc9bff',
  White: '#ffffff',
};
// The tray only offers monochrome tape. Saved boards and clipboard data still
// use the original pattern names and must keep their original colours.
export const tapeChoices = ['Fine grid', 'Hatching', 'Checkerboard'] as const;
export const tapes = [
  ...tapeChoices,
  'Grid',
  'Confetti',
  'Checks',
  'Night',
  'Stripes',
  'Dots',
  'Waves',
  'Kraft',
] as const;
export type Tape = (typeof tapes)[number];
// Document paints stay stable when the application theme changes.
export const stampPaints = { dot: '#ff24bd', plus: '#9747ff', profile: '#0d99ff' };
export const tapePaints = {
  'Fine grid': { paper: boardPaints.White, ink: boardPaints['Dark gray'] },
  Hatching: { paper: boardPaints.White, ink: boardPaints.Black },
  Checkerboard: { paper: boardPaints.White, ink: boardPaints.Black },
  Grid: { paper: '#f1e6ff', ink: '#a259ff' },
  Confetti: { paper: boardPaints.White, ink: boardPaints.Red, accent: boardPaints.Blue },
  Checks: { paper: boardPaints.White, ink: '#5551ff' },
  Night: { paper: '#1f2a44', ink: colors.Yellow, accent: boardPaints.White },
  Stripes: { paper: '#d7ff6b', ink: '#14ae5c' },
  Dots: { paper: colors.Pink, ink: boardPaints.White },
  Waves: { paper: boardPaints.Violet, ink: boardPaints['Light violet'] },
  Kraft: { paper: '#e8c9a0', ink: '#d4ad7c' },
} satisfies Record<Tape, { paper: string; ink: string; accent?: string }>;
export type ObjectKind =
  | 'sticky'
  | 'shape'
  | 'text'
  | 'section'
  | 'drawing'
  | 'code'
  | 'table'
  | 'stamp'
  | 'comment'
  | 'mindmap'
  | 'image'
  | 'link'
  | 'timer';
export type TableData = {
  cells: string[][];
  widths: number[];
  heights: number[];
  /** Cell backgrounds, '' for none; absent while no cell has one. */
  fills?: string[][];
  /** Merged areas: each keeps its text in the top-left cell. */
  merges?: { row: number; col: number; rows: number; cols: number }[];
};
export type TimerData = { seconds: number; endsAt?: number };
export type BoardObject = Rect & {
  id: string;
  kind: ObjectKind;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeStyle?: 'Solid' | 'Dashed' | 'Dotted' | 'None';
  textColor?: string;
  verticalAlignment?: 'top' | 'middle' | 'bottom';
  alignment?: 'left' | 'center' | 'right';
  marks?: import('./text').TextMark[];
  /** Text size in board units; FigJam's Small (16) when absent. */
  fontSize?: number;
  /** A sticky's author line, shown unless turned off. */
  authorHidden?: boolean;
  /** Drawing stroke width in board units; tape pattern. */
  strokeWidth?: number;
  tape?: Tape;
  stickyGrowth?: { base: number; height: number };
  imageSrc?: string;
  /** A snapshot plus a stable Library reference. Never persist signed URLs. */
  dxfSource?: { id: number; name: string; rul?: { id: number; name: string } };
  /** Image crop window, quarter turns and mirrors: see model/image.ts. */
  crop?: Rect;
  imageTurn?: number;
  /** Turn about the centre, in degrees clockwise; only kinds that `turns` allows carry one. */
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  imageShape?: 'circle';
  imageBorder?: boolean;
  alt?: string;
  parentNode?: string;
  timer?: TimerData;
  monsterStamp?: string;
  stampLook?: StampLook;
  points?: Point[];
  drawing?: DrawingTool;
  table?: TableData;
  sectionId?: string;
  /** A section whose contents are hidden: they are neither drawn nor picked. */
  contentsHidden?: boolean;
  /** Locks that predated Lock all, restored when switching to background only. */
  priorLocks?: string[];
  groupId?: string;
  startAnchor?: import('./connectors').Anchor;
  endAnchor?: import('./connectors').Anchor;
  startCap?: import('./connectors').Cap;
  endCap?: import('./connectors').Cap;
  bend?: Point;
  labelPosition?: number;
  text: string;
  autoWidth?: boolean;
  author: string;
  color: keyof typeof colors;
  shape: Shape;
  locked: boolean;
};

// Views also use the object model. Read their defaults only after modules have initialized.
const defaults = () => ({
  sticky: stickyDefaults,
  shape: shapeDefaults,
  text: textDefaults,
  section: sectionDefaults,
  drawing: drawingDefaults,
  code: codeDefaults,
  table: tableDefaults,
  stamp: stampDefaults,
  comment: commentDefaults,
  mindmap: mindmapDefaults,
  image: imageDefaults,
  link: linkDefaults,
  timer: timerDefaults,
});
export function createObject(kind: ObjectKind, point: Point, author: string): BoardObject {
  return {
    ...point,
    id: uuidv4(),
    kind,
    text: '',
    ...defaults()[kind](),
    author,
    shape: 'Rectangle',
    color: 'Blue',
    locked: false,
  };
}

export function intersects(a: Rect, b: Rect) {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

/**
 * FigJam turns shapes, text, pictures, stamps and drawings (read 23 Dec 2026); stickies, sections,
 * tables, code blocks and connectors stay square to the board.
 */
export const turns = (o: Pick<BoardObject, 'kind' | 'drawing'>) =>
  ['shape', 'text', 'image', 'stamp'].includes(o.kind) ||
  (o.kind === 'drawing' && !isConnector(o.drawing));

export function resizeMode(o: BoardObject) {
  if (isConnector(o.drawing) || ['timer', 'comment', 'link'].includes(o.kind)) return 'fixed';
  if (o.kind === 'text' || o.kind === 'code' || o.kind === 'mindmap') return 'width';
  if (o.kind === 'sticky') return 'paper';
  if (isFreehand(o) || o.kind === 'stamp' || o.kind === 'image') return 'scale';
  return 'free';
}

export const centre = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** `p` turned by `degrees` clockwise about `c`. */
export function turnPoint(p: Point, c: Point, degrees: number): Point {
  if (!degrees) return p;
  const a = (degrees * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  const dx = p.x - c.x,
    dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** The board-aligned box around an object, turned or not. */
export function outline(o: Rect & { rotation?: number }): Rect {
  if (!o.rotation) return { x: o.x, y: o.y, width: o.width, height: o.height };
  const a = (o.rotation * Math.PI) / 180;
  const width = Math.abs(o.width * Math.cos(a)) + Math.abs(o.height * Math.sin(a));
  const height = Math.abs(o.width * Math.sin(a)) + Math.abs(o.height * Math.cos(a));
  const c = centre(o);
  return { x: c.x - width / 2, y: c.y - height / 2, width, height };
}

export function bounds(items: (Rect & { rotation?: number })[]): Rect | null {
  if (!items.length) return null;
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const item of items.map(outline)) {
    x = Math.min(x, item.x);
    y = Math.min(y, item.y);
    right = Math.max(right, item.x + item.width);
    bottom = Math.max(bottom, item.y + item.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}

export function reorder(items: BoardObject[], ids: Set<string>, forward: boolean, toEnd: boolean) {
  // The renderer paints section backgrounds below all content. One step crosses a
  // visible sibling in the same band, even if a section was inserted between them.
  if (items.some((o) => o.kind === 'section') && items.some((o) => o.kind !== 'section')) {
    const sections = reorderBand(
      items.filter((o) => o.kind === 'section'),
      ids,
      forward,
      toEnd,
    );
    const content = reorderBand(
      items.filter((o) => o.kind !== 'section'),
      ids,
      forward,
      toEnd,
    );
    let s = 0,
      c = 0;
    const next = items.map((o) => (o.kind === 'section' ? sections[s++] : content[c++]));
    return next.every((o, i) => o === items[i]) ? items : next;
  }
  return reorderBand(items, ids, forward, toEnd);
}

function reorderBand(
  items: BoardObject[],
  ids: Set<string>,
  forward: boolean,
  toEnd: boolean,
): BoardObject[] {
  const selected = (o: BoardObject) => ids.has(o.id) && !o.locked;
  const order = forward ? items.slice() : items.slice().reverse();
  if (toEnd) order.sort((a, b) => Number(selected(a)) - Number(selected(b)));
  else
    for (let i = order.length - 2; i >= 0; i--) {
      if (selected(order[i]) && !selected(order[i + 1]))
        [order[i], order[i + 1]] = [order[i + 1], order[i]];
    }
  if (!forward) order.reverse();
  return order.every((item, index) => item === items[index]) ? items : order;
}

export function sectionLock(
  items: BoardObject[],
  section: BoardObject,
  inside: Set<string>,
  scope: 'all' | 'background' | null,
) {
  const prior = new Set(section.priorLocks);
  const priorLocks =
    scope === 'all'
      ? items.filter((o) => o.id !== section.id && inside.has(o.id) && o.locked).map((o) => o.id)
      : undefined;
  return items.map((o) => {
    if (o.id === section.id) return { ...o, locked: !!scope, priorLocks };
    if (!inside.has(o.id) || (scope === 'background' && !section.locked)) return o;
    const locked = scope === 'all' || (scope === 'background' && prior.has(o.id));
    return o.locked === locked ? o : { ...o, locked };
  });
}

// A section owns its children by ID, even while a copy overlaps the original; sections nest,
// so a section brings its children's children too.
export function withChildren(items: BoardObject[], roots: Set<string>) {
  const members = new Set(roots);
  for (let grew = true; grew; ) {
    grew = false;
    for (const item of items) {
      if (item.sectionId && members.has(item.sectionId) && !members.has(item.id)) {
        members.add(item.id);
        grew = true;
      }
    }
  }
  return members;
}

// Delete, cut and paste-to-replace must agree on locked descendants.
// Keep a locked branch intact and lift it out of any removed containers.
export function removeSelection(items: BoardObject[], selected: Set<string>) {
  const unlocked = items.filter((o) => !o.locked);
  const gone = withChildren(
    unlocked,
    new Set(unlocked.filter((o) => selected.has(o.id)).map((o) => o.id)),
  );
  const parents = new Map(items.map((o) => [o.id, o.sectionId]));
  const remaining = items
    .filter((o) => !gone.has(o.id))
    .map((o) => {
      let owner = o.sectionId;
      for (let i = 0; owner && gone.has(owner) && i < items.length; i++) owner = parents.get(owner);
      return owner === o.sectionId ? o : { ...o, sectionId: owner };
    });
  return { gone, remaining };
}

/** FigJam's rule: an object belongs to a section when its centre is inside, however far it sticks out. */
export function centredIn(s: Rect, o: Rect) {
  const [cx, cy] = [o.x + o.width / 2, o.y + o.height / 2];
  return cx >= s.x && cy >= s.y && cx <= s.x + s.width && cy <= s.y + s.height;
}

/** Gives each changed object the smallest section around it; a section can sit in a larger one. */
export function assignSections(items: BoardObject[], changed: Set<string>) {
  const hidden = hiddenContents(items);
  const byId = new Map(items.map((o) => [o.id, o]));
  const sections = items
    .filter((o) => o.kind === 'section' && !o.contentsHidden && !hidden.has(o.id))
    .sort(
      (a, b) =>
        a.width * a.height - b.width * b.height ||
        sectionDepth(items, b, byId) - sectionDepth(items, a, byId),
    );
  return items.map((o) => {
    if (!changed.has(o.id) || hidden.has(o.id) || (o.sectionId && changed.has(o.sectionId)))
      return o;
    const area = o.width * o.height;
    const owner = sections.find(
      (s) =>
        s.id !== o.id &&
        centredIn(s, o) &&
        (o.kind !== 'section' ||
          s.width * s.height > area ||
          (s.id === o.sectionId && s.width * s.height === area)),
    );
    return o.sectionId === owner?.id ? o : { ...o, sectionId: owner?.id };
  });
}

/** Objects inside sections whose contents are hidden, at any depth. */
export function hiddenContents(items: BoardObject[]) {
  const byId = new Map(items.map((o) => [o.id, o]));
  const ids = new Set<string>();
  for (const o of items) {
    for (let at = o.sectionId, n = 0; at && n < items.length; at = byId.get(at)?.sectionId, n++)
      if (byId.get(at)?.contentsHidden) {
        ids.add(o.id);
        break;
      }
  }
  return ids;
}

/** How many sections an object sits in: an inner section is drawn over its outer one. */
export function sectionDepth(
  items: BoardObject[],
  item: BoardObject,
  byId = new Map(items.map((o) => [o.id, o])),
) {
  let depth = 0;
  for (let at = item.sectionId; at && depth < items.length; at = byId.get(at)?.sectionId) depth++;
  return depth;
}

export function duplicateItems(
  items: BoardObject[],
  selected: Set<string>,
  author: string,
  offset: number,
) {
  const ids = withChildren(items, selected);
  const copies = new Map([...ids].map((id) => [id, uuidv4()]));
  const groups = new Map<string, string>();
  return items
    .filter((o) => ids.has(o.id))
    .map((o) => {
      if (o.groupId && !groups.has(o.groupId)) groups.set(o.groupId, uuidv4());
      return {
        ...o,
        id: copies.get(o.id)!,
        sectionId: o.sectionId && (copies.get(o.sectionId) ?? o.sectionId),
        groupId: o.groupId && groups.get(o.groupId),
        startAnchor:
          o.startAnchor && copies.has(o.startAnchor.id)
            ? { ...o.startAnchor, id: copies.get(o.startAnchor.id)! }
            : undefined,
        endAnchor:
          o.endAnchor && copies.has(o.endAnchor.id)
            ? { ...o.endAnchor, id: copies.get(o.endAnchor.id)! }
            : undefined,
        priorLocks: o.priorLocks?.flatMap((id) => copies.get(id) ?? []),
        parentNode: o.parentNode && copies.get(o.parentNode),
        author,
        x: o.x + offset,
        y: o.y + offset,
      };
    });
}

export function anchorAt(items: BoardObject[], p: Point) {
  // A turned host is tested in its own frame, so the anchor turns with it.
  const local = (o: BoardObject) => turnPoint(p, centre(o), -(o.rotation ?? 0));
  const target = items.findLast(
    (o) =>
      !o.locked &&
      o.kind !== 'drawing' &&
      o.kind !== 'section' &&
      intersects(o, { ...local(o), width: 0, height: 0 }),
  );
  if (!target) return undefined;
  const q = local(target);
  const x = (q.x - target.x) / target.width,
    y = (q.y - target.y) / target.height;
  const side = Math.min(x, 1 - x, y, 1 - y);
  return {
    id: target.id,
    x: side === x ? 0 : side === 1 - x ? 1 : x,
    y: side === y ? 0 : side === 1 - y ? 1 : y,
  };
}

export { resolveConnections } from './connectors';

/**
 * A web address a link card may hold, or null. Bare domains get https; anything but http(s)
 * (javascript:, data:, file:) is refused, because the card opens it with a click.
 */
export function normaliseLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.href : null;
  } catch {
    return null;
  }
}
