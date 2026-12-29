// The flat board (owner's plan, 15 Dec, B3; owner 16 Dec: «details + check show the pieces the way
// CLO3D does»): every piece of one size laid out side by side, the way a CLO3D 2D window shows a
// pattern — a calm fill, a readable outline, the grainline and the marks, the piece's name and the
// size it is drawn in. The operator selects a size; a click on a piece
// opens that piece in the step's own view. Other sizes can be shown together, thin and
// grey, nested around the chosen one: the grading is read without switching. An open size has no outline: its printed lines are drawn
// in red with the gap left visible, and it is laid out by those lines.
//
// The layout is the pattern's own orientation (no rotation: the grainline stays where it was
// printed), in shelves left to right, widest first, the shelf width chosen so the board is about as
// wide as it is tall. The slots come from the union of every size of a piece, so switching sizes
// keeps every piece in its place.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PtMm } from 'lib/pattern-import/types';
import { Chip, Text } from 'ui';
import { NativeSelect } from '../ui-bits';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';
import { FlatMarksLayer, type FlatMarks } from './pieces-flat';

/** One piece in one size. `outer` null = the size is open: `lines` are what was printed of it. */
export type FlatShape = {
  outer: readonly PtMm[] | null;
  lines?: readonly (readonly PtMm[])[];
  marks: FlatMarks;
};

export type FlatPiece = {
  key: string;
  /** The name the step's own panel gives this piece. */
  label: string;
  number?: number;
  onFold?: boolean;
  /** Every size of the piece (the slot is their union); `shape(size)` draws one. */
  sizes: readonly string[];
  shape: (size: string) => FlatShape | null;
};

type Box = { x0: number; y0: number; x1: number; y1: number };
const EMPTY: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
const grow = (b: Box, pts: readonly PtMm[]): Box =>
  pts.reduce(
    (o, p) => ({
      x0: Math.min(o.x0, p.x),
      y0: Math.min(o.y0, p.y),
      x1: Math.max(o.x1, p.x),
      y1: Math.max(o.y1, p.y),
    }),
    b,
  );
const pointsOf = (s: FlatShape | null): readonly PtMm[] =>
  s ? (s.outer && s.outer.length >= 3 ? s.outer : (s.lines ?? []).flat()) : [];

type Slot = { piece: FlatPiece; box: Box; x: number; y: number };

/** Shelves, widest piece first; the shelf width makes the board about square. */
function layout(pieces: readonly FlatPiece[]): {
  slots: Slot[];
  w: number;
  h: number;
  gap: number;
} {
  const boxed = pieces.flatMap((piece) => {
    const box = piece.sizes.reduce((b, t) => grow(b, pointsOf(piece.shape(t))), EMPTY);
    return Number.isFinite(box.x0) ? [{ piece, box }] : [];
  });
  if (!boxed.length) return { slots: [], w: 0, h: 0, gap: 0 };
  const wOf = (b: Box) => b.x1 - b.x0;
  const hOf = (b: Box) => b.y1 - b.y0;
  const big = Math.max(...boxed.map((s) => Math.max(wOf(s.box), hOf(s.box))));
  const gap = Math.max(big * 0.12, 20);
  const area = boxed.reduce((a, s) => a + (wOf(s.box) + gap) * (hOf(s.box) + gap), 0);
  const shelf = Math.max(Math.sqrt(area) * 1.15, ...boxed.map((s) => wOf(s.box)));
  const order = [...boxed].sort((a, b) => hOf(b.box) - hOf(a.box));
  const slots: Slot[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let w = 0;
  for (const s of order) {
    if (x > 0 && x + wOf(s.box) > shelf) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    slots.push({ ...s, x, y });
    x += wOf(s.box) + gap;
    w = Math.max(w, x - gap);
    rowH = Math.max(rowH, hOf(s.box));
  }
  return { slots, w, h: y + rowH, gap };
}

export function FlatBoard({
  pieces,
  sizes,
  size,
  onSize,
  onPick,
  highlight,
  onHighlight,
}: {
  highlight?: string | null;
  onHighlight?: (key: string | null) => void;
  pieces: readonly FlatPiece[];
  /** The size chips, in the card's order. */
  sizes: readonly string[];
  size: string;
  onSize: (size: string) => void;
  /** A click on a piece: the step opens it in its own view. */
  onPick?: (key: string) => void;
}) {
  const { slots, w, h, gap } = useMemo(() => layout(pieces), [pieces]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [px, setPx] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const read = () => setPx({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = gap;
  const vbW = w + 2 * pad;
  const vbH = h + 2 * pad;
  // sheet mm per screen pixel (the svg fits the board whole: the larger ratio wins)
  const unit = px.w && px.h ? Math.max(vbW / px.w, vbH / px.h) : vbW / 800;
  const [hover, setHover] = useState<string | null>(null);
  const [nested, setNested] = useState(false);
  const hovered = onHighlight ? highlight : hover;
  const point = onHighlight ?? setHover;
  const focused = pieces.find((piece) => piece.key === hovered);
  const missing = pieces.filter((p) => !slots.some((s) => s.piece === p));

  return (
    <div className='flex min-h-0 flex-1 flex-col gap-2' data-testid='flat-board'>
      <div className='flex shrink-0 flex-wrap items-center gap-2'>
        {sizes.length > 1 && (
          <>
            <label className='flex items-center gap-1 text-micro'>
              Size
              <NativeSelect
                aria-label='Displayed size'
                value={size}
                onChange={onSize}
                options={sizes.map((t) => ({ value: t, label: t }))}
              />
            </label>
            <Chip quiet selected={nested} pressed={nested} onClick={() => setNested(!nested)}>
              {nested ? 'one size' : 'all sizes'}
            </Chip>
          </>
        )}
        <Text size='micro' component='span' className='min-w-0 flex-1 truncate'>
          {focused ? focused.label : onPick ? 'select piece' : ''}
        </Text>
      </div>
      <svg
        ref={svgRef}
        className='min-h-0 w-full flex-1'
        viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
        preserveAspectRatio='xMidYMid meet'
      >
        {slots.map(({ piece, box, x, y }) => {
          const s = piece.sizes.includes(size) ? piece.shape(size) : null;
          const closed = !!s?.outer && s.outer.length >= 3;
          // the piece's box in the slot: sheet y is up, the svg's is down
          const dx = x - box.x0;
          const dy = y + box.y1;
          const visible = nested || !closed ? box : grow(EMPTY, s!.outer!);
          const cx = (visible.x0 + visible.x1) / 2;
          const cy = vy(visible.y0) + Math.min(gap * 0.65, unit * 19);
          const fs = unit * 13;
          const on = hovered === piece.key;
          const available = Math.floor((visible.x1 - visible.x0 + gap * 0.65) / (fs * 0.65));
          const code = piece.label.split(' — ')[0];
          const status = !s ? `No size ${size}` : !closed ? 'Open' : piece.onFold ? 'On fold' : '';
          const label = piece.number ?? piece.label;
          const showStatus = status && String(label).length + 3 + status.length <= available;
          const name = [piece.label, code].find(
            (label) =>
              label !== 'piece ' + piece.number && label.length + 4 + status.length <= available,
          );
          return (
            <g
              key={piece.key}
              transform={`translate(${dx} ${dy})`}
              data-testid='flat-board-piece'
              data-piece={piece.key}
              className={onPick ? 'cursor-pointer' : undefined}
              role={onPick ? 'button' : undefined}
              tabIndex={onPick ? 0 : undefined}
              aria-label={status ? `${piece.label} · ${status}` : piece.label}
              onPointerEnter={() => point(piece.key)}
              onPointerLeave={() => point(null)}
              onFocus={() => point(piece.key)}
              onBlur={() => point(null)}
              onKeyDown={(e) => {
                if (onPick && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onPick(piece.key);
                }
              }}
              onClick={onPick ? () => onPick(piece.key) : undefined}
            >
              {closed ? (
                // the fill alone: the other sizes nest over it, the outline goes on top of them
                <polygon points={ptsAttr(s!.outer!)} fill={on ? SHEET_INK.pick : SHEET_INK.fill} />
              ) : (
                // nothing to fill: the hit area is the piece's slot
                <rect
                  x={box.x0}
                  y={vy(box.y1)}
                  width={box.x1 - box.x0}
                  height={box.y1 - box.y0}
                  fill={on ? SHEET_INK.fill : 'transparent'}
                />
              )}
              {/* every other size of the piece at once, thin: the grading nest */}
              {nested && (
                <g fill='none' pointerEvents='none' data-testid='flat-board-nest'>
                  {piece.sizes
                    .filter((t) => t !== size)
                    .map((t) => {
                      const o = piece.shape(t);
                      if (o?.outer && o.outer.length >= 3)
                        return (
                          <polygon
                            key={t}
                            points={ptsAttr(o.outer)}
                            stroke={SHEET_INK.source}
                            strokeWidth={unit * 0.8}
                            strokeLinejoin='round'
                          />
                        );
                      const ls = (o?.lines ?? []).filter((l) => l.length > 0);
                      return ls.length ? (
                        <path
                          key={t}
                          d={ls
                            .map((l) => 'M' + ptsAttr(l) + (l.length === 1 ? 'h0' : ''))
                            .join('')}
                          stroke={SHEET_INK.red}
                          strokeOpacity={0.45}
                          strokeWidth={unit * 0.8}
                          strokeLinecap='round'
                        />
                      ) : null;
                    })}
                </g>
              )}
              {closed && (
                <polygon
                  points={ptsAttr(s!.outer!)}
                  fill='none'
                  stroke={on ? SHEET_INK.blue : SHEET_INK.ink}
                  strokeWidth={unit * (on ? 2.5 : 1.4)}
                  strokeLinejoin='round'
                  pointerEvents='none'
                />
              )}
              {!closed && s?.lines && s.lines.length > 0 && (
                <path
                  d={s.lines
                    .filter((l) => l.length > 0)
                    .map((l) => 'M' + ptsAttr(l) + (l.length === 1 ? 'h0' : ''))
                    .join('')}
                  fill='none'
                  stroke={SHEET_INK.red}
                  strokeWidth={unit * 1.6}
                  strokeLinecap='round'
                  pointerEvents='none'
                  data-testid='flat-board-open'
                />
              )}
              {closed && <FlatMarksLayer marks={s!.marks} outer={s!.outer!} unit={unit} />}
              <text
                x={cx}
                y={cy}
                textAnchor='middle'
                fontSize={fs}
                fill={SHEET_INK.ink}
                stroke='var(--color-bgColor)'
                strokeWidth={unit * 3}
                paintOrder='stroke'
              >
                <tspan x={cx} fontWeight='bold' fill={on ? SHEET_INK.blue : SHEET_INK.ink}>
                  {label}
                </tspan>
                {piece.number != null && name && <tspan fontSize={fs * 0.85}> · {name}</tspan>}
                {showStatus && (
                  <tspan fontSize={fs * 0.85} fill={closed ? SHEET_INK.blue : SHEET_INK.red}>
                    {' · '}
                    {status}
                  </tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
      {missing.length > 0 && (
        <Text size='micro' variant='label' component='p'>
          Not drawn · {missing.map((p) => p.label).join(', ')}
        </Text>
      )}
    </div>
  );
}
