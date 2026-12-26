import { useEffect, useRef, useState } from 'react';
import { Input, Button, Close } from 'ui';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import { type linkCollarGeometry, type readCollarNeckline } from './collar-unit';
import type { ShirtPoint } from './fixture';

type CollarPreview = ReturnType<typeof linkCollarGeometry>;
type Neckline = ReturnType<typeof readCollarNeckline>;
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const mm = (value: number) => number.format(value) + ' mm';
const points = (line: readonly ShirtPoint[]) => line.map(({ x, y }) => x + ',' + -y).join(' ');
const small = 'min-h-8 normal-case!';

export function CollarUnitPanel({
  neckline,
  linked,
  result,
  error,
  blocker,
  onPreview,
  onClear,
  onApply,
  onClose,
}: {
  neckline: Neckline;
  linked: boolean;
  result?: CollarPreview;
  error?: string;
  blocker?: string;
  onPreview: (drop: number) => void;
  onClear: () => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const [height, setHeight] = useState(() => (matchMedia('(max-width: 420px)').matches ? 76 : 56));
  const [drop, setDrop] = useState('0');
  const input = useRef<HTMLInputElement>(null);
  const apply = useRef<HTMLButtonElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (result) apply.current?.focus({ preventScroll: true });
  }, [result]);
  const next = result?.neckline ?? neckline;
  const before = neckline.reduce((sum, { mm: length }) => sum + length, 0);
  const after = next.reduce((sum, { mm: length }) => sum + length, 0);
  const enabled = !blocker && drop.trim() && Math.abs(Number(drop)) <= 15;
  return (
    <CanvasBottomPanel
      id='lekalo-collar-unit'
      label='Collar unit'
      resizeLabel='Collar unit panel height'
      className='@container/collar'
      height={height}
      onHeight={setHeight}
      onClose={onClose}
    >
      <form
        className='flex min-h-0 flex-1 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (enabled && !result) onPreview(Number(drop));
        }}
      >
        <header className={canvasPanelHeaderClass}>
          <h2 className='text-small font-semibold'>Collar unit</h2>
          <Close type='button' aria-label='Close collar unit' onClick={onClose} />
        </header>
        <div
          className={
            canvasPanelBodyClass +
            ' grid content-start gap-3 px-3 py-2 text-micro @min-[38rem]/collar:grid-cols-2'
          }
        >
          <section
            aria-label='Neckline and stand measurements'
            className='grid min-w-0 content-start gap-2 @min-[38rem]/collar:col-start-1 @min-[38rem]/collar:row-start-1'
          >
            {blocker && (
              <p role='alert' className='break-words text-error'>
                {blocker}
              </p>
            )}
            <div className='flex flex-wrap items-end justify-between gap-2'>
              <label className='grid min-w-0 gap-1'>
                Change in front neck drop (mm)
                <Input
                  ref={input}
                  type='number'
                  disabled={!!blocker}
                  min='-15'
                  max='15'
                  step='any'
                  required
                  value={drop}
                  className='w-31 tabular-nums'
                  onChange={(event) => {
                    setDrop(event.currentTarget.value);
                    onClear();
                  }}
                />
              </label>
              <span className='text-labelColor'>Positive lowers the current neckline.</span>
            </div>
            <div className='flex flex-wrap justify-between gap-1 border-y border-hairline py-1.5 tabular-nums'>
              <span>Neckline</span>
              <strong>
                {mm(before)}
                {result && ' \u2192 ' + mm(after)}
              </strong>
            </div>
            {!blocker && error && (
              <p role='alert' className='break-words text-error'>
                {error}
              </p>
            )}
          </section>
          {result && <CollarUnitDrawing result={result} />}
          {result && (
            <dl
              aria-label='Affected stitch lines'
              className='grid gap-y-1 tabular-nums @min-[38rem]/collar:col-start-1 @min-[38rem]/collar:row-start-2'
            >
              {next.map(({ label, mm: length }, index) => (
                <div key={label} className='flex justify-between gap-2'>
                  <dt>{label}</dt>
                  <dd>
                    {mm(neckline[index]!.mm)} {'\u2192'} {mm(length)}
                  </dd>
                </div>
              ))}
              <div className='mt-1 flex justify-between gap-2 border-t border-hairline pt-1.5'>
                <dt>Stand to neckline</dt>
                <dd>{mm(after)}</dd>
              </div>
              <div className='flex justify-between gap-2'>
                <dt>Collar to stand</dt>
                <dd>{mm(lineLength(result.upper))}</dd>
              </div>
            </dl>
          )}
        </div>
        <footer className='flex shrink-0 items-center justify-between gap-2 border-t border-hairline px-3 py-1.5'>
          <Button type='button' size='xs' variant='secondary' className={small} onClick={onClose}>
            Cancel
          </Button>
          {result ? (
            <Button
              ref={apply}
              type='button'
              size='xs'
              variant='main'
              className={small}
              disabled={!!blocker}
              onClick={onApply}
            >
              {linked ? 'Update collar unit' : 'Link collar unit'}
            </Button>
          ) : (
            <Button type='submit' size='xs' variant='main' className={small} disabled={!enabled}>
              Preview changes
            </Button>
          )}
        </footer>
      </form>
    </CanvasBottomPanel>
  );
}

function lineLength(path: readonly ShirtPoint[]) {
  return path.slice(1).reduce((sum, point, index) => {
    const previous = path[index]!;
    return sum + Math.hypot(point.x - previous.x, point.y - previous.y);
  }, 0);
}

function CollarUnitDrawing({ result }: { result: CollarPreview }) {
  const { leaf, stand } = result.drawing;
  const gap = 16;
  const separate = (path: readonly ShirtPoint[]) => path.map(({ x, y }) => ({ x, y: y + gap }));
  const shifted = separate(leaf);
  const span = [...stand, ...shifted];
  const xs = span.map(({ x }) => x),
    ys = span.map(({ y }) => -y);
  const left = Math.min(...xs) - 8,
    top = Math.min(...ys) - 8;
  return (
    <figure className='grid min-w-0 content-start gap-1 text-labelColor @min-[38rem]/collar:col-start-2 @min-[38rem]/collar:row-span-2 @min-[38rem]/collar:row-start-1'>
      <svg
        role='img'
        aria-label='Collar and stand with three matching notch stations'
        viewBox={[left, top, Math.max(...xs) - left + 8, Math.max(...ys) - top + 8].join(' ')}
        className='h-auto min-h-16 w-full bg-pageBg @min-[38rem]/collar:max-h-44'
        data-collar-unit-diagram=''
      >
        {[stand, shifted].map((outline, index) => (
          <polygon
            key={index}
            points={points(outline)}
            fill='var(--color-bgColor)'
            stroke='var(--color-textColor)'
            strokeWidth={1}
            vectorEffect='non-scaling-stroke'
          />
        ))}
        {result.standLower.map((line, index) => (
          <polyline
            key={index}
            points={points(line)}
            fill='none'
            stroke='var(--color-highlightColor)'
            strokeWidth={1.5}
            vectorEffect='non-scaling-stroke'
          />
        ))}
        {[result.upper, separate(result.upper)].map((line, index) => (
          <polyline
            key={index}
            points={points(line)}
            fill='none'
            stroke='var(--color-textColor)'
            strokeDasharray='3 3'
            strokeWidth={1.5}
            vectorEffect='non-scaling-stroke'
          />
        ))}
        {[...result.markers.lower, ...result.markers.upper, ...separate(result.markers.upper)].map(
          ({ x, y }, index) => (
            <circle
              key={index}
              cx={x}
              cy={-y}
              r={3.5}
              fill='var(--color-bgColor)'
              stroke='var(--color-highlightColor)'
              strokeWidth={1.5}
              vectorEffect='non-scaling-stroke'
              data-collar-notch=''
            />
          ),
        )}
      </svg>
      <figcaption className='flex flex-wrap gap-x-3 gap-y-1'>
        <span className='inline-flex items-center gap-1'>
          <i aria-hidden className='w-4 border-t border-highlightColor' />
          Stand to neckline
        </span>
        <span className='inline-flex items-center gap-1'>
          <i aria-hidden className='w-4 border-t border-dashed border-textColor' />
          Collar to stand
        </span>
        <span className='inline-flex items-center gap-1'>
          <i aria-hidden className='size-2 rounded-full border border-highlightColor' />
          Shoulder and center back notches
        </span>
      </figcaption>
    </figure>
  );
}
