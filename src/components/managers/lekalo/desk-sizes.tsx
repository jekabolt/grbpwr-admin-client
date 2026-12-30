import { useEffect, useState, type ReactNode } from 'react';
import { pathOf } from 'lib/grade-map/geom';
import { Command } from './contour-controls';
import { coords, mm, type reviewContour } from './contour-review';
import type { DeskState } from './contour-session';
import type { GradeReader } from './hand-grades';
import type { Watch } from './desk-measures';
import { displacement, inspectGrade, type GradeRow } from './desk-grading';

type Shape = GradeRow['shapes'][number];
export type Inspection = {
  shape?: Shape;
  paths?: Shape['base'][];
  size: string;
  id: string;
  fit: number;
};
const length = (pts: Shape['base']) => mm(pathOf(pts, true)?.total ?? 0);
export function GradeInk({
  shape,
  unit,
  size,
  paths,
}: {
  shape: Shape;
  unit: number;
  size: string;
  paths?: Shape['base'][];
}) {
  const delta = displacement(shape);
  return (
    <g
      pointerEvents='none'
      fill='none'
      stroke='var(--color-highlightColor)'
      strokeWidth={unit * 1.5}
    >
      {shape.allowance && (
        <polygon points={coords(shape.allowance)} strokeOpacity={0.45} strokeWidth={unit} />
      )}
      {shape.drawings?.map((p, i) =>
        p.length === 1 ? (
          <circle data-grade-drawing='' key={'dot' + i} cx={p[0]!.x} cy={-p[0]!.y} r={unit * 3} />
        ) : (
          <polyline
            data-grade-drawing=''
            key={'line' + i}
            points={coords(p)}
            strokeWidth={unit * 1.5}
          />
        ),
      )}
      {shape.notches?.map((p, i) => <polyline key={i} points={coords(p)} strokeWidth={unit * 2} />)}
      <polygon
        data-grade-overlay={size}
        points={coords(shape.overlay)}
        strokeDasharray={unit * 5 + ' ' + unit * 3}
      />
      {paths?.map((p, i) => (
        <polyline key={i} points={coords(p)} strokeWidth={unit * 3} stroke='var(--color-error)' />
      ))}
      {delta && (
        <g data-grade-shift={delta.value}>
          <polyline points={coords([delta.from, delta.to])} />
          <circle cx={delta.from.x} cy={-delta.from.y} r={unit * 3} fill='var(--color-bgColor)' />
          <circle
            cx={delta.to.x}
            cy={-delta.to.y}
            r={unit * 4}
            fill='var(--color-highlightColor)'
            stroke='var(--color-bgColor)'
          />
        </g>
      )}
    </g>
  );
}
export type RangeSelection = {
  plan: DeskState['plan'];
  rows: GradeRow[];
  scale: boolean;
  overlay?: GradeRow;
};
export function Sizes({
  state,
  review,
  active,
  sizes,
  pins,
  load,
  previous,
  done,
  close,
  canvas,
  label,
  join,
}: {
  state: DeskState;
  review: ReturnType<typeof reviewContour>;
  active: string;
  sizes: string[];
  pins: Watch[];
  load?: GradeReader;
  previous?: RangeSelection;
  done: (selection: RangeSelection) => void;
  close: () => void;
  canvas: (v: Inspection) => ReactNode;
  label: (id: string) => string;
  join: (seam: string, piece: string) => void;
}) {
  const [rows, set] = useState<GradeRow[]>([]);
  const [scale, mode] = useState(previous?.scale ?? false);
  const [focus, show] = useState(previous?.overlay?.size ?? sizes[0]!);
  const [selected, choose] = useState(previous?.rows.map((r) => r.size) ?? []);
  const [piece, switchPiece] = useState(active);
  const [fit, reset] = useState(0);
  const [cursor, page] = useState(0);
  const [shown, toggle] = useState(true);
  const row = rows.find((v) => v.size === focus),
    chosen = rows.filter((v) => !v.blocked && selected.includes(v.size));
  // Freeze the input for this inspection. Ignore late replies after leaving or changing method.
  useEffect(() => {
    let stop = false;
    set([]);
    void (async () => {
      for (const size of sizes) {
        if (stop) return;
        const result = await inspectGrade(size, state, review, active, load, pins, scale).catch(
          (e): GradeRow => ({ size, shapes: [], warnings: [], notes: [], blocked: String(e) }),
        );
        if (!stop) set((old) => [...old, result]);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    })();
    return () => {
      stop = true;
    };
  }, [state.plan, scale]);
  const pick = (which: boolean) => {
    if (scale !== which) {
      choose([]);
      mode(which);
      page(0);
    }
  };
  const checks = row?.checks ?? [];
  const messages = [
    ...checks.map((c) => (c.existing ? 'Existing · ' : '') + c.label),
    ...(row?.warnings ?? []),
    ...(row?.notes ?? []),
  ];
  const check = checks[cursor];
  const shape = row?.shapes.find((s) => s.id === (check?.pieceId ?? piece)) ?? row?.shapes[0];
  const id = shape?.id ?? active,
    delta = shape && displacement(shape);
  const ready = !!row && selected.every((s) => chosen.some((v) => v.size === s));
  const change = (n: number) => {
    page((cursor + n + messages.length) % messages.length);
    reset((f) => f + 1);
  };
  const save = () =>
    done({ plan: state.plan, rows: chosen, scale, overlay: shown ? row : undefined });
  return (
    <section data-size-canvas='' aria-label='Size range' className='flex min-h-0 flex-1 flex-col'>
      <header className='flex items-center border-b border-borderColor'>
        <Command label='Close sizes' onClick={close}>
          ← Edit
        </Command>
        <div className='flex min-w-0 flex-1 items-center overflow-x-auto'>
          <span className='whitespace-nowrap px-2'>Sizes · {review.size}</span>
          {sizes.map((size) => (
            <Command
              key={size}
              label={'Inspect ' + size}
              pressed={size === focus}
              onClick={() => {
                show(size);
                toggle(true);
                page(0);
                reset((f) => f + 1);
              }}
            >
              <span className='normal-case'>
                {size}
                {chosen.some((r) => r.size === size) ? ' ✓' : ''}
              </span>
            </Command>
          ))}
        </div>
        <Command onClick={() => reset((f) => f + 1)}>Fit</Command>
      </header>
      <div className='flex shrink-0 items-center justify-between overflow-x-auto border-b border-borderColor'>
        <div className='flex items-center whitespace-nowrap'>
          {(row?.shapes.length ?? 0) > 1 ? (
            row!.shapes.map((s) => (
              <Command
                key={s.id}
                pressed={id === s.id}
                onClick={() => {
                  switchPiece(s.id);
                  page(checks.length);
                  reset((f) => f + 1);
                }}
              >
                {label(s.id)}
              </Command>
            ))
          ) : (
            <span className='px-2'>{label(id)}</span>
          )}
        </div>
        <Command
          pressed={shown}
          onClick={() => toggle(!shown)}
          label={shown ? 'Hide overlay' : 'Show overlay'}
        >
          <span className='flex items-center gap-1 normal-case text-textColor'>
            <span className='w-4 border-t border-textColor' />
            {review.size}
          </span>
          <span className='flex items-center gap-1 normal-case'>
            <span className='w-4 border-t border-dashed border-current' />
            {focus}
          </span>
        </Command>
      </div>
      <div className='flex min-h-0 flex-1' data-desk-panes=''>
        {canvas({ id, shape: shown ? shape : undefined, size: focus, paths: check?.paths, fit })}
      </div>
      <div
        data-size-preview={row?.size}
        className='shrink-0 border-t border-borderColor'
        aria-live='polite'
      >
        {shape && (
          <div className='flex flex-wrap items-center justify-between gap-1 px-2 py-1'>
            <span>
              {shape.sewing ? 'Stitch' : 'Cut'} · {length(shape.before)}
              {shape.after &&
                length(shape.before) !== length(shape.after) &&
                ' → ' + length(shape.after)}
            </span>
            {delta && <span className='text-highlightColor'>Max move · {mm(delta.value)}</span>}
          </div>
        )}
        {!row ? (
          <div role='status' className='p-2'>
            Checking {focus}…
          </div>
        ) : row.blocked ? (
          <div className='p-2'>{row.blocked}</div>
        ) : (
          !!messages.length && (
            <div className='flex items-center border-t border-borderColor'>
              {messages.length > 1 && (
                <Command label='Previous check' onClick={() => change(-1)}>
                  ‹
                </Command>
              )}
              <div className='min-w-0 flex-1 px-2 py-1'>
                {messages.length > 1 && (
                  <span className='text-labelColor'>
                    {cursor + 1}/{messages.length} ·{' '}
                  </span>
                )}
                {messages[cursor]}
              </div>
              {check && (
                <Command label='Edit linked seam' onClick={() => join(check.seam, id)}>
                  Edit ↗
                </Command>
              )}
              {messages.length > 1 && (
                <Command label='Next check' onClick={() => change(1)}>
                  ›
                </Command>
              )}
            </div>
          )
        )}
      </div>
      {!!review.changedIds.size && (
        <div className='flex shrink-0 items-center border-t border-borderColor'>
          <Command pressed={!scale} onClick={() => pick(false)}>
            Same mm
          </Command>
          <Command pressed={scale} onClick={() => pick(true)}>
            Proportional
          </Command>
          <div className='ml-auto'>
            <Command
              disabled={!selected.includes(focus) && (!row || !!row.blocked)}
              pressed={selected.includes(focus)}
              onClick={() =>
                choose(
                  selected.includes(focus)
                    ? selected.filter((v) => v !== focus)
                    : [...selected, focus],
                )
              }
            >
              <span className='normal-case'>
                {selected.includes(focus) ? 'Exclude' : 'Include'} {focus}
              </span>
            </Command>
          </div>
        </div>
      )}
      <footer className='flex shrink-0 items-center justify-between gap-1 border-t border-borderColor pl-2'>
        <div className='min-w-0 flex-1 overflow-x-auto whitespace-nowrap'>
          Draft · {[review.size, ...selected].join(' + ')}
        </div>
        <Command onClick={close}>Cancel</Command>
        <Command main disabled={!ready} label='On table' onClick={save}>
          Keep
        </Command>
      </footer>
    </section>
  );
}
