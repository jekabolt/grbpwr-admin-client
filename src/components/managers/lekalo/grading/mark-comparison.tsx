import { useMemo, useState } from 'react';
import { Button, Select } from 'ui';
import { bboxOf, dist } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';
import { PiecePreview, preparePreview } from './piece-preview';
import { line } from './artwork';
import { outlineDistance } from './outline-distance';
import type { MarkDrawing } from './revision';
import type { MarkDifference } from './exchange-check';

// Keep each drawing in its native coordinate space. Only the comparison
// and camera bounds use the registration of the two base cuts.
function locate(mark: MarkDifference, drawing: MarkDrawing) {
  const { dx, dy } = drawing;
  const place = (p: ShirtPoint) => ({ x: p.x + dx, y: p.y + dy });
  const a = mark.original?.path ?? [],
    b = mark.incoming?.path.map(place) ?? [];
  const whole = [...drawing.original.cut, ...drawing.incoming.cut.map(place), ...a, ...b];
  let original = a[0] as ShirtPoint | undefined,
    incoming = b[0] as ShirtPoint | undefined;
  if (original && incoming) {
    if (mark.kind === 'notches') {
      if (a[1] && b[1] && dist(a[1], b[1]) > dist(original, incoming)) {
        original = a[1];
        incoming = b[1];
      }
    } else if (
      a.length >= 2 &&
      b.length >= 2 &&
      mark.original?.closed === mark.incoming?.closed &&
      (!mark.original?.closed || Math.min(a.length, b.length) >= 3)
    ) {
      const { fromProject, fromFile } = outlineDistance(a, b, 0.05, !!mark.original?.closed);
      if (fromProject.mm >= fromFile.mm) {
        original = fromProject.at;
        incoming = fromProject.nearest;
      } else {
        original = fromFile.nearest;
        incoming = fromFile.at;
      }
    }
  }
  const focus = original && incoming ? [original, incoming] : [...a, ...b];
  const distance = original && incoming ? dist(original, incoming) : undefined;
  return {
    original,
    incoming: incoming && { x: incoming.x - dx, y: incoming.y - dy },
    whole,
    focus: focus.length ? focus : whole,
    distance,
    label:
      distance !== undefined
        ? distance < 0.005
          ? 'Same position'
          : Number(distance.toFixed(2)) + ' mm apart'
        : 'No matching mark',
  };
}

export function MarkComparison({
  drawings,
  initial,
  back,
  project,
}: {
  drawings: MarkDrawing[];
  initial: string;
  back: () => void;
  project: boolean;
}) {
  const [size, setSize] = useState(initial);
  const [index, setIndex] = useState(0);
  const [lens, setLens] = useState(false);
  const drawing = drawings.find((d) => d.size === size) ?? drawings[0];
  const { differences, dx, dy } = drawing;
  const mark = differences[index] ?? differences[0];
  const located = useMemo(() => locate(mark, drawing), [mark, drawing]);
  const { minX, minY, maxX, maxY } = bboxOf(lens ? located.focus : located.whole);
  const span = Math.max(lens ? 12 : 1, Math.max(maxX - minX, maxY - minY) * (lens ? 2.5 : 1.13));
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const radius = span * (project ? 0.032 : 0.065);
  const old = located.original && { x: located.original.x - dx, y: located.original.y - dy };
  const previews = useMemo(
    () => ({
      original: preparePreview('original', drawing.original.cut, drawing.original.art),
      incoming: preparePreview('incoming', drawing.incoming.cut, drawing.incoming.art),
    }),
    [drawing],
  );
  return (
    <section aria-label='Compare file marks' className='flex h-full flex-col gap-2'>
      <div className='flex flex-wrap gap-2 items-center'>
        <Button variant='secondary' size='sm' onClick={back}>
          Back to cuts
        </Button>
        <Select
          native
          className='w-auto'
          aria-label='Size with changes'
          value={drawing.size}
          onChange={(e) => {
            setSize(e.target.value);
            setIndex(0);
          }}
        >
          {drawings.map((d) => (
            <option key={d.size} value={d.size}>
              {d.size}
            </option>
          ))}
        </Select>
        {differences.length > 1 ? (
          <Select
            native
            aria-label='Changed mark'
            className='w-auto max-w-full'
            value={String(index)}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {differences.map((m, i) => (
              <option key={i} value={i}>
                {i + 1} / {differences.length} · {m.kind}
                {m.original && m.incoming ? '' : m.original ? ' · Original' : ' · File'}
              </option>
            ))}
          </Select>
        ) : (
          <strong className='capitalize'>{mark.kind}</strong>
        )}
        <Button
          className='ml-auto'
          size='sm'
          variant={lens ? 'main' : 'secondary'}
          aria-pressed={lens}
          onClick={() => setLens(!lens)}
        >
          Lens
        </Button>
      </div>
      <div className={'grid grid-cols-2 gap-2 ' + (project ? 'flex-1 min-h-48' : 'h-52')}>
        {(['original', 'incoming'] as const).map((side) => {
          const file = side === 'incoming',
            p = located[side],
            feature = mark[side];
          const box = [
            cx - (file ? dx : 0) - span / 2,
            -cy + (file ? dy : 0) - span / 2,
            span,
            span,
          ].join(' ');
          return (
            <figure key={side} className='flex flex-col min-w-0 min-h-0 border border-borderColor'>
              <figcaption className='p-2 truncate' title={feature?.note}>
                {file ? 'Supplier' : 'Original'}
                {!feature ? ' · No match' : feature.note ? ' · ' + feature.note : ''}
              </figcaption>
              <svg
                aria-label={file ? 'Supplier drawing' : 'Original drawing'}
                className='w-full flex-1 min-h-0'
                viewBox={box}
              >
                <PiecePreview drawing={previews[side]} />
                {p && feature && (
                  <g
                    className={file ? 'text-highlightColor' : 'text-textColor'}
                    stroke='currentColor'
                    fill='none'
                  >
                    {lens &&
                      file &&
                      old &&
                      located.distance !== undefined &&
                      located.distance > 3 * radius && (
                        <g
                          data-mark-offset=''
                          transform={
                            'translate(' +
                            old.x +
                            ' ' +
                            -old.y +
                            ') rotate(' +
                            (Math.atan2(old.y - p.y, p.x - old.x) * 180) / Math.PI +
                            ')'
                          }
                        >
                          <circle
                            r={radius}
                            className='text-textColor'
                            strokeDasharray='4 3'
                            vectorEffect='non-scaling-stroke'
                          />
                          <path
                            d={
                              'M0 ' + radius + 'v' + radius + 'H' + located.distance + 'v' + -radius
                            }
                            vectorEffect='non-scaling-stroke'
                          />
                          <path
                            d={
                              'M' +
                              located.distance +
                              ' ' +
                              2 * radius +
                              'l' +
                              -0.75 * radius +
                              ' ' +
                              -0.35 * radius +
                              'v' +
                              0.7 * radius +
                              'Z'
                            }
                            stroke='none'
                            fill='currentColor'
                          />
                        </g>
                      )}
                    {feature.path.length > 1 && (
                      <path
                        d={'M ' + line(feature.path) + (feature.closed ? ' Z' : '')}
                        strokeWidth={2}
                        vectorEffect='non-scaling-stroke'
                      />
                    )}
                    <circle
                      data-mark-focus=''
                      cx={p.x}
                      cy={-p.y}
                      r={radius}
                      fill='currentColor'
                      fillOpacity={0.09}
                      strokeWidth={2}
                      vectorEffect='non-scaling-stroke'
                    />
                  </g>
                )}
              </svg>
            </figure>
          );
        })}
      </div>
      <p className='text-center'>
        <strong>{located.label}</strong> ·{' '}
        {lens && (located.distance ?? 0) > 3 * radius
          ? 'Dashed circle shows original position'
          : 'Project marks unchanged'}
      </p>
    </section>
  );
}
