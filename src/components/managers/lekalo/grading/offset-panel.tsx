import { useEdgeMeasure } from './edge-measure-tool';
import { fitPaper } from './fit-paper';
import {
  placeDrawing,
  positionAnchor,
  type PositionAnchor,
  type EdgePosition,
} from './edge-position';
import { EdgePositionForm } from './edge-position-form';
import type { EdgeBook } from './edge-measure';
import { samePieceEdges } from './edge-names';
import { useEffect, useMemo, useRef, useState } from 'react';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { ImpactList, OffsetPair } from './offset-impact';
import { offsetImpact } from './seam-report';
import { Button, Close, Input, ToggleSwitch, ViewSwitch } from 'ui';
import type { ShirtFixture, ShirtSeam } from '../fixture';
import { materialPoint, type walkMaterial } from './walk-anchor';
import { armholeFrames } from './armhole-depth';
import { gradeNumber } from './rules';
import { millimetres, pieceTitle, SeamBoard, seamTitle, ZoomSeam } from './seam-board';
import { GradeIcon } from './symbols';
import { signed } from './panels';
import {
  offsetDraft,
  offsetChecks,
  sideChest,
  seamEdges,
  type BeginOffset,
  type EdgeCommand,
} from './seam-offset';

export type EdgeSession = {
  fromWalk?: boolean;
  mark?: ReturnType<typeof walkMaterial>;
  source: ShirtFixture;
  seam: ShirtSeam;
  origin: ShirtSeam;
  depth: boolean;
  edges: ReturnType<typeof seamEdges>;
  initial: number;
  plan: ReturnType<BeginOffset>;
  history: ReturnType<typeof import('./edge-history').edgeHistory>;
};
export function GradeEdgeEditor({
  book,
  session,
  unit,
  limit,
  close,
  stale,
}: {
  book: EdgeBook;
  session: EdgeSession;
  unit: import('../seam-length-check').SeamLengthUnit;
  limit?: number;
  close: () => void;
  stale: boolean;
}) {
  const { source, seam, edges, initial, plan, history } = session;
  const [restore, setRestore] = useState(!!history.read());
  const [error, setError] = useState('');
  function recover() {
    try {
      const data = history.restore();
      setDraft(data.draft);
      meter.restore(data.watch, data.drawing);
      setZoom(data.zoom);
      camera.current = data.camera ?? fitPaper;
      select(data.active);
      setDepth(!!data.past.at(-1)?.depth);
      preserve(!!data.past.at(-1)?.keepChest);
      direction((data.past.at(-1)?.mm ?? 1) > 0);
      setLine(edges[data.active].stitch ? data.past.at(-1)?.line ?? 'stitch' : 'cut');
      setPast(data.past);
      setFuture(data.future);
      setRestore(false);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function forget() {
    try {
      history.clear();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const [index, select] = useState(initial);
  const [line, setLine] = useState<'cut' | 'stitch'>(edges[initial].stitch ? 'stitch' : 'cut');
  const [distance, change] = useState('');
  const [blend, setBlend] = useState<string>();
  const [keepChest, preserve] = useState(false);
  const [depth, setDepth] = useState(session.depth);
  const [outside, direction] = useState(true);
  const [zoom, setZoom] = useState(false);
  const camera = useRef(fitPaper);
  const [preview, setPreview] = useState<ReturnType<typeof offsetDraft>>();
  const [draft, setDraft] = useState<ReturnType<typeof offsetDraft>>();
  const [past, setPast] = useState<EdgeCommand[]>([]);
  const [future, setFuture] = useState<EdgeCommand[]>([]);
  const [discard, setDiscard] = useState(false);
  const [drawer, show] = useState<'options' | 'changes'>();
  const [inspected, inspect] = useState<string>();
  const [highlighted, highlight] = useState<string>();
  const page = useRef<HTMLDivElement>(null);
  const previous = useRef<string>(undefined);
  const [position, setPosition] = useState<PositionAnchor>();
  const [placed, setPlaced] = useState<{
    result: NonNullable<ReturnType<typeof offsetDraft>>;
    steps: EdgeCommand[];
    compare?: ShirtFixture;
  }>();
  const current = placed?.result ?? preview ?? draft;
  const changes = useMemo(
    () => current && offsetChecks(source, current, unit, limit),
    [source, current, unit, limit],
  );
  const impact = changes && (preview || !distance) ? offsetImpact(changes, seam.id) : undefined;
  const pair = inspected && impact?.rows.find((row) => row.seam.id === inspected);
  useEffect(() => {
    const root = page.current;
    if (inspected) root?.querySelector('button')?.focus({ preventScroll: true });
    else if (previous.current)
      root?.querySelectorAll<HTMLButtonElement>('[data-review-seam]').forEach((button) => {
        if (button.dataset.reviewSeam === previous.current) button.focus();
      });
    previous.current = inspected;
  }, [inspected]);
  // In Position compare to the last entered distances before changing guide.
  // The seam overview still compares the complete draft to the original.
  const meter = useEdgeMeasure(
    book,
    session,
    current?.candidate ?? source,
    position ? placed?.compare ?? (preview ?? draft)?.candidate : undefined,
  );
  const view = () => ({ drawing: meter.drawing, zoom, camera: camera.current });
  const baseline = useMemo(() => sideChest(source, seam.id), [source, seam.id]);
  const measured = useMemo(
    () => current && baseline && sideChest(current.candidate, seam.id),
    [baseline, current, seam.id],
  );
  const arms = useMemo(() => armholeFrames(source, seam.id, edges), [source, seam.id, edges]);
  const armView = useMemo(
    () =>
      depth && arms && (current ? armholeFrames(current.candidate, seam.id, current.after) : arms),
    [depth, arms, current, seam.id],
  );
  const balance = !depth && baseline && line === 'stitch' && edges.every((e) => e.stitch);
  const allMoves = [...(draft?.moves ?? []), ...(preview?.moves ?? [])];
  function travel(redo: boolean) {
    const steps = redo ? [...past, future[0]] : past.slice(0, -1);
    try {
      const result = offsetDraft(plan, seam.id, steps);
      const upcoming = redo ? future.slice(1) : [past.at(-1)!, ...future];
      const active = steps.at(-1)?.side ?? index;
      history.keep(result, steps, upcoming, active, meter.watch, view());
      select(active);
      setDepth(!!steps.at(-1)?.depth);
      preserve(!!steps.at(-1)?.keepChest);
      direction((steps.at(-1)?.mm ?? 1) > 0);
      setLine(steps.at(-1)?.line ?? (edges[active].stitch ? 'stitch' : 'cut'));
      setDraft(result);
      setFuture(upcoming);
      setPast(steps);
      change('');
      reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const size = source.projection.sizeToken;
  const edgeNames = samePieceEdges(source, seam);
  const names = edgeNames ?? edges.map((e) => pieceTitle(source, e.piece));
  const mm = gradeNumber(distance);
  const reach = blend === undefined ? (depth ? 60 : 0) : gradeNumber(blend);
  const valid = mm !== undefined && mm > 0 && reach !== undefined && reach >= 0;
  const command: EdgeCommand | undefined =
    mm && valid
      ? {
          side: index,
          line,
          mm: outside ? mm : -mm,
          blend: reach,
          depth,
          keepChest: !!balance && keepChest,
        }
      : undefined;
  const reset = () => {
    setPreview(undefined);
    setError('');
    if (drawer === 'changes') show(undefined);
  };
  const last = preview ? command : !distance ? past.at(-1) : undefined;
  const selected = meter.board.selected;
  const anchor =
    !position &&
    current &&
    last &&
    !last.depth &&
    !depth &&
    last.side === index &&
    selected &&
    selected.piece === edges[index].piece
      ? positionAnchor(current.candidate, selected.piece, selected.id, current.after[index])
      : undefined;
  const measure = position
    ? {
        ...meter.board,
        inspect: undefined,
        control: null,
      }
    : anchor
      ? {
          ...meter.board,
          control: (
            <>
              {meter.board.control}
              <Button
                type='button'
                size='sm'
                variant='surface'
                data-position-action=''
                disabled={stale}
                onClick={() => {
                  setError('');
                  show(undefined);
                  setPosition(anchor);
                }}
              >
                POSITION
              </Button>
            </>
          ),
        }
      : meter.board;
  function previewPosition(edit?: EdgePosition, from?: EdgePosition) {
    setPlaced(undefined);
    setError('');
    if (!edit || !last || stale) return;
    try {
      const base = (preview ?? draft)?.candidate;
      // The form may already have moved the corner. Neither that move nor
      // the previous seam shift is caused by changing the measurement line.
      const compare =
        base && from
          ? {
              ...base,
              authoredPatternMarks: placeDrawing(
                base,
                base.authoredPatternMarks ?? [],
                edit.piece,
                [from],
              ),
            }
          : undefined;
      const step = { ...last, positions: [...(last.positions ?? []), edit] };
      const steps = [...(preview ? past : past.slice(0, -1)), step];
      const result = offsetDraft(plan, seam.id, steps);
      if (result) setPlaced({ steps, result, compare });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function cancelPosition() {
    setPosition(undefined);
    setPlaced(undefined);
    setError('');
  }
  function keepPosition() {
    if (!placed || stale) return;
    try {
      history.keep(placed.result, placed.steps, [], index, meter.watch, view());
      setPast(placed.steps);
      setFuture([]);
      setDraft(placed.result);
      setBlend(undefined);
      change('');
      reset();
      cancelPosition();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const choose = (i: number) => {
    if (i === index) return;
    preserve(false);
    reset();
    setBlend(undefined);
    select(i);
    setLine(edges[i].stitch ? 'stitch' : 'cut');
  };
  const leave = () => {
    show(undefined);
    if (draft || future.length) setDiscard(true);
    else close();
  };
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || meter.choosing) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"][data-grade-review]'))
        return;
      e.preventDefault();
      e.stopPropagation();
      if (position) cancelPosition();
      else if (inspected) inspect(undefined);
      else if (meter.picking) meter.restore();
      else if (discard) setDiscard(false);
      else if (drawer) show(undefined);
      else if (meter.drawing) meter.restore();
      else if (preview) reset();
      else leave();
    }
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [
    close,
    preview,
    discard,
    draft,
    future,
    meter.picking,
    meter.choosing,
    meter.drawing,
    drawer,
    inspected,
    position,
  ]);
  const shown = current?.after ?? edges;
  const pin = useMemo(
    () => session.mark && materialPoint(current?.candidate ?? source, session.mark),
    [session.mark, source, current],
  );
  const title = depth ? seamTitle(seam).replace(/ side$/i, ' armhole') : seamTitle(seam);
  const recent = allMoves.at(-1);

  const feedback = stale ? 'Pattern changed. Reopen this seam.' : error;
  const target = depth ? 'ARMHOLE DEPTH' : line === 'cut' ? 'CUT ONLY' : 'STITCHING + CUT';
  const optionOpen = drawer === 'options';
  const review = drawer === 'changes';
  const focusRow =
    review && !zoom && highlighted !== seam.id
      ? impact?.rows.find((row) => row.seam.id === highlighted)
      : undefined;
  useEffect(() => {
    if (!review || inspected) highlight(undefined);
  }, [review, inspected]);
  function submit() {
    if (meter.picking || (!valid && (distance || !draft)) || stale) return;
    try {
      setError('');
      if (current && (preview || !distance)) {
        history.check();
        current.apply();
        // A failed cleanup must never allow applying the same offset twice.
        try {
          history.clear();
        } finally {
          close();
        }
      } else if (command) {
        setPreview(offsetDraft(plan, seam.id, [command], draft?.next));
        show(undefined);
      }
    } catch (e) {
      if (e instanceof Error && /blend/i.test(e.message)) show('options');
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className='grade-review-page' data-grade-offset={size} ref={page}>
      {pair && current ? (
        <OffsetPair
          row={pair}
          fixture={current.candidate}
          source={source}
          back={() => inspect(undefined)}
        />
      ) : (
        <>
          <div className='seam-nav'>
            <div className='flex items-center gap-1'>
              <Button
                type='button'
                variant='surface'
                size='sm'
                onClick={position ? cancelPosition : leave}
              >
                {position ? '‹ MOVE EDGE' : session.fromWalk ? '‹ WALK' : '‹ SEAMS'}
              </Button>
              {!position && (past.length > 0 || future.length > 0) && (
                <>
                  <Button
                    type='button'
                    variant='surface'
                    size='sm'
                    aria-label='Undo step'
                    disabled={!past.length || !!distance}
                    onClick={() => travel(false)}
                  >
                    <GradeIcon name='undo' />
                  </Button>
                  <Button
                    type='button'
                    variant='surface'
                    size='sm'
                    aria-label='Redo step'
                    disabled={!future.length || !!distance}
                    onClick={() => travel(true)}
                  >
                    <GradeIcon name='redo' />
                  </Button>
                  <span>Draft · {past.length}</span>
                </>
              )}
            </div>
            <strong>
              {position ? selected?.name : title} · {size}
            </strong>
            {position ? (
              <span>{title}</span>
            ) : (
              <ZoomSeam
                zoom={zoom}
                toggle={() => {
                  camera.current = fitPaper;
                  setZoom(!zoom);
                }}
              />
            )}
          </div>
          <SeamBoard
            camera={position || restore ? undefined : camera}
            measure={restore || discard ? undefined : measure}
            edgeNames={position ? [names[index]] : edgeNames}
            fixture={current?.candidate ?? source}
            zoom={position ? false : zoom}
            title={title}
            legend={
              focusRow?.stitching ? seamTitle(focusRow.seam) : depth ? 'Armhole' : 'Selected edge'
            }
            inspection={focusRow?.stitching?.flat()}
            sides={shown
              .map((e, i) => {
                if (armView && arms) {
                  const panel = armView.panels[i];
                  const lengthChange = panel.length - arms.panels[i].length;
                  return {
                    runs: [{ pieceId: e.piece, samples: panel.arc }],
                    compareDrawing: source,
                    pins: [{ pieceId: e.piece, point: panel.station.pointMm, label: '•' }],
                    original: current ? arms.panels[i].arc : undefined,
                    note:
                      'Armhole ' +
                      millimetres(panel.length) +
                      (current ? ' · ' + signed(lengthChange) + ' mm' : ''),
                  };
                }
                const positions = (edge: typeof e) =>
                  line === 'stitch' ? edge.path : edge.cut.map((v) => v.pointMm);
                const moves = allMoves.filter((c) => c.side === i);
                const last = moves.filter((step) => step.line === line).at(-1);
                return {
                  runs: [
                    {
                      pieceId: e.piece,
                      samples: position
                        ? (selected?.links[0]?.geometry ?? position.geometry).source
                        : positions(e),
                    },
                  ],
                  compareDrawing: source,
                  pick: restore || discard || position ? undefined : () => choose(i),
                  selected: position ? undefined : index === i,
                  pins:
                    !position && line === 'stitch' && i === initial && pin
                      ? [{ pieceId: e.piece, point: pin, label: '•' }]
                      : undefined,
                  original:
                    !position && current && moves.some((step) => step.line === line)
                      ? positions(edges[i])
                      : undefined,
                  note: position ? undefined : last && !last.depth ? (
                    <>
                      {last.line === 'cut' ? 'Cut' : 'Stitching'} · {last.mm > 0 ? 'out' : 'in'}{' '}
                      {millimetres(Math.abs(last.mm))}
                      {last.blend ? ' · blend ' + millimetres(last.blend) : ''}
                      {moves.length > 1 ? ' · last of ' + moves.length : ''}
                    </>
                  ) : line === 'cut' ? (
                    'Cut · ' + millimetres(polylineLength(positions(e)))
                  ) : (
                    'Stitching · ' + millimetres(e.length)
                  ),
                };
              })
              .filter((_, i) => !position || index === i)}
          />
          {restore ? (
            <div className='seam-actions'>
              <strong>Resume this seam draft · {size}?</strong>
              <div className='flex gap-2'>
                <Button type='button' variant='surface' size='sm' onClick={forget}>
                  DISCARD
                </Button>
                <Button type='button' variant='main' size='sm' disabled={stale} onClick={recover}>
                  RESUME
                </Button>
              </div>
            </div>
          ) : discard ? (
            <div className='seam-actions'>
              <strong>Leave this draft · {size}?</strong>
              <div className='flex gap-2'>
                <Button type='button' variant='surface' size='sm' onClick={() => setDiscard(false)}>
                  KEEP EDITING
                </Button>
                <Button type='button' variant='surface' size='sm' onClick={forget}>
                  DISCARD
                </Button>
                <Button
                  type='button'
                  variant='main'
                  size='sm'
                  onClick={() => {
                    try {
                      history.keep(draft, past, future, index, meter.watch, view());
                      close();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                    }
                  }}
                >
                  SAVE FOR LATER
                </Button>
              </div>
            </div>
          ) : position ? (
            <EdgePositionForm
              anchor={position}
              movement={
                typeof selected?.change === 'number'
                  ? selected.change
                  : selected?.change === 'Unchanged'
                    ? 0
                    : undefined
              }
              ready={!!placed}
              stale={stale}
              cancel={cancelPosition}
              preview={previewPosition}
              keep={keepPosition}
            />
          ) : (
            <>
              {optionOpen && (
                <section
                  className='grade-offset-options flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1 bg-pageBg border-t border-hairline'
                  aria-label='Movement options'
                >
                  <ViewSwitch
                    label='Edge to move'
                    value={depth ? 'depth' : line}
                    options={[
                      { label: 'Stitching + cut', value: 'stitch', disabled: !edges[index].stitch },
                      { label: 'Cut only', value: 'cut' },
                      ...(arms ? [{ label: 'Armhole depth', value: 'depth' }] : []),
                    ]}
                    onChange={(v) => {
                      reset();
                      preserve(false);
                      if (depth || v === 'depth') {
                        change('');
                        setBlend(undefined);
                        direction(true);
                      }
                      setDepth(v === 'depth');
                      setLine(v === 'cut' ? 'cut' : 'stitch');
                    }}
                  />
                  {balance && (
                    <ToggleSwitch
                      label='Keep chest circumference'
                      checked={keepChest}
                      onCheckedChange={(keep) => {
                        reset();
                        preserve(keep);
                      }}
                    />
                  )}
                  {(depth || !!distance) &&
                    (!depth && blend === undefined ? (
                      <Button
                        type='button'
                        size='sm'
                        variant='surface'
                        onClick={() => {
                          reset();
                          setBlend('');
                        }}
                      >
                        BLEND ENDS
                      </Button>
                    ) : (
                      <label className='flex items-center gap-2'>
                        {depth ? 'Blend' : 'Blend ends'}
                        <Input
                          className='w-16'
                          value={blend ?? '60'}
                          inputMode='decimal'
                          aria-label='Blend at each end (mm)'
                          aria-invalid={reach === undefined || reach < 0}
                          placeholder='0'
                          onChange={(e) => {
                            reset();
                            setBlend(e.target.value);
                          }}
                        />{' '}
                        mm
                        {!depth && (
                          <Close
                            type='button'
                            aria-label='Remove blend'
                            onClick={() => {
                              reset();
                              setBlend(undefined);
                            }}
                          />
                        )}
                      </label>
                    ))}

                  <span className='text-labelColor'>
                    {depth
                      ? 'Shoulder and sleeve fixed'
                      : !edges[index].stitch
                        ? 'No exact stitching endpoints. Only the cut can move here.'
                        : line === 'cut'
                          ? 'Stitching stays in place.'
                          : 'The cut moves with the stitching.'}
                  </span>
                </section>
              )}
              {review && current && impact && changes && (
                <ImpactList
                  impact={impact}
                  fixture={current.candidate}
                  states={changes.state}
                  chest={baseline && measured ? measured.full - baseline.full : undefined}
                  separate={'doc' in plan}
                  inspect={inspect}
                  highlight={highlight}
                />
              )}
              <div className='grade-offset-dock'>
                <div className='flex flex-wrap gap-2 items-center'>
                  {!depth && <strong>Move {names[index]}</strong>}
                  {depth && recent?.depth && !distance && (
                    <strong>
                      {recent.mm > 0 ? 'Lowered' : 'Raised'} {millimetres(Math.abs(recent.mm))}
                    </strong>
                  )}
                  <Button
                    type='button'
                    variant='surface'
                    size='sm'
                    data-move-options=''
                    aria-expanded={optionOpen}
                    className='grade-offset-toggle'
                    onClick={() => show(optionOpen ? undefined : 'options')}
                  >
                    {target}
                    {!optionOpen && balance && keepChest && (
                      <span title='Keep chest circumference' aria-label='Keep chest circumference'>
                        <GradeIcon name='lock' size={14} />
                      </span>
                    )}
                    {!optionOpen && blend !== undefined && !preview && (
                      <span>· BLEND {reach === undefined ? '?' : millimetres(reach)}</span>
                    )}
                    <GradeIcon name={optionOpen ? 'down' : 'up'} size={15} />
                  </Button>
                </div>
                <div className='flex items-center gap-2'>
                  <ViewSwitch
                    label='Direction'
                    value={outside ? 'out' : 'in'}
                    options={[
                      { value: 'out', label: depth ? 'Lower' : 'Out' },
                      { value: 'in', label: depth ? 'Raise' : 'In' },
                    ]}
                    onChange={(v) => {
                      reset();
                      direction(v === 'out');
                    }}
                  />
                  <label className='flex items-center gap-2'>
                    <Input
                      className='w-20'
                      inputMode='decimal'
                      value={distance}
                      aria-label={depth ? 'Change armhole depth (mm)' : 'Move edge by (mm)'}
                      aria-invalid={!!distance && !(mm !== undefined && mm > 0)}
                      placeholder='0'
                      onChange={(e) => {
                        reset();
                        change(e.target.value);
                      }}
                    />{' '}
                    mm
                  </label>
                </div>
                {current && impact && (
                  <Button
                    type='button'
                    variant='surface'
                    size='sm'
                    aria-expanded={review}
                    data-show-impact=''
                    className='grade-offset-toggle'
                    onClick={() => show(review ? undefined : 'changes')}
                  >
                    {impact.count ? 'CHECK SEAMS (' + impact.count + ')' : 'CHANGES'}
                    <GradeIcon name={review ? 'down' : 'up'} size={15} />
                  </Button>
                )}

                <div className='ml-auto flex gap-1 items-center'>
                  {preview && (
                    <Button
                      type='button'
                      variant='surface'
                      size='sm'
                      disabled={!!meter.picking}
                      onClick={() => {
                        if (!command || meter.picking) return;
                        try {
                          history.keep(preview, [...past, command], [], index, meter.watch, view());
                        } catch (e) {
                          setError(e instanceof Error ? e.message : String(e));
                          return;
                        }
                        setBlend(undefined);
                        setPast([...past, command]);
                        setFuture([]);
                        setDraft({ ...preview, moves: allMoves });
                        change('');
                        reset();
                      }}
                    >
                      KEEP STEP
                    </Button>
                  )}
                  <Button
                    type='button'
                    variant='main'
                    size='sm'
                    disabled={!!meter.picking || stale || (!valid && (!!distance || !draft))}
                    onClick={submit}
                  >
                    {preview || (!distance && draft) ? 'APPLY TO ' + size : 'PREVIEW'}
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      )}
      {feedback && (
        <p role='alert' className='px-4 pb-3 text-error'>
          {feedback}
        </p>
      )}
    </div>
  );
}
