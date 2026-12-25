import { useMemo, useRef, useState, type ChangeEvent, type PointerEvent, type Ref } from 'react';
import { Button, Input } from 'ui';
import { distanceToPolyline } from 'lib/grade-map/geom';
import cdt2d, { type Cdt2dEdge, type Cdt2dPoint } from 'cdt2d';
import {
  inside,
  ptsAttr,
} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import {
  crossingFoldAxes,
  foldAngleShown,
  foldCloth,
  foldTurnStored,
  initialClothFold,
  insertClothCreases,
  resolveFoldAxis,
  type ClothFold,
  type ClothFoldLine,
  type FoldPoint,
} from './cloth-fold';
import { markPath, toPieceFraction, type PatternMark } from './pattern-marks';
import {
  shirtConstructionFeatures,
  shirtStitchingContour,
  shirtHasUnverifiedStitchContour,
} from './sewing';

type Candidate = Omit<ClothFoldLine, 'fold'> & {
  markId?: string;
  title: string;
  axis: ReturnType<typeof resolveFoldAxis>;
  fold?: ClothFold;
};

const sameEndpoints = (a: readonly ShirtPoint[], b: readonly ShirtPoint[]) => {
  const close = (u: ShirtPoint, v: ShirtPoint) => Math.hypot(u.x - v.x, u.y - v.y) < 0.1;
  return (
    (close(a[0]!, b[0]!) && close(a.at(-1)!, b.at(-1)!)) ||
    (close(a[0]!, b.at(-1)!) && close(a.at(-1)!, b[0]!))
  );
};

function pieceName(fixture: ShirtFixture, id: string) {
  const name = fixture.pieceDisplayNames.get(id);
  if (name && name !== id) return name;
  return (
    fixture.panelLayout?.labels?.[id] ??
    'piece ' + (fixture.pieces.findIndex(({ pieceId }) => pieceId === id) + 1)
  );
}

function foldName(line: Pick<Candidate, 'title' | 'pieceId'>, fixture: ShirtFixture) {
  return pieceName(fixture, line.pieceId) + ' · ' + line.title;
}

export function ClothFoldIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.35}
      aria-hidden
    >
      <path d='M9 2v3m0 2v4m0 2v3M3 13V5h2m8 0h2v8h-2M5 9h8m-3-3 3 3-3 3' />
    </svg>
  );
}

export function useClothFoldTool(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  cuttingOutlines: ReadonlyMap<string, readonly ShirtPoint[]>,
  onChange: (marks: readonly PatternMark[]) => void,
) {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ClothFold>>(new Map());
  const [drawn, setDrawn] = useState<Candidate>();
  const [drawing, setDrawing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewStep, setPreviewStep] = useState<number>();
  const [coordinatesOpen, setCoordinatesOpen] = useState(false);
  const [coordinatePieceId, setCoordinatePieceId] = useState('');
  const angleControl = useRef<HTMLInputElement>(null);
  const [first, setFirst] = useState<{ at: ShirtPoint; pieceId: string }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const outlines = useMemo(
    () =>
      new Map(
        fixture.pieces.map((piece) => [
          piece.pieceId,
          shirtHasUnverifiedStitchContour(fixture, piece.pieceId)
            ? []
            : shirtStitchingContour(fixture, piece.pieceId) ??
              cuttingOutlines.get(piece.pieceId) ??
              piece.contours[0].vertices.map(({ pointMm }) => pointMm),
        ]),
      ),
    [fixture, cuttingOutlines],
  );
  const candidates = useMemo(
    () =>
      new Map(
        fixture.pieces.map(({ pieceId }) => {
          const cut = outlines.get(pieceId)!;
          const authored: Candidate[] = marks.flatMap((mark, index) => {
            if (
              mark.pieceId !== pieceId ||
              (mark.mode !== 'line' && mark.mode !== 'curve') ||
              mark.reinforcement ||
              mark.clothFold?.beforeSewing ||
              mark.lacing ||
              mark.stitchMm
            )
              return [];
            const path = markPath(fixture, mark);
            const axis = resolveFoldAxis(path, cut);
            return axis || mark.clothFold
              ? [
                  {
                    id: mark.id,
                    markId: mark.id,
                    pieceId,
                    path,
                    axis,
                    title: mark.text || 'Drawn line ' + (index + 1),
                    fold: mark.clothFold,
                  },
                ]
              : [];
          });
          const lines: Candidate[] = (
            shirtConstructionFeatures(fixture, pieceId)?.internal ?? []
          ).flatMap(({ closed, pts, label }, index) => {
            if (closed || pts.length < 2 || /buttonhole|button|zipper|grain/i.test(label ?? ''))
              return [];
            const axis = resolveFoldAxis(pts, cut);
            if (
              !axis ||
              authored.some((line) => line.axis && sameEndpoints(line.axis.path, axis.path))
            )
              return [];
            return [
              {
                id: pieceId + ':line:' + index,
                pieceId,
                path: pts,
                axis,
                title:
                  label && !/^internal line$/i.test(label)
                    ? label + ' ' + (index + 1)
                    : 'Line ' + (index + 1),
              },
            ];
          });
          return [pieceId, [...authored, ...lines]] as const;
        }),
      ),
    [fixture, marks, outlines],
  );
  const allLines = useMemo(() => [...candidates.values()].flat(), [candidates]);
  const saved = useMemo(() => allLines.filter((line) => line.fold), [allLines]);
  const selection = selected === drawn?.id ? drawn : allLines.find(({ id }) => id === selected);
  const settings =
    selection &&
    (drafts.get(selection.id) ??
      selection.fold ?? {
        ...initialClothFold,
        side: selection.axis?.smallerSide ?? initialClothFold.side,
      });
  const pieceId = selection?.pieceId;
  const outline = pieceId ? outlines.get(pieceId) : undefined;
  const sequence = saved.filter((line) => line.pieceId === pieceId && line.axis);
  const stepById = new Map(sequence.map(({ id }, index) => [id, index + 1]));

  function select(line: Candidate, focusAngle = false) {
    setSelected(line.id);
    setPreviewStep(undefined);
    setDrawing(false);
    setCoordinatesOpen(false);
    setFirst(undefined);
    setMessage('');
    setError(false);
    if (focusAngle) requestAnimationFrame(() => angleControl.current?.focus());
  }

  function begin() {
    setActive(true);
    setMessage('');
    setError(false);
  }
  function close() {
    setActive(false);
    setDrawing(false);
    setCoordinatesOpen(false);
    setFirst(undefined);
    setMessage('');
  }
  function update(fold: ClothFold) {
    if (!selection) return;
    setDrafts((value) => new Map(value).set(selection.id, fold));
    setMessage('');
    setError(false);
  }

  function moveFold(index: number, direction: -1 | 1) {
    const current = sequence[index];
    const adjacent = sequence[index + direction];
    if (!current || !adjacent) return;
    const from = marks.find(({ id }) => id === current.id);
    const to = marks.find(({ id }) => id === adjacent.id);
    if (!from || !to) return;
    try {
      onChange(marks.map((mark) => (mark === from ? to : mark === to ? from : mark)));
      setError(false);
      setMessage(current.title + ' moved to step ' + (index + direction + 1));
      setPreviewStep(Math.min(index, index + direction) + 1);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'Could not change fold order.');
    }
  }

  function write(fold: ClothFold | undefined) {
    if (!selection || (fold && !selection.axis)) return;
    try {
      if (selection.markId) {
        onChange(
          marks.flatMap((mark) =>
            mark.id !== selection.markId
              ? [mark]
              : !fold && (mark.foldGuide || (mark.guideline && mark.text === 'Fold'))
                ? []
                : [{ ...mark, clothFold: fold }],
          ),
        );
      } else {
        const piece = fixture.pieces.find(({ pieceId }) => pieceId === selection.pieceId);
        if (!fold || !piece) return;
        const id = crypto.randomUUID();
        onChange([
          ...marks,
          {
            id,
            pieceId: piece.pieceId,
            mode: 'line',
            text: selection.title,
            guideline: true,
            foldGuide: true,
            points: [selection.path[0]!, selection.path.at(-1)!].map((point) =>
              toPieceFraction(piece, point),
            ),
            clothFold: fold,
          },
        ]);
        setSelected(id);
        if (drawn?.id === selection.id) setDrawn(undefined);
      }
      setDrafts((value) => {
        const next = new Map(value);
        next.delete(selection.id);
        return next;
      });
      if (!fold) setSelected(undefined);
      setPreviewStep(undefined);
      setMessage(fold ? 'Fold saved' : 'Fold removed');
      setError(false);
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : 'Could not save fold.');
    }
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !active ||
      event.button !== 0 ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      !(event.target instanceof Element) ||
      !event.target.closest('svg[data-sheet-viewport]')
    )
      return false;
    const lineTarget = event.target.closest('[data-fold-piece]');
    const group =
      event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]') ??
      lineTarget?.closest<SVGGElement>('[data-cad-zero-connect-piece-foreground]');
    const pieceId =
      lineTarget?.getAttribute('data-fold-piece') ??
      group?.getAttribute('data-cad-zero-connect-piece') ??
      undefined;
    const matrix = group?.getScreenCTM();
    const ring = pieceId && outlines.get(pieceId);
    if (!pieceId || !matrix || !ring) return false;
    if (!ring.length) {
      setMessage('Confirm the sewing line before folding this piece.');
      return true;
    }
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (!drawing) {
      const unit = Math.hypot(matrix.a, matrix.b);
      const closest = (candidates.get(pieceId) ?? []).reduce<
        | {
            line: Candidate;
            distance: number;
          }
        | undefined
      >((best, line) => {
        if (!line.axis) return best;
        const distance =
          distanceToPolyline({ x: position.x, y: -position.y }, line.axis.path, false) * unit;
        return distance <= 6 && (!best || distance < best.distance) ? { line, distance } : best;
      }, undefined);
      if (!closest) return false;
      event.preventDefault();
      event.stopPropagation();
      select(closest.line);
      return true;
    }
    event.preventDefault();
    event.stopPropagation();
    if (first && pieceId !== first.pieceId) {
      setMessage('Choose two points on the same piece.');
      return true;
    }
    const at = { x: position.x, y: -position.y };
    if (!first) {
      if (!inside(at, ring) && distanceToPolyline(at, ring, true) > 0.25) {
        setMessage('Choose a point inside the sewing line.');
        return true;
      }
      setFirst({ at, pieceId });
      setMessage('');
      return true;
    }
    drawLine(pieceId, [first.at, at]);
    return true;
  }

  function drawLine(pieceId: string, path: readonly [ShirtPoint, ShirtPoint]) {
    const ring = outlines.get(pieceId);
    if (!ring?.length) {
      setMessage('Confirm the sewing line before folding this piece.');
      return;
    }
    const axis = ring && resolveFoldAxis(path, ring);
    if (!axis) {
      setMessage('Choose two distinct points on a straight line inside the sewing line.');
      return;
    }
    const existing = candidates
      .get(pieceId)
      ?.find((line) => line.axis && sameEndpoints(line.axis.path, axis.path));
    if (existing) {
      select(existing, coordinatesOpen);
      return;
    }
    const count = (candidates.get(pieceId) ?? []).filter(({ title }) =>
      title.startsWith('Drawn fold'),
    ).length;
    const line = {
      id: crypto.randomUUID(),
      pieceId,
      path,
      axis,
      title: 'Drawn fold ' + (count + 1),
    };
    setDrawn(line);
    if (drawn)
      setDrafts((value) => {
        const next = new Map(value);
        next.delete(drawn.id);
        return next;
      });
    select(line, coordinatesOpen);
  }

  function overlay(pieceId: string, unit: number) {
    const lines = (candidates.get(pieceId) ?? []).filter(
      (line) => line.fold || (active && !drawing),
    );
    const selectionOnPiece = selection?.pieceId === pieceId;
    const show =
      active && !drawing && selectionOnPiece && !lines.some((line) => line.id === selection.id)
        ? [...lines, selection]
        : lines;
    return (
      <>
        {show.map((line) => {
          if (!line.axis) return null;
          const chosen = active && !drawing && selection?.id === line.id;
          const fold = chosen ? settings : line.fold;
          const showDirection = fold && (chosen || !active);
          const step = active && !drawing ? stepById.get(line.id) : undefined;
          const [a, b] = line.axis.path;
          const size = Math.hypot(b.x - a.x, b.y - a.y);
          const anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const ox = (a.y - b.y) / size;
          const oy = (b.x - a.x) / size;
          const arrowPoint = (along: number, across = 0) => ({
            x: anchor.x + unit * (ox * along * (fold?.side ?? 1) - oy * across),
            y: anchor.y + unit * (oy * along * (fold?.side ?? 1) + ox * across),
          });
          return (
            <g
              key={line.id}
              data-cloth-fold-line={line.id}
              data-fold-piece={pieceId}
              role={active && !drawing ? 'button' : undefined}
              tabIndex={active && !drawing ? 0 : undefined}
              aria-label={
                active
                  ? 'Fold line · ' +
                    foldName(line, fixture) +
                    (step && sequence.length > 1 ? ' · Step ' + step : '')
                  : undefined
              }
              aria-pressed={active ? chosen : undefined}
              className={
                active
                  ? 'cursor-pointer outline-none focus-visible:[&>polyline:first-of-type]:stroke-[4]'
                  : undefined
              }
              onKeyDown={(event) => {
                if (!active || drawing || (event.key !== 'Enter' && event.key !== ' ')) return;
                event.preventDefault();
                event.stopPropagation();
                select(line, true);
              }}
            >
              {chosen && fold && (
                <polygon
                  points={ptsAttr(line.axis.flaps[fold.side])}
                  fill='var(--color-highlightColor)'
                  fillOpacity={0.14}
                  pointerEvents='none'
                />
              )}
              <polyline
                points={ptsAttr(line.axis.path)}
                fill='none'
                stroke='var(--color-highlightColor)'
                strokeOpacity={chosen || fold ? 1 : 0.62}
                strokeWidth={chosen ? 2 : 1.4}
                strokeDasharray='5 4'
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
              {showDirection && (
                <polyline
                  data-cloth-fold-direction=''
                  points={ptsAttr([
                    arrowPoint(-8),
                    arrowPoint(22),
                    arrowPoint(15, 5),
                    arrowPoint(22),
                    arrowPoint(15, -5),
                  ])}
                  fill='none'
                  stroke='var(--color-highlightColor)'
                  strokeWidth={2}
                  strokeLinejoin='round'
                  strokeLinecap='round'
                  vectorEffect='non-scaling-stroke'
                  pointerEvents='none'
                />
              )}
              {step &&
                sequence.length > 1 &&
                (() => {
                  const label = arrowPoint(0, 27 + (step - 1) * 15);
                  return (
                    <g data-fold-step={step} pointerEvents='none' aria-hidden='true'>
                      <circle
                        cx={label.x}
                        cy={-label.y}
                        r={8 * unit}
                        fill='var(--color-bgColor)'
                        stroke='var(--color-highlightColor)'
                        strokeWidth={1}
                        vectorEffect='non-scaling-stroke'
                      />
                      <text
                        x={label.x}
                        y={-label.y}
                        textAnchor='middle'
                        dominantBaseline='central'
                        fontSize={10 * unit}
                        fontWeight={700}
                        fill='var(--color-textColor)'
                      >
                        {step}
                      </text>
                    </g>
                  );
                })()}
              {active && !drawing && (
                <polyline
                  points={ptsAttr(line.axis.path)}
                  fill='none'
                  stroke='transparent'
                  strokeWidth={12}
                  vectorEffect='non-scaling-stroke'
                  pointerEvents='stroke'
                />
              )}
            </g>
          );
        })}
        {drawing && first?.pieceId === pieceId && (
          <circle
            cx={first.at.x}
            cy={-first.at.y}
            r={4 * unit}
            fill='var(--color-highlightColor)'
            pointerEvents='none'
          />
        )}
      </>
    );
  }

  const selectedLine = selection?.axis && settings ? { ...selection, fold: settings } : undefined;
  const previewLines = selectedLine
    ? [
        ...sequence.map((line) =>
          line.id === selectedLine.id ? selectedLine : { ...line, fold: line.fold! },
        ),
        ...(selection?.fold ? [] : [selectedLine]),
      ].slice(0, previewStep)
    : [];
  const crossing = previewLines.some((line, index) =>
    previewLines
      .slice(0, index)
      .some((other) => crossingFoldAxes(line.axis!.path, other.axis!.path)),
  );
  const preview =
    active && !drawing && previewOpen && selectedLine && outline ? (
      <ClothFoldPreview
        title={foldName(previewStep ? previewLines.at(-1) ?? selectedLine : selectedLine, fixture)}
        outline={outline}
        crossing={crossing}
        lines={previewLines}
      />
    ) : undefined;
  const availableLineGroups = [...candidates].filter(([, lines]) => lines.length);
  const controls = active ? (
    <section
      aria-label='Fold controls'
      className='pointer-events-auto grid max-w-full gap-2 border border-borderColor bg-bgColor p-2 text-micro [&_button]:min-h-7 [@media(pointer:coarse)]:max-h-[50dvh] [@media(pointer:coarse)]:overflow-y-auto [@media(pointer:coarse)]:[&_:is(button,input,select)]:min-h-11'
    >
      <div className='flex flex-wrap items-center gap-2'>
        <span className='mr-auto font-bold'>{drawing ? 'Draw fold' : 'Fold'}</span>
        <Button
          type='button'
          size='xs'
          variant='underline'
          onClick={() => {
            setDrawing((value) => !value);
            setCoordinatesOpen(false);
            setFirst(undefined);
            setMessage('');
            setError(false);
          }}
        >
          {drawing ? 'Choose existing line' : 'Draw fold line'}
        </Button>
        <Button type='button' size='xs' variant='underline' onClick={close}>
          Close
        </Button>
      </div>
      {(message || (drawing && !coordinatesOpen)) && (
        <span role={error ? 'alert' : 'status'}>
          {message ||
            (drawing
              ? first
                ? 'Click the second point.'
                : 'Click the first point.'
              : 'Choose a straight internal line on the pattern.')}
        </span>
      )}
      {!drawing && (availableLineGroups.length > 0 || drawn) && (
        <label className='flex items-center gap-2'>
          Fold line
          <select
            className='min-h-7 min-w-0 flex-1 border border-borderColor bg-bgColor px-1'
            value={selection?.id ?? ''}
            onChange={(event) => {
              const line =
                event.target.value === drawn?.id
                  ? drawn
                  : allLines.find(({ id }) => id === event.target.value);
              if (line) select(line, true);
            }}
          >
            <option value='' disabled>
              Choose line
            </option>
            {drawn && <option value={drawn.id}>{foldName(drawn, fixture)}</option>}
            {availableLineGroups.map(([id, lines]) => (
              <optgroup key={id} label={pieceName(fixture, id)}>
                {lines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {foldName(line, fixture)}
                    {line.fold ? ' (saved)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {drawing && (
        <Button
          type='button'
          size='xs'
          variant='underline'
          aria-expanded={coordinatesOpen}
          onClick={() => setCoordinatesOpen((value) => !value)}
        >
          Enter coordinates
        </Button>
      )}
      {drawing && coordinatesOpen && (
        <form
          className='grid gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const piece = fixture.pieces.find(({ pieceId }) => pieceId === coordinatePieceId);
            if (!piece) return;
            const { minX, minY } = piece.cameraMm;
            drawLine(piece.pieceId, [
              { x: minX + Number(fields.get('x1')), y: minY + Number(fields.get('y1')) },
              { x: minX + Number(fields.get('x2')), y: minY + Number(fields.get('y2')) },
            ]);
          }}
        >
          <label className='flex items-center gap-2'>
            Piece
            <select
              className='min-h-7 border border-borderColor bg-bgColor px-1'
              value={coordinatePieceId}
              onChange={(event) => setCoordinatePieceId(event.target.value)}
              required
            >
              <option value='' disabled>
                Choose piece
              </option>
              {fixture.pieces.map(({ pieceId }) => (
                <option key={pieceId} value={pieceId}>
                  {pieceName(fixture, pieceId)}
                </option>
              ))}
            </select>
          </label>
          <div className='grid grid-cols-2 gap-1'>
            {(['x1', 'y1', 'x2', 'y2'] as const).map((field) => (
              <label key={field} className='flex items-center gap-1'>
                {field.toUpperCase()}
                <input
                  type='number'
                  step='any'
                  name={field}
                  className='min-h-7 w-16 border border-borderColor px-1'
                  required
                />
              </label>
            ))}
          </div>
          <span>Millimetres from the piece’s lower-left bounds.</span>
          <Button type='submit' size='xs' variant='main'>
            Set line
          </Button>
        </form>
      )}
      {!drawing && sequence.length > 1 && (
        <fieldset className='grid min-w-0 gap-1 border-t border-borderColor pt-1'>
          <legend className='font-bold'>Fold order</legend>
          <ol className='grid max-h-32 gap-0.5 overflow-y-auto'>
            {sequence.map((line, index) => (
              <li key={line.id} className='flex items-center gap-1'>
                <span className='w-4 shrink-0 text-right tabular-nums'>{index + 1}.</span>
                <button
                  type='button'
                  aria-pressed={selection?.id === line.id}
                  className='min-w-0 flex-1 truncate px-1 text-left aria-pressed:underline'
                  onClick={() => select(line)}
                >
                  {line.title}
                </button>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-label={'Move fold ' + (index + 1) + ' earlier'}
                  disabled={index === 0}
                  onClick={() => moveFold(index, -1)}
                >
                  ↑
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='secondary'
                  aria-label={'Move fold ' + (index + 1) + ' later'}
                  disabled={index === sequence.length - 1}
                  onClick={() => moveFold(index, 1)}
                >
                  ↓
                </Button>
              </li>
            ))}
          </ol>
          {previewOpen && (
            <label className='flex items-center gap-2'>
              Preview
              <select
                className='min-h-7 border border-borderColor bg-bgColor px-1'
                value={previewStep && previewStep <= sequence.length ? previewStep : ''}
                onChange={(event) =>
                  setPreviewStep(event.target.value ? Number(event.target.value) : undefined)
                }
              >
                <option value=''>All steps</option>
                {sequence.map(({ id, title }, index) => (
                  <option value={index + 1} key={id}>
                    Step {index + 1} · {title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
      )}
      {selection && !selection.axis && !drawing && (
        <span role='alert'>This line no longer crosses the sewing line.</span>
      )}
      {selection?.axis && settings && !drawing && (
        <>
          <div className='flex flex-wrap items-center gap-2'>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              aria-label={
                'Swap moving side, ' +
                (settings.side === 1 ? 'left' : 'right') +
                ' of the line as drawn'
              }
              onClick={() => update({ ...settings, side: settings.side === 1 ? -1 : 1 })}
            >
              Swap moving side
            </Button>
            <div role='group' aria-label='Fold toward' className='flex'>
              {(['inside', 'outside'] as const).map((toward) => (
                <Button
                  key={toward}
                  type='button'
                  size='xs'
                  variant={settings.toward === toward ? 'main' : 'secondary'}
                  aria-pressed={settings.toward === toward}
                  onClick={() => update({ ...settings, toward })}
                >
                  {toward === 'inside' ? 'Inside' : 'Outside'}
                </Button>
              ))}
            </div>
          </div>
          <FoldFields fold={settings} angleRef={angleControl} onChange={update} />
        </>
      )}
      {selection && !drawing && (
        <div className='flex flex-wrap gap-2'>
          {selection.axis && settings && (
            <Button type='button' size='xs' variant='main' onClick={() => write(settings)}>
              Save fold
            </Button>
          )}
          {selection.fold && (
            <Button type='button' size='xs' variant='underline' onClick={() => write(undefined)}>
              Remove fold
            </Button>
          )}
          {selection.axis && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              aria-pressed={previewOpen}
              onClick={() => setPreviewOpen((value) => !value)}
            >
              {previewOpen ? 'Hide preview' : 'Show preview'}
            </Button>
          )}
        </div>
      )}
    </section>
  ) : undefined;
  return { active, begin, close, pick, overlay, controls, preview };
}

/** A fold line's angle on the owner's scale (180 flat, 0 folded right over) and its strength, a multiple of
 * the fabric's own bending stiffness. */
export function FoldFields({
  fold,
  onChange,
  angleRef,
}: {
  fold: ClothFold;
  onChange: (fold: ClothFold) => void;
  angleRef?: Ref<HTMLInputElement>;
}) {
  const shown = foldAngleShown(fold.angle);
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <label className='flex items-center gap-2'>
        angle
        <input
          ref={angleRef}
          type='range'
          className='accent-textColor'
          min={0}
          max={180}
          step={1}
          value={shown}
          onChange={(event) =>
            onChange({ ...fold, angle: foldTurnStored(Number(event.target.value)) })
          }
        />
        <span className='tabular-nums'>{shown}°</span>
      </label>
      <label className='flex items-center gap-1'>
        strength
        <Input
          type='number'
          className='min-h-7 w-14 px-1 text-micro'
          min={1}
          max={100}
          step={0.5}
          value={fold.pressWeight ?? 1}
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            const value = Number(event.target.value);
            if (!(value >= 1 && value <= 100)) return;
            const next: ClothFold = { ...fold, pressWeight: value };
            if (value === 1) delete next.pressWeight;
            onChange(next);
          }}
        />
      </label>
    </div>
  );
}

export function ClothFoldPreview({
  title,
  outline,
  lines,
  crossing = false,
}: {
  title: string;
  outline: readonly ShirtPoint[];
  lines: readonly ClothFoldLine[];
  crossing?: boolean;
}) {
  const [orbit, setOrbit] = useState(0);
  const faces = useMemo(() => {
    try {
      const flat: Cdt2dPoint[] = outline.map(({ x, y }) => [x, y]);
      const edges: Cdt2dEdge[] = outline.map((_, n) => [n, (n + 1) % outline.length]);
      const axes = lines.flatMap((line) => {
        const axis = resolveFoldAxis(line.path, outline);
        return axis ? [{ ...line, path: axis.path }] : [];
      });
      insertClothCreases(flat, edges, axes, { x: 0, y: 0 });
      const transform = foldCloth(lines, outline);
      const points = flat.map(([x, y]) => transform({ x, y }));
      return cdt2d(flat, edges).flatMap(([a, b, c]) => {
        const x = (flat[a]![0] + flat[b]![0] + flat[c]![0]) / 3;
        const y = (flat[a]![1] + flat[b]![1] + flat[c]![1]) / 3;
        return inside({ x, y }, outline) ? [[points[a]!, points[b]!, points[c]!]] : [];
      });
    } catch {
      return [];
    }
  }, [outline, lines]);
  const yaw = -0.57 + orbit,
    pitch = 0.28;
  const project = ([x, y, z]: FoldPoint) => {
    const depth = z * Math.cos(yaw) - x * Math.sin(yaw);
    return {
      x: x * Math.cos(yaw) + z * Math.sin(yaw),
      y: y * Math.cos(pitch) - depth * Math.sin(pitch),
      z: y * Math.sin(pitch) + depth * Math.cos(pitch),
    };
  };
  const rendered = faces
    .map((face) => face.map(project))
    .sort((a, b) => a.reduce((sum, p) => sum + p.z, 0) - b.reduce((sum, p) => sum + p.z, 0));
  const points = rendered.flat();
  const minX = Math.min(...points.map(({ x }) => x)),
    maxX = Math.max(...points.map(({ x }) => x));
  const minY = Math.min(...points.map(({ y }) => y)),
    maxY = Math.max(...points.map(({ y }) => y));
  const margin = Math.max(maxX - minX, maxY - minY) * 0.09;
  return (
    <section
      aria-label='3D fold preview'
      className='grid min-h-0 gap-1 border border-borderColor bg-bgColor p-2 text-micro'
    >
      <div className='flex items-center gap-1'>
        <span className='min-w-0 flex-1 truncate font-bold' title={title}>
          3D fold preview
        </span>
        <Button
          type='button'
          variant='secondary'
          size='xs'
          className='min-h-7'
          aria-label='Rotate fold preview left'
          onClick={() => setOrbit((v) => v - 0.35)}
        >
          ↶
        </Button>
        <Button
          type='button'
          variant='secondary'
          size='xs'
          className='min-h-7'
          aria-label='Rotate fold preview right'
          onClick={() => setOrbit((v) => v + 0.35)}
        >
          ↷
        </Button>
      </div>
      {crossing && <span>Run fitting to check cloth contact at the intersection.</span>}
      {!rendered.length ? (
        <span role='status'>This fold could not be previewed.</span>
      ) : (
        <svg
          role='img'
          aria-label='Folded piece in 3D'
          data-cloth-fold-mesh=''
          className='block h-28 w-full bg-pageBg lg:h-36'
          viewBox={[
            minX - margin,
            -maxY - margin,
            maxX - minX + 2 * margin,
            maxY - minY + 2 * margin,
          ].join(' ')}
        >
          {rendered.map(([a, b, c], i) => {
            const side = (b!.x - a!.x) * (c!.y - a!.y) - (b!.y - a!.y) * (c!.x - a!.x);
            return (
              <polygon
                key={i}
                points={ptsAttr([a!, b!, c!])}
                fill={side < 0 ? '#aaa1b1' : '#ded4c5'}
                stroke={side < 0 ? '#aaa1b1' : '#ded4c5'}
                strokeWidth={0.45}
                vectorEffect='non-scaling-stroke'
              />
            );
          })}
        </svg>
      )}
    </section>
  );
}
