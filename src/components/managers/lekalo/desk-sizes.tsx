import { SizeHandles, SizeToolbar } from './size-handles';
import type { SizeMove } from './size-move';
import { useEffect, useState, useRef, type ReactNode, type RefObject } from 'react';
import { pathOf } from 'lib/grade-map/geom';
import { Command } from './contour-controls';
import { coords, mm, type reviewContour } from './contour-review';
import type { DeskState, SizeIntent } from './contour-session';
import type { GradeReader } from './hand-grades';
import type { Watch } from './desk-measures';
import { gradeReferences } from './desk-grade-references';
import {
  checkedSizeDrawing,
  checkedSizePoint,
  displacement,
  inspectGrade,
  baseGradeRow,
  type GradeRow,
} from './desk-grading';

type Shape = GradeRow['shapes'][number];
export type Inspection = {
  edit?: (unit: number) => ReactNode;
  shape?: Shape;
  paths?: Shape['base'][];
  issue?: boolean;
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
  issue,
}: {
  shape: Shape;
  unit: number;
  size: string;
  paths?: Shape['base'][];
  issue?: boolean;
}) {
  const delta = displacement(shape);
  return (
    <g
      pointerEvents='none'
      fill='none'
      stroke='var(--color-highlightColor)'
      strokeWidth={unit * 1.5}
    >
      {shape.stage && (
        <polygon
          data-grade-shared=''
          points={coords(shape.stage)}
          stroke='var(--color-labelColor)'
          strokeWidth={unit}
          strokeDasharray={unit * 2 + ' ' + unit * 3}
        />
      )}
      {shape.stage?.map((p, i) => {
        const to = shape.overlay[i];
        if (!to || Math.hypot(p.x - to.x, p.y - to.y) < 0.001) return null;
        return (
          <g key={i} data-local-difference=''>
            <polyline points={coords([p, to])} />
            <circle cx={to.x} cy={-to.y} r={unit * 4} fill='var(--color-highlightColor)' />
          </g>
        );
      })}
      {shape.mapped?.map((p, i) => (
        <circle
          key={i}
          data-grade-match=''
          cx={p.x}
          cy={-p.y}
          r={3 * unit}
          fill='var(--color-bgColor)'
        />
      ))}
      {shape.problem?.map((p, i) => (
        <circle
          key={i}
          data-grade-conflict=''
          cx={p.x}
          cy={-p.y}
          r={7 * unit}
          stroke='var(--color-error)'
          strokeWidth={2 * unit}
        />
      ))}
      {shape.darts?.map((p, i) => (
        <polyline key={i} data-grade-dart='' points={coords(p)} strokeWidth={1.5 * unit} />
      ))}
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
      {shape.references?.map((line, i) => (
        <g key={i} data-grade-reference=''>
          <polyline points={coords(line)} strokeDasharray={unit * 3 + ' ' + unit * 3} />
          {line.map((p, j) => (
            <circle key={j} cx={p.x} cy={-p.y} r={unit * 4} fill='var(--color-bgColor)' />
          ))}
        </g>
      ))}
      {shape.notches?.map((p, i) => <polyline key={i} points={coords(p)} strokeWidth={unit * 2} />)}
      <polygon
        data-grade-overlay={size}
        points={coords(shape.overlay)}
        strokeDasharray={unit * 5 + ' ' + unit * 3}
      />
      {paths?.map((p, i) => (
        <g
          key={i}
          stroke={issue ? 'var(--color-error)' : 'var(--color-highlightColor)'}
          strokeWidth={unit * 2}
        >
          {p.length === 1 ? (
            <circle cx={p[0]!.x} cy={-p[0]!.y} r={8 * unit} />
          ) : (
            <polyline points={coords(p)} strokeWidth={unit * 3} />
          )}
        </g>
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
export function rangeIntent(selection?: RangeSelection): SizeIntent | undefined {
  if (!selection?.rows.length) return;
  const local = selection.rows.flatMap((r) =>
    r.moves?.length ? [{ size: r.size, moves: r.moves }] : [],
  );
  return {
    sizes: selection.rows.map((row) => row.size),
    scale: selection.scale,
    focus: selection.overlay?.size,
    ...(local.length ? { local } : {}),
  };
}
export function Sizes({
  state,
  review,
  active,
  sizes,
  pins,
  load,
  previous,
  initial,
  initialIssue,
  resume,
  done,
  close,
  canvas,
  cancelSize,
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
  initial?: string;
  initialIssue?: import('./production-issue').ProductionIssue;
  resume?: SizeIntent;
  done: (selection: RangeSelection) => void;
  close: () => void;
  cancelSize: RefObject<(() => boolean) | undefined>;
  canvas: (v: Inspection) => ReactNode;
  label: (id: string) => string;
  join: (seam: string, piece: string, selection?: RangeSelection) => void;
}) {
  const [rows, set] = useState<GradeRow[]>([]);
  const [editing, edit] = useState(false),
    [selectedPoint, selectPoint] = useState(-1);
  const [error, warn] = useState(''),
    [pending, wait] = useState(false);
  const revision = useRef(0);
  const moves = useRef(
    new Map<string, SizeMove[]>(
      (previous?.rows ?? resume?.local ?? []).map((r) => [r.size, r.moves ?? []]),
    ),
  );
  const [read] = useState(() => {
    const cache = new Map<string, ReturnType<GradeReader>>();
    if (!load) return;
    return (size: string) => {
      const result = cache.get(size) ?? load(size);
      cache.set(size, result);
      return result;
    };
  });
  const entry =
    state.plan.candidate.pieces.find((p) => p.pieceId === initialIssue?.pieceId)?.pieceId ?? active;
  const [base] = useState(() => baseGradeRow(state, review, entry));
  const transfer = !!review.changedIds.size || gradeReferences(state, review.changedIds).length > 0;
  const [scale, mode] = useState(previous?.scale ?? resume?.scale ?? false);
  const [focus, show] = useState(
    initial ??
      previous?.overlay?.size ??
      (resume?.focus && sizes.includes(resume.focus) ? resume.focus : sizes[0] ?? review.size),
  );
  const [selected, choose] = useState(previous?.rows.map((r) => r.size) ?? resume?.sizes ?? []);
  const [piece, switchPiece] = useState(entry);
  const [fit, reset] = useState(0);
  const [snapshot] = useState(() =>
    initialIssue && initial
      ? checkedSizeDrawing(state.plan.candidate, initialIssue, initial)
      : undefined,
  );
  const [cursor, setCursor] = useState(0);
  const [showChecked, setShowChecked] = useState(!!snapshot);
  const checked = showChecked && focus === initial ? snapshot : undefined;
  function page(i: number) {
    setShowChecked(false);
    setCursor(i);
  }
  const [shown, toggle] = useState(true);
  const [allSeams, browse] = useState(false);
  const baseOnly = focus === review.size;
  const row = baseOnly ? base : rows.find((v) => v.size === focus),
    chosen = rows.filter(
      (v) => !v.blocked && selected.includes(v.size) && (v.change || v.embedded),
    );
  const missing = selected.filter((s) => !sizes.includes(s));
  // Freeze the input for this inspection. Ignore late replies after leaving or changing method.
  useEffect(() => {
    let stop = false;
    set([]);
    void (async () => {
      for (const size of sizes) {
        if (stop) return;
        const result = await inspectGrade(
          size,
          state,
          review,
          entry,
          read,
          pins,
          scale,
          label,
          moves.current.get(size),
        ).catch(
          (e): GradeRow => ({ size, shapes: [], warnings: [], notes: [], blocked: String(e) }),
        );
        if (!stop) set((old) => [...old, result]);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    })();
    return () => {
      stop = true;
      revision.current++;
    };
  }, [state.plan, scale]);
  const pick = (which: boolean) => {
    if (scale !== which) {
      browse(false);
      mode(which);
      page(0);
    }
  };
  const checks = (row?.checks ?? []).filter((c) => allSeams || c.issue);
  const references = allSeams ? [] : row?.references ?? [];
  const messages = [
    ...references.map((r) => r.label),
    ...checks.map((c) => (c.issue && c.existing ? 'Existing · ' : '') + c.label),
    ...(allSeams ? [] : row?.warnings ?? []),
    ...(allSeams ? [] : row?.notes ?? []),
  ];
  const check = editing ? undefined : checks[cursor - references.length];
  const displayed = editing
    ? piece
    : (row?.blocked ? row.shapes.find((s) => s.problem?.length)?.id : undefined) ??
      check?.pieceId ??
      references[cursor]?.pieceId ??
      piece;
  const shape =
    checked?.shape ??
    check?.context ??
    row?.shapes.find((s) => s.id === displayed) ??
    row?.shapes[0];
  const id = shape?.id ?? entry,
    delta = shape && displacement(shape);
  function finish() {
    revision.current++;
    wait(false);
    warn('');
    edit(false);
    selectPoint(-1);
  }
  useEffect(() => {
    cancelSize.current = () => {
      if (!editing) return false;
      finish();
      return true;
    };
    return () => {
      cancelSize.current = undefined;
    };
  }, [editing]);
  async function adjust(list: SizeMove[]) {
    if (!row || pending) return;
    const token = ++revision.current;
    wait(true);
    warn('');
    try {
      const changed = await inspectGrade(
        focus,
        state,
        review,
        entry,
        read,
        pins,
        scale,
        label,
        list,
      );
      if (token !== revision.current) return;
      if (changed.blocked) throw Error(changed.blocked);
      moves.current.set(focus, list);
      set((old) => old.map((r) => (r.size === focus ? changed : r)));
      choose((old) => [...old.filter((s) => s !== focus), ...(changed.change ? [focus] : [])]);
      page(-1);
      if (!changed.shapes.some((s) => s.id === piece)) finish();
    } catch (e) {
      if (token === revision.current) warn((e as Error).message);
    } finally {
      if (token === revision.current) wait(false);
    }
  }
  const local =
    editing && row && shape?.vertices?.length
      ? {
          shape,
          selected: selectedPoint,
          select: selectPoint,
          busy: pending,
          commit: (step: SizeMove) => void adjust([...(row.moves ?? []), step]),
        }
      : undefined;
  const ready =
    !pending &&
    !!row &&
    rows.length === sizes.length &&
    selected.every((s) => chosen.some((v) => v.size === s));
  const change = (n: number) => {
    page(((cursor < 0 && n < 0 ? 0 : cursor) + n + messages.length) % messages.length);
    reset((f) => f + 1);
  };
  const currentSelection = {
    plan: state.plan,
    rows: chosen,
    scale,
    overlay: shown && !baseOnly ? row : undefined,
  };
  const save = () => done(currentSelection);
  return (
    <section data-size-canvas='' aria-label='Size range' className='flex min-h-0 flex-1 flex-col'>
      {!editing && (
        <>
          {' '}
          <header className='flex items-center border-b border-borderColor'>
            <Command label='Close sizes' onClick={close}>
              ← Edit
            </Command>
            <div className='flex min-w-0 flex-1 items-center overflow-x-auto'>
              {[base.size, ...sizes].map((size) => {
                const item = size === base.size ? base : rows.find((v) => v.size === size);
                return (
                  <Command
                    key={size}
                    label={'Inspect ' + size}
                    pressed={size === focus}
                    onClick={() => {
                      show(size);
                      browse(false);
                      toggle(true);
                      page(0);
                      reset((f) => f + 1);
                    }}
                  >
                    <span className='normal-case'>
                      {size}
                      {selected.includes(size) ? ' ✓' : ''}
                      <span data-size-status='' className='block text-micro'>
                        {!item
                          ? '…'
                          : item.blocked
                            ? 'View only'
                            : item.audit?.findings.length
                              ? item.audit.findings.length + ' to review'
                              : item.audit
                                ? item.audit.total
                                  ? item.audit.unplanned
                                    ? 'No ease plan'
                                    : 'In tolerance'
                                  : 'No seams'
                                : 'Cut only'}
                      </span>
                    </span>
                  </Command>
                );
              })}
            </div>
            <Command onClick={() => reset((f) => f + 1)}>Fit</Command>
          </header>
          <div className='flex shrink-0 items-center justify-between overflow-x-auto border-b border-borderColor'>
            <div className='flex items-center whitespace-nowrap'>
              {!checked && (row?.shapes.length ?? 0) > 1 ? (
                row!.shapes.map((s) => (
                  <Command
                    key={s.id}
                    pressed={id === s.id}
                    onClick={() => {
                      switchPiece(s.id);
                      browse(false);
                      page(row?.references?.findIndex((r) => r.pieceId === s.id) ?? -1);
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
            {row?.editable &&
            !baseOnly &&
            !row.blocked &&
            shape &&
            row.shapes.find((s) => s.id === shape.id)?.vertices?.length ? (
              <Command
                label={'Adjust ' + focus}
                onClick={() => {
                  page(-1);
                  browse(false);
                  switchPiece(id);
                  toggle(true);
                  selectPoint(
                    checked && initialIssue
                      ? checkedSizePoint(
                          row.shapes.find((s) => s.id === id),
                          initialIssue,
                        )
                      : 0,
                  );
                  edit(true);
                }}
              >
                <span className='normal-case'>Adjust {focus}</span>
              </Command>
            ) : null}
            {baseOnly ? (
              <span className='px-2'>Base size</span>
            ) : (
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
            )}
          </div>
        </>
      )}
      <div className='flex min-h-0 flex-1' data-desk-panes=''>
        {canvas({
          id,
          edit: local
            ? (unit) => <SizeHandles key={focus + id} {...local} unit={unit} />
            : undefined,
          shape: shown ? shape : undefined,
          size: focus,
          paths: checked ? checked.paths : row?.blocked ? undefined : check?.paths,
          issue: !!checked || check?.issue,
          fit,
        })}
      </div>
      {error && (
        <div role='alert' className='px-2 py-1 text-error'>
          {error}
        </div>
      )}
      {local && row ? (
        <SizeToolbar
          key={focus + id}
          {...local}
          row={row}
          undo={() => void adjust((row.moves ?? []).slice(0, -1))}
          finish={finish}
        />
      ) : (
        <>
          <div
            data-size-preview={row?.size}
            className='shrink-0 border-t border-borderColor'
            aria-live='polite'
          >
            {resume && (
              <div role='status' className='px-2 py-1'>
                Draft restored · Review sizes before applying
              </div>
            )}
            {missing.length > 0 && (
              <Command onClick={() => choose(selected.filter((s) => sizes.includes(s)))}>
                Remove missing sizes · {missing.join(', ')}
              </Command>
            )}
            {checked ? (
              <div
                data-checked-grade={focus}
                role='alert'
                className='flex items-center justify-between gap-1 px-2'
              >
                <span className='max-h-24 min-w-0 overflow-y-auto break-words py-1 text-error'>
                  DXF ·{' '}
                  {checked.detail.startsWith(id + ' · ')
                    ? label(id) + checked.detail.slice(id.length)
                    : checked.detail}
                </span>
                <Command
                  label='Return to size draft'
                  onClick={() => {
                    page(-1);
                    toggle(true);
                    reset((f) => f + 1);
                  }}
                >
                  view draft
                </Command>
              </div>
            ) : (
              shape && (
                <div className='flex flex-wrap items-center justify-between gap-1 px-2 py-1'>
                  <span>
                    {shape.sewing ? 'Stitch' : 'Cut'} · {length(shape.before)}
                    {shape.after &&
                      length(shape.before) !== length(shape.after) &&
                      ' → ' + length(shape.after)}
                  </span>
                  {row?.audit && (
                    <Command
                      label={allSeams ? 'Review changes' : 'Browse all seams'}
                      disabled={!row.checks?.length || !!row.blocked}
                      pressed={allSeams}
                      onClick={() => {
                        browse(!allSeams);
                        page(0);
                        reset((f) => f + 1);
                      }}
                    >
                      <span data-grade-audit='' className='normal-case'>
                        {allSeams ? '← Changes' : row.audit.total + ' seams'}
                        {row.audit.unplanned
                          ? ' · ' + row.audit.unplanned + ' without planned ease'
                          : ''}
                        {!allSeams && ' →'}
                      </span>
                    </Command>
                  )}
                  {shape.stage &&
                    shape.stage.some(
                      (p, i) =>
                        Math.hypot(p.x - shape.overlay[i]!.x, p.y - shape.overlay[i]!.y) > 0.001,
                    ) && (
                      <span data-grade-compare=''>
                        <span className='text-labelColor'>Dotted · shared</span> /{' '}
                        <span className='text-highlightColor'>dashed · {focus} only</span>
                      </span>
                    )}
                  {shape.widthLocal && shape.width !== undefined && (
                    <span data-size-allowance='' className='text-highlightColor'>
                      {focus} allowance · {mm(shape.width)}
                    </span>
                  )}
                  {delta && (
                    <span className='text-highlightColor'>Max move · {mm(delta.value)}</span>
                  )}
                </div>
              )
            )}
            {checked ? null : !row ? (
              <div role='status' className='p-2'>
                Checking {focus}…
              </div>
            ) : row.blocked ? (
              <div className='p-2'>{row.blocked}</div>
            ) : (
              !!messages.length && (
                <div className='flex items-center border-t border-borderColor'>
                  {(messages.length > 1 || cursor < 0) && (
                    <Command label='Previous check' onClick={() => change(-1)}>
                      ‹
                    </Command>
                  )}
                  <div className='min-w-0 flex-1 px-2 py-1'>
                    {messages.length > 1 && cursor >= 0 && (
                      <span className='text-labelColor'>
                        {cursor + 1}/{messages.length} ·{' '}
                      </span>
                    )}
                    <span
                      data-grade-references={
                        cursor >= 0 && cursor < references.length ? '' : undefined
                      }
                    >
                      {check ? (
                        <>
                          {check.name}
                          <span className='block text-labelColor'>
                            {check.issue && check.existing ? 'Existing · ' : ''}
                            {check.detail.replace(/(\d) mm\b/g, '$1\u00a0mm')}
                          </span>
                        </>
                      ) : cursor < 0 ? (
                        label(id)
                      ) : (
                        messages[cursor]
                      )}
                    </span>
                  </div>
                  {check && (
                    <Command
                      label='Edit linked seam'
                      disabled={!ready}
                      onClick={() => join(check.seam, id, currentSelection)}
                    >
                      Edit base {review.size} ↗
                    </Command>
                  )}
                  {(messages.length > 1 || cursor < 0) && (
                    <Command label='Next check' onClick={() => change(1)}>
                      ›
                    </Command>
                  )}
                </div>
              )
            )}
          </div>
          {!checked && (transfer || selected.length > 0 || rows.some((r) => r.moves?.length)) && (
            <div className='flex shrink-0 items-center border-t border-borderColor'>
              <Command pressed={!scale} onClick={() => pick(false)}>
                Same mm
              </Command>
              <Command pressed={scale} onClick={() => pick(true)}>
                Proportional
              </Command>
              <div className='ml-auto'>
                <Command
                  disabled={
                    baseOnly ||
                    (!selected.includes(focus) &&
                      (!row || !!row.blocked || (!row.change && !row.embedded)))
                  }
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
                    {baseOnly ? 'Base' : selected.includes(focus) ? 'Exclude' : 'Include'} {focus}
                  </span>
                </Command>
              </div>
            </div>
          )}
          <footer className='flex shrink-0 items-center justify-between gap-1 border-t border-borderColor pl-2'>
            <div className='min-w-0 flex-1 overflow-x-auto whitespace-nowrap'>
              Draft ·{' '}
              {[...(state.past.length || !selected.length ? [review.size] : []), ...selected].join(
                ' + ',
              )}
            </div>
            <Command onClick={close}>
              {resume ? (state.past.length ? 'Only ' + review.size : 'Discard sizes') : 'Cancel'}
            </Command>
            <Command main disabled={!ready || !!checked} label='Keep in draft' onClick={save}>
              Keep in draft
            </Command>
          </footer>
        </>
      )}
    </section>
  );
}
