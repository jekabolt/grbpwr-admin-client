import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Button, Input } from 'ui';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from './fixture';
import {
  balanceShoulders,
  readShoulderBalance,
  type BalanceAnchor,
  type BalanceTarget,
  type ShoulderBalance,
} from './shoulder-balance';
import type { PrecisionComparison } from './precision-pattern-preview';
import { shirtGeneratedCut } from './sewing';

export type ShoulderBalanceDraft = {
  seamId: string;
  onto: BalanceTarget;
  anchor: BalanceAnchor;
  lower: string;
};

type BalancePreview = {
  checked: ShoulderBalance;
  outlines: ReadonlyMap<string, readonly PrecisionComparison[]>;
};

type Settings<Plan> = {
  plan: (current: ShoulderBalance, seam: ShirtSeam, draft: ShoulderBalanceDraft) => Plan & BalancePreview;
  apply: (plan: Plan & BalancePreview) => void;
  focusPieces: (seam: ShirtSeam) => void;
  restoreFocus: () => void;
};

const rows = [
  { title: 'Slope', key: 'slope', unit: '°' },
  { title: 'Shoulder seam', key: 'seamMm', unit: 'mm' },
  { title: 'Neckline', key: 'necklineMm', unit: 'mm' },
  { title: 'Armhole', key: 'armholeMm', unit: 'mm' },
  { title: 'Shoulder to hem', key: 'shoulderToHemMm', unit: 'mm' },
  { title: 'Hem edge', key: 'hemMm', unit: 'mm' },
] as const;
const field = 'min-h-8 min-w-0 max-w-full border border-borderColor bg-bgColor px-1 focus-visible:[outline:2px_solid_var(--color-highlightColor)]!';
const number = (value: number | undefined, unit: string) =>
  value === undefined ? '—' : value.toLocaleString('en', { maximumFractionDigits: 2 }) + (unit === '°' || !unit ? unit : ' ' + unit);
const pathPoints = (points: readonly ShirtPoint[]) => points.map(({ x, y }) => x + ',' + -y).join(' ');

function Value({ before, after, unit, compact = false }: {
  before?: number;
  after?: number;
  unit: string;
  compact?: boolean;
}) {
  const differs = after !== undefined && before !== undefined && Math.abs(after - before) >= 0.005;
  const suffix = compact && unit === 'mm' ? <span className='@max-[29rem]:sr-only'> mm</span> : null;
  const visibleUnit = suffix ? '' : unit;
  return <>
    <span className={differs ? 'text-labelColor' : undefined}>
      {differs ? number(before, '') : number(before, visibleUnit)}
      {!differs && before !== undefined && suffix}
    </span>
    {differs && <span className='whitespace-nowrap'> {'\u2192'} <strong>{number(after, visibleUnit)}{suffix}</strong></span>}
  </>;
}

export function useShoulderBalanceTool<Plan>(
  fixture: ShirtFixture, { plan, apply, focusPieces, restoreFocus }: Settings<Plan>,
) {
  const choices = useMemo(() => balanceShoulders(fixture), [fixture]);
  const [draft, setDraft] = useState<ShoulderBalanceDraft>();
  const [error, setError] = useState('');
  const [compactView, setCompactView] = useState<'adjust' | 'measurements'>('adjust');
  const control = useRef<HTMLSelectElement>(null);
  const seam = draft && choices.find(({ id }) => id === draft.seamId);
  const report = useMemo(() => {
    if (!seam) return;
    try {
      return { values: readShoulderBalance(fixture, seam) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, seam]);
  const current = report?.values;
  const generatedFront = current && shirtGeneratedCut(fixture, current.front.pieceId);
  const generatedBack = current && (shirtGeneratedCut(fixture, current.back.pieceId) ||
    (current.facing && shirtGeneratedCut(fixture, current.facing.pieceId)));
  const rebuildsCut = Boolean(
    (draft?.onto !== 'back' && generatedFront) || (draft?.onto !== 'front' && generatedBack),
  );
  const proposal = useMemo(() => {
    if (!seam || !draft?.lower.trim() || Number(draft.lower) === 0 || !current) return;
    try {
      return { value: plan(current, seam, draft) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [current, draft, plan, seam]);

  function begin(pieceId?: string, seamId?: string) {
    const operation = choices.find(({ id }) => id === seamId) ??
      choices.find(({ sideA, sideB }) => sideA.pieceId === pieceId || sideB.pieceId === pieceId) ?? choices[0];
    if (!operation) return;
    setError('');
    setDraft({ seamId: operation.id, onto: 'both', anchor: 'neck', lower: '0' });
    setCompactView('adjust');
    requestAnimationFrame(() => { focusPieces(operation); focus(); });
  }

  function cancel() {
    setError('');
    setDraft(undefined);
  }

  function close() {
    cancel();
    restoreFocus();
  }

  function focus() {
    control.current?.focus({ preventScroll: true });
  }

  function change(values: Partial<ShoulderBalanceDraft>) {
    setError('');
    setDraft((previous) => previous && { ...previous, ...values });
  }

  function commit() {
    if (!proposal?.value) return;
    try {
      apply(proposal.value);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function overlay(pieceId: string, unit: number) {
    if (!draft || !current) return null;
    const outlines = proposal?.value?.outlines.get(pieceId) ?? [];
    const panel = [current.front, current.back].find((item) => item.pieceId === pieceId);
    const after = proposal?.value?.checked;
    const changed = after && [after.front, after.back].find((item) => item.pieceId === pieceId);
    if (!panel && !outlines.length) return null;
    const anchorIndex = draft.anchor === 'neck' ? 0 : 1;
    const fixed = panel && (rebuildsCut ? panel.basePoints[anchorIndex] :
      (anchorIndex === 0 ? panel.shoulder[0] : panel.shoulder.at(-1)));
    const movedBase = rebuildsCut && outlines.length > 0 && changed?.basePoints[1 - anchorIndex];
    return <g pointerEvents='none' aria-hidden data-shoulder-balance-overlay=''>
      {outlines.map(({ before, after: next, closed }, index) => {
        const Line = closed ? 'polygon' : 'polyline';
        return <g key={index} fill='none'>
          <Line points={pathPoints(before)} stroke='var(--color-labelColor)' strokeDasharray='4 3'
            strokeWidth={1.4} vectorEffect='non-scaling-stroke' data-balance-before='' />
          <Line points={pathPoints(next)} stroke='var(--color-highlightColor)'
            strokeWidth={1.6} vectorEffect='non-scaling-stroke' data-balance-after='' />
        </g>;
      })}
      {(changed ?? panel) && <polyline points={pathPoints((changed ?? panel)!.shoulder)} fill='none'
        stroke='var(--color-highlightColor)' strokeWidth={2.5} vectorEffect='non-scaling-stroke' data-balance-shoulder='' />}
      {fixed && <circle cx={fixed.x} cy={-fixed.y} r={3 * unit} fill='var(--color-bgColor)'
        stroke='var(--color-highlightColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' data-balance-pivot='' />}
      {movedBase && <circle cx={movedBase.x} cy={-movedBase.y} r={3 * unit} fill='var(--color-highlightColor)' />}
    </g>;
  }

  const warning = error || proposal?.error || report?.error || (draft && !seam && 'The selected shoulder is unavailable.');
  const controls = draft && (
    <form aria-label='Shoulder balance' className='flex min-h-0 flex-col text-micro'
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      onSubmit={(event) => { event.preventDefault(); commit(); }}>
      <div className={'flex min-h-7 shrink-0 flex-wrap items-center justify-between gap-1 border-b border-hairline px-2 py-1' +
        (!proposal?.value ? ' @min-[29rem]:hidden' : '')}>
        <div role='group' aria-label='Shoulder balance view' className='flex gap-1 @min-[29rem]:hidden'>
          <Button type='button' size='xs' variant={compactView === 'adjust' ? 'main' : 'secondary'}
            className='min-h-7 normal-case!' aria-pressed={compactView === 'adjust'} onClick={() => setCompactView('adjust')}>
            Adjust
          </Button>
          <Button type='button' size='xs' variant={compactView === 'measurements' ? 'main' : 'secondary'}
            className='min-h-7 normal-case!' aria-pressed={compactView === 'measurements'}
            onClick={() => setCompactView('measurements')}>
            Measurements
          </Button>
        </div>
        {proposal?.value && <div aria-label='Contour preview legend' className='ml-auto flex flex-wrap gap-2'>
          <span className='inline-flex items-center gap-1'>
            <span aria-hidden className='w-3 border-t border-dashed border-labelColor' /> Before
          </span>
          <span className='inline-flex items-center gap-1'>
            <span aria-hidden className='w-3 border-t border-highlightColor' /> Preview
          </span>
        </div>}
      </div>
      <div className='grid min-h-0 gap-1.5 overflow-y-auto overscroll-contain px-2 py-1.5'>
        <div className={'grid grid-cols-2 gap-1.5 @min-[40rem]:grid-cols-4' +
          (compactView !== 'adjust' ? ' @max-[29rem]:hidden' : '')}>
          <label className='grid min-w-0 gap-0.5'>Shoulder
            <select ref={control} className={field} value={draft.seamId} onChange={(event) => {
              const operation = choices.find(({ id }) => id === event.currentTarget.value);
              if (!operation) return;
              change({ seamId: operation.id, lower: '0' });
              focusPieces(operation);
            }}>
              {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className='grid min-w-0 gap-0.5'>Pieces
            <select className={field} value={draft.onto} onChange={(event) =>
              change({ onto: event.currentTarget.value as BalanceTarget })}>
              <option value='both'>Front and back</option>
              <option value='front'>Front</option>
              <option value='back'>Back and facing</option>
            </select>
          </label>
          <label className='grid min-w-0 gap-0.5'>Keep fixed
            <select className={field} value={draft.anchor} onChange={(event) =>
              change({ anchor: event.currentTarget.value as BalanceAnchor })}>
              <option value='neck'>Neck point</option>
              <option value='armhole'>Armhole point</option>
            </select>
          </label>
          <label className='grid min-w-0 gap-0.5'>{rebuildsCut ? 'Lower base point (mm)' : 'Lower cut point (mm)'}
            <Input className={field} type='number' step='any' value={draft.lower}
              aria-describedby={rebuildsCut ? 'shoulder-balance-allowance-note' : undefined}
              onChange={(event: ChangeEvent<HTMLInputElement>) => change({ lower: event.currentTarget.value })} />
          </label>
        </div>
        {rebuildsCut && <p id='shoulder-balance-allowance-note' className={'text-labelColor' +
          (compactView !== 'adjust' ? ' @max-[29rem]:hidden' : '')}>
          The base shoulder points control the move. Generated cut edges update with the allowance.
        </p>}
        {warning && <p role='alert' className='text-errorColor'>{warning}</p>}
        {current && <div className={compactView !== 'measurements' ? '@max-[29rem]:hidden' : undefined}>
          <table className='w-full table-fixed text-left leading-tight tabular-nums'>
            <caption className='sr-only'>Measurements before and after the shoulder move</caption>
            <thead className='border-b border-hairline'>
              <tr>
                <th scope='col' className='w-[28%] py-0.5'>Measure <span className='@min-[29rem]:hidden'>(mm)</span></th>
                <th scope='col'>Front</th><th scope='col' className='pl-1'>Back</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ title, key, unit }) => <tr key={key} className='border-b border-hairline' data-balance-measure={key}>
                <th scope='row' className='py-0.5 pr-1 font-normal'>
                  {key === 'shoulderToHemMm' ? <>
                    <span className='@max-[29rem]:sr-only'>{title}</span>
                    <span aria-hidden className='@min-[29rem]:hidden'>To hem</span>
                  </> : title}
                </th>
                <td className='pr-1'><Value before={current.front[key]} after={proposal?.value?.checked.front[key]} unit={unit} compact /></td>
                <td className='pl-1'><Value before={current.back[key]} after={proposal?.value?.checked.back[key]} unit={unit} compact /></td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </div>
      <div className='flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-hairline px-2 py-1.5'>
        {current?.frontMinusBackMm !== undefined && <span role='status' className='tabular-nums' data-balance-difference=''>
          To hem · Front − back <Value before={current.frontMinusBackMm} after={proposal?.value?.checked.frontMinusBackMm} unit='mm' />
        </span>}
        <div className='ml-auto flex gap-1.5'>
          <Button type='button' size='xs' variant='secondary' className='min-h-8 normal-case!' onClick={close}>Cancel</Button>
          <Button type='submit' size='xs' variant='main' className='min-h-8 normal-case!' disabled={!proposal?.value}>
            Apply shoulder move
          </Button>
        </div>
      </div>
    </form>
  );

  return { active: Boolean(draft), choices, begin, cancel, close, focus, controls, overlay };
}
