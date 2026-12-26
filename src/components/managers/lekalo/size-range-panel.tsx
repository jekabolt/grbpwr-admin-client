import { useEffect, useRef, useState } from 'react';
import { CheckboxCommon, Input, Button, Close } from 'ui';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import type { checkShirtSize, ShirtSizeRangeEdits } from './size-range';

export type SizeRangeRow = {
  size: string;
  chestMm: number;
  projectedMm?: number;
  checks: ReturnType<typeof checkShirtSize>;
};
export type SizeRangeChange = { size: string; delta: number; independent: boolean };
const format = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const value = (n: number) => format.format(n);
const field = 'tabular-nums';
const action = 'min-h-8 normal-case!';

export function SizeRangePanel({
  rows,
  baseSize,
  saved,
  initial,
  ready,
  preview,
  error,
  expanded,
  onExpanded,
  onClear,
  onPreview,
  onApply,
  onClose,
  onOpenSeam,
  onFit,
}: {
  rows: readonly SizeRangeRow[];
  baseSize: string;
  saved: ShirtSizeRangeEdits;
  initial?: { delta: number; frontShare: number };
  ready: boolean;
  preview: boolean;
  error?: string;
  expanded?: string;
  onExpanded: (size: string | undefined) => void;
  onClear: () => void;
  onPreview: (entries: readonly SizeRangeChange[], frontShare: number) => void;
  onApply: () => void;
  onClose: () => void;
  onOpenSeam: (size: string, seamId: string) => void;
  onFit: () => void;
}) {
  const [height, setHeight] = useState(() => (matchMedia('(max-width: 520px)').matches ? 77 : 60));
  const [delta, setDelta] = useState(String(Number((initial?.delta ?? 0).toFixed(2))));
  const [share, setShare] = useState(String(initial?.frontShare ?? 50));
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [shared, setShared] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const deltaInput = useRef<HTMLInputElement>(null);
  const overrideInput = useRef<HTMLInputElement>(null);
  const apply = useRef<HTMLButtonElement>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => deltaInput.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (editing) overrideInput.current?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    if (preview) apply.current?.focus({ preventScroll: true });
  }, [preview]);
  useEffect(() => {
    if (!expanded) return;
    detailTitle.current?.focus({ preventScroll: true });
    detailTitle.current?.scrollIntoView({ block: 'start' });
  }, [expanded]);
  const checked = (size: string) => selection[size] ?? !saved[size]?.independent;
  const changes = rows
    .filter(({ size }) => checked(size))
    .map(({ size }) => ({
      size,
      delta: (overrides[size] ?? delta).trim() ? Number(overrides[size] ?? delta) : NaN,
      independent:
        overrides[size] !== undefined || (!shared[size] && Boolean(saved[size]?.independent)),
    }));
  const shareValue = share.trim() ? Number(share) : NaN;
  const valid =
    ready &&
    shareValue >= 0 &&
    shareValue <= 100 &&
    changes.length > 0 &&
    changes.every(({ delta }) => Number.isFinite(delta)) &&
    changes.some(({ delta }) => Math.abs(delta) >= 0.02);
  const selected = rows.find(({ size }) => size === expanded);
  const affected = (row: SizeRangeRow) =>
    row.checks.filter(({ lengthIssue, notchIssue }) => lengthIssue || notchIssue);
  const columns = 'grid grid-cols-[3.6rem_minmax(4rem,1fr)_auto] items-center gap-x-1.5';
  return (
    <CanvasBottomPanel
      id='lekalo-size-range'
      label='Size range'
      resizeLabel='Size range panel height'
      height={height}
      onHeight={setHeight}
      onClose={onClose}
      className='@container/sizes'
    >
      <form
        className='flex min-h-0 flex-1 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !preview) onPreview(changes, shareValue);
        }}
      >
        <header className={canvasPanelHeaderClass}>
          <div className='flex min-w-0 flex-wrap items-baseline gap-x-2'>
            <h2 className='text-small font-semibold'>Size range</h2>
            <span className='text-micro text-labelColor'>Base {baseSize}</span>
          </div>
          <Close type='button' aria-label='Close size range' onClick={onClose} />
        </header>
        <div
          className={
            canvasPanelBodyClass +
            ' grid content-start gap-3 px-3 py-2 text-micro @min-[46rem]/sizes:grid-cols-2'
          }
        >
          <section
            className='grid min-w-0 content-start gap-2'
            aria-label='Adjust half chest across sizes'
          >
            <div className='grid grid-cols-2 gap-2'>
              <label className='grid min-w-0 gap-1'>
                Half chest change (mm)
                <Input
                  ref={deltaInput}
                  type='number'
                  step='any'
                  className={field}
                  value={delta}
                  onChange={(event) => {
                    setDelta(event.currentTarget.value);
                    onClear();
                  }}
                />
              </label>
              <label className='grid min-w-0 gap-1'>
                Front share (%)
                <Input
                  type='number'
                  min='0'
                  max='100'
                  step='any'
                  className={field}
                  value={share}
                  onChange={(event) => {
                    setShare(event.currentTarget.value);
                    onClear();
                  }}
                />
              </label>
            </div>
            {!ready && !error && <p role='status'>Loading graded patterns…</p>}
            {rows.length > 0 && (
              <div className='border-y border-hairline'>
                <div className={columns + ' py-1 text-labelColor'}>
                  <span>Apply</span>
                  <span>Half chest (mm)</span>
                  <span>Seams and notches</span>
                </div>
                <ul className='divide-y divide-hairline border-t border-hairline'>
                  {rows.map((row) => {
                    const { size, chestMm, projectedMm } = row;
                    const count = affected(row).length;
                    const custom = overrides[size];
                    return (
                      <li key={size} className='grid gap-y-1 py-1'>
                        <div className={columns}>
                          <label className='inline-flex min-h-8 items-center gap-1.5 font-semibold'>
                            <CheckboxCommon
                              checked={checked(size)}
                              aria-label={'Apply to size ' + size}
                              onChange={(nextChecked) => {
                                setSelection({ ...selection, [size]: nextChecked });
                                onClear();
                              }}
                            />
                            {size}
                          </label>
                          <span className='min-w-0 break-words tabular-nums'>
                            {value(chestMm)}
                            {projectedMm !== undefined && ' → ' + value(projectedMm)}
                          </span>
                          <Button
                            type='button'
                            size='xs'
                            variant={expanded === size ? 'main' : 'secondary'}
                            className='min-h-8 px-1.5 normal-case!'
                            aria-label={'Check seams and notches in size ' + size}
                            aria-expanded={expanded === size}
                            onClick={() => {
                              onExpanded(expanded === size ? undefined : size);
                              setShowAll(false);
                            }}
                          >
                            {count ? count + (count === 1 ? ' issue' : ' issues') : 'Pass'}
                          </Button>
                        </div>
                        <div className='flex min-w-0 items-center justify-between gap-2 pl-4 text-labelColor'>
                          <span>
                            {custom !== undefined
                              ? 'Only ' + size + ' · ' + (custom || '—') + ' mm'
                              : saved[size]?.independent && !shared[size]
                                ? 'Saved exception'
                                : size === baseSize
                                  ? 'Base size'
                                  : ''}
                          </span>
                          {size !== baseSize && (
                            <Button
                              type='button'
                              size='xs'
                              variant='underline'
                              className='min-h-7 px-1 normal-case!'
                              aria-expanded={editing === size}
                              onClick={() => setEditing(editing === size ? undefined : size)}
                            >
                              {'Adjust only ' + size}
                            </Button>
                          )}
                        </div>
                        {editing === size && (
                          <div className='flex flex-wrap items-end gap-2 pl-4 pb-1'>
                            <label className='grid max-w-36 gap-1'>
                              {size + ' change (mm)'}
                              <Input
                                ref={overrideInput}
                                type='number'
                                step='any'
                                className={field}
                                value={custom ?? delta}
                                onChange={(event) => {
                                  setSelection({ ...selection, [size]: true });
                                  setOverrides({ ...overrides, [size]: event.currentTarget.value });
                                  onClear();
                                }}
                              />
                            </label>
                            {(custom !== undefined ||
                              (saved[size]?.independent && !shared[size])) && (
                              <Button
                                type='button'
                                size='xs'
                                variant='secondary'
                                className={action}
                                onClick={() => {
                                  const next = { ...overrides };
                                  delete next[size];
                                  setOverrides(next);
                                  setShared({ ...shared, [size]: true });
                                  setSelection({ ...selection, [size]: true });
                                  onClear();
                                }}
                              >
                                Use shared change
                              </Button>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {error && (
              <p role='alert' className='text-error'>
                {error}
              </p>
            )}
          </section>
          {selected && (
            <section
              aria-label={'Seams and notches in ' + selected.size}
              className='grid min-w-0 content-start gap-1'
            >
              <div className='flex flex-wrap items-center justify-between gap-1 border-b border-hairline pb-1'>
                <h3 ref={detailTitle} tabIndex={-1} className='font-semibold focus:outline-none'>
                  Size {selected.size} checks
                </h3>
                <Button
                  type='button'
                  size='xs'
                  variant='underline'
                  className='min-h-7 normal-case!'
                  aria-pressed={showAll}
                  onClick={() => setShowAll(!showAll)}
                >
                  {showAll ? 'Show only issues' : 'Show all seams'}
                </Button>
              </div>
              {!showAll && !affected(selected).length && <p>All seams and notches passed.</p>}
              <ul className='divide-y divide-hairline'>
                {(showAll ? selected.checks : affected(selected)).map(
                  ({ seam, lengths, lengthDeltaMm, lengthIssue, notchCount, notchIssue }) => (
                    <li key={seam.id} className='grid gap-1 py-1.5'>
                      <div className='flex flex-wrap items-center justify-between gap-1'>
                        <strong>{seam.name}</strong>
                        <Button
                          type='button'
                          size='xs'
                          variant='underline'
                          className='min-h-7 normal-case!'
                          aria-label={'Open ' + seam.name + ' in size ' + selected.size}
                          onClick={() => onOpenSeam(selected.size, seam.id)}
                        >
                          Open seam
                        </Button>
                      </div>
                      {lengths && (
                        <div className='tabular-nums'>
                          A {value(lengths[0])} mm · B {value(lengths[1])} mm
                          {lengthIssue && lengthDeltaMm !== undefined && (
                            <span className='ml-2 text-error'>
                              Gap {value(Math.abs(lengthDeltaMm))} mm
                            </span>
                          )}
                        </div>
                      )}
                      {notchIssue ? (
                        <p className='text-error'>{notchIssue}</p>
                      ) : (
                        <p>{notchCount} paired notches</p>
                      )}
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}
        </div>
        <footer className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-hairline px-3 py-1.5'>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className={action}
            disabled={!ready || preview}
            onClick={onFit}
          >
            Compare 3D fits
          </Button>
          {preview ? (
            <Button
              key='apply'
              ref={apply}
              type='button'
              size='xs'
              variant='main'
              className={action}
              onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
                event.preventDefault();
                onApply();
              }}
            >
              Apply to selected sizes
            </Button>
          ) : (
            <Button
              key='preview'
              type='submit'
              size='xs'
              variant='main'
              className={action}
              disabled={!valid}
            >
              Preview changes
            </Button>
          )}
        </footer>
      </form>
    </CanvasBottomPanel>
  );
}
