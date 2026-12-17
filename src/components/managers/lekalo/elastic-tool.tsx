import { useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, InfoCircledIcon, Input, Text } from 'ui';
import { hitTestAddPoint, type AddedPointHit } from './add-point-tool';
import { dartEdge } from './darts';
import { projectElastic, type Elastic, type ElasticPaths } from './elastic';
import type { ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';

export type ElasticMode = Elastic['kind'];
const label = { elastic: 'Elastic', shirring: 'Shirring' } as const;

export function ElasticIcon({ mode = 'elastic' }: { mode?: ElasticMode }) {
  return <svg viewBox='0 0 22 22' width={18} height={18} fill='none' stroke='currentColor' strokeWidth='1.5'
    strokeLinecap='round' strokeLinejoin='round' aria-hidden>
    {mode === 'elastic' ? <path d='M1.5 11H5m-1.6-2 2 2-2 2m4.2-2 1.3-4 1.6 8 1.5-8 1.7 8 1.2-4m2.5 0h3m-1.5-2-2 2 2 2' /> :
      <path d='M2 5c4-5 7 5 12 0 2-2 4-2 6 0M2 11c4-5 7 5 12 0 2-2 4-2 6 0M2 17c4-5 7 5 12 0 2-2 4-2 6 0' />}
  </svg>;
}

export function ElasticMenu({ active, onMode }: { active: ElasticMode; onMode: (mode: ElasticMode) => void }) {
  const [help, setHelp] = useState<ElasticMode>();
  return <div role='group' aria-label='Elastic tools' className='space-y-1'>
    {(['elastic', 'shirring'] as const).map((mode) => (
      <div key={mode}>
        <div className='flex items-center gap-1'>
          <Button type='button' size='xs' variant={active === mode ? 'main' : 'secondary'} className='min-h-8 flex-1 normal-case! text-left!'
            aria-pressed={active === mode} onClick={() => onMode(mode)}>
            <span className='flex items-center gap-2'><ElasticIcon mode={mode} />{label[mode]}</span>
          </Button>
          <Button type='button' size='xs' variant='default' aria-label={`Help for ${label[mode]}`} aria-expanded={help === mode}
            className='grid! size-7 place-items-center p-0' onClick={() => setHelp(help === mode ? undefined : mode)}>
            <InfoCircledIcon width={15} height={15} aria-hidden />
          </Button>
          {mode === 'elastic' && <kbd className='border border-borderColor px-1 text-micro'>E</kbd>}
        </div>
        {help === mode && <Text component='p' size='micro' className='px-1 pt-1'>
          {mode === 'elastic' ? 'Click a free edge for a casing, or an internal line for sewn elastic.' :
            'Click an edge or internal line to start parallel rows of elastic thread.'}
        </Text>}
      </div>
    ))}
  </div>;
}

export function useElasticTool(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  operations: readonly Elastic[],
  onChange: (operations: readonly Elastic[]) => void,
) {
  const [mode, setMode] = useState<ElasticMode>();
  const [last, setLast] = useState<ElasticMode>('elastic');
  const [selected, setSelected] = useState<Elastic>();
  const [hover, setHover] = useState<AddedPointHit>();
  const [error, setError] = useState('');
  function begin(next?: ElasticMode) {
    setMode(next); setHover(undefined); setSelected(undefined); setError('');
    if (next) setLast(next);
  }
  function escape() {
    if (!selected) return false;
    setSelected(undefined); setError(''); return true;
  }
  function locate(event: PointerEvent<HTMLDivElement>) {
    return hitTestAddPoint(event, fixture, marks.filter((mark) => mark.mode === 'line' && !mark.guideline))?.hit;
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!mode) return false;
    setHover(locate(event)); return true;
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!mode || event.button !== 0 || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest('svg[data-sheet-viewport]')) return false;
    event.preventDefault(); event.stopPropagation();
    const existing = event.target.closest('[data-elastic-operation]')?.getAttribute('data-elastic-operation');
    const saved = existing && operations.find(({ id }) => id === existing);
    if (saved) {
      setSelected(saved); setMode(saved.kind); setLast(saved.kind); setError(''); return true;
    }
    const hit = locate(event);
    if (!hit) { setError('Click an edge or an internal line.'); return true; }
    const { piece, mark } = hit;
    const vertex = piece.contours[0].vertices;
    let target: Elastic['target'];
    if (mark) target = { type: 'line', markId: mark.id, inward: hit.side > 0 ? -1 : 1 };
    else {
      const { startId, endId } = dartEdge(piece, hit.index, hit.a);
      target = { type: 'edge', from: startId ?? vertex[hit.index]!.vertexId, to: endId ?? vertex[(hit.index + 1) % vertex.length]!.vertexId };
    }
    const match = operations.find(({ pieceId, kind, target: saved }) => pieceId === piece.pieceId && kind === mode &&
      JSON.stringify(saved) === JSON.stringify(target));
    setSelected(match ?? {
      id: 'elastic-' + crypto.randomUUID(), kind: mode, pieceId: piece.pieceId, target,
      ratio: mode === 'elastic' ? 1.5 : 1.8, rows: 5, spacingMm: 15, widthMm: 10,
    });
    setError(''); return true;
  }
  function update(event: ChangeEvent<HTMLInputElement>) {
    if (!selected) return;
    const field = event.currentTarget.name as 'ratio' | 'rows' | 'spacingMm' | 'widthMm';
    const value = event.currentTarget.valueAsNumber;
    if (Number.isFinite(value)) setSelected({ ...selected, [field]: value });
  }
  let preview: ElasticPaths | undefined;
  let invalid = '';
  try { if (selected) preview = projectElastic(fixture, marks, selected); }
  catch (reason) { invalid = reason instanceof Error ? reason.message : String(reason); }
  function overlay(pieceId: string) {
    const rows = (fixture.authoredElastic ?? []).filter(({ operation }) => operation.pieceId === pieceId && operation.id !== selected?.id);
    if (preview?.operation.pieceId === pieceId) rows.push(preview);
    if (!rows.length) return null;
    return <g fill='none' data-elastic-rows='true' pointerEvents='none'>
      {rows.map(({ operation, rows }) => <g key={operation.id} data-elastic-operation={operation.id}>
        {rows.map((row, i) => (
          <polyline key={i} points={row.map(({ x, y }) => `${x},${-y}`).join(' ')}
            stroke='var(--color-highlightColor)' strokeDasharray={operation.kind === 'shirring' ? '4 3' : '8 3'}
            strokeWidth={operation.id === selected?.id ? 2 : 1.4} vectorEffect='non-scaling-stroke'
            pointerEvents={mode ? 'stroke' : 'none'} />
        ))}
      </g>)}
    </g>;
  }
  function save(remove = false) {
    if (!selected) return;
    const others = operations.filter(({ id }) => id !== selected.id);
    try {
      onChange(remove ? others : [...others, selected]);
      setSelected(undefined); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  const controls = mode && <div className='pointer-events-auto max-w-full border border-borderColor bg-bgColor px-2 py-1 text-micro'>
    {selected ? <form key={selected.id} aria-label={selected.kind === 'shirring' ? 'Shirring settings' : 'Elastic settings'}
      className='flex flex-wrap items-center gap-2' onSubmit={(event) => { event.preventDefault(); if (!invalid) save(); }}>
      <Text component='span' size='micro'>{selected.kind === 'shirring' ? 'Shirring' : selected.target.type === 'edge' ? 'Elastic casing' : 'Sewn elastic'}</Text>
      {selected.kind === 'shirring' && <>
        <label className='flex items-center gap-1'>Rows<Input name='rows' type='number' min={1} max={20} required defaultValue={selected.rows} onChange={update} className='w-14' /></label>
        <label className='flex items-center gap-1'>Spacing (mm)<Input name='spacingMm' type='number' min={6} max={25} step='any' required defaultValue={selected.spacingMm} onChange={update} className='w-16' /></label>
      </>}
      <label className='flex items-center gap-1'>Gathers ×<Input name='ratio' type='number' min={1}
        max={selected.kind === 'elastic' && selected.target.type === 'edge' ? 1.67 : 4} step='any' required
        defaultValue={selected.ratio} onChange={update} className='w-16' /></label>
      {selected.kind === 'elastic' && <label className='flex items-center gap-1'>Width (mm)<Input name='widthMm' type='number'
        min={2} max={50} step='any' required defaultValue={selected.widthMm} onChange={update} className='w-16' /></label>}
      {preview && <span role='status'>{selected.kind === 'shirring' && `${preview.rows.length} rows · `}
        {Number(preview.cutLengthMm.toFixed(1))} mm finished</span>}
      <Button type='submit' size='xs' variant='main' disabled={!!invalid}>Apply</Button>
      {operations.some(({ id }) => id === selected.id) &&
        <Button type='button' size='xs' variant='underline' onClick={() => save(true)}>Remove</Button>}
      <Button type='button' size='xs' variant='underline' onClick={escape}>Cancel</Button>
    </form> : 'Click an edge or an internal line.'}
    {(error || invalid) && <p role='alert'>{error || invalid}</p>}
  </div>;
  return { mode, last, begin, escape, pick, move, overlay, controls, edgeHint: hover, clearHover: () => setHover(undefined) };
}
