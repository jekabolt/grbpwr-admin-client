import {
  type CSSProperties,
  useLayoutEffect,
  useImperativeHandle,
  type Ref,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { cn } from 'lib/utility';
import { Button, Textarea } from 'ui';
import { Frame, type ViewProps } from '../frame';
import type { Point } from '../../model/camera';
import { boardPaints, type BoardObject, type TableData } from '../../model/objects';
import {
  clearArea,
  cover,
  insertColumns,
  insertRows,
  moveColumn,
  moveRow,
  parseDelimited,
  paste,
  removeColumns,
  removeRows,
  resizeColumn,
  resizeRow,
  spanAt,
  toDelimited,
  hasMerge,
  toggleMerge,
  type Area,
} from '../../model/table';
import { BoardMenu, type MenuAnchor, type MenuEntry } from '../../editor/board-menu';

// Double-click enters a table. Drag the selected row or column by its grip.
// Table actions exposes the same line commands as the context menu on touch.

type Cell = [number, number];
type Lines = { axis: 'row' | 'col'; picked: number[] };

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const edges = (sizes: number[], scale: number) =>
  sizes.reduce<number[]>((acc, s) => [...acc, acc[acc.length - 1] + s * scale], [0]);
const areaOf = (a: Cell, b: Cell): Area => ({
  top: Math.min(a[0], b[0]),
  left: Math.min(a[1], b[1]),
  bottom: Math.max(a[0], b[0]),
  right: Math.max(a[1], b[1]),
});
/** The rail the pills and insert dots sit on, centred on one line outside the table (screen px). */
const RAIL = -14;
const range = (a: number, b: number) =>
  Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);

/** The cells: shared by the board view and the editor so both draw the same thing. */
function Cells({
  table,
  width,
  height,
  fontSize,
  hide,
}: {
  table: TableData;
  width: number;
  height: number;
  fontSize?: number;
  /** The cell being written: its text lives in the editor's field instead. */
  hide?: Cell;
}) {
  const sx = width / sum(table.widths),
    sy = height / sum(table.heights);
  return (
    <div
      className='grid h-full overflow-hidden bg-borderColor text-reading leading-snug text-textColor'
      style={{
        fontSize,
        gridTemplateColumns: table.widths.map((w) => `${w * sx}px`).join(' '),
        gridTemplateRows: table.heights.map((h) => `${h * sy}px`).join(' '),
      }}
    >
      {table.cells.flatMap((row, r) =>
        row.map((text, c) => {
          const span = spanAt(table, r, c);
          if (span && (span.row !== r || span.col !== c)) return null;
          return (
            <div
              key={`${r}-${c}`}
              data-cell={`${r},${c}`}
              className={cn(
                'overflow-hidden border-b border-r border-borderColor px-4 py-3 break-words whitespace-pre-wrap',
                !r && 'border-t',
                !c && 'border-l',
              )}
              style={{
                gridRow: `${r + 1} / span ${span?.rows ?? 1}`,
                gridColumn: `${c + 1} / span ${span?.cols ?? 1}`,
                backgroundColor: table.fills?.[r]?.[c] || boardPaints.White,
              }}
            >
              {hide && hide[0] === r && hide[1] === c ? '' : text}
            </div>
          );
        }),
      )}
    </div>
  );
}

export function TableView(props: ViewProps) {
  const { item, editing } = props;
  return (
    <Frame {...props}>
      {!editing && item.table && (
        <foreignObject width={item.width} height={item.height} pointerEvents='none'>
          <Cells
            table={item.table}
            width={item.width}
            height={item.height}
            fontSize={item.fontSize}
          />
        </foreignObject>
      )}
    </Frame>
  );
}

export function TableEditor({
  item: source,
  zoom,
  at,
  cancelRef,
  onGrow,
  save,
  close,
  report,
  menuRef,
  undo,
}: {
  undo: (redo: boolean) => void;
  cancelRef: Ref<() => void>;
  onGrow: (item: BoardObject) => void;
  menuRef?: Ref<(at: MenuAnchor) => void>;
  item: BoardObject;
  zoom: number;
  /** Where the double-click that opened the table landed, in board units. */
  at?: Point;
  save: (table: TableData) => void;
  close: () => void;
  /** Tells the board which cells are chosen, for the toolbar's colour and merge. */
  report: (area: Area) => void;
}) {
  // Keep resize previews out of storage and history until the initiating pointer lifts.
  const [preview, setPreview] = useState<TableData | null>(null);
  const base = source.table!;
  const table = preview ?? base;
  const sx = source.width / sum(base.widths),
    sy = source.height / sum(base.heights);
  const item = preview
    ? { ...source, width: sx * sum(table.widths), height: sy * sum(table.heights) }
    : source;
  const rows = table.heights.length,
    cols = table.widths.length;
  const xs = edges(table.widths, sx),
    ys = edges(table.heights, sy);
  const u = 1 / zoom;
  const cellAt = (p: Point): Cell => [
    Math.max(0, Math.min(rows - 1, ys.findIndex((y) => y > p.y - item.y) - 1)),
    Math.max(0, Math.min(cols - 1, xs.findIndex((x) => x > p.x - item.x) - 1)),
  ];
  const start = at ? cellAt(at) : ([0, 0] as Cell);
  const [focus, setFocus] = useState<Cell>(start);
  const [anchor, setAnchor] = useState<Cell>(start);
  const [lines, setLines] = useState<Lines | null>(null);
  const [writing, setWriting] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  useImperativeHandle(
    menuRef,
    () => (at: MenuAnchor) =>
      setMenu((prev) => (at.trigger && prev?.trigger === at.trigger ? null : at)),
    [],
  );
  const touch = useMediaQuery('(pointer: coarse)');
  const [hoverInsert, setHoverInsert] = useState<{ axis: 'row' | 'col'; at: number } | null>(null);
  const [drop, setDrop] = useState<{ axis: 'row' | 'col'; at: number; from: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    target?: number;
    resized?: TableData;
    kind: 'resize' | 'move';
    axis: 'row' | 'col';
    index: number;
    from: number;
    size: number;
    moved: boolean;
    additive: boolean;
  } | null>(null);

  const clampCell = (c: Cell, data = table): Cell => [
    Math.max(0, Math.min(data.heights.length - 1, c[0])),
    Math.max(0, Math.min(data.widths.length - 1, c[1])),
  ];
  const [r, c] = clampCell(focus);
  const area: Area = lines
    ? lines.axis === 'row'
      ? {
          top: Math.min(...lines.picked),
          bottom: Math.max(...lines.picked),
          left: 0,
          right: cols - 1,
        }
      : {
          left: Math.min(...lines.picked),
          right: Math.max(...lines.picked),
          top: 0,
          bottom: rows - 1,
        }
    : cover(table, areaOf(clampCell(anchor), [r, c]));
  const areaKey = JSON.stringify(area);
  useLayoutEffect(() => report(JSON.parse(areaKey)), [areaKey, report]);
  useLayoutEffect(() => {
    if (!writing) root.current?.focus();
  }, [writing]);

  function choose(next: Cell, extend = false, data = table) {
    const cell = clampCell(next, data);
    setFocus(cell);
    if (!extend) setAnchor(cell);
    setLines(null);
    setWriting(false);
  }
  function pickLine(axis: 'row' | 'col', index: number, shift: boolean, toggle: boolean) {
    const last = lines?.axis === axis ? lines.picked : [];
    const picked = toggle
      ? last.includes(index)
        ? last.filter((i) => i !== index)
        : [...last, index]
      : shift && last.length
        ? range(last[0], index)
        : [index];
    if (!picked.length) return;
    setLines({ axis, picked });
    setFocus(axis === 'row' ? [index, c] : [r, index]);
    setWriting(false);
    root.current?.focus();
  }
  function commit(next: TableData, cell?: Cell) {
    save(next);
    if (cell) choose(cell, false, next);
  }

  // Line commands: the menu, the keys and the dots all come here.
  const insertLine = (axis: 'row' | 'col', index: number) =>
    axis === 'row'
      ? commit(insertRows(table, index), [index, c])
      : commit(insertColumns(table, index), [r, index]);
  const removeLines = (axis: 'row' | 'col', picked: number[]) =>
    axis === 'row'
      ? commit(removeRows(table, picked), [Math.min(...picked, rows - 2), c])
      : commit(removeColumns(table, picked), [r, Math.min(...picked, cols - 2)]);
  function moveLine(axis: 'row' | 'col', from: number, to: number) {
    if (to < 0 || to >= (axis === 'row' ? rows : cols) || from === to) return;
    save(axis === 'row' ? moveRow(table, from, to) : moveColumn(table, from, to));
    setLines({ axis, picked: [to] });
    setFocus(axis === 'row' ? [to, c] : [r, to]);
  }
  const merged = hasMerge(table, area);
  const single = area.top === area.bottom && area.left === area.right;
  const switchMerge = () => commit(toggleMerge(table, area), [area.top, area.left]);

  function writeCell(text: string, field?: HTMLTextAreaElement) {
    const span = spanAt(table, r, c);
    const [top, left] = span ? [span.row, span.col] : [r, c];
    const bottom = top + (span?.rows ?? 1) - 1;
    let next = structuredClone(table);
    next.cells[top][left] = text;
    // FigJam grows the row to the text: the field reports how tall the text wants to be.
    if (field) {
      const have = ys[bottom + 1] - ys[top];
      // A touch editor can be wider than the cell. Measure at the document
      // width so changing the zoom never changes the saved row height.
      const { width, height } = field.style;
      const scroll = field.scrollTop;
      if (touch) {
        field.style.width = xs[left + (span?.cols ?? 1)] - xs[left] + 'px';
        field.style.height = '0px';
      }
      const want = field.scrollHeight;
      if (touch) {
        field.style.width = width;
        field.style.height = height;
        field.scrollTop = scroll;
      }
      if (want > have + 1)
        next = resizeRow(next, bottom, next.heights[bottom] + (want - have) / sy);
    }
    save(next);
    if (touch && next.heights[bottom] > table.heights[bottom])
      onGrow({ ...item, height: sy * sum(next.heights) });
  }

  function key(e: KeyboardEvent<HTMLDivElement>) {
    e.stopPropagation();
    const mod = e.metaKey || e.ctrlKey;
    if (writing) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setWriting(false);
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
      }
      return;
    }
    if (mod && !e.altKey && e.code === 'KeyZ') {
      e.preventDefault();
      // A restored table can have fewer lines. Keep only the clamped cell focus.
      setLines(null);
      undo(e.shiftKey);
      return;
    }
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
      dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (lines) setLines(null);
      else close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.altKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      e.preventDefault();
      const after = e.code === 'BracketRight';
      if (lines?.axis === 'row') insertLine('row', after ? area.bottom + 1 : area.top);
      else insertLine('col', after ? area.right + 1 : area.left);
    } else if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      insertLine('row', e.shiftKey ? area.top : area.bottom + 1);
    } else if (e.altKey && e.code === 'KeyM') {
      e.preventDefault();
      switchMerge();
    } else if (dx || dy) {
      e.preventDefault();
      if (e.altKey && lines) {
        const from = lines.picked[0];
        moveLine(lines.axis, from, from + (lines.axis === 'row' ? dy : dx));
      } else choose([r + dy, c + dx], e.shiftKey);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (lines) removeLines(lines.axis, lines.picked);
      else save(clearArea(table, area));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setLines(null);
      setWriting(true);
    } else if (e.key.length === 1 && !mod && !e.altKey) {
      // Typing on a chosen cell writes over it, as in a spreadsheet.
      e.preventDefault();
      setLines(null);
      writeCell(e.key);
      setWriting(true);
    }
  }
  function step(by: number) {
    let n = r * cols + c;
    // Skip the cells hidden under a merge.
    do n = Math.max(0, Math.min(rows * cols - 1, n + by));
    while (
      n > 0 &&
      n < rows * cols - 1 &&
      (() => {
        const s = spanAt(table, Math.floor(n / cols), n % cols);
        return s && (s.row !== Math.floor(n / cols) || s.col !== n % cols);
      })()
    );
    choose([Math.floor(n / cols), n % cols]);
  }

  function onCopy(e: ClipboardEvent<HTMLDivElement>) {
    if (writing) return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData('text/plain', toDelimited(table, area));
    if (e.type === 'cut') save(clearArea(table, area));
  }
  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    if (writing) return;
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    e.stopPropagation();
    if (!text) return;
    const block = parseDelimited(text);
    commit(paste(table, area.top, area.left, block), [area.top, area.left]);
    setAnchor([
      area.top + block.length - 1,
      area.left + Math.max(...block.map((b) => b.length)) - 1,
    ]);
  }

  // Pointer work on the chrome: pills select or drag a line, rules resize.
  function grab(
    e: PointerEvent<HTMLElement>,
    kind: 'resize' | 'move',
    axis: 'row' | 'col',
    index: number,
  ) {
    e.stopPropagation();
    e.preventDefault();
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      kind,
      axis,
      index,
      from: axis === 'row' ? e.clientY : e.clientX,
      size: axis === 'row' ? table.heights[index] : table.widths[index],
      moved: false,
      additive: e.metaKey || e.ctrlKey || e.shiftKey,
    };
    if (kind === 'move') pickLine(axis, index, e.shiftKey, e.metaKey || e.ctrlKey);
  }
  function drift(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const delta = ((d.axis === 'row' ? e.clientY : e.clientX) - d.from) / zoom;
    if (Math.abs(delta) * zoom > (e.pointerType === 'touch' ? 6 : 3)) d.moved = true;
    if (d.kind === 'resize') {
      if (!d.moved) return;
      d.resized =
        d.axis === 'row'
          ? resizeRow(base, d.index, d.size + delta / sy)
          : resizeColumn(base, d.index, d.size + delta / sx);
      setPreview(d.resized);
      return;
    }
    if (!d.moved || d.additive) return;
    const list = d.axis === 'row' ? ys : xs;
    const centre = list[d.index] + (list[d.index + 1] - list[d.index]) / 2 + delta;
    let target = list.findIndex((edge, i) => i > 0 && centre < edge) - 1;
    if (target < 0) target = list.length - 2;
    d.target = target;
    setDrop({ axis: d.axis, at: target, from: d.index });
  }
  function cancelDrag(e?: PointerEvent<HTMLElement>) {
    if (!drag.current || (e && e.pointerId !== drag.current.pointer)) return;
    drag.current = null;
    setPreview(null);
    setDrop(null);
  }
  useImperativeHandle(cancelRef, () => cancelDrag, []);
  function release(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    // A quick flick can finish beyond the last dispatched pointermove.
    drift(e);
    cancelDrag();
    if (d.kind === 'resize' && !d.moved && e.pointerType === 'touch' && root.current) {
      // A tap on the wider touch target still belongs to the underlying cell.
      const bounds = root.current.getBoundingClientRect();
      if (
        e.clientX < bounds.right &&
        e.clientY < bounds.bottom &&
        e.clientX >= bounds.left &&
        e.clientY >= bounds.top
      ) {
        const cell = cellAt({
          x: item.x + (e.clientX - bounds.left) / zoom,
          y: item.y + (e.clientY - bounds.top) / zoom,
        });
        choose(cell, e.shiftKey);
        root.current.focus({ preventScroll: true });
      }
    }
    if (d.target !== undefined) moveLine(d.axis, d.index, d.target);
    if (d.resized) {
      const sizes = d.axis === 'row' ? d.resized.heights : d.resized.widths;
      if (sizes[d.index] !== d.size) save(d.resized);
    }
  }

  const menuItems = (): MenuEntry[] => {
    const axis = lines?.axis;
    const name = axis === 'row' ? 'row' : 'column';
    const first = axis ? Math.min(...lines!.picked) : 0;
    const lineMenu: MenuEntry[] = axis
      ? [
          {
            label: axis === 'row' ? 'Move row up' : 'Move column left',
            run: () => moveLine(axis, first, first - 1),
            disabled: first === 0,
          },
          {
            label: axis === 'row' ? 'Move row down' : 'Move column right',
            run: () => moveLine(axis, first, first + 1),
            disabled: first === (axis === 'row' ? rows : cols) - 1,
          },
          'divider',
          {
            label: axis === 'row' ? 'Add row above' : 'Add column to the left',
            keys: '⌥[',
            run: () => insertLine(axis, axis === 'row' ? area.top : area.left),
          },
          {
            label: axis === 'row' ? 'Add row below' : 'Add column to the right',
            keys: '⌥]',
            run: () => insertLine(axis, (axis === 'row' ? area.bottom : area.right) + 1),
          },
          'divider',
          {
            label: lines!.picked.length > 1 ? `Delete ${name}s` : `Delete ${name}`,
            keys: '⌫',
            run: () => removeLines(axis, lines!.picked),
            disabled: lines!.picked.length >= (axis === 'row' ? rows : cols),
          },
        ]
      : [
          { label: 'Add row above', run: () => insertLine('row', area.top) },
          { label: 'Add row below', keys: '⌥↵', run: () => insertLine('row', area.bottom + 1) },
          { label: 'Add column to the left', keys: '⌥[', run: () => insertLine('col', area.left) },
          {
            label: 'Add column to the right',
            keys: '⌥]',
            run: () => insertLine('col', area.right + 1),
          },
          'divider',
          { label: 'Clear cells', keys: '⌫', run: () => save(clearArea(table, area)) },
        ];
    return [
      ...(!lines ? [{ label: 'Edit cell', run: () => setWriting(true) }, 'divider' as const] : []),
      { label: 'Select row', run: () => pickLine('row', r, false, false) },
      { label: 'Select column', run: () => pickLine('col', c, false, false) },
      'divider',
      ...lineMenu,
      'divider',
      {
        label: merged ? 'Unmerge cells' : 'Merge cells',
        keys: '⌥M',
        run: switchMerge,
        disabled: !merged && single,
      },
    ];
  };

  const editing = spanAt(table, r, c) ?? { row: r, col: c, rows: 1, cols: 1 };
  const box = (a: Area) => ({
    left: xs[a.left],
    top: ys[a.top],
    width: xs[a.right + 1] - xs[a.left],
    height: ys[a.bottom + 1] - ys[a.top],
  });
  const cellBox = box({
    top: editing.row,
    left: editing.col,
    bottom: editing.row + editing.rows - 1,
    right: editing.col + editing.cols - 1,
  });
  // When the grid is fitted to a phone, the active cell can be a few pixels
  // tall. Keep the same native field and magnify only its editing surface.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    const grid = root.current;
    if (!field || !grid || !touch) return;
    const visual = window.visualViewport;
    function placeField() {
      if (!field || !grid) return;
      const canvas = grid.closest('[data-whiteboard-editor]');
      const bounds = grid.getBoundingClientRect();
      const head = canvas?.querySelector('[aria-label="Board"]')?.getBoundingClientRect();
      const dock = canvas?.querySelector('.whiteboard-dock .dock-sticky')?.getBoundingClientRect();
      const top = Math.max(head?.bottom ?? 0, visual?.offsetTop ?? 0) + 8;
      const bottom =
        Math.min(
          dock?.top ?? innerHeight,
          (visual?.offsetTop ?? 0) + (visual?.height ?? innerHeight),
        ) - 8;
      const left = (visual?.offsetLeft ?? 0) + 8;
      const right = left + (visual?.width ?? innerWidth) - 16;
      const targetX = bounds.x + cellBox.left * zoom;
      const targetY = bounds.y + cellBox.top * zoom;
      const scale = Math.min(1, zoom);
      const width = Math.min(right - left, Math.max(120, (cellBox.width * zoom) / scale));
      const height = Math.max(
        44,
        Math.min(160, bottom - Math.max(top, bounds.top), (cellBox.height * zoom) / scale),
      );
      // Let the magnified editor extend past the far edge of a tiny table.
      // Its top and left edges share space with the drag handles.
      const startX = Math.max(left, bounds.left);
      const startY = Math.max(top, bounds.top);
      const beside = bottom - startY < 44 && right - bounds.right >= width + 8;
      const x = beside ? bounds.right + 8 : Math.min(Math.max(startX, targetX), right - width);
      const y = Math.min(Math.max(startY, targetY), bottom - height);
      field.style.width = (width * scale) / zoom + 'px';
      field.style.height = (height * scale) / zoom + 'px';
      field.style.transform = `translate(${(x - targetX) / zoom}px, ${(y - targetY) / zoom}px) scale(${1 / scale})`;
    }
    placeField();
    visual?.addEventListener('resize', placeField);
    visual?.addEventListener('scroll', placeField);
    return () => {
      visual?.removeEventListener('resize', placeField);
      visual?.removeEventListener('scroll', placeField);
    };
  });

  // WebKit can reset scrollTop after measuring a growing row. Follow the
  // insertion point only when the text changes, never during a manual scroll.
  const cellText = table.cells[editing.row][editing.col];
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!touch || !writing || !field || field.selectionStart !== field.selectionEnd) return;
    if (field.selectionEnd === field.value.length) field.scrollTop = field.scrollHeight;
    else if (!field.selectionStart) field.scrollTop = 0;
  }, [touch, writing, cellText, editing.row, editing.col]);

  // The contextual menu handles insertion on touch. Keep one draggable grip per axis
  // so adjacent small cells do not compete for the same tap at low zoom.
  // Keep the middle of even the smallest cell available for text selection.
  const ruleRadius = (points: number[], i: number) => {
    if (!touch || writing) return 4 * u;
    const edge = points[i + 1];
    const adjacent = Math.min(edge - points[i], (points[i + 2] ?? Infinity) - edge);
    return Math.min(12 * u, adjacent / 4);
  };
  const grip = (touch ? 44 : 24) * u;
  const rail = (touch ? -24 : RAIL) * u;
  const pill = (on: boolean) =>
    cn(
      'absolute flex items-center justify-center press:translate-y-0 press:bg-transparent',
      on ? 'text-highlightColor' : 'text-labelColor hover:text-textColor',
    );
  const pickedCols = !touch && lines?.axis === 'col' ? lines.picked : [c];
  const pickedRows = !touch && lines?.axis === 'row' ? lines.picked : [r];

  return (
    <div
      ref={root}
      role='grid'
      aria-label='Table cells'
      aria-rowcount={rows}
      aria-colcount={cols}
      tabIndex={0}
      className='relative outline-none'
      style={{ width: item.width, height: item.height }}
      onPointerMove={drift}
      onPointerUp={release}
      onPointerCancel={cancelDrag}
      onLostPointerCapture={cancelDrag}
      onKeyDown={key}
      onCopy={onCopy}
      onCut={onCopy}
      onPaste={onPaste}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        const cell = (e.target as Element).closest('[data-cell]')?.getAttribute('data-cell');
        if (!cell) return;
        const [cr, cc] = cell.split(',').map(Number) as Cell;
        if (writing && cr === editing.row && cc === editing.col) return;
        choose([cr, cc], e.shiftKey);
        root.current?.focus();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if ((e.target as Element).closest('[data-cell]')) setWriting(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const cell = (e.target as Element).closest('[data-cell]')?.getAttribute('data-cell');
        if (cell && !lines) {
          const [cr, cc] = cell.split(',').map(Number);
          if (cr < area.top || cr > area.bottom || cc < area.left || cc > area.right)
            choose([cr, cc]);
        }
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <Cells
        table={table}
        width={item.width}
        height={item.height}
        fontSize={item.fontSize}
        hide={writing ? [editing.row, editing.col] : undefined}
      />
      {/* The chosen cells: a 2 px frame, lightly tinted when there is more than one. */}
      {!(touch && writing && single) &&
        (lines
          ? lines.picked.map((i) =>
              lines.axis === 'row'
                ? { top: i, bottom: i, left: 0, right: cols - 1 }
                : { left: i, right: i, top: 0, bottom: rows - 1 },
            )
          : [area]
        ).map((a, i) => (
          <div
            key={i}
            aria-hidden
            className={cn(
              'pointer-events-none absolute border-highlightColor',
              !single || lines ? 'bg-highlightColor/8' : undefined,
            )}
            style={{ ...box(a), borderWidth: 2 * u }}
          />
        ))}
      {writing && (
        <Textarea
          ref={fieldRef}
          autoFocus
          autoGrow={false}
          name='table-cell'
          aria-label='Cell text'
          value={cellText}
          onFocus={(e: FocusEvent<HTMLTextAreaElement>) =>
            e.currentTarget.setSelectionRange(
              e.currentTarget.value.length,
              e.currentTarget.value.length,
            )
          }
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => writeCell(e.target.value, e.target)}
          onPointerDown={(e: PointerEvent) => e.stopPropagation()}
          className={cn(
            'absolute min-h-0 resize-none rounded-none border-0 px-4 py-3 text-(length:--cell-text)! leading-snug break-words whitespace-pre-wrap text-textColor outline-none',
            touch
              ? 'z-10 origin-top-left overflow-y-auto overscroll-contain bg-bgColor ring-2 ring-highlightColor'
              : 'overflow-hidden bg-transparent',
          )}
          style={
            {
              left: cellBox.left,
              top: cellBox.top,
              width: touch ? undefined : cellBox.width,
              height: touch ? undefined : cellBox.height,
              // The touch field is laid out for the screen, not the board.
              '--cell-text': !touch && item.fontSize ? `${item.fontSize}px` : 'var(--text-reading)',
            } as CSSProperties
          }
        />
      )}
      {/* Rules you can drag: the inner and outer right/bottom edges of every line. */}
      {xs.slice(1).map((x, i) => (
        <span
          key={`cx${i}`}
          aria-hidden
          className='absolute top-0 h-full cursor-col-resize'
          style={{ left: x - ruleRadius(xs, i), width: 2 * ruleRadius(xs, i) }}
          onPointerDown={(e) => grab(e, 'resize', 'col', i)}
        />
      ))}
      {ys.slice(1).map((y, i) => (
        <span
          key={`ry${i}`}
          aria-hidden
          className='absolute left-0 w-full cursor-row-resize'
          style={{ top: y - ruleRadius(ys, i), height: 2 * ruleRadius(ys, i) }}
          onPointerDown={(e) => grab(e, 'resize', 'row', i)}
        />
      ))}
      {/* Grips above each chosen column and left of each chosen row. */}
      {pickedCols.map((i) => (
        <Button
          key={`pc${i}`}
          aria-label={`Select column ${i + 1}`}
          className={cn(pill(lines?.axis === 'col'), 'cursor-grab')}
          style={{
            left: (xs[i] + xs[i + 1]) / 2 - grip / 2,
            top: rail - grip / 2,
            width: grip,
            height: grip,
          }}
          onPointerDown={(e: PointerEvent<HTMLElement>) => grab(e, 'move', 'col', i)}
        >
          <span className='bg-current' style={{ width: 20 * u, height: 6 * u }} />
        </Button>
      ))}
      {pickedRows.map((i) => (
        <Button
          key={`pr${i}`}
          aria-label={`Select row ${i + 1}`}
          className={cn(pill(lines?.axis === 'row'), 'cursor-grab')}
          style={{
            top: (ys[i] + ys[i + 1]) / 2 - grip / 2,
            left: rail - grip / 2,
            height: grip,
            width: grip,
          }}
          onPointerDown={(e: PointerEvent<HTMLElement>) => grab(e, 'move', 'row', i)}
        >
          <span className='bg-current' style={{ width: 6 * u, height: 20 * u }} />
        </Button>
      ))}
      {/* Insertion controls on the rules beside the chosen cell; hovered, a "+" and the line to come. */}
      {!touch &&
        [
          ...[area.left, area.right + 1].map((at) => ({ axis: 'col' as const, at })),
          ...[area.top, area.bottom + 1].map((at) => ({ axis: 'row' as const, at })),
        ].map(({ axis, at: index }) => {
          const hot = hoverInsert?.axis === axis && hoverInsert.at === index;
          const pos =
            axis === 'col'
              ? { left: xs[index], top: RAIL * u }
              : { top: ys[index], left: RAIL * u };
          const size = 24 * u;
          return (
            <Button
              key={`${axis}${index}`}
              aria-label={axis === 'col' ? `Add column at ${index + 1}` : `Add row at ${index + 1}`}
              className={cn(
                'absolute flex items-center justify-center press:translate-y-0',
                hot ? 'bg-textColor text-bgColor' : 'bg-bgColor text-textColor',
              )}
              style={{
                left: pos.left - size / 2,
                top: pos.top - size / 2,
                width: size,
                height: size,
              }}
              onPointerEnter={() => setHoverInsert({ axis, at: index })}
              onPointerLeave={() => setHoverInsert(null)}
              onPointerDown={(e: PointerEvent) => e.stopPropagation()}
              onClick={() => {
                setHoverInsert(null);
                insertLine(axis, index);
              }}
            >
              {
                <svg aria-hidden viewBox='0 0 10 10' width={10 * u} height={10 * u}>
                  <path d='M5 1v8M1 5h8' stroke='currentColor' strokeWidth='1.5' />
                </svg>
              }
            </Button>
          );
        })}
      {hoverInsert && (
        <span
          aria-hidden
          className='pointer-events-none absolute bg-highlightColor'
          style={
            hoverInsert.axis === 'col'
              ? { left: xs[hoverInsert.at] - u, top: 0, width: 2 * u, height: item.height }
              : { top: ys[hoverInsert.at] - u, left: 0, height: 2 * u, width: item.width }
          }
        />
      )}
      {drop && (
        <span
          aria-hidden
          className='pointer-events-none absolute bg-highlightColor'
          style={
            drop.axis === 'col'
              ? {
                  left: xs[drop.at + (drop.at > drop.from ? 1 : 0)] - u,
                  top: 0,
                  width: 3 * u,
                  height: item.height,
                }
              : {
                  top: ys[drop.at + (drop.at > drop.from ? 1 : 0)] - u,
                  left: 0,
                  height: 3 * u,
                  width: item.width,
                }
          }
        />
      )}
      {menu && (
        <BoardMenu
          at={menu}
          label='Table'
          items={menuItems()}
          close={() => {
            setMenu(null);
            root.current?.focus();
          }}
        />
      )}
    </div>
  );
}
