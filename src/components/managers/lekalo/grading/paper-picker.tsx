import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import { fitPaper, paperBox, PaperZoom, usePaperGestures } from './fit-paper';
import { PiecePreview, type stitchingPreview } from './piece-preview';
import type { registrationMarks } from './paper-registration';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';

type PickerFrame = {
  x: number;
  y: number;
  w: number;
  h: number;
  drawing: NonNullable<ReturnType<typeof stitchingPreview>>;
};
export function PaperPicker({
  frame,
  marks,
  name,
  column,
  first,
  stitchOnly,
  pick,
  cancel,
}: {
  frame: PickerFrame;
  marks: ReturnType<typeof registrationMarks>;
  name: string;
  column: string;
  first?: { column: string; frame: PickerFrame; point: { x: number; y: number } };
  stitchOnly: boolean;
  pick: (id: number) => void;
  cancel: () => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [view, update] = useState(fitPaper);
  usePaperGestures(ref, update, true);
  const [unit, setUnit] = useState(1);
  useLayoutEffect(() => {
    const svg = ref.current!;
    const measure = () => {
      const m = svg.getScreenCTM();
      if (m && m.a > 0) setUnit(1 / m.a);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [frame, view.zoom]);
  return (
    <div className='grade-fit-page flex flex-col text-textBaseSize h-full min-h-0 overflow-auto'>
      <div className='seam-nav'>
        <strong>
          {name} · {column}
        </strong>
        <span role='status' className='flex items-center gap-2'>
          {first && (
            <>
              <svg
                viewBox={paperBox(first.frame, fitPaper)}
                className='w-20 h-11 overflow-visible'
                aria-label={'Chosen notch · ' + first.column}
                role='img'
              >
                <polygon
                  points={first.frame.drawing.cut.map((p) => p.x + ',' + -p.y).join(' ')}
                  fill='none'
                  stroke='currentColor'
                  vectorEffect='non-scaling-stroke'
                />
                <path
                  d={'M' + first.point.x + ' ' + -first.point.y + 'h0'}
                  className='stroke-highlightColor'
                  strokeWidth={8}
                  strokeLinecap='round'
                  vectorEffect='non-scaling-stroke'
                />
              </svg>
              <strong className='pr-3 border-r border-borderColor'>{first.column}</strong>
            </>
          )}
          {first ? 'Pick the matching notch on ' + column : 'Pick a notch on ' + column}
        </span>
        <Button
          type='button'
          variant='surface'
          size='sm'
          className='[@media(pointer:coarse)]:min-h-11'
          onClick={cancel}
        >
          CANCEL
        </Button>
      </div>
      <div className='relative w-full flex-1 min-h-56'>
        <svg
          ref={ref}
          data-picking-notch={column}
          role='group'
          aria-label={'Notches · ' + column}
          viewBox={paperBox(frame, view)}
          className='absolute inset-0 w-full h-full p-6 touch-none overflow-hidden'
        >
          <PiecePreview drawing={frame.drawing} stitchOnly={stitchOnly} />
          {marks.map(({ id, point, points, label }) => (
            <g
              key={id}
              role='button'
              tabIndex={0}
              data-align-choice={id}
              aria-label={
                column + ' · ' + label + ' · ' + polylineLength(points).toFixed(2) + ' mm'
              }
              className='cursor-pointer group'
              transform={`translate(${point.x} ${-point.y})`}
              onClick={(event) => {
                const matrix = ref.current?.getScreenCTM();
                if (!matrix || !event.detail) return pick(id);
                // Neighbouring touch targets can overlap at fit-to-page scale.
                const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(
                  matrix.inverse(),
                );
                const distance = (m: (typeof marks)[number]) =>
                  Math.hypot(m.point.x - p.x, m.point.y + p.y);
                pick(marks.reduce((a, b) => (distance(a) <= distance(b) ? a : b)).id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!e.repeat) pick(id);
                }
              }}
            >
              <circle r={10 * unit} className='fill-bgColor' />
              <circle r={7.5 * unit} className='fill-highlightColor' />
              <circle
                r={4.5 * unit}
                className='fill-bgColor group-hover:opacity-0 group-focus:opacity-0'
              />
              <circle r={22 * unit} fill='transparent' pointerEvents='all' />
            </g>
          ))}
        </svg>
      </div>
      <div className='flex justify-center p-2'>
        <PaperZoom view={view} update={update} />
      </div>
    </div>
  );
}
