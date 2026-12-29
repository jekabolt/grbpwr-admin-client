import { PhotoLayer } from '../objects/photo-layer';
import { photoLayers } from '../model/photo-layers';
import { usePictureLevels, useThumbnailStore } from '../objects/use-picture-levels';
import { cacheWindow, spatialIndex } from '../model/spatial';
import {
  overview,
  speck,
  OverviewObject,
  StampSymbol,
  useOverviewDetail,
} from '../objects/overview';
import { ConnectorHandles, Magnet } from '../objects/connector';
import { propertyPosition, TABLE_CLEARANCE, tableEditArea } from './board-layout';
import { along, route, snapAt } from '../model/connectors';
import { v4 as uuidv4 } from 'uuid';
import { mindMapEdges, edgeInView } from '../model/mindmap';
import { ContextToolbar } from './context-toolbar';
import { arrange, layoutUnits, sortStickies, type Arrangement } from '../model/arrange';
import { BoardMenu, type MenuAnchor, type MenuEntry } from './board-menu';
import { ObjectTextEditor } from './object-text-editor';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { generatePath, useNavigate } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { notifyFailure } from 'components/shared/notify-failure';
import { cn } from 'lib/utility';
import { Button, RotateCounterClockwiseIcon, TrashIcon } from 'ui';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  FIT_PADDING,
  gridStep,
  handleTarget,
  screenToWorld,
  visibleWorld,
  worldToScreen,
  type Corner,
  type Point,
  type Rect,
} from '../model/camera';
import { useDockDrag } from './dock-tools';
import { ToolDock, type DockStyle } from './tool-dock';
import { InsertMenu } from './insert-menu';
import { typing, useCamera, type Tool } from './use-camera';
import { ZoomControl } from './zoom-control';

import type { WhiteboardDocument } from '../api/types';
import {
  bounds,
  boardPaints,
  highlighterPaints,
  markerPaints,
  strokeWidths,
  assignSections,
  type DrawingTool,
  duplicateItems,
  removeSelection,
  withChildren,
  hiddenContents,
  sectionLock,
  sectionDepth,
  centredIn,
  BoardObject,
  createObject,
  intersects,
  outline,
  ObjectKind,
  reorder,
  Shape,
  type TableData,
  isConnector,
  isFreehand,
  resizeMode,
  tapeChoices,
  turns,
} from '../model/objects';
import { cellRect } from './find-text';
import { BoardFind } from './find';
import { BoardActions } from './actions';
import { BoardTimer } from '../objects/timer';
import { TableEditor } from '../objects/table';
import {
  fillArea,
  sharedFill,
  tableSize,
  toggleMerge,
  wholeTable,
  type Area,
} from '../model/table';
import { tableFor } from '../objects/table/defaults';
import { ObjectView, turn } from '../objects/board-object';
import { StampBurst } from '../objects/stamp';
import { placement, placementKind, ToolPreview } from './tool-preview';
import { BoardZoom } from '../objects/section';
import { SectionTitleEditor } from './section-title';
import { textSizes, toggleMark } from '../model/text';
import { fitText, withFontSize } from './text-fit';
import { useJamImport } from '../import/use-jam-import';
import { LibraryPicker } from 'components/managers/library/picker/library-picker';
import type { LibraryItem, LibraryRef } from 'components/managers/library/api/types';
import { FileCardModal } from 'components/managers/files/components/file-card-modal';
import { DxfQuickViewModal } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import {
  arrangePictures,
  boardAsset,
  pairRules,
  reopenGraded,
  readBoardImage,
  readLibraryPicture,
} from './image';
import { ImageCrop } from './image-crop';
import { coverCrop, flipImage } from '../model/image';
import { useBoardClipboard } from './use-clipboard';
import { useDrawing } from './use-drawing';
import { useObjectDocument } from './use-object-document';
import { useObjectGestures } from './use-object-gestures';

/**
 * The infinite canvas: a dot grid that moves with the camera, one SVG world layer under a single
 * transform, with the tools and zoom controls above it.
 */
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
// FigJam's align commands: our action, FigJam's name for it, and the letter after ⌥ that runs it.
const ALIGNS: [Arrangement, string, string][] = [
  ['Align left', 'Align left', 'A'],
  ['Align center', 'Align horizontal centers', 'H'],
  ['Align right', 'Align right', 'D'],
  ['Align top', 'Align top', 'W'],
  ['Align middle', 'Align vertical centers', 'V'],
  ['Align bottom', 'Align bottom', 'S'],
];
// ⌥ + letter aligns, ⌃⌥ + letter distributes or tidies.
const alignKeys: Record<'alt' | 'ctrl', Record<string, Arrangement | 'Tidy up'>> = {
  alt: Object.fromEntries(ALIGNS.map(([action, , key]) => [`Key${key}`, action])),
  ctrl: { KeyH: 'Distribute horizontally', KeyV: 'Distribute vertically', KeyT: 'Tidy up' },
};
// Kinds whose text the toolbar sizes and aligns, and FigJam's ⌥⌘ digit for each size preset.
const TEXT_KINDS: ObjectKind[] = ['sticky', 'shape', 'text'];
const SIZE_KEYS: Record<string, number> = {
  Digit0: textSizes.S,
  Digit4: textSizes.M,
  Digit3: textSizes.L,
  Digit2: textSizes.XL,
  Digit1: textSizes.XXL,
};
const SIDES = ['n', 'e', 's', 'w'] as const;
// A curved double arrow, FigJam's turn cursor; drawn white-edged so it reads on any fill.
const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><path d='M6 15a7 7 0 0 1 9-9m-3-2 3 2-2 3M18 9a7 7 0 0 1-9 9m3 2-3-2 2-3' fill='none' stroke='white' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'/><path d='M6 15a7 7 0 0 1 9-9m-3-2 3 2-2 3M18 9a7 7 0 0 1-9 9m3 2-3-2 2-3' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>",
)}") 12 12, alias`;
export function Canvas({
  board,
  author,
  writable,
  title,
  saved,
}: {
  board: WhiteboardDocument & { uuid: string };
  author: string;
  writable: boolean;
  /** The board's name and badges, shown after the main menu in the top-left pill. */
  title?: (renameCopy?: (name: string) => void, copyTitle?: string) => ReactNode;
  saved?: ReactNode;
}) {
  const navigate = useNavigate();
  const jam = useJamImport();
  const viewport = useRef<HTMLDivElement>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  // The image the picker replaces; none places a new one.
  const replacing = useRef<string | null>(null);
  const pickImage = (replace: string | null = null) => {
    replacing.current = replace;
    if (imagePicker.current) {
      imagePicker.current.multiple = !replace;
      imagePicker.current.click();
    }
  };
  const [library, setLibrary] = useState<{ refs: LibraryRef[]; items: LibraryItem[] } | null>(null);
  const [sourceId, setSourceId] = useState<number>();
  const { rules, error: pairError } = useMemo(() => pairRules(library?.items ?? []), [library]);
  const [gradedSource, setGradedSource] = useState<BoardObject['dxfSource']>();
  const [graded, setGraded] = useState<{ url: string; name: string }>();
  useEffect(() => {
    if (!gradedSource) return;
    let disposed = false;
    let url: string | undefined;
    void reopenGraded(gradedSource)
      .then((file) => {
        if (disposed) return;
        url = URL.createObjectURL(file);
        setGraded({ url, name: file.name });
      })
      .catch((error) => {
        if (disposed) return;
        setGradedSource(undefined);
        notifyFailure('WHITEBOARD', 'Could not open DXF + RUL', error);
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [gradedSource]);
  const placing = useRef(false);
  const [loadingPictures, setLoadingPictures] = useState(false);
  const doc = useObjectDocument(board, writable);
  const [picked, select] = useState<string[]>([]);
  const hidden = useMemo(() => hiddenContents(doc.objects), [doc.objects]);
  const selected = useMemo(() => picked.filter((id) => !hidden.has(id)), [picked, hidden]);
  const [editing, setEditing] = useState<string | null>(null);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const selection = useMemo(
    () => doc.objects.filter((o) => selectedIds.has(o.id)),
    [doc.objects, selectedIds],
  );
  const layoutCount = useMemo(() => layoutUnits(selection).length, [selection]);
  const allBounds = useMemo(() => bounds(doc.objects), [doc.objects]);
  const frame = useMemo(() => bounds(selection), [selection]);
  const movableFrame = useMemo(() => bounds(selection.filter((o) => !o.locked)), [selection]);
  // Handles: a lone turned object gets its own turned box; a set gets the board-aligned one.
  const movable = selection.filter((o) => !o.locked);
  const turnedHandles = movable.length === 1 && movable[0].rotation ? movable[0] : undefined;
  // A lone connector has no box in FigJam: it is reshaped by its ends.
  const loneConnector =
    movable.length === 1 && movable[0].kind === 'drawing' && isConnector(movable[0].drawing);
  const mode =
    movable.length === 1
      ? resizeMode(movable[0])
      : movable.some((o) => ['scale', 'paper'].includes(resizeMode(o)))
        ? 'scale'
        : 'free';
  const handleFrame = mode === 'fixed' ? null : turnedHandles ?? movableFrame;
  // FigJam turns a set when anything in it turns; the rest is carried round square to the board.
  // A section is left out: its contents would stay behind.
  const canTurn = movable.some(turns) && !movable.some((o) => o.kind === 'section');
  const inlineZoom = useMediaQuery(PHONE_QUERY + ', (max-height: 480px)');
  const touch = useMediaQuery('(pointer: coarse)');
  const cam = useCamera(viewport, allBounds, frame, writable);
  const viewCenter = () =>
    screenToWorld(cam.camera, { x: cam.size.width / 2, y: cam.size.height / 2 });
  const clipboard = useBoardClipboard(
    doc.objects,
    selected,
    author,
    writable,
    doc.commit,
    select,
    (image) => {
      if (imagePicker.current) insert(image);
    },
    viewCenter,
    doc.current,
  );
  const gesture = useObjectGestures(doc, selected, select, author);
  const [emptyText, setEmptyText] = useState<BoardObject>();
  const textStart = useRef<Point | null>(null);
  const [textBox, setTextBox] = useState<BoardObject>();
  const active = writable
    ? doc.objects.find((o) => o.id === editing && !o.locked) ??
      (emptyText?.id === editing ? emptyText : undefined)
    : undefined;
  const single = selection.length === 1 ? selection[0] : undefined;
  const cropping = active?.kind === 'image' ? active : undefined;
  const startEditing = (id: string) => {
    const item = doc.current.current.find((o) => o.id === id);
    if (
      !item ||
      item.kind === 'link' ||
      item.kind === 'stamp' ||
      (item.kind === 'drawing' && !isConnector(item.drawing))
    )
      return;
    setEditing(id);
  };
  // Where the double-click that opened a table landed, and which of its cells are chosen.
  const [tableEntry, setTableEntry] = useState<Point | undefined>();
  const tableMenu = useRef<((at: MenuAnchor) => void) | null>(null);
  const cancelTableDrag = useRef<(() => void) | null>(null);
  const [tableArea, setTableArea] = useState<Area | null>(null);
  const sectionStart = useRef<Point | null>(null);
  const [sectionRect, setSectionRect] = useState<BoardObject | null>(null);
  const [hovering, setHovering] = useState(false);
  const [dragPlacement, setDragPlacement] = useState<{
    tool: 'sticky' | 'stamp';
    at: Point;
    style: DockStyle;
  } | null>(null);
  const dropKind = placementKind(cam.tool);
  const [tableDraft, setTableDraft] = useState<BoardObject | null>(null);
  const tableStart = useRef<Point | null>(null);
  const connectorStyle = useRef<Pick<BoardObject, 'stroke' | 'strokeWidth' | 'strokeStyle'>>({});
  const drawing = useDrawing(
    doc.objects,
    author,
    cam.camera.zoom,
    (item) => {
      const rows = doc.current.current;
      const next = rows.some((o) => o.id === item.id)
        ? rows.map((o) => (o.id === item.id ? item : o))
        : [...rows, item];
      if (doc.commit(assignSections(next, new Set([item.id]))) && isConnector(item.drawing))
        select([item.id]);
    },
    (hit) => {
      cam.setTool('select');
      select(
        hit.groupId
          ? doc.current.current.filter((o) => o.groupId === hit.groupId).map((o) => o.id)
          : [hit.id],
      );
    },
  );
  function showTap(item: BoardObject) {
    const root = viewport.current;
    if (!root) return;
    const dock = root.querySelector('.whiteboard-dock');
    const bottom = (dock?.querySelector('.dock-sticky') ?? dock)?.getBoundingClientRect().top;
    const limit =
      bottom == null ? cam.size.height - 104 : bottom - root.getBoundingClientRect().top;
    // History collapses while editing a note, but stays above a selected table.
    const y = headerLimit(item.kind === 'table') + (item.kind === 'table' ? 70 : 60);
    cam.revealInsertion(item, { x: 20, y, width: cam.size.width - 40, height: limit - 16 - y });
  }
  function insert(item: BoardObject, additions: BoardObject[] = []) {
    const items = doc.current.current;
    // A new section takes in whatever lies inside it, even inside a larger section.
    const affected =
      item.kind === 'section'
        ? new Set([...items.filter((o) => centredIn(item, o)).map((o) => o.id), item.id])
        : new Set([item.id]);
    if (doc.commit(assignSections([...items, ...additions, item], affected))) {
      select([item.id]);
      cam.setTool('select');
      // FigJam leaves a new table selected, not in a cell.
      if (!['stamp', 'image', 'table'].includes(item.kind)) startEditing(item.id);
    }
  }
  async function placePictures(sources: (File | LibraryItem)[], center: Point) {
    if (!writable || placing.current || !sources.length) return;
    placing.current = true;
    setLoadingPictures(true);
    try {
      const images: BoardObject[] = [];
      // Decode one full-resolution photo at a time on memory-constrained devices.
      for (const source of sources) {
        if (!imagePicker.current) return;
        try {
          images.push(
            await (source instanceof File
              ? readBoardImage(source, center, author)
              : readLibraryPicture(source, center, author, rules.get(source))),
          );
        } catch (error) {
          notifyFailure('WHITEBOARD', 'Could not open ' + (source.name || 'image'), error);
        }
      }
      if (!imagePicker.current || !images.length) return;
      const batch = arrangePictures(images, center, doc.current.current);
      const ids = new Set(batch.map((image) => image.id));
      if (!doc.commit(assignSections([...doc.current.current, ...batch], ids))) return;
      setLibrary(null);
      select([...ids]);
      cam.setTool('select');
      const frame = bounds(batch);
      if (frame) {
        const { x, y } = worldToScreen(cam.camera, frame);
        const right = x + frame.width * cam.camera.zoom;
        const bottom = y + frame.height * cam.camera.zoom;
        // A single photo can be wider than a phone. Preserve the current zoom
        // when there is already room to grab its corners.
        if (
          batch.length > 1 ||
          (touch &&
            (x < 22 ||
              y < FIT_PADDING ||
              right > cam.size.width - FIT_PADDING ||
              bottom > cam.size.height - 22))
        )
          cam.reveal(frame);
      }
    } finally {
      placing.current = false;
      setLoadingPictures(false);
    }
  }
  const [finding, setFinding] = useState(false);
  const [recentActions, setRecentActions] = useState<string[]>([]);
  const [hiddenTray, setHiddenTray] = useState<Tool | null>(null);
  const [actions, setActions] = useState(false);
  // What the bottom toolbar's trays chose: pens, sticky colour, shape, its fill and the stamp.
  const [dock, setDockState] = useState<DockStyle>({
    marker: { stroke: markerPaints.Black, strokeWidth: strokeWidths.marker.Thin },
    highlighter: { stroke: highlighterPaints.Yellow, strokeWidth: strokeWidths.highlighter.Thin },
    tape: tapeChoices[0],
    sticky: 'Blue',
    shape: 'Rectangle',
    shapeFill: boardPaints.White,
    stamp: { id: 'thumbs-up' },
  });
  const setDock = (patch: Partial<DockStyle>) => setDockState((d) => ({ ...d, ...patch }));
  const shapeChoice = dock.shape;
  const stamp = dock.stamp;
  const setShapeChoice = (shape: Shape) => setDock({ shape });
  const [keyboardPoint, setKeyboardPoint] = useState<Point | null>(null);
  const [lineStart, setLineStart] = useState<Point | null>(null);
  const [stampPanel, setStampPanel] = useState(false);
  // The right-click menu: where it opened on screen and on the board, and over what.
  const [boardMenu, setBoardMenu] = useState<{
    at: MenuAnchor;
    world: Point;
    kind: 'object' | 'board' | 'main';
  } | null>(null);
  function place(kind: ObjectKind, point: Point, shape = shapeChoice, centered = false) {
    if (kind === 'timer') {
      const existing = doc.current.current.find((object) => object.kind === 'timer');
      if (existing) {
        select([existing.id]);
        startEditing(existing.id);
        cam.setTool('select');
        return;
      }
    }
    const item = placement(kind, point, author, dock, shape, centered);
    if (touch && (kind === 'sticky' || kind === 'table' || kind === 'comment' || kind === 'shape'))
      showTap(item);
    insert(item);
  }
  function quickCreate(item: BoardObject, sibling = false) {
    if (item.kind === 'mindmap') {
      const parentNode = sibling ? item.parentNode : item.id;
      const peers = doc.current.current.filter(
        (o) => o.kind === 'mindmap' && o.parentNode === parentNode,
      );
      const y = peers.length ? Math.max(...peers.map((o) => o.y + o.height)) + 24 : item.y;
      insert(
        fitText({
          ...item,
          id: uuidv4(),
          groupId: undefined,
          text: '',
          marks: undefined,
          author,
          parentNode,
          x: sibling ? item.x : item.x + item.width + 80,
          y,
        }),
      );
      return;
    }
    const gap = item.kind === 'shape' ? 144 : item.kind === 'sticky' ? 64 : 24;
    const next = {
      ...item,
      id: uuidv4(),
      groupId: undefined,
      text: '',
      marks: undefined,
      author,
      x: item.x + item.width + gap,
    };
    if (item.kind === 'shape') {
      const start = { x: item.x + item.width, y: item.y + item.height / 2 };
      insert(next, [
        {
          ...createObject('drawing', start, author),
          drawing: 'line',
          width: 24,
          height: 1,
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
          ],
          sectionId: item.sectionId,
          startAnchor: { id: item.id, x: 0.5, y: 0.5, magnet: 'auto' },
          endAnchor: { id: next.id, x: 0.5, y: 0.5, magnet: 'auto' },
        },
      ]);
    } else insert(fitText(next));
  }
  const [gridOrder, setGridOrder] = useState<string[]>([]);
  const [gridSelection, setGridSelection] = useState<string[]>([]);
  const gridDrag = useRef<{ id: string; ids: string[]; swap: boolean } | null>(null);
  function arrangeGrid(order: string[]) {
    const rows = doc.current.current;
    const entries = order
      .map((id) => rows.find((o) => o.id === id))
      .filter((o): o is BoardObject => !!o && !o.locked);
    const frame = bounds(entries);
    if (!frame || entries.length < 3) return;
    const columns = Math.ceil(Math.sqrt(entries.length));
    const gap = 24;
    const w = Math.max(...entries.map((o) => o.width)) + gap;
    const h = Math.max(...entries.map((o) => o.height)) + gap;
    const positions = new Map(
      entries.map((o, i) => [
        o.id,
        { x: frame.x + (i % columns) * w, y: frame.y + Math.floor(i / columns) * h },
      ]),
    );
    const moved = new Set(positions.keys());
    if (
      doc.commit(
        assignSections(
          rows.map((o) => (positions.has(o.id) ? { ...o, ...positions.get(o.id) } : o)),
          moved,
        ),
      )
    ) {
      setGridOrder(entries.map((o) => o.id));
      select(entries.map((o) => o.id));
    }
  }
  function finishGridDrag(x: number, y: number) {
    const drag = gridDrag.current;
    gridDrag.current = null;
    if (!drag) return;
    const target = document.elementFromPoint(x, y)?.closest('[data-grid-item],[data-object]');
    const id = target?.getAttribute('data-grid-item') ?? target?.getAttribute('data-object');
    if (!id || !gridOrder.includes(id) || drag.ids.includes(id)) return;
    if (drag.swap) {
      arrangeGrid(gridOrder.map((key) => (key === drag.id ? id : key === id ? drag.id : key)));
    } else {
      const moving = gridOrder.filter((key) => drag.ids.includes(key));
      const rest = gridOrder.filter((key) => !drag.ids.includes(key));
      rest.splice(rest.indexOf(id), 0, ...moving);
      arrangeGrid(rest);
    }
  }
  function changeSelected(change: Partial<BoardObject>, includeLocked = false) {
    doc.commit(
      doc.current.current.map((o) =>
        selected.includes(o.id) && (!o.locked || includeLocked) ? { ...o, ...change } : o,
      ),
    );
  }
  // Object commands, shared by the keys and the right-click menu.
  const commands = {
    /** ⌘B and ⇧⌘X over whole objects: each selected text flips its own mark. */
    mark(kind: 'bold' | 'strike') {
      doc.commit(
        doc.current.current.map((o) =>
          selectedIds.has(o.id) && !o.locked
            ? { ...o, marks: toggleMark(o.marks ?? [], { kind, from: 0, to: o.text.length }) }
            : o,
        ),
      );
    },
    /** FigJam's text size presets (⌥⌘0…1) on stickies, shapes and text. */
    size(fontSize: number) {
      doc.commit(
        doc.current.current.map((o) =>
          selectedIds.has(o.id) && !o.locked && TEXT_KINDS.includes(o.kind)
            ? withFontSize(o, fontSize)
            : o,
        ),
      );
    },
    remove() {
      const items = doc.current.current;
      const { gone, remaining } = removeSelection(items, selectedIds);
      if (gone.size && doc.commit(remaining)) select([]);
    },
    order(forward: boolean, end: boolean) {
      doc.commit(reorder(doc.current.current, selectedIds, forward, end));
    },
    group() {
      if (selection.filter((o) => !o.locked).length > 1) changeSelected({ groupId: uuidv4() });
    },
    ungroup() {
      const groups = new Set(selection.map((o) => o.groupId).filter(Boolean));
      if (groups.size)
        doc.commit(
          doc.current.current.map((o) =>
            o.groupId && groups.has(o.groupId) ? { ...o, groupId: undefined } : o,
          ),
        );
    },
    /** FigJam's Wrap in new section: a section around the selection, with room for its title. */
    wrap() {
      const items = doc.current.current;
      const inside = items.filter((o) => selectedIds.has(o.id) && !o.locked);
      const box = bounds(inside);
      if (!box) return;
      const pad = 48;
      const section = {
        ...createObject('section', { x: box.x - pad, y: box.y - pad }, author),
        width: box.width + 2 * pad,
        height: box.height + 2 * pad,
      };
      // Objects that share a section get their new one inside it; the outer sections grow to
      // hold it, so it never ends up under the section it came from.
      const parents = new Set(inside.map((o) => o.sectionId));
      const parent = parents.size === 1 ? [...parents][0] : undefined;
      const grown = new Map<string, Rect>();
      for (let at = parent, need: Rect = section; at; ) {
        const outer = grown.get(at) ?? items.find((o) => o.id === at);
        if (!outer) break;
        // Leave room to select both borders even when wrapping the same text twice.
        const box = bounds([
          outer,
          {
            x: need.x - pad,
            y: need.y - pad,
            width: need.width + 2 * pad,
            height: need.height + 2 * pad,
          },
        ])!;
        grown.set(at, box);
        need = box;
        at = items.find((o) => o.id === at)?.sectionId;
      }
      // A second wrap can have exactly the same bounds as its parent.
      // Assign the selected roots explicitly, preserving any nested sections.
      const roots = new Set(inside.map((o) => o.id));
      const first = items.findIndex((o) => roots.has(o.id));
      const next = [
        ...items.slice(0, first),
        { ...section, sectionId: parent },
        ...items.slice(first),
      ].map((o) => {
        if (grown.has(o.id)) return { ...o, ...grown.get(o.id) };
        if (roots.has(o.id) && !(o.sectionId && roots.has(o.sectionId)))
          return { ...o, sectionId: section.id };
        return o;
      });
      if (doc.commit(next)) select([section.id]);
    },
    lock() {
      changeSelected({ locked: !selection.every((o) => o.locked) }, true);
    },
    duplicate() {
      const items = doc.current.current;
      const copies = duplicateItems(items, selectedIds, author, 24);
      if (copies.length && doc.commit([...items, ...copies])) select(copies.map((o) => o.id));
    },
    arrange(action: Arrangement, gap?: number) {
      doc.commit(arrange(doc.current.current, selectedIds, action, gap));
    },
    /** Tidy up: three or more loose objects into a grid; undefined when it does not apply. */
    tidy:
      selection.length >= 3 &&
      selection.every((o) => !o.locked && o.kind !== 'drawing' && o.kind !== 'section')
        ? () => {
            setGridSelection([]);
            arrangeGrid(
              selection
                .slice()
                .sort((a, b) => a.y - b.y || a.x - b.x)
                .map((o) => o.id),
            );
          }
        : undefined,
    /** Sort stickies by colour or author, FigJam's Organize. */
    sort(by: 'color' | 'author') {
      doc.commit(sortStickies(doc.current.current, selectedIds, by));
    },
    /** A section's lock: with its contents, alone, or off (which frees its contents too). */
    lockSection(section: BoardObject, scope: 'all' | 'background' | null) {
      const items = doc.current.current;
      const inside = withChildren(items, new Set([section.id]));
      doc.commit(sectionLock(items, section, inside, scope));
    },
    /** FigJam's Resize to fit: the section shrinks or grows to its contents plus 48. */
    fitSection(section: BoardObject) {
      const items = doc.current.current;
      const box = bounds(items.filter((o) => o.sectionId === section.id));
      if (!box) return;
      const pad = 48;
      doc.commit(
        assignSections(
          items.map((o) =>
            o.id === section.id
              ? {
                  ...o,
                  x: box.x - pad,
                  y: box.y - pad,
                  width: box.width + 2 * pad,
                  height: box.height + 2 * pad,
                }
              : o,
          ),
          new Set([section.id]),
        ),
      );
    },
    unlockAll() {
      doc.commit(doc.current.current.map((o) => (o.locked ? { ...o, locked: false } : o)));
    },
    /** Flips the selected images: FigJam flips nothing else (read 23 Dec 2026). */
    flip(axis: 'x' | 'y') {
      doc.commit(
        doc.current.current.map((o) =>
          selectedIds.has(o.id) && !o.locked && o.kind === 'image'
            ? { ...o, ...flipImage(o, axis) }
            : o,
        ),
      );
    },
  };
  // FigJam's right-click menus, in its order; commands we do not have yet are left out.
  function objectMenu(): MenuEntry[] {
    const locked = selection.every((o) => o.locked);
    return [
      { label: 'Copy', keys: '⌘C', run: () => document.execCommand('copy') },
      {
        label: 'Paste',
        keys: '⌘V',
        run: () => clipboard.pasteCopied(boardMenu?.world ?? viewCenter()),
        disabled: !clipboard.hasCopied(),
      },
      {
        label: 'Paste to replace',
        keys: '⇧⌘R',
        run: () => clipboard.pasteCopied(viewCenter(), selection),
        disabled: !clipboard.hasCopied() || locked,
      },
      'divider',
      { label: 'Delete', keys: '⌫', run: commands.remove, disabled: locked },
      'divider',
      ...objectCommands(),
    ];
  }
  /** Order, group, section, lock and flip: the right-click menu's lower half and main › Object. */
  function objectCommands(): MenuEntry[] {
    const locked = selection.every((o) => o.locked);
    return [
      { label: 'Bring to front', keys: ']', run: () => commands.order(true, true) },
      { label: 'Bring forward', keys: '⌘]', run: () => commands.order(true, false) },
      { label: 'Send backward', keys: '⌘[', run: () => commands.order(false, false) },
      { label: 'Send to back', keys: '[', run: () => commands.order(false, true) },
      'divider',
      ...(selection.some((o) => o.groupId)
        ? [{ label: 'Ungroup', keys: '⌘⌫', run: commands.ungroup }]
        : selection.length > 1
          ? [{ label: 'Group selection', keys: '⌘G', run: commands.group }]
          : []),
      { label: 'Wrap in new section', keys: '⌘S', run: commands.wrap, disabled: locked },
      'divider',
      { label: locked ? 'Unlock' : 'Lock', keys: '⇧⌘L', run: commands.lock },
      { label: 'Unlock all objects', keys: '⌥⇧⌘L', run: commands.unlockAll },
      ...(selection.some((o) => o.kind === 'image')
        ? ([
            'divider',
            { label: 'Flip horizontal', keys: '⇧H', run: () => commands.flip('x') },
            { label: 'Flip vertical', keys: '⇧V', run: () => commands.flip('y') },
          ] as MenuEntry[])
        : []),
    ];
  }
  // FigJam's main menu, without the items that belong to its product (plugins, desktop app, AI).
  function mainMenu(): MenuEntry[] {
    const none = !selection.length;
    const locked = selection.every((o) => o.locked);
    const entries: MenuEntry[] = [
      { label: 'Back to whiteboards', run: () => navigate(ROUTES.whiteboards) },
      'divider',
      writable
        ? { label: 'Actions…', keys: '⌘K', run: () => setActions(true) }
        : { label: 'Find', keys: '⌘F', run: () => setFinding(true) },
      'divider',
      { label: 'Import .jam…', disabled: !writable, run: jam.choose },
      {
        label: 'Edit',
        disabled: !writable,
        items: [
          { label: 'Undo', keys: '⌘Z', disabled: !doc.canUndo, run: () => doc.undo(false) },
          { label: 'Redo', keys: '⇧⌘Z', disabled: !doc.canRedo, run: () => doc.undo(true) },
          'divider',
          {
            label: 'Paste to replace',
            keys: '⇧⌘R',
            run: () => clipboard.pasteCopied(viewCenter(), selection),
            disabled: none || locked || !clipboard.hasCopied(),
          },
          { label: 'Duplicate', keys: '⌘D', run: commands.duplicate, disabled: none },
          { label: 'Delete', keys: '⌫', run: commands.remove, disabled: none || locked },
          'divider',
          { label: 'Find', keys: '⌘F', run: () => setFinding(true) },
          'divider',
          {
            label: 'Select all',
            keys: '⌘A',
            run: () => select(doc.current.current.filter((o) => !o.locked).map((o) => o.id)),
          },
          { label: 'Select none', keys: '⎋', run: () => select([]), disabled: none },
          {
            label: 'Select inverse',
            keys: '⇧⌘A',
            run: () =>
              select(
                doc.current.current
                  .filter((o) => !o.locked && !selectedIds.has(o.id))
                  .map((o) => o.id),
              ),
          },
        ],
      },
      {
        label: 'View',
        items: [
          { label: 'Zoom in', keys: '+', run: () => cam.zoomStep(1) },
          { label: 'Zoom out', keys: '−', run: () => cam.zoomStep(-1) },
          { label: 'Zoom to 100%', keys: '⇧0', run: () => cam.zoomTo(1) },
          { label: 'Zoom to fit', keys: '⇧1', run: cam.fit },
          {
            label: 'Zoom to selection',
            keys: '⇧2',
            run: () => frame && cam.reveal(frame),
            disabled: !frame,
          },
        ],
      },
      { label: 'Object', disabled: !writable || none, items: objectCommands() },
      {
        label: 'Arrange',
        disabled: !writable || selection.length < 2,
        items: [
          ...ALIGNS.map(([action, label, key]) => ({
            label,
            keys: `⌥${key}`,
            run: () => commands.arrange(action),
          })),
          'divider',
          { label: 'Tidy up', keys: '⌃⌥T', run: () => commands.tidy?.(), disabled: !commands.tidy },
          {
            label: 'Distribute horizontal spacing',
            keys: '⌃⌥H',
            run: () => commands.arrange('Distribute horizontally'),
            disabled: selection.length < 3,
          },
          {
            label: 'Distribute vertical spacing',
            keys: '⌃⌥V',
            run: () => commands.arrange('Distribute vertically'),
            disabled: selection.length < 3,
          },
        ],
      },
    ];
    return writable ? entries : entries.filter((entry) => entry === 'divider' || !entry.disabled);
  }
  // What ⌘K searches, besides the tools: the main menu's commands and the text ones, greyed
  // where they do not apply, as FigJam lists them.
  function paletteCommands(): MenuEntry[] {
    const texts = selection.some((o) => !o.locked && TEXT_KINDS.includes(o.kind));
    const aligns = [
      ['left', 'L'],
      ['center', 'T'],
      ['right', 'R'],
    ] as const;
    return [
      ...mainMenu().slice(4),
      { label: 'Bold', keys: '⌘B', run: () => commands.mark('bold'), disabled: !texts },
      { label: 'Strikethrough', keys: '⇧⌘X', run: () => commands.mark('strike'), disabled: !texts },
      ...Object.entries(textSizes).map(([label, n]) => {
        const key = Object.keys(SIZE_KEYS).find((code) => SIZE_KEYS[code] === n);
        return {
          label: `Text size ${label}`,
          keys: key ? `⌥⌘${key.slice(-1)}` : undefined,
          run: () => commands.size(n),
          disabled: !texts,
        };
      }),
      ...aligns.map(([alignment, key]) => ({
        label: `Text align ${alignment}`,
        keys: `⌥⌘${key}`,
        run: () => changeSelected({ alignment }),
        disabled: !texts,
      })),
    ];
  }
  function canvasMenu(at: Point): MenuEntry[] {
    return [
      {
        label: 'Paste here',
        keys: '⌘V',
        run: () => clipboard.pasteCopied(at),
        disabled: !clipboard.hasCopied(),
      },
      'divider',
      {
        label: 'Select all',
        keys: '⌘A',
        run: () => select(doc.current.current.filter((o) => !o.locked).map((o) => o.id)),
      },
      { label: 'Unlock all objects', keys: '⌥⇧⌘L', run: commands.unlockAll },
      'divider',
      { label: 'Zoom to fit', keys: '⇧1', run: cam.fit },
      { label: 'Zoom to 100%', keys: '⇧0', run: () => cam.zoomTo(1) },
    ];
  }
  // Touch placement and erasing stay provisional until release. A pinch must
  // leave the persisted document and both undo stacks exactly as they were.
  const pendingDrop = useRef<{ pointer: number; kind: ObjectKind; at: Point } | null>(null);
  const erasing = useRef<{ pointer: number; ids: Set<string> } | null>(null);
  function finishErase(cancel: boolean) {
    const stroke = erasing.current;
    erasing.current = null;
    if (!stroke?.ids.size) return;
    const items = doc.current.current;
    if (cancel || !doc.commit(items.filter((o) => !stroke.ids.has(o.id)))) doc.preview(items);
  }
  function cancelToolGesture() {
    pendingDrop.current = null;
    finishErase(true);
    drawing.cancel();
    textStart.current = null;
    setTextBox(undefined);
    tableStart.current = null;
    setTableDraft(null);
    sectionStart.current = null;
    setSectionRect(null);
  }
  function eraseAt(x: number, y: number) {
    const stroke = erasing.current;
    if (!stroke) return;
    const id = document
      .elementFromPoint(x, y)
      ?.closest('[data-object]')
      ?.getAttribute('data-object');
    const items = doc.current.current;
    if (
      id &&
      !stroke.ids.has(id) &&
      items.some((o) => o.id === id && o.kind === 'drawing' && !o.locked)
    ) {
      stroke.ids.add(id);
      doc.preview(items.filter((o) => !stroke.ids.has(o.id)));
    }
  }
  const [burst, setBurst] = useState<{ point: Point; stamp: DockStyle['stamp'] } | null>(null);
  useEffect(() => {
    if (!burst) return;
    const id = window.setTimeout(() => setBurst(null), 1200);
    return () => clearTimeout(id);
  }, [burst]);
  const point = (e: { clientX: number; clientY: number }) => {
    const rect = viewport.current!.getBoundingClientRect();
    return screenToWorld(cam.camera, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const cancelDockDrag = () => {
    setDragPlacement(null);
    drawing.cancel();
  };
  const dragTool = useDockDrag((tool, event, drop) => {
    const target = document.elementFromPoint(event.clientX, event.clientY);
    // The open sheet shields the board from outside taps. A captured sticker
    // drag may drop on that shield, but never on the sheet or another toolbar.
    const overSheetBackdrop =
      typeof tool === 'object' && stampPanel && target?.hasAttribute('data-dismiss-tools');
    if (
      !writable ||
      !target ||
      (!overSheetBackdrop && !target.closest('[data-board-surface]')) ||
      !viewport.current?.contains(target)
    ) {
      cancelDockDrag();
      return;
    }
    const position = point(event);
    if (tool === 'sticky' || typeof tool === 'object') {
      const kind = tool === 'sticky' ? 'sticky' : 'stamp';
      const style = tool === 'sticky' ? dock : { ...dock, stamp: tool.stamp };
      if (!drop) {
        setDragPlacement({ tool: kind, at: position, style });
        return;
      }
      setDragPlacement(null);
      if (kind === 'stamp') {
        setStampPanel(false);
        setDock({ stamp: style.stamp });
      }
      insert(placement(kind, position, author, style, undefined, true));
      return;
    }
    if (!drawing.update(event, position, drop) && !drop) {
      drawing.begin(event, position, tool, dock[tool]);
    }
    if (drop) cam.setTool(tool);
  }, cancelDockDrag);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.code === 'F6' && viewport.current) {
        const stops = [
          document.querySelector<HTMLElement>('header a'),
          viewport.current,
          viewport.current.querySelector<HTMLElement>(
            '[aria-label="Object properties"] button,[aria-label="Tools"] button',
          ),
          viewport.current.querySelector<HTMLElement>('[aria-label="Zoom"] button:enabled'),
        ].filter((el): el is HTMLElement => !!el);
        const here = stops.findIndex((el) => el === document.activeElement);
        e.preventDefault();
        stops[(here + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        return;
      }
      if (
        typing(e.target) ||
        gesture.active.current ||
        (e.target instanceof Element && e.target.closest('[role=dialog]')) ||
        (e.target instanceof Element && e.target.closest('[role="listbox"],[role="option"]'))
      )
        return;
      if (cropping && (e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault();
        setEditing(null);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const ids = new Set(selected);
      const items = doc.current.current;
      if (e.key === 'Tab' && document.activeElement === viewport.current && items.length) {
        e.preventDefault();
        const current = items.find((o) => o.id === selected.at(-1));
        const siblings = items.filter(
          (o) => !hidden.has(o.id) && o.sectionId === current?.sectionId,
        );
        if (!siblings.length) return;
        const index = siblings.findIndex((o) => o.id === current?.id);
        const target =
          siblings[
            index < 0
              ? e.shiftKey
                ? siblings.length - 1
                : 0
              : (index + (e.shiftKey ? -1 : 1) + siblings.length) % siblings.length
          ];
        select([target.id]);
        if (!intersects(visibleWorld(cam.camera, cam.size), target)) cam.reveal(target);
        return;
      }
      if (!mod && e.key === 'Enter') {
        const parent = selection[0]?.sectionId;
        if (e.shiftKey && parent) {
          e.preventDefault();
          select([parent]);
          return;
        }
        if (!e.shiftKey && single?.kind === 'section') {
          if (single.contentsHidden) {
            // Enter must never target invisible children, including on a locked section.
            e.preventDefault();
            select([]);
            return;
          }
          const children = items.filter((o) => o.sectionId === single.id);
          if (children.length) {
            e.preventDefault();
            select(children.map((o) => o.id));
            return;
          }
        }
      }
      if (writable && cam.tool === 'stamp' && mod && e.key === 'Enter' && single) {
        e.preventDefault();
        place(
          'stamp',
          { x: single.x + single.width / 2, y: single.y + single.height / 2 },
          shapeChoice,
          true,
        );
        return;
      }
      const selectedMovable = items.filter((o) => ids.has(o.id) && !o.locked);
      const keyPlaces = isConnector(cam.tool) || cam.tool === 'stamp';
      if (writable && keyPlaces && !mod && !e.altKey) {
        const p = keyboardPoint ?? viewCenter();
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
          dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
        if (dx || dy) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          setKeyboardPoint({ x: p.x + dx * step, y: p.y + dy * step });
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (cam.tool === 'stamp') place('stamp', p);
          else if (!lineStart) setLineStart(p);
          else {
            const reach = 15 / cam.camera.zoom;
            const startAnchor = snapAt(items, lineStart, reach);
            const item = route(
              {
                ...createObject('drawing', lineStart, author),
                ...connectorStyle.current,
                drawing: cam.tool as DrawingTool,
                startAnchor,
                endAnchor: snapAt(items, p, reach, false, startAnchor?.id),
              },
              items,
              lineStart,
              p,
            );
            if (Math.hypot(lineStart.x - p.x, lineStart.y - p.y) * cam.camera.zoom < 4) return;
            doc.commit(assignSections([...items, item], new Set([item.id])));
            select([item.id]);
            setLineStart(null);
            cam.setTool('select');
          }
          return;
        }
      }
      if (e.key === 'Escape') {
        cancelToolGesture();
        setLineStart(null);
        setKeyboardPoint(null);
        setStampPanel(false);
        select([]);
        cam.setTool('select');
        return;
      }
      if (mod && e.code === 'KeyA') {
        e.preventDefault();
        // ⇧⌘A selects what is not selected, as FigJam's Select inverse.
        select(items.filter((o) => !o.locked && !(e.shiftKey && ids.has(o.id))).map((o) => o.id));
        return;
      }
      if (mod && !e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        setFinding(true);
        return;
      }
      if (!writable) return;
      if (mod && e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        pickImage();
        return;
      }
      if (e.altKey && !mod && e.code === 'Digit2') {
        e.preventDefault();
        setActions(false);
        setStampPanel(true);
        return;
      }
      if (mod && e.altKey && !e.shiftKey && e.code in SIZE_KEYS && selection.length) {
        e.preventDefault();
        commands.size(SIZE_KEYS[e.code]);
        return;
      }
      if (
        mod &&
        e.altKey &&
        !e.shiftKey &&
        ['KeyL', 'KeyT', 'KeyR'].includes(e.code) &&
        !(e.ctrlKey && !e.metaKey && e.code === 'KeyT' && selection.length > 1)
      ) {
        e.preventDefault();
        changeSelected({
          alignment: e.code === 'KeyL' ? 'left' : e.code === 'KeyR' ? 'right' : 'center',
        });
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && ['Slash', 'KeyP', 'KeyK'].includes(e.code)) {
        e.preventDefault();
        setActions(true);
        return;
      }
      if (e.code === 'KeyR' && !mod && !e.altKey) setShapeChoice('Rectangle');
      if (mod && e.altKey && e.code === 'Space' && single?.kind === 'table' && !single.locked) {
        e.preventDefault();
        startEditing(single.id);
        return;
      }
      if (mod && selection.length && (e.code === 'KeyB' || (e.shiftKey && e.code === 'KeyX'))) {
        e.preventDefault();
        commands.mark(e.code === 'KeyB' ? 'bold' : 'strike');
        return;
      }
      if (mod && e.shiftKey && e.altKey && e.code === 'KeyL') {
        e.preventDefault();
        commands.unlockAll();
        return;
      }
      if (mod && e.shiftKey && e.code === 'KeyL' && selection.length) {
        e.preventDefault();
        commands.lock();
        return;
      }
      if (mod && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault();
        clipboard.pasteCopied(viewCenter(), selection);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyS') {
        e.preventDefault();
        if (selection.length) commands.wrap();
        return;
      }
      const align =
        e.altKey && !e.metaKey && !e.shiftKey && alignKeys[e.ctrlKey ? 'ctrl' : 'alt'][e.code];
      if (align && selection.length > 1) {
        e.preventDefault();
        if (align === 'Tidy up') commands.tidy?.();
        else commands.arrange(align);
        return;
      }
      if (e.shiftKey && !mod && !e.altKey && (e.code === 'KeyH' || e.code === 'KeyV')) {
        if (selection.some((o) => o.kind === 'image')) {
          e.preventDefault();
          commands.flip(e.code === 'KeyH' ? 'x' : 'y');
        }
        return;
      }
      if (
        mod &&
        ((e.shiftKey && e.code === 'KeyG') || e.key === 'Backspace' || e.key === 'Delete')
      ) {
        e.preventDefault();
        if (!e.shiftKey && single?.kind === 'section' && !single.locked) {
          doc.commit(
            items
              .filter((o) => o.id !== single.id)
              .map((o) => (o.sectionId === single.id ? { ...o, sectionId: single.sectionId } : o)),
          );
          select([]);
          return;
        }
        commands.ungroup();
        return;
      }
      if (mod && e.code === 'KeyG' && selectedMovable.length > 1) {
        e.preventDefault();
        commands.group();
        return;
      }
      if (
        mod &&
        e.key === 'Enter' &&
        single &&
        !single.locked &&
        (single.kind === 'sticky' ||
          single.kind === 'shape' ||
          single.kind === 'code' ||
          single.kind === 'mindmap')
      ) {
        e.preventDefault();
        quickCreate(single, e.shiftKey);
        return;
      }
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        doc.undo(e.shiftKey);
        return;
      }
      if (mod && e.code === 'KeyD' && selection.length) {
        e.preventDefault();
        commands.duplicate();
        return;
      }
      if (!selectedMovable.length) return;
      if (e.shiftKey && !mod && (e.key === 'Backspace' || e.key === 'Delete')) return;
      const members = withChildren(items, new Set(selectedMovable.map((o) => o.id)));
      const step = e.shiftKey ? 10 : 1;
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
        !mod &&
        !e.altKey
      ) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        doc.commit(
          assignSections(
            items.map((o) => (members.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o)),
            members,
          ),
        );
      } else if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
        e.preventDefault();
        commands.order(e.code === 'BracketRight', !mod);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        commands.remove();
      } else if (e.key === 'Enter' && single && !single.locked) {
        e.preventDefault();
        startEditing(single.id);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const edges = useMemo(() => mindMapEdges(doc.objects), [doc.objects]);
  const visibleEdges = useMemo(() => {
    const view = visibleWorld(cam.camera, cam.size);
    return edges.filter((edge) => edgeInView(edge, view));
  }, [edges, cam.camera, cam.size]);
  // The paint order belongs to the document, not the camera. Compute each
  // section's depth once, sharing a single parent index across all sections.
  const ordered = useMemo(() => {
    const items = doc.objects;
    if (!items.some((o) => o.kind === 'section')) return items;
    const byId = new Map(items.map((o) => [o.id, o]));
    const sections = items
      .filter((o) => o.kind === 'section')
      .map((item) => ({ item, depth: sectionDepth(items, item, byId) }))
      .sort((a, b) => a.depth - b.depth);
    return [...sections.map((s) => s.item), ...items.filter((o) => o.kind !== 'section')];
  }, [doc.objects]);
  const query = useMemo(
    () => spatialIndex(ordered.filter((item) => !hidden.has(item.id))),
    [ordered, hidden],
  );
  const view = visibleWorld(cam.camera, cam.size);
  const {
    x: windowX,
    y: windowY,
    width: windowWidth,
    height: windowHeight,
  } = cacheWindow(view, cam.camera.zoom);
  const visibleObjects = useMemo(
    () => query({ x: windowX, y: windowY, width: windowWidth, height: windowHeight }, editing),
    [query, windowX, windowY, windowWidth, windowHeight, editing],
  );
  const detail = useOverviewDetail(ordered.length, cam.camera.zoom);
  const atlas = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // Keep the static tree intact while a pen stroke or text field changes.
  const inkPreview = drawing.preview && isFreehand(drawing.preview) ? drawing.preview : null;
  const connectorPreview = inkPreview ? null : drawing.preview;
  const editText = active?.kind === 'text' ? active : undefined;
  const editingId = active?.id;
  const singleId = single?.id;
  const previewId = connectorPreview?.id;
  const imageLevels = usePictureLevels(visibleObjects, view, cam.camera.zoom, singleId);
  const thumbnails = useThumbnailStore(visibleObjects, imageLevels);
  const objectViews = useMemo(() => {
    const symbols = new Map<string, { id: string; item: BoardObject }>();
    const layers = photoLayers(visibleObjects, imageLevels, selectedIds, editingId);
    const nodes = visibleObjects.map((item) => {
      if (item.kind === 'image') {
        if (!imageLevels.has(item.id)) return null;
        const layer = layers.get(item.id);
        if (layer !== undefined)
          return layer ? <PhotoLayer key={item.id} layer={layer} thumbnails={thumbnails} /> : null;
      }
      if (item.id === previewId || (item.kind === 'text' && item.id === editingId)) return null;
      const idle = !selectedIds.has(item.id) && item.id !== editingId;
      if (idle && speck(item, detail)) return null;
      if (detail < 1 && idle && overview(item, detail)) {
        let symbol;
        if (item.kind === 'stamp') {
          const key = JSON.stringify([item.monsterStamp, item.text, item.stampLook]);
          symbol = symbols.get(key);
          if (!symbol) {
            symbol = { id: 'wb-' + atlas + '-' + symbols.size, item };
            symbols.set(key, symbol);
          }
        }
        return <OverviewObject key={item.id} item={item} symbol={symbol?.id} />;
      }
      return (
        <ObjectView
          key={item.id}
          item={item}
          editing={item.id === editingId}
          selected={item.id === singleId}
          imageLevel={item.kind === 'image' ? imageLevels.get(item.id) ?? 128 : undefined}
        />
      );
    });
    return (
      <>
        {symbols.size > 0 && (
          <defs>
            {Array.from(symbols.values(), (entry) => (
              <StampSymbol key={entry.id} {...entry} />
            ))}
          </defs>
        )}
        {nodes}
      </>
    );
  }, [
    visibleObjects,
    previewId,
    editingId,
    singleId,
    selectedIds,
    detail,
    atlas,
    imageLevels,
    thumbnails,
  ]);

  // useId's characters (colons, guillemets) vary by React version; url(#…) wants a plain name.
  const gridId = `wb-grid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { camera } = cam;
  // The grid is one SVG pattern tile, not a dot per cell: thousands of dots for the price of one,
  // and nothing to re-lay out. Its offset is the world origin's screen position, wrapped into a cell.
  const step = gridStep(camera.zoom);
  const ox = (((-camera.x * camera.zoom) % step) + step) % step;
  const oy = (((-camera.y * camera.zoom) % step) + step) % step;

  // A selected table colours every cell; an open one colours and merges the chosen cells.
  const tableItem = single?.kind === 'table' && !single.locked ? single : undefined;
  const cellArea =
    tableItem?.table &&
    (active?.id === tableItem.id && tableArea ? tableArea : wholeTable(tableItem.table));
  const changeTable = (next: (t: TableData) => TableData) =>
    doc.commit(
      doc.current.current.map((o) =>
        o.id === tableItem?.id && o.table ? { ...o, table: next(o.table) } : o,
      ),
    );
  const tableCells =
    tableItem?.table && cellArea
      ? {
          edit:
            active?.id !== tableItem.id
              ? () => {
                  setTableEntry(undefined);
                  startEditing(tableItem.id);
                }
              : undefined,
          menu:
            active?.id === tableItem.id ? (at: MenuAnchor) => tableMenu.current?.(at) : undefined,
          fill: sharedFill(tableItem.table, cellArea),
          paint: (hex: string) => changeTable((t) => fillArea(t, cellArea, hex)),
          merge:
            active?.id === tableItem.id &&
            (cellArea.top !== cellArea.bottom || cellArea.left !== cellArea.right)
              ? () => changeTable((t) => toggleMerge(t, cellArea))
              : undefined,
        }
      : undefined;
  // The height changes as editing commands wrap. Keep the selection controls between
  // the top bars and dock even when an object lies against an edge or fills the view.
  const [{ width: barWidth, height: barHeight, dockInset }, setBarSize] = useState({
    width: 0,
    height: 54,
    dockInset: 96,
  });
  const selectionKey = selected.join();
  const renamingSection = active?.kind === 'section';
  // A new text layer has a selection before it has a toolbar. The same
  // toolbar unmounts while reshaping a connector, without changing its id.
  const toolbarRef = useCallback((bar: HTMLDivElement | null) => {
    if (!bar) return;
    const dock = viewport.current?.querySelector<HTMLElement>('.whiteboard-dock');
    const measure = () => {
      // The pen and paper extend above the visible strip and are draggable there.
      const rail = dock?.getBoundingClientRect();
      const high = dock?.querySelector('.dock-sticky')?.getBoundingClientRect().top;
      setBarSize({
        width: bar.offsetWidth,
        height: bar.offsetHeight,
        dockInset: rail ? rail.bottom - (high ?? rail.top) + 16 : 96,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    if (dock) observer.observe(dock);
    measure();
    return () => observer.disconnect();
  }, []);
  function headerLimit(history: boolean) {
    if (inlineZoom) return touch && history && cam.size.width < 480 ? 116 : 66;
    return cam.size.width < 1280 ? 134 : 70;
  }
  const topLimit = headerLimit(!active);
  const grid = touch && active?.kind === 'table' ? active : undefined;
  const gridIdEditing = grid?.id;
  const gridRows = grid?.table?.heights.length;
  const gridColumns = grid?.table?.widths.length;
  const { size, revealInsertion } = cam;
  const { current: savedObjects } = doc;
  const previousSize = useRef(size);
  useLayoutEffect(() => {
    const before = previousSize.current;
    previousSize.current = size;
    if (
      !touch ||
      active ||
      !frame ||
      (size.width === before.width && size.height === before.height)
    )
      return;
    if (!intersects(frame, visibleWorld(camera, size)))
      revealInsertion(frame, {
        x: 16,
        y: topLimit + barHeight + 20,
        width: size.width - 32,
        height: size.height - topLimit - barHeight - dockInset - 28,
      });
  }, [size, touch, active, frame, camera, revealInsertion, topLimit, barHeight, dockInset]);
  // Reframe on structural changes only. Following every cell edit or manual
  // resize would undo a deliberate user pan or interfere with a drag.
  useLayoutEffect(() => {
    if (!gridIdEditing) return;
    const item = savedObjects.current.find((o) => o.id === gridIdEditing);
    if (item) revealInsertion(item, tableEditArea(size, topLimit, dockInset, barHeight));
  }, [
    gridIdEditing,
    gridRows,
    gridColumns,
    savedObjects,
    size,
    topLimit,
    dockInset,
    barHeight,
    revealInsertion,
  ]);
  // Keep the bar close, with room for resize targets and the rotation grip.
  const rotating = canTurn && !active && handleFrame;
  const clearance =
    touch && handleFrame && !active
      ? 2 + (handleFrame.y - handleTarget(handleFrame, 'n', camera.zoom).y) * camera.zoom
      : rotating
        ? 20
        : 12;
  const label = loneConnector && single?.text ? worldToScreen(camera, along(single).point) : null;
  const screenFrame = frame && {
    ...worldToScreen(camera, frame),
    width: frame.width * camera.zoom,
    height: frame.height * camera.zoom,
  };
  if (screenFrame && single?.kind === 'section' && !single.sectionId && camera.zoom >= 1 / 3) {
    screenFrame.y -= 32;
    screenFrame.height += 32;
  }
  // Wrap section actions into the spare column beside a tall frame rather
  // than covering its title or the objects directly below it.
  const sideRoom =
    screenFrame && single?.kind === 'section' && cam.size.height <= 480
      ? Math.floor(
          Math.max(screenFrame.x, cam.size.width - screenFrame.x - screenFrame.width) -
            clearance -
            8,
        )
      : 0;
  const toolbarAt =
    screenFrame &&
    (!touch ||
      active ||
      visibleObjects.some(
        (item) =>
          selectedIds.has(item.id) && intersects(item.rotation ? outline(item) : item, view),
      )) &&
    propertyPosition(
      screenFrame,
      { width: barWidth, height: barHeight },
      {
        x: 8,
        y: topLimit,
        width: cam.size.width - 16,
        height: cam.size.height - dockInset - topLimit,
      },
      grid ? TABLE_CLEARANCE : loneConnector && touch ? 24 : clearance,
      label ? { y: label.y - 20 * camera.zoom, height: 40 * camera.zoom } : undefined,
    );

  const selectionActions = movableFrame &&
    writable &&
    (!active || TEXT_KINDS.includes(active.kind)) &&
    (cam.tool === 'select' || (loneConnector && isConnector(cam.tool))) && (
      <span data-touch-actions='' className='flex items-center gap-1'>
        {canTurn && gesture.showActions && (
          <Button
            data-rotate='ne'
            type='button'
            variant='simpleReverse'
            size='sm'
            aria-label='Rotate selection'
            title='Rotate 90° or drag to rotate'
            className='flex size-11 touch-none items-center justify-center p-0'
            onPointerDown={(e) => {
              if (e.isPrimary && e.button === 0) gesture.begin(e, point(e), writable);
            }}
            onPointerMove={(e) => gesture.move(e, point(e))}
            onPointerUp={(e) => {
              if (gesture.active.current?.pointer !== e.pointerId) return;
              gesture.end(e, point(e));
              gesture.dismissActions();
            }}
            onPointerCancel={(e) => gesture.end(e, point(e), true)}
            onLostPointerCapture={(e) => gesture.end(e, point(e), true)}
          >
            <RotateCounterClockwiseIcon className='size-4' aria-hidden />
          </Button>
        )}
        <Button
          data-touch-delete={gesture.showActions ? 'held' : 'ready'}
          type='button'
          variant='simpleReverse'
          size='sm'
          aria-label='Delete selection'
          className={cn(
            'flex size-8 items-center justify-center p-0',
            gesture.showActions && 'bg-pageBg',
          )}
          onClick={() => {
            gesture.dismissActions();
            setEditing(null);
            commands.remove();
          }}
        >
          <TrashIcon aria-hidden className='size-4 text-error' />
        </Button>
      </span>
    );

  const magnetHost =
    drawing.snap &&
    (isConnector(cam.tool) || drawing.preview) &&
    doc.objects.find((o) => o.id === drawing.snap?.id);
  const showPreview =
    writable &&
    hovering &&
    cam.cursor &&
    !cam.panning &&
    !cam.dragging &&
    !boardMenu &&
    !actions &&
    !finding &&
    !stampPanel &&
    !dragPlacement &&
    !keyboardPoint;
  const at = screenToWorld(camera, cam.cursor ?? { x: cam.size.width / 2, y: cam.size.height / 2 });

  const inkSelection = movable.length > 0 && movable.every(isFreehand);
  const cornerSize = (inkSelection ? 12 : 8) / camera.zoom;
  const sideGrips =
    mode !== 'scale' &&
    handleFrame &&
    writable &&
    !active &&
    SIDES.map((side) => {
      if ((mode === 'paper' || mode === 'width') && (side === 'n' || side === 's')) return null;
      const f = handleFrame;
      if (touch)
        return (
          <rect
            key={side}
            data-resize={side}
            aria-label={`Resize selection from the ${side} side`}
            {...handleTarget(f, side, camera.zoom, true)}
            className='fill-transparent'
          />
        );
      const grip = 8 / camera.zoom;
      const across = side === 'n' || side === 's';
      return (
        <rect
          key={side}
          data-resize={side}
          aria-label={`Resize selection from the ${side} side`}
          x={across ? f.x : f.x + (side === 'e' ? f.width : 0) - grip / 2}
          y={across ? f.y + (side === 's' ? f.height : 0) - grip / 2 : f.y}
          width={across ? f.width : grip}
          height={across ? grip : f.height}
          className={cn('fill-transparent', across ? 'cursor-ns-resize' : 'cursor-ew-resize')}
        />
      );
    });

  const zoomControl = (
    <ZoomControl
      inline={inlineZoom}
      history={touch && writable && !active ? doc : undefined}
      zoom={camera.zoom}
      onStep={cam.zoomStep}
      onReset={() => cam.zoomTo(1)}
      onFit={cam.fit}
    />
  );

  const canvas = (
    <div
      tabIndex={0}
      aria-label='Whiteboard canvas'
      ref={viewport}
      data-testid='whiteboard-canvas'
      data-pause-gaze-on-drag=''
      className={cn(
        'group/board relative flex-1 touch-none select-none overflow-clip bg-pageBg',
        cam.dragging ? 'cursor-grabbing' : cam.panning ? 'cursor-grab' : 'cursor-default',
      )}
      {...cam.handlers}
      onPointerDownCapture={(e) => {
        const target = e.target as Element;
        if (!target.closest('[data-touch-actions]')) gesture.dismissActions();
        // Table controls and draggable dock buttons live outside the SVG.
        // Track the first contact there too so a second one can take over.
        if (
          target.closest('[data-board-surface], [data-table-editor], [data-dock-drag]') &&
          cam.startTouch(e)
        ) {
          cancelTableDrag.current?.();
          dragTool.abort();
          gesture.cancelGesture();
          cancelToolGesture();
        }
      }}
      onDragOver={(e) => {
        if (writable && e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={async (e) => {
        const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
        if (!writable || !files.length) return;
        e.preventDefault();
        await placePictures(files, point(e));
      }}
    >
      {graded && (
        <DxfQuickViewModal
          url={graded.url}
          fileName={graded.name}
          onClose={() => {
            setGraded(undefined);
            setGradedSource(undefined);
          }}
        />
      )}
      {sourceId && (
        <FileCardModal
          id={sourceId}
          topics={[]}
          projects={[]}
          writable={false}
          onClose={() => setSourceId(undefined)}
        />
      )}
      {writable && library && (
        <LibraryPicker
          open
          title='Images and DXF patterns'
          hint={pairError || 'For grading, select a DXF and RUL with matching names.'}
          closeOnConfirm={false}
          onOpenChange={(open) => {
            if (!open) setLibrary(null);
          }}
          multiple
          accept='any'
          itemFilter={boardAsset}
          selected={library.refs}
          onSelectionChange={(refs, items) => setLibrary({ refs, items })}
          busy={loadingPictures}
          doneLabel={loadingPictures ? 'inserting…' : 'insert (' + library.refs.length + ')'}
          doneDisabled={
            !!pairError || !library.items.length || library.items.length !== library.refs.length
          }
          onDone={() => {
            if (!pairError)
              void placePictures(
                library.items.filter((item) => ![...rules.values()].includes(item)),
                viewCenter(),
              );
          }}
        />
      )}
      {writable && (
        <input
          type='file'
          ref={imagePicker}
          hidden
          accept='image/*'
          aria-label='Place image'
          onChange={async (event) => {
            const files = Array.from(event.target.files ?? []);
            const file = files[0];
            event.target.value = '';
            if (!file) return;
            if (!replacing.current) return placePictures(files, viewCenter());
            const target = doc.current.current.find((o) => o.id === replacing.current);
            replacing.current = null;
            try {
              const center = screenToWorld(cam.camera, {
                x: cam.size.width / 2,
                y: cam.size.height / 2,
              });
              const image = await readBoardImage(file, center, author);
              if (!imagePicker.current) return;
              // Replacing keeps the frame on the board and fills it with the new picture.
              if (target)
                doc.commit(
                  doc.current.current.map((o) =>
                    o.id === target.id
                      ? {
                          ...o,
                          imageSrc: image.imageSrc,
                          dxfSource: undefined,
                          alt: undefined,
                          crop: coverCrop(o.width / o.height, image.width / image.height),
                          imageTurn: undefined,
                          flipX: undefined,
                          flipY: undefined,
                        }
                      : o,
                  ),
                );
            } catch (error) {
              notifyFailure('WHITEBOARD', 'Image could not be opened.', error);
            }
          }}
        />
      )}
      <svg
        className='absolute inset-0 h-full w-full'
        style={{ willChange: inkPreview || editText ? 'transform' : undefined }}
        aria-label='Whiteboard objects'
        data-board-surface=''
        onPointerLeave={() => {
          setHovering(false);
          drawing.clearSnap();
        }}
        onPointerDownCapture={() => {
          // Collapse inline trays without swallowing the first stroke or placement.
          setHiddenTray(cam.tool);
          setHovering(false);
        }}
        onContextMenu={(e) => {
          if (!writable || typing(e.target)) return;
          if (gesture.active.current?.hold || gesture.showActions) {
            e.preventDefault();
            return;
          }
          const id = (e.target as Element).closest('[data-object]')?.getAttribute('data-object');
          const hit = doc.current.current.find((o) => o.id === id);
          e.preventDefault();
          setEditing(null);
          const menu = {
            at: { x: e.clientX, y: e.clientY },
            world: point(e),
            kind: hit ? ('object' as const) : ('board' as const),
          };
          setBoardMenu(menu);
          if (!hit) return select([]);
          if (!selectedIds.has(hit.id)) {
            select(
              hit.groupId
                ? doc.current.current.filter((o) => o.groupId === hit.groupId).map((o) => o.id)
                : [hit.id],
            );
          }
        }}
        onPointerDown={(e) => {
          if (cam.panning || e.button !== 0 || !e.isPrimary || typing(e.target)) return;
          setEditing(null);
          const target = e.target as Element;
          if (
            writable &&
            loneConnector &&
            single &&
            (cam.tool === 'select' || isConnector(cam.tool))
          ) {
            const handle =
              target.closest('[data-connector-handle]')?.getAttribute('data-connector-handle') ??
              (target.closest('[data-connector-label]') &&
              target.closest('[data-object]')?.getAttribute('data-object') === single.id
                ? 'label'
                : null);
            if (handle) {
              drawing.reshape(e, single, point(e), handle);
              return;
            }
          }
          if (
            writable &&
            drawing.begin(
              e,
              point(e),
              cam.tool,
              cam.tool === 'marker' || cam.tool === 'highlighter'
                ? dock[cam.tool]
                : cam.tool === 'tape'
                  ? { tape: dock.tape }
                  : isConnector(cam.tool)
                    ? connectorStyle.current
                    : {},
            )
          ) {
            select([]);
            return;
          }
          if (writable && cam.tool === 'stamp' && e.shiftKey) {
            setBurst({ point: point(e), stamp });
            return;
          }
          if (writable && cam.tool === 'eraser') {
            erasing.current = { pointer: e.pointerId, ids: new Set() };
            e.currentTarget.setPointerCapture(e.pointerId);
            eraseAt(e.clientX, e.clientY);
            return;
          }
          if (writable && cam.tool === 'text') {
            e.preventDefault();
            const p = point(e);
            textStart.current = p;
            setTextBox({
              ...createObject('text', p, author),
              fontSize: 24,
              x: p.x - 8,
              y: p.y - 25,
              width: 32,
              height: 50,
              autoWidth: true,
            });
            e.currentTarget.setPointerCapture(e.pointerId);
            select([]);
            return;
          }
          if (writable && cam.tool === 'table') {
            e.preventDefault();
            tableStart.current = point(e);
            setTableDraft(createObject('table', point(e), author));
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
          if (writable && cam.tool === 'section') {
            e.preventDefault();
            sectionStart.current = point(e);
            setSectionRect(createObject('section', point(e), author));
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
          if (dropKind) {
            if (writable) {
              e.preventDefault();
              if (e.pointerType === 'touch') {
                pendingDrop.current = { pointer: e.pointerId, kind: dropKind, at: point(e) };
                e.currentTarget.setPointerCapture(e.pointerId);
              } else place(dropKind, point(e), cam.tool === 'ellipse' ? 'Ellipse' : shapeChoice);
            }
          } else gesture.begin(e, point(e), writable);
        }}
        onPointerMove={(e) => {
          if (erasing.current?.pointer === e.pointerId) {
            eraseAt(e.clientX, e.clientY);
            return;
          }
          if (drawing.update(e, point(e), false)) return;
          if (writable && isConnector(cam.tool) && !cam.panning && !e.buttons)
            drawing.magnet(e, point(e));
          setHovering(e.pointerType !== 'touch' && e.buttons === 0 && !typing(e.target));
          if (textStart.current && textBox) {
            const from = textStart.current,
              to = point(e),
              width = Math.abs(from.x - to.x);
            const autoWidth = width * camera.zoom < 6;
            setTextBox({
              ...textBox,
              x: (autoWidth ? from.x : Math.min(from.x, to.x)) - 8,
              width: autoWidth ? 32 : Math.max(48, width + 16),
              autoWidth,
            });
            return;
          }
          const from = tableStart.current;
          if (from) {
            const end = point(e);
            const size = tableFor(Math.abs(end.x - from.x), Math.abs(end.y - from.y));
            setTableDraft(
              (draft) =>
                draft && {
                  ...draft,
                  ...size,
                  x: end.x < from.x ? from.x - size.width : from.x,
                  y: end.y < from.y ? from.y - size.height : from.y,
                },
            );
            return;
          }
          const start = sectionStart.current;
          if (!start) return gesture.move(e, point(e));
          const end = point(e);
          setSectionRect(
            (rect) =>
              rect && {
                ...rect,
                x: Math.min(start.x, end.x),
                y: Math.min(start.y, end.y),
                width: Math.max(32, Math.abs(end.x - start.x)),
                height: Math.max(32, Math.abs(end.y - start.y)),
              },
          );
        }}
        onPointerUp={(e) => {
          const drop = pendingDrop.current;
          if (drop?.pointer === e.pointerId) {
            pendingDrop.current = null;
            place(drop.kind, drop.at, cam.tool === 'ellipse' ? 'Ellipse' : shapeChoice);
            return;
          }
          if (erasing.current?.pointer === e.pointerId) {
            finishErase(false);
            return;
          }
          if (drawing.update(e, point(e), true)) return;
          if (textStart.current && textBox) {
            const draft = fitText(textBox);
            setEmptyText(draft);
            setEditing(draft.id);
            select([draft.id]);
            cam.setTool('select');
            textStart.current = null;
            setTextBox(undefined);
            return;
          }
          if (tableStart.current && tableDraft) {
            const start = tableStart.current,
              end = point(e);
            if (
              e.pointerType === 'touch' &&
              Math.hypot(end.x - start.x, end.y - start.y) * camera.zoom < 6
            )
              showTap(tableDraft);
            insert(tableDraft);
            tableStart.current = null;
            setTableDraft(null);
            return;
          }
          if (sectionStart.current && sectionRect) {
            const start = sectionStart.current;
            const end = point(e);
            insert(
              Math.hypot(end.x - start.x, end.y - start.y) < 4
                ? createObject('section', start, author)
                : sectionRect,
            );
            sectionStart.current = null;
            setSectionRect(null);
            return;
          }
          gesture.end(e, point(e));
        }}
        onPointerCancel={(e) => {
          cancelToolGesture();
          gesture.end(e, point(e), true);
        }}
        onLostPointerCapture={(e) => {
          if (pendingDrop.current?.pointer === e.pointerId) pendingDrop.current = null;
          if (erasing.current?.pointer === e.pointerId) finishErase(true);
          gesture.lostCapture(e);
        }}
        onDoubleClick={(e) => {
          // A quick tap followed by a hold can also synthesize a double click on release.
          if (gesture.showActions) return;
          const id = document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest('[data-object]')
            ?.getAttribute('data-object');
          const source = id ? doc.objects.find((o) => o.id === id)?.dxfSource : undefined;
          if (!cam.panning && source) {
            setSourceId(source.id);
            return;
          }
          if (writable && !cam.panning && id && doc.objects.some((o) => o.id === id && !o.locked)) {
            setTableEntry(point(e));
            startEditing(id);
          }
        }}
      >
        <defs>
          <pattern
            id={gridId}
            width={step}
            height={step}
            x={ox - step / 2}
            y={oy - step / 2}
            patternUnits='userSpaceOnUse'
          >
            <circle cx={step / 2} cy={step / 2} r={1} className='fill-borderColor' />
          </pattern>
        </defs>
        <rect width='100%' height='100%' fill={`url(#${gridId})`} />
        <BoardZoom.Provider value={camera.zoom}>
          <g
            transform={`scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}
            data-testid='whiteboard-world'
          >
            {visibleEdges.map(({ id, ...line }) => (
              <line key={id} {...line} className='stroke-textColor' pointerEvents='none' />
            ))}
            {/* Allow grabbing the whitespace inside selected ink, behind actual objects. */}
            {inkSelection && handleFrame && writable && !active && cam.tool === 'select' && (
              <rect
                data-move-selection=''
                x={handleFrame.x}
                y={handleFrame.y}
                width={handleFrame.width}
                height={handleFrame.height}
                transform={turnedHandles && turn(turnedHandles)}
                className='cursor-move fill-transparent'
              />
            )}
            {objectViews}
            {keyboardPoint && (isConnector(cam.tool) || cam.tool === 'stamp') && (
              <circle
                cx={keyboardPoint.x}
                cy={keyboardPoint.y}
                r={5 / camera.zoom}
                className='fill-none stroke-highlightColor'
                pointerEvents='none'
              />
            )}
            {burst && <StampBurst {...burst.point} stamp={burst.stamp} />}
            {writable &&
              gridOrder.length >= 3 &&
              gridOrder.every((id) => selectedIds.has(id)) &&
              selection
                .filter((o) => gridOrder.includes(o.id) && !o.locked)
                .map((o) => (
                  <circle
                    key={o.id}
                    cx={o.x + o.width / 2}
                    cy={o.y + o.height / 2}
                    r={6 / camera.zoom}
                    stroke='transparent'
                    strokeWidth={(touch ? 32 : 12) / camera.zoom}
                    pointerEvents='all'
                    data-grid-item={o.id}
                    aria-label='Grid position'
                    className={
                      gridSelection.includes(o.id) ? 'fill-textColor' : 'fill-highlightColor'
                    }
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey) {
                        setGridSelection((ids) =>
                          ids.includes(o.id) ? ids.filter((id) => id !== o.id) : [...ids, o.id],
                        );
                        return;
                      }
                      const ids = gridSelection.includes(o.id) ? gridSelection : [o.id];
                      setGridSelection(ids);
                      gridDrag.current = { id: o.id, ids, swap: e.metaKey || e.ctrlKey };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      finishGridDrag(e.clientX, e.clientY);
                    }}
                    onPointerCancel={() => {
                      gridDrag.current = null;
                    }}
                  />
                ))}
            {magnetHost && drawing.snap && (
              <Magnet
                item={magnetHost}
                snap={drawing.snap}
                zoom={camera.zoom}
                preview={drawing.preview}
              />
            )}
            {writable &&
              loneConnector &&
              single &&
              !active &&
              !drawing.preview &&
              (cam.tool === 'select' || isConnector(cam.tool)) && (
                <ConnectorHandles item={single} zoom={camera.zoom} touch={touch} />
              )}
            {connectorPreview && (
              <ObjectView item={connectorPreview} selected={false} editing={false} />
            )}
            {textBox && !textBox.autoWidth && (
              <rect
                x={textBox.x}
                y={textBox.y}
                width={textBox.width}
                height={textBox.height}
                fill='none'
                className='stroke-highlightColor'
                vectorEffect='non-scaling-stroke'
                strokeDasharray='4 3'
                pointerEvents='none'
              />
            )}
            {dragPlacement && (
              <ToolPreview
                tool={dragPlacement.tool}
                at={dragPlacement.at}
                dock={dragPlacement.style}
                author={author}
                zoom={camera.zoom}
                centered
              />
            )}
            {showPreview && !magnetHost && cam.tool !== 'table' && (
              <ToolPreview tool={cam.tool} at={at} dock={dock} author={author} zoom={camera.zoom} />
            )}
            {cam.tool === 'table' && writable && (tableDraft || showPreview) && (
              <TableGhost
                rect={tableDraft ?? { ...at, ...tableFor(0, 0) }}
                table={(tableDraft ?? tableDefaultsFor()).table!}
                zoom={camera.zoom}
                hint={!tableDraft}
              />
            )}
            {sectionRect && (
              <rect
                x={sectionRect.x}
                y={sectionRect.y}
                width={sectionRect.width}
                height={sectionRect.height}
                className='fill-none stroke-highlightColor'
              />
            )}
            {gesture.box && (
              <rect
                {...gesture.box}
                className='fill-none stroke-highlightColor'
                strokeDasharray='4 3'
                vectorEffect='non-scaling-stroke'
              />
            )}
            {!inkSelection &&
              selection.length > 1 &&
              // FigJam outlines each object of a multiple selection in a lighter blue.
              selection.map((o) => (
                <rect
                  key={o.id}
                  x={o.x}
                  y={o.y}
                  width={o.width}
                  height={o.height}
                  transform={turn(o)}
                  className='pointer-events-none fill-none stroke-highlightColor/50'
                  vectorEffect='non-scaling-stroke'
                />
              ))}
            {frame && selection.length > 1 && (
              <rect
                {...frame}
                strokeWidth={inkSelection ? 2 : 1}
                className='pointer-events-none fill-none stroke-highlightColor'
                vectorEffect='non-scaling-stroke'
              />
            )}
            {handleFrame && writable && !active && (
              <g transform={turnedHandles && turn(turnedHandles)}>
                {sideGrips}
                {canTurn &&
                  !touch &&
                  // FigJam turns from just outside a corner.
                  CORNERS.map((corner) => (
                    <rect
                      key={`turn-${corner}`}
                      data-rotate={corner}
                      aria-label={`Rotate selection from the ${corner} corner`}
                      x={
                        handleFrame.x +
                        (corner[1] === 'e'
                          ? handleFrame.width + 2 / camera.zoom
                          : -18 / camera.zoom)
                      }
                      y={
                        handleFrame.y +
                        (corner[0] === 's'
                          ? handleFrame.height + 2 / camera.zoom
                          : -18 / camera.zoom)
                      }
                      width={16 / camera.zoom}
                      height={16 / camera.zoom}
                      className='fill-transparent'
                      style={{ cursor: ROTATE_CURSOR }}
                    />
                  ))}
                {mode === 'width'
                  ? (['w', 'e'] as const).map((side) => (
                      <rect
                        key={side}
                        x={handleFrame.x + (side === 'e' ? handleFrame.width : 0) - 3 / camera.zoom}
                        y={handleFrame.y + handleFrame.height / 2 - 7 / camera.zoom}
                        width={6 / camera.zoom}
                        height={14 / camera.zoom}
                        rx={2 / camera.zoom}
                        pointerEvents='none'
                        className='fill-bgColor stroke-highlightColor'
                        vectorEffect='non-scaling-stroke'
                      />
                    ))
                  : CORNERS.map((corner) => (
                      <g
                        key={corner}
                        data-resize={corner}
                        aria-label={`Resize selection from the ${corner} corner`}
                      >
                        {touch && (
                          <rect
                            {...handleTarget(handleFrame, corner, camera.zoom)}
                            className='fill-transparent'
                          />
                        )}
                        <rect
                          x={
                            handleFrame.x +
                            (corner[1] === 'e' ? handleFrame.width : 0) -
                            cornerSize / 2
                          }
                          y={
                            handleFrame.y +
                            (corner[0] === 's' ? handleFrame.height : 0) -
                            cornerSize / 2
                          }
                          width={cornerSize}
                          height={cornerSize}
                          strokeWidth={inkSelection ? 2 : 1}
                          className={cn(
                            'fill-bgColor stroke-highlightColor',
                            corner === 'nw' || corner === 'se'
                              ? 'cursor-nwse-resize'
                              : 'cursor-nesw-resize',
                          )}
                          vectorEffect='non-scaling-stroke'
                        />
                      </g>
                    ))}
              </g>
            )}
            {cropping && (
              <ImageCrop
                key={cropping.id}
                item={cropping}
                zoom={camera.zoom}
                commit={(patch) =>
                  doc.commit(
                    doc.current.current.map((o) => (o.id === cropping.id ? { ...o, ...patch } : o)),
                  )
                }
              />
            )}
          </g>
        </BoardZoom.Provider>
      </svg>

      {/* Live ink and the text outline change on every sample. Isolate their
          paint from the document SVG and leave hit testing on the board. */}
      {(inkPreview || editText) && (
        <svg
          aria-hidden
          className='pointer-events-none absolute inset-0 h-full w-full'
          style={{ transform: 'translateZ(0)' }}
        >
          <g transform={`scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}>
            {editText && <ObjectView item={editText} editing selected={editText.id === singleId} />}
            {inkPreview && (
              <ObjectView item={inkPreview} selected={false} editing={false} preview />
            )}
          </g>
        </svg>
      )}
      {/* WebKit misplaces positioned fields in transformed SVG foreignObjects. */}
      {active && !['table', 'timer', 'image', 'section'].includes(active.kind) && (
        <ObjectTextEditor
          pan={cam.pan}
          camera={camera}
          next={(backward) => {
            const siblings = doc.current.current.filter(
              (o) =>
                o.sectionId === active.sectionId &&
                !o.locked &&
                !hidden.has(o.id) &&
                !['timer', 'drawing', 'image', 'table', 'stamp', 'link'].includes(o.kind),
            );
            if (!siblings.length) return;
            const index = siblings.findIndex((o) => o.id === active.id);
            const next =
              siblings[(index + (backward ? -1 : 1) + siblings.length) % siblings.length];
            select([next.id]);
            startEditing(next.id);
            cam.reveal(next);
          }}
          key={active.id}
          active={active}
          doc={doc}
          quickCreate={quickCreate}
          changeSelected={changeSelected}
          close={() => {
            setEditing(null);
            setEmptyText(undefined);
          }}
        />
      )}
      {renamingSection && (
        <SectionTitleEditor
          key={active.id}
          item={active}
          camera={camera}
          save={(text) => changeSelected({ text })}
          close={() => setEditing(null)}
        />
      )}
      {/* A positioned HTML grid inside a transformed SVG foreignObject paints at the wrong
          origin in WebKit. Give the editor the same camera as the SVG in screen space. */}
      {active?.kind === 'timer' && active.timer && (
        <div
          className='absolute left-0 top-0 origin-top-left'
          style={{
            width: active.width,
            height: active.height,
            transform: `translate(${worldToScreen(camera, active).x}px, ${worldToScreen(camera, active).y}px) scale(${camera.zoom})`,
          }}
        >
          <BoardTimer
            close={() => setEditing(null)}
            data={active.timer}
            save={(timer) => changeSelected({ timer })}
          />
        </div>
      )}
      {active?.kind === 'table' && active.table && (
        <div
          data-table-editor=''
          className='absolute left-0 top-0 origin-top-left'
          style={{
            transform: `translate(${worldToScreen(camera, active).x}px, ${worldToScreen(camera, active).y}px) scale(${camera.zoom})`,
          }}
        >
          <TableEditor
            key={active.id}
            item={active}
            zoom={camera.zoom}
            at={tableEntry}
            report={setTableArea}
            cancelRef={cancelTableDrag}
            onGrow={(item) =>
              revealInsertion(item, tableEditArea(size, topLimit, dockInset, barHeight))
            }
            menuRef={tableMenu}
            undo={doc.undo}
            close={() => setEditing(null)}
            save={(table) =>
              doc.commit(
                doc.current.current.map((o) =>
                  o.id === active.id && o.table
                    ? {
                        ...o,
                        table,
                        // Keep any scale the frame was given: a line resized in the
                        // editor grows the table by that much on the board.
                        width: (o.width * tableSize(table).width) / tableSize(o.table).width,
                        height: (o.height * tableSize(table).height) / tableSize(o.table).height,
                      }
                    : o,
                ),
              )
            }
          />
        </div>
      )}
      {/* Dismissing a floating tool must not also draw on the board. Keep the
          outside press available to Radix and the other toolbar buttons. */}
      <div
        aria-hidden
        data-dismiss-tools=''
        onPointerDown={() => {
          setHiddenTray(cam.tool);
          if (renamingSection)
            viewport.current
              ?.querySelector<HTMLInputElement>('input[name="section-title"]')
              ?.blur();
        }}
        className={cn(
          'absolute inset-0 cursor-default',
          !renamingSection &&
            !finding &&
            !boardMenu &&
            !actions &&
            'hidden group-has-[[aria-haspopup=dialog][aria-expanded=true]]/board:block',
        )}
      />
      <div
        className='ui-command-strip absolute top-2 left-2 flex items-center gap-2 border border-borderColor bg-bgColor py-1 pr-4 max-md:right-2 max-sm:gap-1 max-sm:pr-3 sm:max-md:pl-1'
        role='toolbar'
        aria-label='Board'
      >
        <Button
          title='Main menu'
          aria-label='Main menu'
          aria-haspopup='menu'
          aria-expanded={boardMenu?.kind === 'main'}
          onClick={(e: { currentTarget: HTMLElement }) => {
            const box = e.currentTarget.getBoundingClientRect();
            setBoardMenu(
              boardMenu?.kind === 'main'
                ? null
                : {
                    at: { x: box.left - 4, y: box.bottom + 8, trigger: e.currentTarget },
                    world: viewCenter(),
                    kind: 'main',
                  },
            );
          }}
          size='sm'
          className='grid size-10 shrink-0 place-items-center p-0 hover:bg-pageBg aria-expanded:bg-pageBg md:w-12'
        >
          <svg
            aria-hidden
            width='20'
            height='20'
            viewBox='0 0 20 20'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.5'
          >
            <path d='M2 4h16M2 10h16M2 16h16' />
          </svg>
        </Button>
        {title?.(doc.conflict ? doc.renameCopy : undefined, doc.copyTitle)}
        {inlineZoom && zoomControl}
      </div>
      {boardMenu && (
        <BoardMenu
          at={boardMenu.at}
          label={
            boardMenu.kind === 'main'
              ? 'Main menu'
              : boardMenu.kind === 'object'
                ? 'Object'
                : 'Board'
          }
          items={
            boardMenu.kind === 'main'
              ? mainMenu()
              : boardMenu.kind === 'object'
                ? objectMenu()
                : canvasMenu(boardMenu.world)
          }
          close={() => {
            setBoardMenu(null);
            viewport.current?.focus();
          }}
        />
      )}
      {writable &&
        !renamingSection &&
        (single?.kind !== 'stamp' || selectionActions) &&
        selection.length > 0 &&
        !drawing.preview &&
        toolbarAt && (
          <div
            key={`toolbar-${selectionKey}`}
            ref={toolbarRef}
            className='absolute w-max max-w-[calc(100%-1rem)] -translate-x-1/2'
            style={{
              left: toolbarAt.x,
              top: toolbarAt.y,
              maxWidth: sideRoom >= 132 ? sideRoom : undefined,
            }}
          >
            <ContextToolbar
              editLabel={() => single && startEditing(single.id)}
              selectionActions={selectionActions}
              compact={touch || inlineZoom}
              editing={!!active}
              held={gesture.showActions}
              items={selection.filter((o) => !o.locked)}
              single={single?.locked && single.kind !== 'section' ? undefined : single}
              below={toolbarAt.y + barHeight / 2 < cam.size.height / 2}
              change={(kinds, patch, gesture) => {
                if (single && isConnector(single.drawing)) {
                  for (const key of ['stroke', 'strokeWidth', 'strokeStyle'] as const)
                    if (key in patch) Object.assign(connectorStyle.current, { [key]: patch[key] });
                }
                doc.commit(
                  doc.current.current.map((o) =>
                    selectedIds.has(o.id) && !o.locked && kinds.includes(o.kind)
                      ? { ...o, ...patch }
                      : o,
                  ),
                  gesture,
                );
              }}
              edit={(rewrite) =>
                doc.commit(
                  doc.current.current.map((o) =>
                    selectedIds.has(o.id) && !o.locked ? rewrite(o) : o,
                  ),
                )
              }
              sticky={(color) => {
                if (
                  doc.commit(
                    doc.current.current.map((o) =>
                      selectedIds.has(o.id) && !o.locked && o.kind === 'sticky'
                        ? { ...o, color }
                        : o,
                    ),
                  )
                )
                  setDock({ sticky: color });
              }}
              tidy={commands.tidy}
              layoutCount={layoutCount}
              arrange={commands.arrange}
              cropping={!!cropping && cropping.id === single?.id}
              crop={(on) => setEditing(on && single ? single.id : null)}
              replaceImage={() => single && pickImage(single.id)}
              openDxf={() => setSourceId(single?.dxfSource?.id)}
              openGraded={() => setGradedSource(single?.dxfSource)}
              loadingGraded={!!gradedSource}
              cells={tableCells}
              wrap={commands.wrap}
              sortStickies={commands.sort}
              section={
                single?.kind === 'section'
                  ? {
                      rename: () => startEditing(single.id),
                      toggleHidden: () =>
                        changeSelected({ contentsHidden: !single.contentsHidden || undefined }),
                      lock: (scope) => commands.lockSection(single, scope),
                      locked: !single.locked
                        ? null
                        : doc.objects.some((o) => o.sectionId === single.id && !o.locked)
                          ? 'background'
                          : 'all',
                      fit: doc.objects.some((o) => o.sectionId === single.id)
                        ? () => commands.fitSection(single)
                        : undefined,
                    }
                  : undefined
              }
            />
          </div>
        )}
      {!doc.unsaved && saved}
      {finding && (
        <BoardFind
          items={doc.objects}
          writable={writable}
          commit={doc.commit}
          close={() => setFinding(false)}
          reveal={({ item, cell }) => {
            select([item.id]);
            const rect = cell ? cellRect(item, cell) : item;
            cam.reveal(rect);
            if (cell && writable && !item.locked) {
              setTableEntry({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
              startEditing(item.id);
            }
          }}
        />
      )}
      <ToolDock
        hiddenTray={hiddenTray}
        setHiddenTray={setHiddenTray}
        onInteract={() => {
          if (editing) {
            (document.activeElement as HTMLElement | null)?.blur();
            setEditing(null);
            setEmptyText(undefined);
          }
          if (picked.length) select([]);
          gesture.dismissActions();
        }}
        drag={dragTool.bind}
        writable={writable}
        tool={cam.tool}
        onTool={(t) => {
          setStampPanel(false);
          setActions(false);
          cam.setTool(t);
          viewport.current?.focus();
        }}
        style={dock}
        setStyle={setDock}
        onActions={() => {
          setStampPanel(false);
          setActions((open) => !open);
        }}
        actionsOpen={actions && writable}
        stampPanel={stampPanel}
        onStampPanel={setStampPanel}
        above={
          actions &&
          writable && (
            <BoardActions
              commands={paletteCommands()}
              close={() => setActions(false)}
              recent={recentActions}
              remember={(label) =>
                setRecentActions((names) =>
                  [label, ...names.filter((n) => n !== label)].slice(0, 3),
                )
              }
              create={(kind, shape) => {
                // Into the selected section's middle, as FigJam does; else the view's.
                const center =
                  single && (single.kind === 'section' || kind === 'comment')
                    ? { x: single.x + single.width / 2, y: single.y + single.height / 2 }
                    : viewCenter();
                place(kind, center, shape, true);
              }}
              use={(tool, shape) => {
                viewport.current?.focus();
                cam.setTool(tool);
                if (shape) setShapeChoice(shape);
              }}
            />
          )
        }
      >
        <InsertMenu
          writable={writable}
          mindmap={() => place('mindmap', viewCenter(), undefined, true)}
          code={() => place('code', viewCenter(), undefined, true)}
          timer={() => place('timer', viewCenter(), undefined, true)}
          media={() => pickImage()}
          library={() => setLibrary({ refs: [], items: [] })}
          link={(href) => {
            const item = createObject('link', viewCenter(), author);
            insert({
              ...item,
              x: item.x - item.width / 2,
              y: item.y - item.height / 2,
              text: href,
            });
          }}
        />
      </ToolDock>
      {doc.objects.length > 0 &&
        !visibleObjects.some((item) => intersects(item.rotation ? outline(item) : item, view)) &&
        cam.size.width > 0 && (
          <Button
            type='button'
            variant='secondary'
            className='absolute top-1/2 left-1/2 min-h-11 -translate-x-1/2 -translate-y-1/2'
            onClick={cam.fit}
          >
            Show all objects
          </Button>
        )}
      {!inlineZoom && zoomControl}
    </div>
  );
  return (
    <>
      {doc.unsaved && (
        <div
          role='alert'
          className='flex shrink-0 items-center justify-center gap-2 border border-borderColor bg-bgColor p-1 text-small'
        >
          <span className='px-1 text-error'>
            {doc.memoryOnly
              ? 'Unsaved · keep this tab open'
              : doc.conflict
                ? 'Board changed · unsaved draft'
                : 'Unsaved draft in this tab'}
          </span>
          {!doc.conflict && (
            <Button size='sm' variant='secondary' onClick={doc.retry}>
              retry
            </Button>
          )}
          <Button
            size='sm'
            variant='main'
            className='shrink-0'
            onClick={async () => {
              const id = await doc.saveCopy();
              if (id) navigate(generatePath(ROUTES.whiteboard, { id }));
            }}
          >
            save a copy
          </Button>
        </div>
      )}
      {canvas}
      {jam.view}
    </>
  );
}

const tableDefaultsFor = () => tableFor(0, 0);

/** FigJam's table ghost: grey cells under the pointer, and the hint until the drag starts. */
function TableGhost({
  rect,
  table,
  zoom,
  hint,
}: {
  rect: Rect;
  table: NonNullable<BoardObject['table']>;
  zoom: number;
  hint: boolean;
}) {
  let x = rect.x,
    y = rect.y;
  const rules = [
    ...table.widths.slice(0, -1).map((w) => `M${(x += w)} ${rect.y}v${rect.height}`),
    ...table.heights.slice(0, -1).map((h) => `M${rect.x} ${(y += h)}h${rect.width}`),
  ].join('');
  return (
    <g pointerEvents='none'>
      <rect {...rect} className='fill-borderColor opacity-80' />
      <path d={rules} className='stroke-bgColor' vectorEffect='non-scaling-stroke' />
      {hint && (
        <g transform={`translate(${rect.x} ${rect.y + rect.height + 8 / zoom}) scale(${1 / zoom})`}>
          <rect width={168} height={22} className='fill-borderColor' />
          <text x={84} y={15} textAnchor='middle' className='fill-textColor text-small'>
            Click and drag to set size
          </text>
        </g>
      )}
    </g>
  );
}
