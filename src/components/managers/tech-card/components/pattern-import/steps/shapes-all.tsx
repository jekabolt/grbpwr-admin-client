// Item (d), pieces-shape-all-mockup.html (coordinator for the owner, 7 Dec): every open size that
// can take its shape from a neighbour size, in one list — worst first (most millimetres with no
// print under the prediction), each with its picture and its measures, ticked; the operator
// unticks what they would not cut and takes the rest with one button, undone with one button.
// Nothing is unticked by the program: there is no rule for «too much red». The edits are the
// existing `shape-from` confirmations, one per size, given together.
import { useMemo, useState } from 'react';
import { Button, CheckboxCommon, GroupLabel, Text } from 'ui';
import type { PieceEdit, PtMm } from 'lib/pattern-import/types';
import {
  shapeFromEdit,
  shapeFromPrediction,
  type ShapeMeasure,
} from 'lib/pattern-import/pieces/shape-from';
import { SHEET_INK } from '../sheet-viewport';
import { plural } from '../stages';
import type { LeftItem } from './pieces-left';

export type ShapeRow = { it: LeftItem; pred: PtMm[]; m: ShapeMeasure };

const length = (mm: number) =>
  mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.round(mm)} mm`;

/** The rows, worst first: most no-print millimetres, then most run along another size. */
export function shapeRows(
  items: readonly LeftItem[],
  measure: (it: LeftItem, pred: PtMm[]) => ShapeMeasure,
): ShapeRow[] {
  return items
    .flatMap((it) => {
      const pred = shapeFromPrediction(it.candidate);
      return pred && it.candidate.gradeHint ? [{ it, pred, m: measure(it, pred) }] : [];
    })
    .sort(
      (a, b) =>
        b.m.noPrintMm - a.m.noPrintMm ||
        Math.max(0, ...b.m.onOther.map((o) => o.mm)) - Math.max(0, ...a.m.onOther.map((o) => o.mm)),
    );
}

/** The prediction, small: blue, its no-print stretches red, in its own box. */
function Thumb({ row }: { row: ShapeRow }) {
  const xs = row.pred.map((p) => p.x);
  const ys = row.pred.map((p) => p.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const w = Math.max(1, Math.max(...xs) - x0);
  const h = Math.max(1, Math.max(...ys) - y0);
  const k = Math.max(w, h) / 100;
  const pts = (ps: readonly PtMm[]) => ps.map((p) => `${p.x},${-p.y}`).join(' ');
  return (
    <svg
      viewBox={`${x0 - 4 * k} ${-(y0 + h) - 4 * k} ${w + 8 * k} ${h + 8 * k}`}
      className='size-16 shrink-0 border border-hairline bg-bgColor'
      aria-hidden
    >
      <polygon points={pts(row.pred)} fill='none' stroke={SHEET_INK.blue} strokeWidth={1.5 * k} />
      {row.m.noPrint.map((s, i) => (
        <polyline key={i} points={pts(s)} fill='none' stroke={SHEET_INK.red} strokeWidth={4 * k} />
      ))}
    </svg>
  );
}

export function ShapesAll({
  items,
  measure,
  version,
  edits,
  busy,
  nameOf,
  labelOf,
  current,
  onShow,
  onTake,
  onUndo,
  onClose,
  leftCount,
}: {
  items: readonly LeftItem[];
  measure: (it: LeftItem, pred: PtMm[]) => ShapeMeasure;
  /** What the rows are measured from (the step's pieces): they are measured again when it changes. */
  version: unknown;
  edits: readonly PieceEdit[];
  busy: boolean;
  nameOf: (seed: number) => string;
  labelOf: (rank: number) => string;
  /** The row shown on the sheet. */
  current: string | null;
  onShow: (row: ShapeRow) => void;
  onTake: (edits: PieceEdit[]) => void;
  /** Takes back exactly `taken` (the edits the one button gave). */
  onUndo: (taken: readonly PieceEdit[]) => void;
  onClose: () => void;
  /** The sizes still left on the step, for «left on this step». */
  leftCount: number;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => shapeRows(items, measure), [version]);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [taken, setTaken] = useState<readonly PieceEdit[] | null>(null);
  const ticked = useMemo(() => rows.filter((r) => !off.has(r.it.key)), [rows, off]);
  // the batch is still in the edits: its undo is offered; once taken back, the list comes again
  const still = taken && taken.every((e) => edits.includes(e)) ? taken : null;
  const sizeOf = (r: ShapeRow) =>
    `${nameOf(r.it.family.seed)} · size ${labelOf(r.it.candidate.rank)}`;
  if (still)
    return (
      <span className='flex flex-col gap-2 px-2 py-2' data-testid='shapes-all-done'>
        <GroupLabel>done</GroupLabel>
        <Text size='micro' component='p' role='status'>
          <span className='font-bold text-success'>Taken ✓ </span>
          {`${plural(still.length, 'size')} took the shape of a neighbour size.`}
        </Text>
        <Text size='micro' component='p'>
          {leftCount
            ? `${plural(leftCount, 'size')} left on this step.`
            : 'Nothing is left on this step.'}
        </Text>
        <span className='flex items-center gap-3'>
          <Button
            variant='underline'
            size='xs'
            disabled={busy}
            data-testid='shapes-all-undo'
            onClick={() => {
              onUndo(still);
              setTaken(null);
            }}
          >
            Undo: all shapes taken at once
          </Button>
          <Button variant='underline' size='xs' data-testid='shapes-all-close' onClick={onClose}>
            back to the list
          </Button>
        </span>
      </span>
    );
  return (
    <span className='flex flex-col gap-2 px-2 py-1' data-testid='shapes-all'>
      <span className='flex items-baseline justify-between gap-2'>
        <GroupLabel>shapes from neighbour sizes</GroupLabel>
        <Text size='micro' variant='label' component='span'>
          {`${ticked.length} of ${rows.length} ticked`}
        </Text>
      </span>
      <Text size='micro' component='p'>
        A prediction from the neighbour sizes, not read from the size&apos;s own line. Worst first:
        red is no print under it. Untick what you would not cut.
      </Text>
      <ul className='flex flex-col divide-y divide-hairline'>
        {rows.map((r) => {
          const on = !off.has(r.it.key);
          const other = r.m.onOther.slice().sort((a, b) => b.mm - a.mm)[0];
          const from = r.it.candidate.gradeHint!.from.map(labelOf).join(' and ');
          return (
            <li
              key={r.it.key}
              className={`flex items-start gap-2 py-1.5 ${current === r.it.key ? 'bg-pageBg' : ''} ${on ? '' : 'opacity-50'}`}
              data-testid='shapes-all-row'
              data-left-key={r.it.key}
            >
              <CheckboxCommon
                name={`shape-${r.it.key}`}
                className='mt-1'
                checked={on}
                aria-label={`take the shape for ${sizeOf(r)}`}
                onChange={() =>
                  setOff((s) => {
                    const n = new Set(s);
                    if (n.has(r.it.key)) n.delete(r.it.key);
                    else n.add(r.it.key);
                    return n;
                  })
                }
              />
              <Button
                variant='simpleReverse'
                className='flex h-auto min-w-0 flex-1 items-start justify-start gap-2 whitespace-normal p-0 text-left normal-case'
                onClick={() => onShow(r)}
              >
                <Thumb row={r} />
                <span className='flex min-w-0 flex-col'>
                  <Text size='micro' component='span' className='font-bold'>
                    {`${sizeOf(r)} — from size ${from}`}
                  </Text>
                  <Text size='micro' variant='label' component='span'>
                    {`on print ${Math.round((100 * r.m.onPrintMm) / Math.max(1, r.m.lengthMm))} % of ${length(r.m.lengthMm)}`}
                  </Text>
                  <Text
                    size='micro'
                    component='span'
                    className={r.m.noPrintMm > 0 ? 'text-error' : 'text-labelColor'}
                  >
                    {`no print under it: ${Math.round(r.m.noPrintMm)} mm`}
                  </Text>
                  {other && (
                    <Text size='micro' variant='label' component='span'>
                      {`runs on size ${labelOf(other.rank)} for ${length(other.mm)}`}
                    </Text>
                  )}
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        variant='main'
        size='lg'
        className='w-full !text-left'
        disabled={busy || !ticked.length}
        data-testid='shapes-all-take'
        onClick={() => {
          const es = ticked.flatMap((r) => {
            const e = shapeFromEdit(r.it.candidate, r.m);
            return e ? [e] : [];
          });
          if (!es.length) return;
          setTaken(es);
          onTake(es);
        }}
      >
        <span className='block uppercase'>{`Use the shape for ${plural(ticked.length, 'size')}`}</span>
        {rows.length > ticked.length && (
          <span className='block normal-case opacity-70'>
            {`${rows.length - ticked.length} left for you to close by the printed line`}
          </span>
        )}
      </Button>
      <span className='flex items-center gap-3'>
        <Button variant='underline' size='xs' onClick={() => setOff(new Set())}>
          Tick all
        </Button>
        <Button
          variant='underline'
          size='xs'
          onClick={() => setOff(new Set(rows.map((r) => r.it.key)))}
        >
          Untick all
        </Button>
        <Button variant='underline' size='xs' data-testid='shapes-all-close' onClick={onClose}>
          back to the list
        </Button>
      </span>
    </span>
  );
}
