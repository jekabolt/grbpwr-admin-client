import { useMemo, useState } from 'react';
import { Button, Close, Input, Select, ViewSwitch } from 'ui';
import { anchorPoint, ringAt, type Watch } from '../desk-measures';
import type { ShirtFixture } from '../fixture';
import type { EdgeSession } from './offset-panel';
import {
  edgeAnchor,
  edgeMeasures,
  finishMeasure,
  readEdgeMeasure,
  type EdgeBook,
  type StartMeasure,
} from './edge-measure';
import { gradeNumber } from './rules';
import { signed } from './panels';
import { millimetres, pieceTitle, type BoardMeasure } from './seam-board';
import { offsetReadings, type DrawingReading } from './offset-readings';
import { stationOrigin } from './front-landmarks';
import { DrawingPicker, type DrawingChoice } from './drawing-picker';

function DrawingMeasure({ fixture, reading }: { fixture: ShirtFixture; reading: DrawingReading }) {
  const { stroke, change, links } = reading;
  const link = links.length === 1 ? links[0] : undefined;
  const station = link?.geometry && !link.geometry.level ? link.geometry : undefined;
  const origin = station && stationOrigin(fixture, reading.piece, link?.binding);
  const boundary =
    station && link?.binding.reference.kind === 'boundary'
      ? link.binding.reference.role === 'sewing-boundary'
        ? 'stitching'
        : 'cut'
      : undefined;
  return (
    <output
      aria-label='Mark position'
      className='flex flex-wrap justify-center items-center gap-x-3 gap-y-1'
    >
      {links.some((l) => !l.geometry) ? (
        <span className='text-error'>Check anchors</span>
      ) : (
        <>
          {station && (
            <span>
              {millimetres(
                link?.binding.fromEnd ? station.lengthMm - station.stationMm : station.stationMm,
              )}{' '}
              from {origin?.from.toLowerCase() ?? (link?.binding.fromEnd ? 'end' : 'start')}
            </span>
          )}
          {reading.free && <span>Unlinked</span>}
          {boundary && link ? (
            <span>
              {millimetres(Math.abs(link.binding.offsetMm))} from {boundary}
            </span>
          ) : (
            stroke && (
              <span>
                {stroke.label} <b>{millimetres(stroke.lengthMm)}</b>
              </span>
            )
          )}
        </>
      )}
      {change !== undefined && (
        <strong className='text-highlightColor'>
          {typeof change === 'number' ? 'Moved ' + millimetres(change) : change}
        </strong>
      )}
    </output>
  );
}

export function useEdgeMeasure(
  book: EdgeBook,
  session: EdgeSession,
  fixture: ShirtFixture,
  drawingBefore = session.source,
) {
  const { source, edges, plan } = session;
  const [watch, setWatch] = useState<Watch>();
  const [drawing, setDrawing] = useState<string>();
  const [choice, setChoice] = useState<DrawingChoice>();
  const lines = useMemo(
    () =>
      new Map(
        [...new Set(edges.map((e) => e.piece))].map((id) => [
          id,
          offsetReadings(drawingBefore, fixture, id),
        ]),
      ),
    [edges, fixture, drawingBefore],
  );
  const marks = useMemo(() => Array.from(lines.values()).flat(), [lines]);
  const choosing = choice && marks.includes(choice.highlight) ? choice : undefined;
  const labels = useMemo(() => {
    const groups = new Map<string, DrawingReading[]>();
    for (const mark of marks) {
      const group = groups.get(mark.name) ?? [];
      group.push(mark);
      groups.set(mark.name, group);
    }
    const options = new Map<string, string>();
    for (const [name, group] of groups) {
      const repeated = new Set(group.map((m) => m.piece)).size > 1;
      const counts = new Map<string, number>();
      for (const m of group) counts.set(m.piece, (counts.get(m.piece) ?? 0) + 1);
      const indices = new Map<string, number>();
      for (const mark of group) {
        const n = (indices.get(mark.piece) ?? 0) + 1;
        indices.set(mark.piece, n);
        const number = counts.get(mark.piece)! > 1 ? ' ' + n : '';
        options.set(
          mark.id,
          name + number + (repeated ? ' · ' + pieceTitle(fixture, mark.piece) : ''),
        );
      }
    }
    return options;
  }, [fixture, marks]);
  const selected = drawing ? marks.find((m) => m.id === drawing) : undefined;
  const [picking, setPicking] = useState<'cut' | 'stitch'>();
  const [start, setStart] = useState<StartMeasure>();
  const [hint, setHint] = useState('');
  const [goal, editGoal] = useState('');
  const choices = useMemo(
    () =>
      edgeMeasures(
        book,
        'doc' in plan ? plan.doc.poms : [],
        edges.map((e) => e.piece),
      ),
    [book.poms, plan, edges],
  );
  const value = useMemo(
    () => watch && readEdgeMeasure(book, source, fixture, watch, choices),
    [book, source, fixture, choices, watch],
  );
  const ring = start && ringAt(fixture, start.pieceId, start.sewing);
  const point = start && ring && anchorPoint(ring, start.a);
  function restore(next?: Watch, mark?: string) {
    setChoice(undefined);
    setDrawing(next ? undefined : mark);
    setWatch(next);
    editGoal(next?.goal === undefined ? '' : String(next.goal));
    setHint('');
    setStart(undefined);
    setPicking(undefined);
  }
  const part = watch?.parts[0];
  const custom = watch && !watch.pom && part;
  const pick: BoardMeasure['pick'] = (i, p, unit) => {
    const e = edges[i];
    const sewing = picking === 'stitch';
    const vertices = sewing ? e.stitch : e.cut;
    const corners = vertices ? [vertices[0].vertexId, vertices.at(-1)!.vertexId] : [];
    const next = edgeAnchor(fixture, e.piece, sewing, p, unit, corners);
    if (!next) {
      setHint(sewing ? 'Tap on the stitching' : 'Tap on the cut');
      return;
    }
    if (!start) {
      setStart(next);
      setHint('');
      return;
    }
    if (start.pieceId !== e.piece) {
      setHint('Pick the second point on the same piece');
      return;
    }
    const result = finishMeasure(fixture, start, next, false);
    if (!result) {
      setHint('Choose a different point');
      return;
    }
    restore(result);
  };
  const gap = value?.gap;
  const invalid = !!goal && watch?.goal === undefined;
  const changed = value?.before && value.after ? value.after.mm - value.before.mm : undefined;
  const board: BoardMeasure = {
    first: point && start ? { pieceId: start.pieceId, point } : undefined,
    segments: value?.after?.segments,
    active: !!watch || !!picking || !!drawing,
    lines,
    selected,
    highlight: choosing?.highlight,
    choose: (hits, x, y, gap) => setChoice({ hits, x, y, gap, highlight: hits[0] }),
    inspect:
      !watch && !picking ? (id) => restore(undefined, drawing === id ? undefined : id) : undefined,
    pick: picking ? pick : undefined,
    control: (
      <div
        className={
          drawing
            ? 'grid min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 text-textBaseSize text-textColor'
            : 'flex items-center justify-center flex-wrap gap-x-2 gap-y-1 text-textBaseSize text-textColor'
        }
        data-edge-measure=''
      >
        {choosing && (
          <DrawingPicker
            choice={choosing}
            labels={labels}
            preview={(highlight) => setChoice({ ...choosing, highlight })}
            close={() => setChoice(undefined)}
            select={(id) => restore(undefined, id)}
          />
        )}
        <Select
          native
          aria-label='Follow measurement'
          className={custom ? 'w-28' : drawing ? 'w-auto max-w-36' : 'w-auto max-w-52'}
          value={drawing ? 'mark:' + drawing : picking ?? watch?.pom ?? (watch ? 'edge' : '')}
          onChange={(event) => {
            const key = event.currentTarget.value;
            if (key.startsWith('mark:')) return restore(undefined, key.slice(5));
            if (key === 'edge') return;
            if (key === 'cut' || key === 'stitch') {
              restore();
              setPicking(key);
            } else restore(key ? { id: 'pom', pom: key, parts: [] } : undefined);
          }}
        >
          <option value=''>Measure…</option>
          {!!marks.length && (
            <optgroup label='Internal marks'>
              {marks.map((m) => (
                <option key={m.id} value={'mark:' + m.id}>
                  {labels.get(m.id)}
                </option>
              ))}
            </optgroup>
          )}
          {drawing && !selected && <option value={'mark:' + drawing}>Mark unavailable</option>}
          {choices.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          {watch?.pom && !choices.some((c) => c.id === watch.pom) && (
            <option value={watch.pom}>Missing measurement</option>
          )}
          {custom && <option value='edge'>{custom.sewing ? 'Stitching' : 'Cut'}</option>}
          <option value='stitch'>Pick on stitching</option>
          <option value='cut'>Pick on cut</option>
        </Select>
        {picking && (
          <span role='status'>
            {hint || (start ? 'Pick the second point' : 'Pick the first point')}
          </span>
        )}
        {custom && watch && (
          <>
            <ViewSwitch
              label='Measure between points'
              value={custom.mode}
              options={[
                { label: 'Straight', value: 'distance' },
                { label: 'Along edge', value: 'along' },
              ]}
              onChange={(mode) => {
                const next = finishMeasure(
                  fixture,
                  custom,
                  { ...custom, a: custom.b },
                  mode === 'along',
                );
                if (next) restore({ ...next, goal: watch.goal });
              }}
            />
            {custom.mode === 'along' && (
              <Button
                type='button'
                variant='surface'
                size='sm'
                onClick={() =>
                  setWatch({ ...watch, parts: [{ ...custom, reverse: !custom.reverse }] })
                }
              >
                OTHER WAY
              </Button>
            )}
          </>
        )}
        {selected && <DrawingMeasure fixture={fixture} reading={selected} />}
        {(value || picking || drawing) && (
          <div className='flex max-w-full items-center justify-center gap-x-3 gap-y-1 flex-wrap'>
            {value && (
              <output
                aria-label='Live measurement'
                className='flex items-center flex-wrap justify-center gap-x-3'
              >
                {value.issue ??
                  (value.stored !== undefined ? (
                    <span>Saved 3D · {millimetres(value.stored)}</span>
                  ) : (
                    value.after && (
                      <>
                        <strong className='inline-flex items-center gap-2'>
                          <i className='inline-block w-5 border-t-2 border-textColor' aria-hidden />
                          <b className='text-reading' data-edge-mm={value.after.mm}>
                            {millimetres(value.after.mm)}
                          </b>
                        </strong>
                        {fixture !== source && changed !== undefined && (
                          <span>
                            {Math.abs(changed) < 0.005 ? 'Unchanged' : signed(changed) + ' mm'}
                          </span>
                        )}
                        {value.invalidTarget && (
                          <span className='text-error'>Check spec length</span>
                        )}
                        {value.target !== undefined && gap && (
                          <>
                            {!custom && (
                              <span>
                                {value.calculated ? 'Calculated target' : 'Spec'}{' '}
                                {millimetres(value.target)}
                                {value.tolerance &&
                                  (value.tolerance.lower === value.tolerance.upper
                                    ? ' ±' + millimetres(value.tolerance.lower)
                                    : ' −' +
                                      value.tolerance.lower +
                                      ' / +' +
                                      millimetres(value.tolerance.upper))}
                              </span>
                            )}
                            <span className={gap.within === false ? 'text-error' : undefined}>
                              {Math.abs(gap.change) < 0.005
                                ? 'On target'
                                : millimetres(Math.abs(gap.change)) +
                                  (gap.change > 0 ? ' below' : ' above')}
                              {gap.within === undefined
                                ? ''
                                : gap.within
                                  ? ' · in tolerance'
                                  : ' · outside tolerance'}
                            </span>
                          </>
                        )}
                      </>
                    )
                  ))}
              </output>
            )}
            <div className='flex items-center gap-2'>
              {custom && watch && (
                <label className='flex items-center gap-1'>
                  Target
                  <Input
                    aria-label='Trial target (mm)'
                    placeholder='mm'
                    inputMode='decimal'
                    className='w-16'
                    value={goal}
                    aria-invalid={invalid}
                    onChange={(e) => {
                      const text = e.currentTarget.value;
                      const n = gradeNumber(text);
                      editGoal(text);
                      setWatch({
                        ...watch,
                        goal: n !== undefined && n > 0 && n <= 100000 ? n : undefined,
                      });
                    }}
                  />{' '}
                  mm
                </label>
              )}
              <Close type='button' aria-label='Stop measuring' onClick={() => restore()} />
            </div>
            {invalid && <span className='text-error'>Enter a length up to 100000 mm</span>}
          </div>
        )}
      </div>
    ),
  };
  return { board, watch, drawing, restore, picking, choosing };
}
