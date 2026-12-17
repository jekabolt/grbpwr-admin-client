import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Button, Input } from 'ui';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  backWidthArea, backWidthDefaults, backWidthZone, localBackPiece, readBackWidthFrame,
  type BackWidthDraft, type BackWidthSection,
} from './local-back-width';
import type { PrecisionPreview } from './precision-pattern-preview';

export type BackWidthPreview = {
  checked: BackWidthSection;
  area: number;
  impact: PrecisionPreview;
};

type Options<Plan> = {
  plan: (frame: ReturnType<typeof readBackWidthFrame>, zone: ReturnType<typeof backWidthZone>, change: number) =>
    Plan & BackWidthPreview;
  apply: (plan: Plan & BackWidthPreview) => void;
  focusPiece: (id: string) => void;
  restoreFocus: () => void;
};

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const mm = (value: number) => number.format(value) + ' mm';
const points = (line: readonly ShirtPoint[]) => line.map(({ x, y }) => x + ',' + -y).join(' ');
const inputClass = 'min-h-8 min-w-0 px-1 tabular-nums';
const initial: BackWidthDraft = { level: '85', height: '120', change: '0' };
const fields = [
  { key: 'change', label: 'Width change (mm)' },
  { key: 'level', label: 'Level below yoke (mm)' },
  { key: 'height', label: 'Area height (mm)' },
] as const;

export function useLocalBackWidth<Plan>(
  fixture: ShirtFixture, { plan, apply, focusPiece, restoreFocus }: Options<Plan>,
) {
  const pieceId = localBackPiece(fixture);
  const [draft, setDraft] = useState<BackWidthDraft>();
  const [section, setSection] = useState<'adjust' | 'seams'>('adjust');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const support = useMemo(() => {
    if (!draft) return;
    try {
      const frame = readBackWidthFrame(fixture);
      return { frame, zone: backWidthZone(frame, draft) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [fixture, draft]);

  const preview = useMemo(() => {
    if (!draft?.change.trim() || Number(draft.change) === 0 || !support?.frame || !support.zone) return;
    try {
      return { value: plan(support.frame, support.zone, Number(draft.change)) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [draft, plan, support]);

  function begin() {
    if (!pieceId) return;
    try { setDraft(backWidthDefaults(readBackWidthFrame(fixture))); }
    catch { setDraft(initial); }
    setSection('adjust');
    setError('');
    requestAnimationFrame(() => { focusPiece(pieceId); focus(); });
  }

  function focus() {
    input.current?.focus({ preventScroll: true });
  }

  function cancel() {
    setDraft(undefined);
    setError('');
  }

  function close() {
    cancel();
    restoreFocus();
  }

  function commit() {
    if (!preview?.value) return;
    try {
      apply(preview.value);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function overlay(id: string, unit: number) {
    if (!draft || id !== pieceId || !support?.zone) return null;
    const { zone } = support;
    const changed = preview?.value;
    const measure = changed?.checked ?? zone.section;
    return <g aria-hidden pointerEvents='none' data-local-width-overlay=''>
      {changed?.impact.pieces.get(id)?.map(({ before, after, closed }, index) => {
        const Line = closed ? 'polygon' : 'polyline';
        return <g key={index} fill='none'>
          <Line points={points(before)} stroke='var(--color-labelColor)' strokeDasharray='4 3'
            strokeWidth={1.4} vectorEffect='non-scaling-stroke' data-local-width-before='' />
          <Line points={points(after)} stroke='var(--color-highlightColor)' strokeWidth={1.8}
            vectorEffect='non-scaling-stroke' data-local-width-after='' />
        </g>;
      })}
      <g fill='none' stroke='var(--color-labelColor)' strokeDasharray='1 3'>
        {zone.boundaryLines.map((line, index) => <polyline key={index} points={points(line)}
          strokeWidth={1} vectorEffect='non-scaling-stroke' data-local-width-boundary='' />)}
      </g>
      <polyline points={points(measure.ends)} fill='none' stroke='var(--color-highlightColor)'
        strokeWidth={2} vectorEffect='non-scaling-stroke' data-local-width-section='' />
      {measure.ends.map(({ x, y }, index) => <circle key={index} cx={x} cy={-y} r={3 * unit}
        fill='var(--color-bgColor)' stroke='var(--color-highlightColor)' strokeWidth={1.5} vectorEffect='non-scaling-stroke' />)}
    </g>;
  }

  const warning = error || support?.error || preview?.error;
  const affected = preview?.value?.impact.seams ?? [];
  const controls = draft && <form aria-label='Local back width' className='flex min-h-0 flex-col text-micro'
    onKeyDown={(event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}
    onSubmit={(event) => { event.preventDefault(); commit(); }}>
    <header className='flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-hairline px-2 py-1'>
      <h2 className='text-small font-semibold'>Local back width</h2>
      {affected.length > 0 && <div role='group' aria-label='Local width view' className='flex gap-0.5 @min-[34rem]:hidden'>
        <Button type='button' size='xs' variant={section === 'adjust' ? 'main' : 'secondary'}
          className='min-h-7 normal-case!' aria-pressed={section === 'adjust'} onClick={() => setSection('adjust')}>Adjust</Button>
        <Button type='button' size='xs' variant={section === 'seams' ? 'main' : 'secondary'}
          className='min-h-7 normal-case!' aria-pressed={section === 'seams'} onClick={() => setSection('seams')}>Seams</Button>
      </div>}
      {support?.zone && <div aria-label='Contour preview legend' className='flex flex-wrap gap-2 text-labelColor'>
        {preview?.value && <>
          <span className='inline-flex items-center gap-1'><i aria-hidden className='w-3 border-t border-dashed' />Before</span>
          <span className='inline-flex items-center gap-1'><i aria-hidden className='w-3 border-t border-highlightColor' />Preview</span>
        </>}
        <span className='inline-flex items-center gap-1'><i aria-hidden className='w-3 border-t border-dotted' />Area limits</span>
      </div>}
    </header>
    <div className='grid min-h-0 gap-1.5 overflow-y-auto overscroll-contain px-2 py-1.5'>
      <div className={'grid grid-cols-3 gap-1.5' + (section === 'seams' && affected.length ? ' @max-[34rem]:hidden' : '')}>
        {fields.map(({ key, label }) => <label key={key} className='grid min-w-0 content-end gap-0.5'>
          {label}
          <Input ref={key === 'change' ? input : undefined} type='number' step='any' className={inputClass} value={draft[key]}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setError('');
              setDraft({ ...draft, [key]: event.currentTarget.value });
            }} />
        </label>)}
      </div>
      {warning && <p role='alert' className='text-errorColor'>{warning}</p>}
      {support?.zone && <dl className='grid grid-cols-2 gap-1.5 tabular-nums' aria-label='Back measurements'>
        <div><dt className='text-labelColor'>Width at level</dt><dd data-local-width-measure=''>
          {mm(support.zone.section.width)}{preview?.value && <> {'\u2192'} <strong>{mm(preview.value.checked.width)}</strong></>}
        </dd></div>
        <div><dt className='text-labelColor'>Stitch area (cm{'\u00b2'})</dt><dd data-local-width-area=''>
          {number.format(backWidthArea(support.frame.stitch))}
          {preview?.value && <> {'\u2192'} <strong>{number.format(preview.value.area)}</strong></>}
        </dd></div>
      </dl>}
      {affected.length > 0 && <table aria-label='Affected seam lengths' className={'w-full text-left tabular-nums' +
        (section === 'adjust' ? ' @max-[34rem]:hidden' : '')}>
        <thead className='border-b border-hairline'><tr>
          <th scope='col' className='font-medium'>Back seam</th><th scope='col' className='font-medium text-right'>Before {'\u2192'} Preview (mm)</th>
        </tr></thead>
        <tbody>
          {affected.map(({ id, name, before, after, sides }) => {
            const index = sides.findIndex((side) => side.some(({ pieceId: sidePiece }) => sidePiece === pieceId));
            return <tr key={id} className='border-b border-hairline'>
              <th scope='row' className='py-0.5 pr-1 font-normal'>{name}</th>
              <td className='text-right'>{before && after && index >= 0
                ? <>{number.format(before[index]!)} {'\u2192'} <strong>{number.format(after[index]!)}</strong></>
                : 'Review seam'}</td>
            </tr>;
          })}
        </tbody>
      </table>}
    </div>
    <footer className='flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-hairline px-2 py-1.5'>
      <span className='text-labelColor'>Yoke and hem fixed</span>
      <div className='ml-auto flex gap-1.5'>
        <Button type='button' size='xs' variant='secondary' className='min-h-8 normal-case!' onClick={close}>Cancel</Button>
        <Button type='submit' size='xs' variant='main' className='min-h-8 normal-case!' disabled={!preview?.value}>Apply width</Button>
      </div>
    </footer>
  </form>;

  return { pieceId, available: Boolean(pieceId), active: Boolean(draft), begin, focus, cancel, close, overlay, controls };
}
