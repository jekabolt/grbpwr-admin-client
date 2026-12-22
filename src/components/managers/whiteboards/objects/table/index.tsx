import type { TableData } from '../../model/objects';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Input } from 'ui';
import type { BoardObject } from '../../model/objects';

type Cell = [number, number];

export function TableGrid({
  item,
  edit,
  save,
  close,
}: {
  item: BoardObject;
  edit?: boolean;
  save?: (table: TableData) => void;
  close?: () => void;
}) {
  const table = item.table!;
  const [cell, setCell] = useState<Cell>([0, 0]),
    [anchor, setAnchor] = useState<Cell>([0, 0]);
  const [writing, write] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const [row, col] = cell;
  const rows = table.cells.length,
    cols = table.widths.length;
  const choose = (r: number, c: number, extend = false) => {
    const next: Cell = [Math.max(0, Math.min(rows - 1, r)), Math.max(0, Math.min(cols - 1, c))];
    setCell(next);
    if (!extend) setAnchor(next);
    write(false);
  };
  useLayoutEffect(() => {
    if (edit && !writing) grid.current?.focus();
  }, [edit, writing]);
  const marked = (r: number, c: number) =>
    r >= Math.min(row, anchor[0]) &&
    r <= Math.max(row, anchor[0]) &&
    c >= Math.min(col, anchor[1]) &&
    c <= Math.max(col, anchor[1]);
  function key(e: KeyboardEvent) {
    if (!edit || !save) return;
    const mod = e.ctrlKey || e.metaKey;
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
      dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (writing) write(false);
      else close?.();
      return;
    }
    if (writing && e.key !== 'Tab' && e.key !== 'Enter') return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const n = Math.max(0, Math.min(rows * cols - 1, row * cols + col + (e.shiftKey ? -1 : 1)));
      choose(Math.floor(n / cols), n % cols);
      return;
    }
    if (e.altKey && (e.key === 'Enter' || e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      e.preventDefault();
      const next = structuredClone(table);
      if (e.key === 'Enter') {
        const index = row + (e.shiftKey ? 0 : 1);
        next.cells.splice(index, 0, Array(cols).fill(''));
        next.heights.splice(index, 0, 40);
        setCell([index, col]);
        setAnchor([index, col]);
      } else {
        const index = col + Number(e.code === 'BracketRight');
        next.cells.forEach((r) => r.splice(index, 0, ''));
        next.widths.splice(index, 0, 100);
        setCell([row, index]);
        setAnchor([row, index]);
      }
      write(false);
      save(next);
      return;
    }
    if (dx || dy) {
      e.preventDefault();
      if (e.altKey) {
        const next = structuredClone(table),
          step = e.shiftKey ? 10 : 1;
        if (dx) next.widths[col] = Math.max(24, next.widths[col] + dx * step);
        else next.heights[row] = Math.max(20, next.heights[row] + dy * step);
        save(next);
      } else if (mod && e.shiftKey) {
        const next = structuredClone(table);
        if (dy && Math.abs(anchor[1] - col) === cols - 1 && row + dy >= 0 && row + dy < rows) {
          [next.cells[row], next.cells[row + dy]] = [next.cells[row + dy], next.cells[row]];
          [next.heights[row], next.heights[row + dy]] = [next.heights[row + dy], next.heights[row]];
          setCell([row + dy, col]);
          setAnchor([row + dy, anchor[1]]);
        } else if (
          dx &&
          Math.abs(anchor[0] - row) === rows - 1 &&
          col + dx >= 0 &&
          col + dx < cols
        ) {
          next.cells.forEach((r) => {
            [r[col], r[col + dx]] = [r[col + dx], r[col]];
          });
          [next.widths[col], next.widths[col + dx]] = [next.widths[col + dx], next.widths[col]];
          setCell([row, col + dx]);
          setAnchor([anchor[0], col + dx]);
        } else return;
        save(next);
      } else if (mod) {
        if (dx) {
          setAnchor([row, 0]);
          setCell([row, cols - 1]);
        } else {
          setAnchor([0, col]);
          setCell([rows - 1, col]);
        }
      } else choose(row + dy, col + dx, e.shiftKey);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (writing) choose(row + 1, col);
      else write(true);
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      save({
        ...table,
        cells: table.cells.map((r, y) => r.map((v, x) => (marked(y, x) ? '' : v))),
      });
    }
  }
  return (
    <div
      ref={grid}
      role='grid'
      aria-label='Table cells'
      tabIndex={edit ? 0 : -1}
      // FigJam: hairline rules, a rounded outer edge; the gap shows the line colour.
      className='grid h-full gap-px overflow-hidden rounded-[8px] border border-(--fj-line) bg-(--fj-line) text-small outline-none'
      style={{
        gridTemplateColumns: table.widths.map((n) => n + 'fr').join(' '),
        gridTemplateRows: table.heights.map((n) => n + 'fr').join(' '),
      }}
      onKeyDown={key}
      onPointerDown={edit ? (e) => e.stopPropagation() : undefined}
    >
      {table.cells.map((r, y) =>
        r.map((v, x) => (
          <div
            key={y + '-' + x}
            role='gridcell'
            aria-selected={!!edit && marked(y, x)}
            className='overflow-hidden bg-(--fj-surface) p-2 aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-(--fj-select)'
            onClick={
              edit
                ? (e) => {
                    if (!writing || row !== y || col !== x) choose(y, x, e.shiftKey);
                  }
                : undefined
            }
            onDoubleClick={edit ? () => write(true) : undefined}
          >
            {edit && writing && row === y && col === x ? (
              <Input
                autoFocus
                name='cell'
                aria-label='Cell text'
                value={v}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  save?.({
                    ...table,
                    cells: table.cells.map((r, i) =>
                      i === y ? r.map((s, j) => (j === x ? e.target.value : s)) : r,
                    ),
                  })
                }
              />
            ) : (
              v
            )}
          </div>
        )),
      )}
    </div>
  );
}

import { Frame, type ViewProps } from '../frame';
export function TableView(props: ViewProps) {
  const { item, editing } = props;
  return (
    <Frame {...props}>
      {!editing && item.table && (
        <foreignObject width={item.width} height={item.height} pointerEvents='none'>
          <TableGrid item={item} />
        </foreignObject>
      )}
    </Frame>
  );
}
