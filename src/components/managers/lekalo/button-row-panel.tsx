import { useEffect, useRef, type ChangeEvent } from 'react';
import { Button, Close, Input } from 'ui';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture } from './fixture';
import { buttonholePoints, fastenerPoint, type ShirtFastener } from './fasteners';
import type { evenlySpacePlacket, fastenerCheck } from './button-row-layout';

type Check = ReturnType<typeof fastenerCheck>;
type Row = ReturnType<typeof evenlySpacePlacket>;
const mm = (value: number) => value.toFixed(1) + ' mm';
const clearance = (value: number) => value <= 0 ? 'Reaches cut edge' : value < 0.1 ? '<0.1 mm' : mm(value);

export function ButtonPairPanel({ title, check, closed, disabled, count, draft, layout, error, onToggle, onEdit,
  onCount, onApply, onCancel, onClose, onFocusPair, onSlide, docked }: {
  title: string;
  check: Check;
  closed: boolean;
  disabled: boolean;
  count?: number;
  draft?: string;
  layout?: Row;
  error?: string;
  onToggle: () => void;
  onEdit: () => void;
  onCount: (value: string) => void;
  onApply: () => void;
  onCancel: () => void;
  onClose: () => void;
  onFocusPair: () => void;
  onSlide?: (mm: number) => void;
  docked: boolean;
}) {
  const countInput = useRef<HTMLInputElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const editing = draft !== undefined;
  useEffect(() => {
    if (editing) countInput.current?.focus({ preventScroll: true });
  }, [editing]);
  const finishEdit = (action: () => void) => {
    action();
    requestAnimationFrame(() => edit.current?.focus({ preventScroll: true }));
  };
  return (
    <div role='region' aria-label='Selected fastener' data-button-pair-panel=''
      className={(editing
        ? 'relative z-20 mx-auto mb-[var(--cad-dock,3rem)] w-full max-w-[38rem] shrink-0 border '
        : docked
          ? 'relative z-20 mx-auto mb-[var(--cad-dock,3rem)] w-[min(calc(100%-1rem),30rem)] shrink-0 border '
          : 'absolute inset-x-0 bottom-[var(--cad-dock,3rem)] z-20 mx-auto w-[min(calc(100%-1rem),30rem)] border ') +
        'cad-bottom-panel max-h-[48%] overflow-y-auto overscroll-contain border-borderColor bg-bgColor text-micro'}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (editing) finishEdit(onCancel);
        else onClose();
      }}>
      <header className='flex min-h-9 items-center justify-between gap-2 px-3 py-1.5'>
        <h3 className='font-semibold'>{editing ? 'Placket row' : title}</h3>
        <div className='flex items-center gap-2'>
          {!editing && <Button type='button' size='xs' variant='underline' className='min-h-7'
            onClick={onFocusPair}>Focus pair</Button>}
          <Close type='button' className='cad-panel-close' title='Clear fastener selection'
            aria-label='Clear fastener selection' onClick={onClose} />
        </div>
      </header>
      {!editing && onSlide && <div className='flex items-center gap-1 px-3 pb-2'>
        <span className='mr-auto'>Slide pair</span>
        {[-1, 1].map((step) => <Button key={step} type='button' size='xs' variant='secondary'
          disabled={disabled} onClick={() => onSlide(step)}>{step > 0 ? '+' : ''}{step} mm</Button>)}
      </div>}
      {!editing && <dl className='grid grid-cols-2 gap-2 border-y border-hairline bg-pageBg px-3 py-2 tabular-nums'>
        <div>
          <dt className='text-labelColor'>Minimum button clearance</dt><dd className='m-0'>{clearance(check.aMm)}</dd>
        </div>
        <div>
          <dt className='text-labelColor'>Minimum buttonhole clearance</dt><dd className='m-0'>{clearance(check.bMm)}</dd>
        </div>
        {check.holeTooShort && <p role='alert' className='col-span-full'>Buttonhole {mm(check.holeLengthMm)} is shorter than its button.</p>}
        {check.alignmentMm !== undefined && (
          <div className='col-span-full flex items-baseline gap-2'>
            <dt className='text-labelColor'>Along the placket</dt>
            <dd className='m-0'>{Math.abs(check.alignmentMm) <= 0.2
              ? 'Pair aligned' : 'Review alignment · ' + mm(Math.abs(check.alignmentMm)) + ' offset'}</dd>
          </div>
        )}
      </dl>}
      {editing ? (
        <form aria-label='Even button spacing' className='grid gap-2 px-3 py-2'
          onSubmit={(event) => {
            event.preventDefault();
            if (layout && !disabled) finishEdit(onApply);
          }}>
          <div className='cad-panel-actions flex flex-wrap items-end gap-2'>
            <label className='grid gap-1'>Pairs in row
              <Input ref={countInput} className='w-20' type='number' min='2' max='30' step='1' required
                value={draft} onChange={(event: ChangeEvent<HTMLInputElement>) => onCount(event.currentTarget.value)} />
            </label>
            <Button type='button' size='xs' variant='secondary' className='min-h-7'
              onClick={() => finishEdit(onCancel)}>Cancel</Button>
            <Button type='submit' size='xs' variant='main' className='min-h-7'
              disabled={!layout || disabled}>Apply spacing</Button>
          </div>
          {error ? <p role='alert'>{error}</p> : layout && <p role='status' className='text-labelColor'>
            {Math.abs(layout.buttonPitch - layout.holePitch) <= 0.05
              ? mm(layout.buttonPitch) + ' between pairs'
              : 'Button spacing ' + mm(layout.buttonPitch) + ' · Buttonhole spacing ' + mm(layout.holePitch)}
          </p>}
          <p className='text-labelColor'>Uses the current first and last positions.</p>
        </form>
      ) : (
        <div className='cad-panel-actions flex flex-wrap items-center gap-2 px-3 py-2'>
          <div className='cad-panel-actions flex min-w-32 flex-1 flex-wrap items-center gap-2'>
            <Button type='button' size='xs' variant='secondary' className='min-h-7'
              disabled={disabled} onClick={onToggle}>{closed ? 'Unfasten' : 'Fasten'}</Button>
            <span className='text-labelColor'>{closed ? 'Fastened in fitting' : 'Open in fitting'}</span>
          </div>
          {count !== undefined && <Button ref={edit} type='button' size='xs' variant='secondary'
            className='min-h-7' disabled={disabled} data-edit-placket-row='' onClick={onEdit}>
            Space row evenly · {count} pairs
          </Button>}
        </div>
      )}
    </div>
  );
}

export function ButtonRowPreview({ fixture, pieceId, pairs, unit }: {
  fixture: ShirtFixture;
  pieceId: string;
  pairs: readonly ShirtFastener[];
  unit: number;
}) {
  return (
    <g aria-hidden pointerEvents='none' data-button-row-preview=''
      fill='none' stroke='var(--color-highlightColor)' strokeDasharray='3 2'>
      {pairs.flatMap((pair) => {
        const button = pair.a.pieceId === pieceId ? fastenerPoint(fixture, pair.a) : undefined;
        const hole = pair.b.pieceId === pieceId ? fastenerPoint(fixture, pair.b) : undefined;
        return [
          button && <circle key={pair.id + ':button'} cx={button.x} cy={-button.y}
            r={Math.max(3 * unit, pair.diameterMm / 2)} fill='var(--color-highlightColor)'
            fillOpacity={0.12} strokeWidth={1.5} vectorEffect='non-scaling-stroke' />,
          hole && <polyline key={pair.id + ':buttonhole'} points={ptsAttr(buttonholePoints(pair, hole))}
            strokeWidth={2} vectorEffect='non-scaling-stroke' />,
        ];
      })}
    </g>
  );
}
