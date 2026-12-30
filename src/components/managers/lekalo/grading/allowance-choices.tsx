import { useEffect, useRef } from 'react';
import { Button } from 'ui';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import type { AllowanceConfirmation, CornerChoice } from './allowance-match';
import { pieceTitle } from './seam-board';
import { gridLabel } from './height-grid';
import { line } from './artwork';
import { PiecePreview, preparePreview } from './piece-preview';

function frame(points: readonly ShirtPoint[]) {
  const x = points.map((p) => p.x);
  const y = points.map((p) => -p.y);
  const left = Math.min(...x),
    top = Math.min(...y);
  const width = Math.max(...x) - left,
    height = Math.max(...y) - top;
  const pad = Math.max(width, height) / 10;
  return {
    viewBox: [left - pad, top - pad, width + pad * 2, height + pad * 2].join(' '),
    radius: pad * 0.52,
  };
}
export function AllowanceNotchReview({
  model,
  size,
  at,
}: {
  model: import('./operations').PieceGrading;
  size: string;
  at: ShirtPoint;
}) {
  const id = model.sheet.pieceId;
  const outline = model.rings.get(size)!.outline;
  const piece = frame(outline);
  const title = pieceTitle(model.fixture, id) + ' · ' + gridLabel(model.sheet, size);
  const drawing = preparePreview(id, outline, model.fixture.gradeArtwork?.get(id)?.get(size));
  return (
    <figure className='grid gap-3 text-small'>
      <figcaption className='grid gap-1'>
        <strong>{title}</strong>
        <span role='alert'>Check the circled notch. It cannot be matched at this width.</span>
      </figcaption>
      <svg
        className='h-48 w-full'
        role='img'
        aria-label={title + ' · unmatched notch on the current cut'}
        viewBox={piece.viewBox}
      >
        <PiecePreview drawing={drawing} owner={title} />
        <circle
          cx={at.x}
          cy={-at.y}
          r={piece.radius}
          stroke='var(--color-highlightColor)'
          fill='none'
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
        />
      </svg>
    </figure>
  );
}

function orderedEnds({ ends: [a, b] }: CornerChoice) {
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const [first, second] = (horizontal ? a.x < b.x : a.y > b.y) ? [a, b] : [b, a];
  return [
    { point: first, name: horizontal ? 'Left end' : 'Upper end' },
    { point: second, name: horizontal ? 'Right end' : 'Lower end' },
  ];
}

export function AllowanceChoices({
  value,
  artwork,
  onChange,
  onBack,
  onPreview,
  disabled,
  error,
}: {
  value: AllowanceConfirmation;
  artwork?: GradeArtwork;
  onChange: (value: AllowanceConfirmation) => void;
  onBack: () => void;
  onPreview: () => void;
  disabled: boolean;
  error: string;
}) {
  const { review, picks } = value;
  const { source, size, corners } = review;
  const id = source.sheet.pieceId;
  const outline = source.rings.get(size)!.outline;
  const drawing = preparePreview(id, outline, artwork);
  const piece = frame(outline);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, [review]);
  function choose(anchor: string, point: ShirtPoint) {
    onChange({ review, picks: new Map(picks).set(anchor, point) });
  }
  return (
    <section
      data-allowance-choices=''
      className='grid gap-3 p-3 text-small'
      aria-label='Match grading points'
    >
      <h3 ref={title} tabIndex={-1} className='font-semibold outline-none'>
        {corners.length === 1
          ? 'Choose an end for ' + corners[0].anchor
          : 'Choose an end for each point'}{' '}
        · {gridLabel(source.sheet, size)}
      </h3>
      {corners.map((corner) => {
        const { anchor, sketch, old } = corner;
        const zoom = frame([...sketch.cut, ...sketch.stitch]);
        return (
          <div
            key={anchor}
            role='group'
            aria-label={'Grading point ' + anchor}
            className='grid grid-cols-3 gap-2 border-t border-hairline pt-2'
          >
            <div className='grid justify-items-center gap-1 py-2'>
              <svg
                className='h-28 w-full'
                role='img'
                aria-label={'Current point ' + anchor}
                viewBox={piece.viewBox}
              >
                <PiecePreview drawing={drawing} />
                <circle
                  cx={old.x}
                  cy={-old.y}
                  r={piece.radius}
                  fill='var(--color-highlightColor)'
                />
              </svg>
              <span className='max-w-full break-words text-center'>
                {pieceTitle(source.fixture, id)} · {anchor}
              </span>
            </div>
            {orderedEnds(corner).map(({ point, name }) => {
              const active = picks.get(anchor) === point;

              return (
                <Button
                  key={name}
                  type='button'
                  variant='surface'
                  aria-pressed={active}
                  aria-label={anchor + ' · ' + name}
                  className='grid h-auto min-w-0 justify-items-center gap-1 border border-hairline py-2 hover:bg-pageBg aria-pressed:border-highlightColor aria-pressed:bg-pageBg aria-pressed:text-highlightColor'
                  onClick={() => choose(anchor, point)}
                >
                  <svg className='block h-28 w-full' aria-hidden viewBox={zoom.viewBox} fill='none'>
                    <polyline
                      points={line(sketch.stitch)}
                      stroke='var(--color-labelColor)'
                      strokeDasharray='3 3'
                      vectorEffect='non-scaling-stroke'
                    />
                    <polyline
                      points={line(sketch.cut)}
                      stroke='var(--color-textColor)'
                      strokeWidth={1.5}
                      vectorEffect='non-scaling-stroke'
                    />
                    <circle
                      cx={point.x}
                      cy={-point.y}
                      r={zoom.radius}
                      stroke='var(--color-highlightColor)'
                      fill='var(--color-highlightColor)'
                    />
                  </svg>
                  {name}
                </Button>
              );
            })}
          </div>
        );
      })}
      {error && (
        <span role='alert' className='text-error'>
          {error}
        </span>
      )}
      <div className='sticky bottom-0 flex flex-wrap items-center justify-between gap-2 bg-bgColor py-1'>
        <Button type='button' size='xs' variant='surface' onClick={onBack}>
          Edit allowance
        </Button>
        <Button
          type='button'
          size='xs'
          disabled={disabled || picks.size !== corners.length}
          onClick={onPreview}
        >
          Preview allowance
        </Button>
      </div>
    </section>
  );
}

export function NotchDecision({
  approval,
  question,
  disabled,
  error,
  onKeep,
  onBack,
}: {
  approval: import('./allowance').NotchApproval;
  question: import('./allowance-stations').NotchQuestion;
  disabled: boolean;
  error: string;
  onKeep: () => void;
  onBack: () => void;
}) {
  const { review, accepted } = approval;
  const { source, size, questions, cut } = review;
  const id = source.sheet.pieceId;
  const { station, before, after, tip } = question;
  const seam = source.fixture.gradeArtwork!.get(id)!.get(size)!.sewing!;
  const outline = source.rings.get(size)!.outline;
  const title = pieceTitle(source.fixture, id) + ' · ' + gridLabel(source.sheet, size);
  const r = Math.hypot(after.x - station.x, after.y - station.y);
  const shift = Math.hypot(after.x - before.x, after.y - before.y);
  const span = Math.max(2.6 * r, 2.6 * shift, 20);
  const middle = { x: (station.x + after.x) / 2, y: (station.y + after.y) / 2 };
  const header = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    header.current?.focus();
  }, [question]);
  const step = accepted.size + 1;
  return (
    <section
      className='grid gap-3 p-3 text-small'
      aria-label='Check notch position'
      data-notch-decision={step}
    >
      <h3
        ref={header}
        tabIndex={-1}
        className='flex justify-between gap-2 font-semibold outline-none'
      >
        {title}
        <span>
          Notch {step} / {questions.length}
        </span>
      </h3>
      <figure className='grid gap-2'>
        <svg
          className='h-36 w-full bg-pageBg'
          role='img'
          aria-label='Notch on the new cut, aligned to the original stitching point'
          viewBox={[middle.x - span, -middle.y - span / 2, 2 * span, span].join(' ')}
          fill='none'
        >
          <polygon
            points={line(outline)}
            stroke='var(--color-labelColor)'
            strokeWidth={1.3}
            vectorEffect='non-scaling-stroke'
          />
          <polygon
            points={line(seam)}
            stroke='currentColor'
            strokeDasharray='4 3'
            vectorEffect='non-scaling-stroke'
          />
          <polygon
            points={line(cut)}
            stroke='var(--color-highlightColor)'
            strokeWidth={2}
            vectorEffect='non-scaling-stroke'
          />
          <polyline
            points={line([station, after])}
            stroke='var(--color-highlightColor)'
            strokeDasharray='2 2'
            vectorEffect='non-scaling-stroke'
          />
          <polyline
            points={line([after, tip])}
            stroke='var(--color-highlightColor)'
            strokeWidth={4}
            vectorEffect='non-scaling-stroke'
          />
          <circle cx={station.x} cy={-station.y} r={span * 0.029} fill='currentColor' />
          <circle
            cx={before.x}
            cy={-before.y}
            r={span * 0.024}
            stroke='var(--color-labelColor)'
            fill='var(--color-bgColor)'
            vectorEffect='non-scaling-stroke'
          />
        </svg>
        <figcaption className='flex flex-wrap justify-center gap-x-4 gap-y-1'>
          <span className='text-labelColor'>○ Old cut</span>
          <strong className='text-highlightColor'>New cut</strong>
          <span>● Stitching</span>
        </figcaption>
      </figure>
      <p>
        Move this notch <strong className='whitespace-nowrap'>{shift.toFixed(2)} mm</strong> to the
        new cut? Its stitching point stays fixed.
      </p>
      {error && (
        <span role='alert' className='text-error'>
          {error}
        </span>
      )}
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Button type='button' variant='underline' size='xs' className='min-h-11' onClick={onBack}>
          Back to width
        </Button>
        <Button
          type='button'
          variant='main'
          size='xs'
          className='min-h-11'
          disabled={disabled}
          onClick={onKeep}
        >
          {step === questions.length ? 'Keep & preview' : 'Keep & next'}
        </Button>
      </div>
    </section>
  );
}
