import { useMemo, useState } from 'react';
import { Input } from 'ui';
import { Command } from './contour-controls';
import type { Tolerance } from './contour-seams';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ShirtPieceEdits } from './piece-edits';
import { checkMarkSeams } from './production-marks';
import { productionLayers } from './production-layers';
import { ProductionPaper } from './production-paper';
import {
  pairGauge,
  pairNotches,
  pairOptions,
  type PairChange,
  type PairMode,
} from './production-pair';

type Props = {
  id: string;
  base: ShirtFixture;
  fixture: ShirtFixture;
  edits: ShirtPieceEdits;
  tolerance: Tolerance;
  skipped: ReadonlySet<string>;
  change: PairChange;
  disabled: boolean;
  mode?: PairMode;
  select: (mode?: PairMode) => void;
  open: () => void;
  review: () => void;
  fileStatus: string;
};
const caption = { outside: 'add cut', inside: 'add stitch', zero: 'no allowance' };
const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ProductionPair({
  id,
  base,
  fixture,
  edits,
  mode,
  select,
  change,
  tolerance,
  skipped,
  open,
  review,
  fileStatus,
  disabled,
}: Props) {
  const options = useMemo(
    () => pairOptions(base, fixture, id, edits[id]),
    [base, fixture, edits, id],
  );
  const { layers: original, modes, width, onFold } = options;
  const [value, setValue] = useState(String(width || 10));
  const [error, warn] = useState('');
  const [at, measure] = useState<ShirtPoint>();
  const [active, focus] = useState<number>();
  const mm =
    mode === 'zero'
      ? 0
      : /^(?:\d+([.,]\d{0,2})?|[.,]\d{1,2})$/.test(value.trim())
        ? Number(value.trim().replace(',', '.'))
        : NaN;
  const result = useMemo(() => {
    if (!mode) return;
    try {
      const { preview, affected } = change(id, { mode, mm }, false);
      const table = preview.tableProjection.pieces.find((p) => p.pieceId === id)!;
      return { preview, affected, layers: productionLayers(preview, table) };
    } catch (e) {
      return { error: describe(e) };
    }
  }, [fixture, base, edits, id, mode, mm, skipped, tolerance.unit, tolerance.limit, disabled]);
  const layers = result?.layers ?? original;
  const before = useMemo(
    () => checkMarkSeams(fixture, id, tolerance, skipped),
    [fixture, id, tolerance.unit, tolerance.limit, skipped],
  );
  const links = useMemo(
    () => (result?.preview ? checkMarkSeams(result.preview, id, tolerance, skipped) : before),
    [result, before, id, tolerance.unit, tolerance.limit, skipped],
  );
  const notches = useMemo(() => pairNotches(layers, original), [layers, original]);
  const current = active !== undefined ? notches[active] : undefined;
  const moved = notches.filter((n) => n.moved).length;
  const invalid = notches.filter((n) => n.off || n.collision).length;
  const gauge = useMemo(() => pairGauge(layers, current, at), [layers, current, at]);
  const once = edits[id];
  const unchanged =
    mode === 'zero'
      ? fixture.confirmedZero?.has(id)
      : mode === 'outside'
        ? (once?.allowanceMm ?? once?.allowanceProfile?.defaultMm) === mm
        : mode === 'inside' && once?.stitchInsetMm === mm;
  const seam = layers.seam;
  const ghost =
    result?.preview &&
    original.seam &&
    !original.pendingCut &&
    !unchanged &&
    !fixture.confirmedZero?.has(id)
      ? once?.stitchInsetMm
        ? original.seam
        : original.cut
      : undefined;
  const message = error || result?.error;
  const selectMode = (m?: PairMode) => {
    warn('');
    if (!m) setValue(String(width || 10));
    measure(undefined);
    focus(undefined);
    select(m);
  };
  const apply = () => {
    if (!mode || disabled || unchanged || !result?.preview) return;
    try {
      change(id, { mode, mm }, true);
      selectMode();
    } catch (e) {
      warn(describe(e));
    }
  };
  const explanation =
    mode === 'inside'
      ? 'Keep cut · stitch inside'
      : mode === 'outside'
        ? 'Keep stitch · cut outside' + (onFold ? ' · 0 mm on fold' : '')
        : mode === 'zero'
          ? 'Cut and stitch on the same line · 0 mm'
          : layers.pendingCut
            ? 'Only the stitch line is known. Add a cut edge.'
            : !seam
              ? 'One outline. Keep it as cut or stitch?'
              : fixture.confirmedZero?.has(id)
                ? 'No allowance · 0 mm confirmed'
                : options.protectedEdges
                  ? 'Shaped allowance · edit edges in contour'
                  : 'Select an edge to measure the allowance';
  return (
    <>
      <div
        className='flex shrink-0 items-center justify-between gap-1 border-b border-hairline px-2'
        data-pair-review={mode ?? 'current'}
      >
        <div className='flex items-center gap-3'>
          {!layers.pendingCut && (
            <span className='flex items-center gap-1'>
              <span className='w-4 border-t border-textColor' />
              Cut
            </span>
          )}
          {(seam || layers.pendingCut) && (
            <span className='flex items-center gap-1 text-highlightColor'>
              <span className='w-4 border-t border-dashed border-highlightColor' />
              Stitch
            </span>
          )}
          {ghost && (
            <span className='flex items-center gap-1 text-labelColor'>
              <span className='w-4 border-t border-dotted border-labelColor' />
              Was
            </span>
          )}
        </div>
        {notches.length ? (
          <Command
            label='Inspect next notch'
            pressed={!!current}
            onClick={() => {
              measure(undefined);
              focus(
                active === undefined ? 0 : active + 1 < notches.length ? active + 1 : undefined,
              );
            }}
          >
            <span className={invalid ? 'text-error' : ''}>
              {current
                ? 'notch ' + (active! + 1) + '/' + notches.length
                : 'notches ' + notches.length}
              {invalid ? ' · ' + invalid + ' !' : moved ? ' · ' + moved + ' moved' : ''}
            </span>{' '}
            →
          </Command>
        ) : (
          <span className='py-2 text-labelColor'>No notches</span>
        )}
      </div>
      <ProductionPaper
        fixture={result?.preview ?? fixture}
        id={id}
        onGesture={() => {}}
        pair={{
          notches,
          active,
          gauge,
          before: ghost,
          measure: (p) => {
            focus(undefined);
            measure(p);
          },
        }}
      />
      <footer className='flex max-h-[50%] shrink-0 flex-col overflow-y-auto border-t border-borderColor px-2 pb-1'>
        <div className='flex flex-wrap items-center justify-between gap-x-3 py-1'>
          <span className={message ? 'text-error' : ''} role={message ? 'alert' : 'status'}>
            {message || (result?.preview ? 'Preview · ' : '') + explanation}
            {result?.affected &&
              result.affected.length > 1 &&
              ' · ' +
                result.affected.map((key) => fixture.pieceDisplayNames.get(key) ?? key).join(' + ')}
          </span>
          {current && (
            <span className='text-labelColor'>
              {current.off
                ? 'Off cut'
                : current.collision
                  ? 'Overlap'
                  : layers.pendingCut
                    ? 'On stitch'
                    : 'On cut'}
              {current.moved
                ? ' · moved ' +
                  Math.hypot(
                    current.at.x - current.moved.x,
                    current.at.y - current.moved.y,
                  ).toFixed(2) +
                  ' mm'
                : ''}
            </span>
          )}
          {links.length > 0 && (
            <details className='open:w-full'>
              <summary className='cursor-pointer py-1'>
                {links.length} linked · {links.filter((s) => s.issue).length} to review
              </summary>
              {links.map((s) => {
                const was = before.find((v) => v.id === s.id);
                return (
                  <p key={s.id}>
                    {s.name} ·{' '}
                    {was && (was.pairs !== s.pairs || was.issue !== s.issue) && (
                      <>
                        {was.pairs} pairs · {was.issue ?? 'Within tolerance'} →{' '}
                      </>
                    )}
                    {s.pairs} pairs · {s.issue ?? 'Within tolerance'}
                  </p>
                );
              })}
            </details>
          )}
        </div>
        <div className='flex flex-wrap items-center justify-between gap-x-2'>
          <div className='flex flex-wrap items-center'>
            {modes.map((m) => (
              <Command
                key={m}
                disabled={disabled}
                pressed={mode === m}
                label={caption[m]}
                onClick={() => selectMode(m)}
              >
                {m === 'zero' ? '0 mm' : m === 'outside' ? 'cut outside' : 'stitch inside'}
              </Command>
            ))}
          </div>
          {mode && mode !== 'zero' && (
            <div className='flex items-center gap-1'>
              {[7, 10, 15].map((n) => (
                <Command
                  key={n}
                  pressed={mm === n}
                  onClick={() => {
                    warn('');
                    setValue(String(n));
                  }}
                >
                  {n}
                </Command>
              ))}
              <Input
                className='w-20 text-small'
                aria-label='Allowance in millimetres'
                inputMode='decimal'
                value={value}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  warn('');
                  setValue(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
              <span>mm</span>
            </div>
          )}
          <div className='ml-auto flex items-center gap-1'>
            {mode ? (
              <>
                <Command onClick={() => selectMode()}>cancel</Command>
                <Command
                  main
                  label='Apply allowance'
                  disabled={disabled || unchanged || !result?.preview}
                  onClick={apply}
                >
                  apply
                </Command>
              </>
            ) : (
              <>
                <Command disabled={disabled} onClick={open}>
                  edit contour
                </Command>
                <Command label='Check production DXF' onClick={review}>
                  {fileStatus} →
                </Command>
              </>
            )}
          </div>
        </div>
      </footer>
    </>
  );
}
