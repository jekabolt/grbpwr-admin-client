import { samePieceEdges } from './edge-names';
import { easeReading, EaseReading } from './ease-reading';
import { Button, Select, DataTable, TotalRow, Input, ViewSwitch } from 'ui';
import type { SeamLengthUnit } from '../seam-length-check';
import { useState, useEffect, useRef, useMemo } from 'react';
import { inspect, type BeginLevel } from './level-cut';
import { SeamEndInspection } from './seam-end-inspection';
import { JoinedWalk } from './joined-walk';
import { gradeNumber } from './rules';
import { walkExtensions } from './walk-extension';
import { walkSample, walkCut, locateOnWalk, type GradeWalk } from './walk-model';
export { makeGradeWalk, walkSample, type GradeWalk } from './walk-model';
import { line } from './artwork';
import { seamWalkContact } from '../seam-walk';
import { SeamBoard, ZoomSeam, lengthResult, sideTitle, seamTitle, millimetres } from './seam-board';

export function WalkDrawing({
  sample,
  pieceId,
  unit,
}: {
  sample: NonNullable<ReturnType<typeof walkSample>>;
  pieceId: string;
  unit: number;
}) {
  return (
    <g
      data-grade-walk={pieceId}
      pointerEvents='none'
      stroke='var(--color-highlightColor)'
      fill='none'
    >
      {sample.runs.map(
        (r, i) =>
          r.pieceId === pieceId && (
            <polyline
              key={i}
              points={line(r.stations.map((s) => s.pointMm))}
              strokeWidth={4}
              vectorEffect='non-scaling-stroke'
            />
          ),
      )}
      {sample.contacts.map(
        (q) =>
          q.pieceId === pieceId && (
            <g key={q.id} data-grade-contact={q.id}>
              <circle
                cx={q.at.x}
                cy={-q.at.y}
                r={6 * unit}
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
                fill='var(--color-bgColor)'
              />
            </g>
          ),
      )}
    </g>
  );
}

function stopName(walk: GradeWalk, i: number) {
  return i === 0
    ? 'Start'
    : i === walk.plan?.sections.length
      ? 'End'
      : (walk.row.pleat ? 'Pleat ' : 'Notch ') + i;
}

const lensSummary =
  'grid gap-1 border-t border-hairline px-3 py-2 tabular-nums overflow-y-auto max-h-1/2 max-[49rem]:max-h-full';

// A grading point changes the cut. The stitch line may have its own geometry
// and must be checked against the new assembly before reporting a difference.
export function WalkCutPreview({
  movement,
  edges,
}: {
  movement: { direction: string; mm: number };
  edges: { label: string; mm: number }[];
}) {
  return (
    <div className={lensSummary} data-walk-cut-preview=''>
      <div className='flex flex-wrap justify-between gap-x-2'>
        <span>Cut · {movement.direction.toLowerCase()}</span>
        <strong className='whitespace-nowrap'>{millimetres(movement.mm)}</strong>
      </div>
      {edges.map(({ label, mm }, index) => (
        <div key={index} className='flex flex-wrap justify-between gap-x-2'>
          <span>{label}</span>
          <strong className='whitespace-nowrap'>{mm.toFixed(2)} mm</strong>
        </div>
      ))}
      <span className='text-labelColor'>Seam not checked yet</span>
    </div>
  );
}

export function WalkReading({
  insert,
  alternate,
  resetStack,
  reason,
  walk,
  sample: { index, section },
  cutPoint,
  unit,
  limit,
}: {
  walk: GradeWalk;
  unit: SeamLengthUnit;
  limit?: number;
  sample: NonNullable<ReturnType<typeof walkSample>>;
  resetStack?: () => void;
  alternate?: { back: boolean; mm: number; visit: () => void };
  reason?: 'held' | 'partner' | 'exception' | 'links';
  insert?: {
    start: () => void;
    cancel: () => void;
    apply: () => void;
    preview?: { mm: number; remaining: number; sizes: string[]; mirror?: string };
  };
  cutPoint?: { mm: number; remaining: number; focused: boolean; focus: (contact: boolean) => void };
}) {
  const { walkSource: fixture, diagnostic } = walk.row;
  if (!fixture || !diagnostic || !walk.plan) return null;
  const names = samePieceEdges(fixture, diagnostic.seam) ?? [
    sideTitle(fixture, section.a),
    sideTitle(fixture, section.b),
  ];
  const cut = cutPoint?.focused;
  const preview = insert?.preview;
  const lengths = preview
    ? [preview.mm, preview.remaining]
    : cut
      ? [cutPoint.mm, cutPoint.remaining]
      : [section.aMm, section.bMm];
  const labels =
    cut || preview
      ? [
          'From ' + stopName(walk, index).toLowerCase(),
          'To ' + stopName(walk, index + 1).toLowerCase(),
        ]
      : names;
  return (
    <div className={lensSummary} data-walk-reading={index}>
      {preview ? (
        <>
          <strong>New cut point · {preview.sizes.join(' + ')}</strong>
          {preview.mirror && <strong>Also on {preview.mirror}</strong>}
        </>
      ) : (
        cutPoint && (
          <ViewSwitch
            label='Lens measurement'
            columns={2}
            value={cut ? 'cut' : 'seam'}
            options={[
              {
                value: 'seam',
                label: walk.row.line === 'Sewing' ? 'Stitching' : 'Seam pair',
                hint: 'Lengths at the seam contact',
              },
              {
                value: 'cut',
                label: 'Cut point',
                hint: 'Nearest grade point on this section of the cut',
              },
            ]}
            onChange={(v) => cutPoint.focus(v === 'seam')}
          />
        )
      )}
      <span className='text-labelColor'>
        {preview || ((insert || alternate) && cut) ? (
          'Cut length · ' + millimetres(lengths[0] + lengths[1])
        ) : (
          <>
            {cut ? 'Cut' : walk.row.line === 'Sewing' ? 'Stitching' : walk.row.line} ·{' '}
            {stopName(walk, index)} → {stopName(walk, index + 1)}
          </>
        )}
      </span>
      {lengths.map((mm, i) => (
        <div key={i} className='flex flex-wrap justify-between gap-x-2'>
          <span>{labels[i]}</span>
          <strong className='whitespace-nowrap'>{mm.toFixed(2)} mm</strong>
        </div>
      ))}
      {insert && preview ? (
        <>
          {cutPoint && Math.abs(cutPoint.mm - preview.mm) >= 0.01 && (
            <div className='flex flex-wrap justify-between gap-x-2 text-labelColor'>
              <span>To existing point</span>
              <span>{millimetres(Math.abs(cutPoint.mm - preview.mm))}</span>
            </div>
          )}
          <div className='flex items-center justify-end gap-2'>
            <Button size='sm' type='button' variant='surface' onClick={insert.cancel}>
              Cancel
            </Button>
            <Button size='sm' type='button' variant='main' onClick={insert.apply}>
              Add point
            </Button>
          </div>
        </>
      ) : cut ? (
        !insert &&
        !alternate && <span>Cut length · {millimetres(cutPoint.mm + cutPoint.remaining)}</span>
      ) : walk.row.target !== undefined ? (
        <EaseReading
          compact
          reading={easeReading(names[1], section.bMm, section.residualMm, unit, limit)}
        />
      ) : (
        <span>{lengthResult(names, section.aMm, section.bMm)}</span>
      )}
      {alternate && cut && !insert ? (
        <Button type='button' size='sm' variant='surface' onClick={alternate.visit}>
          {alternate.back ? 'Back to edit' : 'Go to contact'} · {millimetres(alternate.mm)}
        </Button>
      ) : resetStack ? (
        <div className='flex flex-wrap items-center justify-between gap-x-1' data-walk-hold=''>
          <span>{reason === 'held' ? 'Edge locked by Stack' : 'Point locked by Stack'}</span>
          <Button size='sm' type='button' variant='surface' onClick={resetStack}>
            Reset Stack
          </Button>
        </div>
      ) : (
        cut &&
        reason && (
          <span className='text-labelColor' data-walk-blocked={reason}>
            {reason === 'partner'
              ? 'Check the linked piece'
              : reason === 'exception'
                ? 'Edge edited separately'
                : 'Check size links here'}
          </span>
        )
      )}
      {insert && !preview && (
        <Button
          type='button'
          size='sm'
          variant='surface'
          aria-label='New point at contact'
          onClick={insert.start}
        >
          + New cut point
        </Button>
      )}
    </div>
  );
}

export function GradeSeamWalk({
  sizeLabel,
  walk,
  progress,
  onProgress,
  view,
  onView,
  onMove,
  beginLevel,
  failure,
  onClose,
  onLens,
  unit,
  limit,
}: {
  sizeLabel: string;
  walk: GradeWalk;
  progress: number;
  onProgress: (progress: number, axis?: 'a' | 'b') => void;
  view: { joined: boolean; zoom: boolean };
  onView: (view: { joined: boolean; zoom: boolean }) => void;
  onMove?: () => void;
  beginLevel?: BeginLevel;
  failure?: string;
  onClose: () => void;
  onLens: () => void;
  unit: SeamLengthUnit;
  limit?: number;
}) {
  const { plan, row } = walk;
  const fixture = row.walkSource;
  const details = row.diagnostic;
  const sample = walkSample(walk, progress);
  const [locating, setLocating] = useState<{
    side: 'a' | 'b';
    from: number;
    reverse: boolean;
    cut?: boolean;
    extension?: string;
    text: string;
  }>();
  useEffect(() => {
    setLocating(undefined);
    setPlaying(false);
  }, [plan]);
  const { joined, zoom } = view;
  const [end, setEnd] = useState<boolean>();
  const [inspectZoom, setInspectZoom] = useState(true);
  const availableEnds = useMemo(() => {
    if (!fixture || !details || !plan || row.pleat || !details.sides.every((c) => c.length === 1))
      return [];
    if (!row.localStitching) return [false, true];
    // A verified pair of stitching lines may meet on a smooth arc.
    return [false, true].filter((atEnd) => !!inspect(fixture, details.seam, plan, atEnd));
  }, [fixture, details, plan, row.pleat, row.localStitching]);
  const allowEnds = availableEnds.length > 0;
  const checkingEnds = end !== undefined && availableEnds.includes(end);
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const before = useRef(progress);
  const tick = useRef(onProgress);
  tick.current = onProgress;
  const nextStop = plan?.stops.find((stop) => stop.progress > progress + 1e-8)?.progress ?? 1;
  const start = useRef(0);
  useEffect(() => {
    if (!playing || !plan) return;
    const from = start.current;
    const end = plan.stops.find((s) => s.progress > from + 1e-8)?.progress ?? 1;
    const init = performance.now(),
      duration = Math.max(700, (end - from) * 5000);
    let frame = 0;
    function advance(time: number) {
      const f = Math.min(1, (time - init) / duration);
      tick.current(f === 1 ? end : from + (end - from) * f);
      if (f === 1) setPlaying(false);
      else frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, plan]);
  const go = (p: number, axis?: 'a' | 'b') => {
    setPlaying(false);
    onProgress(p, axis);
  };
  const exit = (
    <Button type='button' size='sm' variant='surface' aria-label='‹ SEAM PAIRS' onClick={onClose}>
      ‹ BACK TO SEAM
    </Button>
  );
  if (!plan || !sample || !fixture || !details)
    return (
      <div className='seam-actions'>
        {exit}
        <p role='alert'>{walk.message ?? 'Review this seam before walking.'}</p>
      </div>
    );
  const { index, section, fraction } = sample;
  const ref = details.referenceSections ?? details.notches?.sections;
  const name = (i: number) => stopName(walk, i);
  const interval = (i: number) =>
    plan.sections.length === 1 ? 'Whole seam' : name(i) + ' → ' + name(i + 1);
  const distance = locating && gradeNumber(locating.text);
  const cut = locating && walkCut(row, locating.side);
  const measuring = locating?.cut ? cut : undefined;
  const cutPoint =
    measuring && distance !== undefined ? measuring.at(distance, locating?.reverse) : undefined;
  const position =
    locating && distance !== undefined && distance >= 0
      ? locateOnWalk(plan, locating.side, locating.from, locating.reverse ? -distance : distance)
      : undefined;
  const outsidePath = measuring ? !cutPoint : position === undefined;
  const extensions =
    locating && outsidePath && distance !== undefined
      ? walkExtensions(walk, locating.side, !!measuring, locating.from, locating.reverse, distance)
      : [];
  const extension = extensions.find((e) => e.key === locating?.extension);
  const measured = extension ?? measuring;
  const marker = extension?.point ?? cutPoint;
  const locate = () => {
    if (measuring || position === undefined) return;
    go(position, locating?.side);
    setLocating(undefined);
  };
  const edgeNames = samePieceEdges(fixture, details.seam);
  const sides = (['a', 'b'] as const).map((axis, sideIndex) => {
    const contact = seamWalkContact(section[axis], fraction);
    const length = axis === 'a' ? 'aMm' : 'bMm';
    const walked =
      plan.sections.slice(0, index).reduce((sum, s) => sum + s[length], 0) +
      section[length] * fraction;
    const runs = plan.sections.flatMap((s, i) =>
      s[axis].map((r) => {
        const first = r.stations[0].arcMm,
          last = r.stations.at(-1)!.arcMm;
        const pos = s[axis][0].stations[0].arcMm + fraction * s[length];
        return {
          pieceId: r.pieceId,
          samples: r.stations.map((p) => p.pointMm),
          fraction:
            i < index
              ? 1
              : i > index
                ? 0
                : Math.min(1, Math.max(0, (pos - first) / (last - first))),
          i,
          first,
          last,
          walk: {
            label: interval(i),
            selected: i === index ? i : undefined,
            mm: last - first,
          },
        };
      }),
    );
    return {
      runs,
      length: section[length],
      walked,
      note: (
        <Button
          type='button'
          variant='surface'
          aria-label={'Measure along ' + (edgeNames?.[sideIndex] ?? sideTitle(fixture, runs))}
          className='min-h-8 underline [@media(pointer:coarse)]:min-h-11'
          onClick={() => {
            setPlaying(false);
            setLocating({ side: axis, from: 0, reverse: false, text: '' });
          }}
        >
          From start {millimetres(walked)}
        </Button>
      ),
      pins: contact ? [{ pieceId: contact.run.pieceId, point: contact.at, label: '•' }] : [],
    };
  });
  const allNames = edgeNames ?? sides.map((side) => sideTitle(fixture, side.runs));
  const names = edgeNames ?? [sideTitle(fixture, section.a), sideTitle(fixture, section.b)];
  const reading =
    row.target === undefined
      ? undefined
      : easeReading(names[1], section.bMm, section.residualMm, unit, limit);
  const showBreakdown = !!ref?.length || plan.sections.length > 1 || !!reading;
  const detail = expanded && showBreakdown;
  function difference(a: number, b: number, residual?: number) {
    const target =
      row.target === undefined ? undefined : easeReading(allNames[1], b, residual, unit, limit);
    if (!target) return lengthResult(allNames, a, b);
    return (
      <span className={target.outside ? 'text-error' : ''} title={target.verdict}>
        {target.outside && <span aria-hidden>△ </span>}
        {target.short}
        <span className='sr-only'> · {target.verdict}</span>
      </span>
    );
  }
  const jump = (i: number) => go((plan.stops[i].progress + plan.stops[i + 1].progress) / 2);
  return (
    <div data-grade-walk-panel={row.size} className='flex flex-1 min-w-0 flex-col'>
      <div className='seam-bar'>
        {exit}
        <strong>
          {seamTitle(details.seam)} · {sizeLabel}
        </strong>
        <div className='flex items-center gap-3'>
          {!locating && (
            <ViewSwitch
              label='Walk view'
              value={checkingEnds ? 'ends' : joined ? 'aligned' : 'separate'}
              options={[
                { value: 'separate', label: 'Pieces' },
                { value: 'aligned', label: 'Align seams' },
                ...(allowEnds ? [{ value: 'ends', label: 'Check ends' }] : []),
              ]}
              onChange={(v) => {
                setPlaying(false);
                if (v === 'ends') {
                  setEnd(availableEnds.length === 1 ? availableEnds[0] : progress > 0.5);
                  setInspectZoom(true);
                  return;
                }
                setEnd(undefined);
                onView({ ...view, joined: v === 'aligned' });
              }}
            />
          )}
          <ZoomSeam
            zoom={checkingEnds ? inspectZoom : zoom}
            toggle={() =>
              checkingEnds ? setInspectZoom(!inspectZoom) : onView({ ...view, zoom: !zoom })
            }
          />
        </div>
      </div>
      {checkingEnds ? (
        <SeamEndInspection
          key={JSON.stringify([row.size, details.seam.id, end])}
          beginLevel={beginLevel}
          fixture={fixture}
          plan={plan}
          seam={details.seam}
          end={!!end}
          selectEnd={setEnd}
          singleEnd={availableEnds.length === 1}
          zoom={inspectZoom}
          names={names}
        />
      ) : joined && !locating ? (
        <JoinedWalk
          edgeNames={edgeNames}
          fixture={fixture}
          plan={plan}
          index={index}
          fraction={fraction}
          progress={progress}
          zoom={zoom}
          interval={interval}
          next={name(index + 1)}
          notes={sides.map((s) => s.note)}
          go={go}
        />
      ) : (
        <SeamBoard
          edgeNames={edgeNames}
          fixture={fixture}
          sides={
            measured
              ? sides.map((s, i) =>
                  i === (locating?.side === 'a' ? 0 : 1)
                    ? {
                        runs: [
                          {
                            pieceId: measured.pieceId,
                            samples:
                              !extension && locating?.reverse
                                ? [...measured.points].reverse()
                                : measured.points,
                            fraction:
                              marker && distance !== undefined ? distance / measured.length : 0,
                          },
                        ],
                        length: extension ? distance : measured.length,
                        note: extension
                          ? millimetres(extension.remaining) + ' on ' + seamTitle(extension.seam)
                          : cutPoint && distance !== undefined
                            ? millimetres(distance) +
                              (locating?.reverse ? ' from end' : ' from start')
                            : 'Cut edge',
                        pins: marker
                          ? [{ pieceId: measured.pieceId, point: marker, label: '•' }]
                          : [],
                      }
                    : {
                        runs: s.runs.map((r) => ({ ...r, walk: undefined, fraction: 0 })),
                        note: 'Stitching · paused',
                      },
                )
              : sides
          }
          title={seamTitle(details.seam)}
          zoom={zoom}
          legend={measuring ? 'Measured cut' : extension ? 'Measured stitching' : interval(index)}
          onPoint={
            measured
              ? undefined
              : (side, edge, t, _, phase) => {
                  if (phase === 'start') {
                    setLocating(undefined);
                    before.current = progress;
                  }
                  if (phase === 'cancel') {
                    go(before.current);
                    return;
                  }
                  const run = sides[side].runs.find((r) => r === edge);
                  if (!run) return;
                  const { i, first, last } = run;
                  const rs = plan.sections[i][side ? 'b' : 'a'];
                  const begin = rs[0].stations[0].arcMm;
                  const f =
                    (first + t * (last - first) - begin) /
                    (rs.at(-1)!.stations.at(-1)!.arcMm - begin);
                  go(
                    plan.stops[i].progress +
                      f * (plan.stops[i + 1].progress - plan.stops[i].progress),
                    side ? 'b' : 'a',
                  );
                }
          }
        />
      )}
      {checkingEnds ? null : locating ? (
        <div
          className='seam-tools'
          role='group'
          aria-label={measuring ? 'Measure along cut' : 'Measure along stitching'}
        >
          <div className='flex flex-wrap gap-2 items-center'>
            <strong>{names[locating.side === 'a' ? 0 : 1]}</strong>
            {cut && (
              <ViewSwitch
                label='Measure on'
                value={measuring ? 'cut' : 'sewing'}
                options={[
                  { value: 'sewing', label: 'Stitching' },
                  { value: 'cut', label: 'Cut' },
                ]}
                onChange={(v) =>
                  setLocating({
                    ...locating,
                    extension: undefined,
                    cut: v === 'cut',
                    from: locating.reverse ? plan.sections.length : 0,
                  })
                }
              />
            )}
            <Select
              native
              className='w-auto'
              aria-label='Measure from'
              value={locating.from}
              onChange={(e) => {
                const from = Number(e.target.value);
                setLocating({
                  ...locating,
                  extension: undefined,
                  from,
                  reverse: from === plan.sections.length,
                });
              }}
            >
              {plan.stops.map((stop, i) =>
                measuring && i > 0 && i < plan.sections.length ? null : (
                  <option key={i} value={i}>
                    From {name(i)}
                  </option>
                ),
              )}
            </Select>
            {locating.from > 0 && locating.from < plan.sections.length && (
              <Select
                native
                className='w-auto'
                aria-label='Measure towards'
                value={locating.reverse ? 'start' : 'end'}
                onChange={(e) =>
                  setLocating({
                    ...locating,
                    extension: undefined,
                    reverse: e.target.value === 'start',
                  })
                }
              >
                <option value='start'>Towards start</option>
                <option value='end'>Towards end</option>
              </Select>
            )}
            <Input
              className='w-20'
              inputMode='decimal'
              aria-label='Distance along seam (mm)'
              value={locating.text}
              onChange={(e) =>
                setLocating({ ...locating, extension: undefined, text: e.currentTarget.value })
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape' || e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === 'Escape') setLocating(undefined);
                  else if (marker) e.currentTarget.blur();
                  else if (!measuring) locate();
                }
              }}
            />
            mm
            {extensions.length > 0 &&
              !extension &&
              extensions.map((option) => (
                <Button
                  key={option.key}
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => setLocating({ ...locating, extension: option.key })}
                >
                  Continue on {seamTitle(option.seam)} · {millimetres(option.remaining)}
                </Button>
              ))}
            {locating.text && outsidePath && !extensions.length && (
              <span role='alert'>
                {distance === undefined || distance < 0 ? 'Enter a distance' : 'Beyond the seam'}
              </span>
            )}
          </div>
          <div className='flex items-center gap-2'>
            <Button
              type='button'
              size='sm'
              variant='surface'
              onClick={() => setLocating(undefined)}
            >
              {measured ? 'BACK TO WALK' : 'Cancel'}
            </Button>
            {!measuring && !extensions.length && (
              <Button
                type='button'
                size='sm'
                variant='main'
                disabled={position === undefined}
                onClick={locate}
              >
                Show point
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className='seam-tools'>
          <div className='flex flex-wrap items-center gap-1'>
            {plan.stops.length <= 6
              ? plan.stops.map((stop, i) => (
                  <Button
                    type='button'
                    key={i}
                    size='sm'
                    variant={Math.abs(stop.progress - progress) < 1e-8 ? 'main' : 'secondary'}
                    onClick={() => go(stop.progress)}
                  >
                    {name(i)}
                  </Button>
                ))
              : null}
            <Select
              native
              className='w-auto max-w-52'
              aria-label='Walk section'
              value={index}
              onChange={(e) => jump(Number(e.target.value))}
            >
              {plan.sections.map((s, i) => (
                <option key={s.key} value={i}>
                  {name(i)} → {name(i + 1)}
                </option>
              ))}
            </Select>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button
              type='button'
              size='sm'
              variant='secondary'
              aria-label='Previous stop'
              disabled={progress <= 0}
              onClick={() =>
                go(plan.stops[Math.max(0, Math.ceil(index + fraction - 1e-8) - 1)].progress)
              }
            >
              ‹ PREVIOUS
            </Button>
            <Button
              type='button'
              size='sm'
              variant='main'
              onClick={() => {
                if (playing) {
                  setPlaying(false);
                  return;
                }
                start.current = progress >= 1 ? 0 : progress;
                if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
                  go(progress >= 1 ? 0 : nextStop);
                else setPlaying(true);
              }}
            >
              {playing ? 'PAUSE' : progress >= 1 ? 'REPLAY' : '▶ WALK SEAM'}
            </Button>
            <Button
              type='button'
              size='sm'
              aria-label='Next stop'
              variant='secondary'
              disabled={progress >= 1}
              onClick={() => go(nextStop)}
            >
              TO {name(plan.stops.findIndex((s) => s.progress === nextStop))} ›
            </Button>
          </div>
        </div>
      )}
      {!checkingEnds && !measured && detail ? (
        <div className='seam-table'>
          <DataTable hoverRows className='[&_tbody_td]:align-middle'>
            <thead>
              <tr>
                <th>{details.referenceSections ? 'Reference' : 'Section'}</th>
                <th>{allNames[0]} · mm</th>
                <th>{allNames[1]} · mm</th>
                <th>{row.target !== undefined ? allNames[1] + ' vs target' : 'Difference'}</th>
              </tr>
            </thead>
            <tbody>
              {ref?.map((s, i) => {
                const match = plan.sections[i];
                const canJump =
                  match &&
                  !details.referenceSections &&
                  match.key === details.notches?.sections?.[i]?.key &&
                  Math.abs(match.aMm - s.a) <= 1e-5 &&
                  Math.abs(match.bMm - s.b) <= 1e-5;
                return (
                  <tr
                    key={i}
                    data-grade-section-reading={i}
                    aria-current={canJump && index === i ? 'true' : undefined}
                  >
                    <td>
                      {canJump ? (
                        <Button type='button' size='sm' variant='underline' onClick={() => jump(i)}>
                          {name(i)} → {name(i + 1)}
                        </Button>
                      ) : (
                        i + 1
                      )}
                    </td>
                    <td>{s.a.toFixed(2)}</td>
                    <td>{s.b.toFixed(2)}</td>
                    <td>{difference(s.a, s.b, s.differenceMm)}</td>
                  </tr>
                );
              })}
              {row.a !== undefined && row.b !== undefined && (
                <TotalRow>
                  <td>Whole seam</td>
                  <td>{row.a.toFixed(2)}</td>
                  <td>{row.b.toFixed(2)}</td>
                  <td>{difference(row.a, row.b, row.differenceMm)}</td>
                </TotalRow>
              )}
            </tbody>
          </DataTable>
        </div>
      ) : null}
      {!checkingEnds && !measured && (
        <div className='seam-actions'>
          <div data-grade-section={index}>
            {failure && (
              <p role='alert' className='text-error'>
                {failure}
              </p>
            )}
            {reading ? (
              <EaseReading reading={reading} />
            ) : (
              <strong>{lengthResult(names, section.aMm, section.bMm)}</strong>
            )}
            {detail && reading && (
              <p>
                {interval(index)} · {lengthResult(names, section.aMm, section.bMm)}
              </p>
            )}
            {section.easeMm !== undefined && row.target !== undefined && (
              <span className='text-labelColor'>
                {section.easeMm === 0
                  ? 'Equal lengths planned'
                  : millimetres(Math.abs(section.easeMm)) +
                    ' planned ease on ' +
                    names[section.easeMm > 0 ? 1 : 0]}
              </span>
            )}
            {row.pleat && (
              <p>
                {names[row.pleat.side]} · Pleat intake {millimetres(row.pleat.intakeMm)}
              </p>
            )}
          </div>
          <div className='flex flex-wrap gap-2'>
            {showBreakdown && (
              <Button
                type='button'
                size='sm'
                variant='underline'
                onClick={() => setExpanded(!expanded)}
                aria-expanded={detail}
              >
                {plan.sections.length === 1 && !ref?.length ? 'DETAILS' : 'SECTIONS'}
              </Button>
            )}
            {onMove && !locating && (
              <Button type='button' size='sm' variant='surface' disabled={playing} onClick={onMove}>
                MOVE EDGE
              </Button>
            )}
            <Button type='button' size='sm' variant='secondary' onClick={onLens}>
              TO LENS
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
