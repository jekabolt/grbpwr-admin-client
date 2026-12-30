import { useState, type ReactNode } from 'react';
import { Button, Input, Select } from 'ui';
import { gradeNumber } from './rules';
import { useMeasurementViewport } from './measure-viewport';
import { gridLabel, gradeRun } from './height-grid';
import {
  measurementGap,
  splitMeasurement,
  type MeasureChoice,
  type measureCut,
} from './measurement';
import type { GradeScene } from './view';
import { chestPomId } from '../chest-adjustment';
import { pomModeLabels } from '../points-of-measure';
import {
  fitOptions,
  type FitContext,
  type FitMove,
  type FitAxis,
  type MeasurementPreview,
} from './fit-measurement';

const mm = (n: number) => String(Number(n.toFixed(2))) + ' mm';
const adjustment = (n: number) =>
  Math.abs(n) < 1e-5
    ? 'ON TARGET'
    : (n > 0 ? 'ADD ' : 'REDUCE ') + (Math.abs(n) < 0.005 ? '<0.005 mm' : mm(Math.abs(n)));

export function MeasurementReview({
  choices,
  choice,
  reading,
  target,
  error,
  scene,
  active,
  onMeasure,
  onSize,
  locked,
  context,
  canEdit,
  openChest,
  onPreview,
  overview,
}: {
  overview?: ReactNode;
  choices: MeasureChoice[];
  choice?: MeasureChoice;
  reading?: ReturnType<typeof measureCut>;
  target?: number;
  error?: string;
  scene: GradeScene;
  active: string;
  onMeasure: (key: string) => void;
  onSize: (size: string) => void;
  locked: (pieceId: string) => boolean;
  context?: FitContext;
  canEdit: boolean;
  openChest?: () => void;
  onPreview: (target: number, moves: FitMove[]) => void;
}) {
  const [trial, setTrial] = useState<string>();
  const panel = useMeasurementViewport(reading);
  const [mode, setMode] = useState(target === undefined ? 'add' : 'target');
  const [share, setShare] = useState('50');
  const pom = choice?.pom;
  const entry = trial === undefined ? target : gradeNumber(trial);
  const step = (direction: number) =>
    setTrial(String(Math.max(0, Number(((entry ?? 0) + direction).toFixed(4)))));
  const amount =
    mode === 'target'
      ? entry
      : entry !== undefined && entry >= 0 && reading
        ? reading.mm + (mode === 'add' ? entry : -entry)
        : undefined;
  const valid = amount !== undefined && amount > 0 && amount <= 100000;
  const gap =
    reading && reading.mm > 0 && valid ? measurementGap(reading.mm, amount, pom) : undefined;
  const segments = reading?.segments ?? [];
  const factor = (pom?.fullRound ? 2 : 1) * (pom?.id === chestPomId ? 0.5 : 1);
  const first = gradeNumber(share);
  const split =
    gap && segments.length === 2 && first !== undefined && first >= 0 && first <= 100
      ? splitMeasurement(
          gap.change,
          segments.map((segment, i) => ({
            weight: i === 0 ? first : 100 - first,
            factor,
            locked: locked(segment.pieceId),
          })),
        )
      : undefined;
  const run = gradeRun(scene.series, active);
  if (!choice && !overview)
    return (
      <div className='p-3'>
        Select two matched points on the cut or add a garment measurement in the pattern.
      </div>
    );
  return (
    <div
      ref={panel}
      className='flex flex-col gap-3 p-3 tabular-nums'
      data-measure-review=''
      data-edge-edit={choice?.side && !overview && canEdit && reading ? '' : undefined}
    >
      {choice && (
        <div className={'flex gap-1' + (overview ? ' col-span-full' : '')}>
          <Select
            native
            className='min-w-0 flex-1'
            aria-label='Garment measurement'
            value={choice.key}
            onChange={(e) => onMeasure(e.target.value)}
          >
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select
            native
            className='w-auto max-w-28'
            aria-label='Measured size'
            value={active}
            onChange={(e) => onSize(e.target.value)}
          >
            {run.keys.map((s, i) => (
              <option key={s || 'gap:' + i} value={s} disabled={!s || !scene.rows.has(s)}>
                {s ? gridLabel(scene.sheet, s) : run.labels[i] + ' · EMPTY'}
              </option>
            ))}
          </Select>
        </div>
      )}
      {overview}
      <div className={overview ? 'hidden' : 'contents'}>
        {!choice ? null : error ? (
          <span role='alert'>{error}</span>
        ) : openChest && canEdit ? (
          <>
            {reading && (
              <div className='flex justify-between gap-2'>
                <span>{pom?.fullRound ? 'GARMENT · FULL' : 'HALF CHEST'}</span>
                <b>{mm(reading.mm)}</b>
              </div>
            )}
            {target !== undefined && <span>Spec · {mm(target)}</span>}
            <Button type='button' variant='main' size='xs' className='min-h-11' onClick={openChest}>
              Adjust half chest · {active} only
            </Button>
          </>
        ) : !reading ? (
          <span>
            {pom?.spatial || pom?.torsoSection
              ? '3D capture. Review the fitting separately.'
              : 'Missing contour or measurement path for this size.'}
          </span>
        ) : (
          <>
            <div className='flex justify-between items-center' data-measure-actual=''>
              <span>{pom ? (pom.fullRound ? 'GARMENT · FULL' : 'GARMENT') : 'ALONG CUT'}</span>
              <b data-measured-mm={reading.mm}>{mm(reading.mm)}</b>
            </div>
            <div data-length-controls='' className='flex items-center gap-1 flex-wrap'>
              <Select
                native
                className='min-w-0 flex-1'
                aria-label='Measurement action'
                value={mode}
                onChange={(e) => {
                  const next = e.target.value;
                  if (mode === 'target' || next === 'target')
                    setTrial(next === 'target' ? undefined : '');
                  setMode(next);
                }}
              >
                <option value='add'>ADD</option>
                <option value='reduce'>REDUCE</option>
                <option value='target'>
                  {trial === undefined && target !== undefined ? 'SPEC' : 'TARGET'}
                </option>
              </Select>
              {choice.side && (
                <Button
                  type='button'
                  size='sm'
                  variant='secondary'
                  aria-label='Decrease length value'
                  onClick={() => step(-1)}
                >
                  −
                </Button>
              )}
              <Input
                className={choice.side ? 'w-16 text-right' : 'w-28'}
                aria-label={mode === 'target' ? 'Target length in mm' : 'Length change in mm'}
                inputMode='decimal'
                value={trial ?? (target === undefined ? '' : String(Number(target.toFixed(4))))}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setTrial(e.target.value)}
              />
              {choice.side && (
                <Button
                  type='button'
                  size='sm'
                  variant='secondary'
                  aria-label='Increase length value'
                  onClick={() => step(1)}
                >
                  +
                </Button>
              )}
              mm
            </div>
            {gap ? (
              <div
                className='flex flex-wrap gap-1 justify-between items-center py-1'
                data-measure-result=''
              >
                <b data-measure-change={gap.change} data-measure-target={amount}>
                  {mode === 'target' ? adjustment(gap.change) : 'TARGET · ' + mm(amount!)}
                </b>
                {trial !== undefined && (
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() => {
                      setMode(target === undefined ? 'add' : 'target');
                      setTrial(undefined);
                      setShare('50');
                    }}
                  >
                    RESET
                  </Button>
                )}
                {!canEdit && trial !== undefined && (
                  <span className='w-full text-labelColor'>Trial only · pattern unchanged</span>
                )}
                {gap.within !== undefined && (
                  <div className='text-labelColor'>
                    {gap.within ? 'WITHIN' : 'OUTSIDE'} · −{pom?.lowerMm ?? 0} / +
                    {pom?.upperMm ?? 0} mm
                  </div>
                )}
              </div>
            ) : (
              trial && <span role='alert'>Enter a positive length up to 100000 mm.</span>
            )}
            {gap && segments.length === 2 && (
              <label className='flex items-center gap-1'>
                FIRST SHARE{' '}
                <Input
                  className='ml-auto w-20'
                  aria-label='First measurement share in percent'
                  inputMode='decimal'
                  value={share}
                  onChange={(e) => setShare(e.target.value)}
                />{' '}
                %{split && <span>/ {Number((100 - first!).toFixed(2))}%</span>}
              </label>
            )}
            {gap && segments.length === 2 && !split && (
              <span role='alert'>Enter a share from 0 to 100%.</span>
            )}
            {choice.side && locked(scene.sheet.pieceId) && (
              <span className='text-labelColor'>PROTECTED</span>
            )}
            {!choice.side &&
              segments.map((part, i) => (
                <div key={i} className='flex flex-col gap-1 border-b border-hairline pb-2'>
                  <div className='flex justify-between gap-2'>
                    <span>
                      {part.pieceId} · {pom?.parts[i] && pomModeLabels[pom.parts[i].mode]}
                    </span>
                    <span>{mm(part.mm)}</span>
                  </div>
                  {locked(part.pieceId) ? (
                    <span className='text-labelColor'>PROTECTED</span>
                  ) : (
                    split && (
                      <span>
                        {adjustment(split.pieces[i].perPiece)}
                        {factor !== 1 ? ' per piece' : ''}
                      </span>
                    )
                  )}
                </div>
              ))}
            {split && split.remaining !== 0 && (
              <span role='status'>UNALLOCATED · {adjustment(split.remaining)}</span>
            )}
            {gap &&
              Math.abs(gap.change) >= 0.001 &&
              context &&
              canEdit &&
              !split?.remaining &&
              (segments.length !== 2 || split) &&
              (segments.length > 1 || !locked(scene.sheet.pieceId)) && (
                <FitRequest
                  context={context}
                  reading={reading}
                  target={amount!}
                  first={first}
                  onPreview={onPreview}
                />
              )}
          </>
        )}
      </div>
    </div>
  );
}

function FitRequest({
  context,
  reading,
  target,
  first,
  onPreview,
}: {
  context: FitContext;
  reading: NonNullable<ReturnType<typeof measureCut>>;
  target: number;
  first?: number;
  onPreview: (target: number, moves: FitMove[]) => void;
}) {
  const [values, setValues] = useState<Record<number, Partial<FitMove>>>({});
  const [customize, setCustomize] = useState(false);
  const [error, setError] = useState('');
  const { segments } = reading;
  let options;
  try {
    options = segments.map((s) => fitOptions(context, s));
  } catch (e) {
    return <span role='alert'>{e instanceof Error ? e.message : 'Review the measurement.'}</span>;
  }
  const moves = options.map(
    ({ preferred }, i): FitMove => ({
      point: values[i]?.point ?? preferred ?? '',
      axis:
        values[i]?.axis ??
        (context.lock === 'x' ? 'horizontal' : context.lock === 'y' ? 'vertical' : 'chord'),
      weight:
        segments.length === 2 && first !== undefined
          ? i
            ? 100 - first
            : first
          : values[i]?.weight ?? 1,
    }),
  );
  function change(index: number, patch: Partial<FitMove>) {
    setValues({ ...values, [index]: { ...values[index], ...patch } });
    setError('');
  }
  const simple = !!context.choice.side && !!moves[0]?.point && !options[0].protectedSize;
  return (
    <div
      data-measure-fit=''
      className='col-span-full flex flex-wrap items-center gap-2 border-t border-hairline pt-2'
    >
      {simple && (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-expanded={customize}
          aria-label='Point and direction'
          onClick={() => setCustomize(!customize)}
        >
          POINT & DIRECTION
          {moves[0].axis === 'vertical' ? ' ↕' : moves[0].axis === 'horizontal' ? ' ↔' : ''}
          {customize ? ' ▴' : ' ▾'}
        </Button>
      )}
      {(!simple || customize) &&
        options.map(({ points, protectedSize }, i) => {
          const move = moves[i];
          if (!move.weight && segments.length <= 2) return null;
          const id = segments[i].pieceId;
          return (
            <div key={i} className='flex flex-wrap gap-1 items-center'>
              {segments.length > 1 && <span>{id}</span>}
              {segments.length > 2 && (
                <label>
                  Share{' '}
                  <Input
                    className='w-16'
                    type='number'
                    min='0'
                    aria-label={'Share ' + (i + 1)}
                    value={move.weight}
                    onChange={(e) => change(i, { weight: Number(e.target.value) })}
                  />
                </label>
              )}
              {!!move.weight &&
                (protectedSize || !points.length ? (
                  <span>{protectedSize ? 'PROTECTED' : 'Match an editable point first.'}</span>
                ) : (
                  <>
                    <Select
                      native
                      className='w-auto max-w-36'
                      aria-label={'Move point ' + (i + 1)}
                      value={move.point}
                      onChange={(e) => change(i, { point: e.target.value })}
                    >
                      <option value='' disabled>
                        CHOOSE POINT
                      </option>
                      {points.map((p) => (
                        <option key={p} value={p}>
                          MOVE {p}
                        </option>
                      ))}
                    </Select>
                    <Select
                      native
                      className='w-auto max-w-36'
                      aria-label={'Move direction ' + (i + 1)}
                      value={move.axis}
                      onChange={(e) => change(i, { axis: e.target.value as FitAxis })}
                    >
                      <option value='chord'>IN LINE WITH ENDS</option>
                      <option value='vertical'>VERTICAL</option>
                      <option value='horizontal'>HORIZONTAL</option>
                    </Select>
                  </>
                ))}
            </div>
          );
        })}
      <Button
        size='xs'
        type='button'
        className='ml-auto'
        variant={simple ? 'main' : 'surface'}
        disabled={
          !moves.some((m) => m.weight > 0) ||
          moves.some(
            (m, i) =>
              m.weight > 0 && (options[i].protectedSize || !options[i].points.includes(m.point)),
          )
        }
        onClick={() => {
          try {
            setError('');
            onPreview(target, moves);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Review this target.');
          }
        }}
      >
        PREVIEW
      </Button>
      {error && (
        <span className='w-full text-error' role='alert'>
          {error}
        </span>
      )}
    </div>
  );
}

export function MeasurementResult({ plan }: { plan: MeasurementPreview }) {
  const [open, setOpen] = useState(false);
  const fmt = (n: number | undefined) => (n === undefined ? 'CHECK' : mm(n));
  const pieces = plan.shifts.map(({ pieceId, point, x, y }) => {
    const arrow = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'][
      (8 + Math.round((4 * Math.atan2(y, x)) / Math.PI)) % 8
    ];
    return pieceId + ' / ' + point + ' ' + arrow + ' ' + mm(Math.hypot(x, y));
  });
  const review = plan.seams.filter((s) => s.status !== 'WITHIN');
  return (
    <span className='block tabular-nums' data-measure-result-mm={plan.after.mm}>
      <span className='flex flex-wrap gap-2 items-center'>
        <b>
          {mm(plan.before.mm)} → {mm(plan.after.mm)}
        </b>
        <span>{pieces.join(' · ')}</span>
        {plan.overrides.map((label) => (
          <span key={label}>LOCAL OVERRIDE · {label}</span>
        ))}
        <Button
          type='button'
          size='xs'
          variant='secondary'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          IMPACT{review.length ? ' · CHECK ' + review.length + ' SEAMS' : ''}
          {plan.impacts.length ? ' · ' + plan.impacts.length + ' POM' : ''}
        </Button>
      </span>
      {open && (
        <span className='block'>
          <span className='block'>
            TARGET {mm(plan.target)} · MEASURED {mm(plan.after.mm)}
          </span>
          {plan.impacts.map((p) => (
            <span className='block' key={p.label}>
              POM · {p.label} · {fmt(p.from)} → {fmt(p.to)}
            </span>
          ))}
          {plan.seams.length > 0 && (
            <span className='block'>
              SEAM Δ · LIMIT {plan.tolerance.limit ?? 'CHECK'} {plan.tolerance.unit}
            </span>
          )}
          {plan.seams.map((s) => (
            <span className='block' key={s.id}>
              {s.label} · {s.status} · {s.reason ?? fmt(s.from) + ' → ' + fmt(s.to)}
            </span>
          ))}
          {!plan.seams.length && (
            <span className='block'>No seam pairs on the changed pieces.</span>
          )}
        </span>
      )}
    </span>
  );
}
