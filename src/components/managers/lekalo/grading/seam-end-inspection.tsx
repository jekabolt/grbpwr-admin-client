import { seamEndNames } from './edge-names';
import { useMemo, useState } from 'react';
import { Button, ViewSwitch } from 'ui';
import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint, ShirtSeam } from '../fixture';
import type { SeamWalkPlan } from '../seam-walk';
import { PiecePreview } from './piece-preview';
import { line } from './artwork';
import { millimetres } from './seam-board';
import { inspect, levelCut, type BeginLevel } from './level-cut';
import { hemAt } from './hem-join';

const stroke = (p: ShirtPoint, q: ShirtPoint) => line([p, q]);

export function SeamEndInspection({
  fixture,
  seam,
  plan,
  end,
  selectEnd,
  singleEnd,
  beginLevel,
  zoom,
  names,
}: {
  fixture: ShirtFixture;
  seam: ShirtSeam;
  plan: SeamWalkPlan;
  end: boolean;
  selectEnd: (end: boolean) => void;
  singleEnd?: boolean;
  zoom: boolean;
  names: string[];
  beginLevel?: BeginLevel;
}) {
  const original = useMemo(() => inspect(fixture, seam, plan, end), [fixture, seam, plan, end]);
  const [metric, setMetric] = useState('step');
  const endNames = seamEndNames(fixture, seam);
  const [turns, setTurns] = useState<1 | 2>(1);
  const [trial, setTrial] = useState<{
    original: typeof original;
    fixed: 0 | 1;
    result?: ReturnType<typeof levelCut>;
  }>();
  const [failure, setFailure] = useState('');
  const review = trial?.original === original && beginLevel ? trial : undefined;
  const proposal = review?.result;
  const view = proposal?.after ?? original;
  const tryLevel = (fixed: 0 | 1) => {
    if (!beginLevel) return;
    setFailure('');
    setTrial(undefined);
    try {
      setTrial({ original, fixed, result: levelCut(fixture, seam, plan, end, fixed, beginLevel) });
    } catch (e) {
      setTrial({ original, fixed });
      setFailure(e instanceof Error ? e.message : 'Review the selected cut.');
    }
  };
  function apply() {
    if (!proposal) return;
    try {
      proposal.apply();
      setFailure('');
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Reopen the seam to review the cut.');
    }
    setTrial(undefined);
  }
  const hemEnd = endNames?.[end ? 1 : 0] === 'Hem';
  const hems = useMemo(() => {
    if (!original || metric !== 'hem') return;
    const folds = [original.one, original.two].map((part, i) => {
      const strips = fixture.authoredHems?.get(part.piece);
      if (!part.sewing || (!strips?.length && fixture.authoredFinishes?.has(part.piece))) return;
      const fold = hemAt(i ? original.b : original.a, part.cut, part.sewing, turns, strips);
      return fold && (fold.saved || hemEnd) ? fold : undefined;
    });
    const [first, second] = folds;
    if (!first || !second || first.saved !== second.saved) return;
    const other = original.pose.movePoint(second.folded);
    return { folds: [first, second], first, other, distance: dist(first.folded, other) };
  }, [fixture, metric, original, turns, hemEnd]);
  const choose = singleEnd ? (
    <strong>{endNames?.[end ? 1 : 0] ?? (end ? 'End' : 'Start')}</strong>
  ) : (
    <ViewSwitch
      label='Check seam at'
      value={end ? 'end' : 'start'}
      options={[
        { value: 'start', label: endNames?.[0] ?? 'Start' },
        { value: 'end', label: endNames?.[1] ?? 'End' },
      ]}
      onChange={(v) => selectEnd(v === 'end')}
    />
  );
  if (!view)
    return (
      <div className='flex flex-1 items-center justify-center flex-col gap-3 p-4'>
        {choose}
        <p role='status'>Choose a seam that ends at two matching corners.</p>
      </div>
    );
  const { one, two, a, b, pose, extent, pad, angle, step } = view;
  const showHem = hemEnd || [one, two].every((p) => fixture.authoredHems?.get(p.piece)?.length);
  const radius = Math.max(
    32,
    ...(hems?.folds.map((f) => 1.45 * dist(f.inner, f.root)) ?? []),
    a.end.length * 1.6,
    b.end.length * 1.6,
    (a.width?.length ?? 0) * 1.6,
    (b.width?.length ?? 0) * 1.6,
  );
  const box = zoom
    ? [a.origin.x - radius, -a.origin.y - radius, 2 * radius, 2 * radius]
    : [
        extent.minX - pad,
        -extent.maxY - pad,
        extent.maxX - extent.minX + 2 * pad,
        extent.maxY - extent.minY + 2 * pad,
      ];
  const label = hems
    ? millimetres(hems.distance)
    : metric === 'angle'
      ? Number(angle.toFixed(1)) + '°'
      : proposal
        ? 'Level'
        : millimetres(Math.abs(step));
  // Keep the extra digit only when rounding the two ends independently
  // would make their displayed difference disagree with the actual step.
  const roundedStep = Number(b.end.length.toFixed(2)) - Number(a.end.length.toFixed(2));
  const extraDigit = millimetres(Math.abs(roundedStep)) !== millimetres(Math.abs(step));
  const top = Math.max(a.end.length, b.end.length);
  const highlight = metric === 'step' ? top : 0;
  const textDistance = metric === 'step' ? top + radius * 0.24 : radius * 0.43;
  const stepAt = {
    x: a.origin.x - textDistance * a.into.x,
    y: a.origin.y - textDistance * a.into.y,
  };
  const turnFrom = Math.atan2(-a.adjacent.y, -a.adjacent.x);
  const v = pose.movePoint({ x: b.origin.x + b.adjacent.x, y: b.origin.y + b.adjacent.y });
  const turnTo = Math.atan2(v.y - a.origin.y, v.x - a.origin.x);
  const sweep = Math.atan2(Math.sin(turnTo - turnFrom), Math.cos(turnTo - turnFrom));
  const mid = hems && {
    x: (hems.first.folded.x + hems.other.x) / 2,
    y: (hems.first.folded.y + hems.other.y) / 2,
  };
  const textAt = mid
    ? {
        x: mid.x + radius * (0.21 * a.into.x + 0.29 * a.into.y),
        y: mid.y + radius * (0.21 * a.into.y - 0.29 * a.into.x),
      }
    : metric === 'angle'
      ? {
          x: a.origin.x + textDistance * Math.cos(turnFrom + sweep / 2),
          y: a.origin.y + textDistance * Math.sin(turnFrom + sweep / 2),
        }
      : stepAt;
  const arc = Array.from({ length: 33 }, (_, i) => ({
    x: a.origin.x + 6 * Math.cos(turnFrom + (sweep * i) / 32),
    y: a.origin.y + 6 * Math.sin(turnFrom + (sweep * i) / 32),
  }));
  const colors = ['text-textColor', 'text-highlightColor'];
  return (
    <>
      <figure className='seam-board m-0' data-seam-ends={end ? 'end' : 'start'}>
        <div className='relative flex-1 min-h-24'>
          <svg
            className='absolute inset-0 w-full h-full overflow-hidden'
            role='img'
            aria-label={names.join(' / ') + ' · Aligned seam ends'}
            viewBox={box.join(' ')}
          >
            <PiecePreview drawing={one.drawing} />
            <g transform={pose.svg}>
              <PiecePreview drawing={two.drawing} active />
            </g>
            {[a, b].map((r, i) => (
              <g
                key={i}
                transform={i ? pose.svg : undefined}
                fill='none'
                className={colors[i]}
                stroke='currentColor'
              >
                <polyline
                  points={line(i ? two.seam : one.seam)}
                  strokeWidth={i ? 1.5 : 3.5}
                  vectorEffect='non-scaling-stroke'
                />
                {metric === 'hem' &&
                  hems &&
                  (() => {
                    const f = hems.folds[i];
                    return (
                      <g data-hem-turn={f.turns}>
                        <polygon
                          points={line([f.root, f.folded, f.inner, f.creaseEnd])}
                          fill='currentColor'
                          fillOpacity={0.1}
                          stroke='none'
                        />
                        <polyline
                          points={stroke(f.root, f.creaseEnd)}
                          strokeWidth={1.5}
                          strokeDasharray='5 3'
                          vectorEffect='non-scaling-stroke'
                        />
                        <polyline
                          points={line([f.root, f.folded, f.inner])}
                          strokeWidth={2}
                          vectorEffect='non-scaling-stroke'
                        />
                        <circle
                          cx={f.folded.x}
                          cy={-f.folded.y}
                          r={zoom ? radius * 0.012 : pad * 0.09}
                          fill='currentColor'
                          strokeWidth={1}
                          className='stroke-bgColor'
                          vectorEffect='non-scaling-stroke'
                        />
                      </g>
                    );
                  })()}
                {proposal && original && i !== proposal.fixed && (
                  <polygon
                    data-former-cut=''
                    points={line((i ? original.two : original.one).cut)}
                    strokeDasharray='3 3'
                    strokeWidth={1.25}
                    className='stroke-textColor'
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                {metric === 'step' && (
                  <polyline
                    points={stroke(r.origin, r.end.point)}
                    strokeWidth={1.5}
                    strokeDasharray='3 3'
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                {metric === 'width' && r.width && (
                  <polyline
                    data-width-at-end=''
                    points={stroke(r.width.at, r.width.point)}
                    strokeWidth={2}
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                {metric === 'angle' && (
                  <polyline
                    points={stroke(r.origin, {
                      x: r.origin.x + r.adjacent.x * 8,
                      y: r.origin.y + r.adjacent.y * 8,
                    })}
                    strokeWidth={2.5}
                    vectorEffect='non-scaling-stroke'
                  />
                )}
              </g>
            ))}
            {hems && (
              <polyline
                data-hem-gap=''
                points={stroke(hems.first.folded, hems.other)}
                strokeDasharray='2 2'
                strokeWidth={1.25}
                className='stroke-textColor'
                vectorEffect='non-scaling-stroke'
              />
            )}
            {metric === 'angle' && (
              <g className='stroke-highlightColor' fill='none'>
                <polyline
                  points={stroke(a.origin, arc[0])}
                  strokeWidth={1.5}
                  strokeDasharray='3 3'
                  vectorEffect='non-scaling-stroke'
                />
                <polyline
                  data-end-angle=''
                  points={line(arc)}
                  strokeWidth={2}
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            {metric === 'step' && (
              <polyline
                data-cut-step=''
                points={stroke(a.end.point, pose.movePoint(b.end.point))}
                strokeWidth={5}
                strokeLinecap='round'
                className='stroke-highlightColor'
                vectorEffect='non-scaling-stroke'
              />
            )}
            {zoom && (metric === 'angle' || metric === 'step' || !!hems) && (
              <g className='text-highlightColor'>
                {(metric === 'step' || mid) && (
                  <polyline
                    points={stroke(
                      mid ?? {
                        x: a.origin.x - a.into.x * highlight,
                        y: a.origin.y - a.into.y * highlight,
                      },
                      textAt,
                    )}
                    stroke='currentColor'
                    strokeWidth={1}
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                <text
                  data-reading=''
                  x={textAt.x}
                  y={-textAt.y}
                  textAnchor='middle'
                  dominantBaseline='central'
                  fontSize={radius * 0.044}
                  fontWeight={600}
                  fill='currentColor'
                  className='stroke-bgColor'
                  strokeWidth={radius * 0.023}
                  paintOrder='stroke'
                  strokeLinejoin='round'
                >
                  {label}
                </text>
              </g>
            )}
            <circle
              cx={a.origin.x}
              cy={-a.origin.y}
              r={zoom ? radius * 0.014 : pad * 0.1}
              strokeWidth={2}
              vectorEffect='non-scaling-stroke'
              className='stroke-bgColor fill-highlightColor'
            />
          </svg>
        </div>
        <figcaption className='grid grid-cols-2 gap-3 bg-bgColor px-3 py-2'>
          {[a, b].map((r, i) => (
            <div key={i} className='flex flex-wrap gap-x-3 items-center justify-center'>
              <strong className={'flex gap-2 items-center ' + colors[i]}>
                <i className='w-5 border-t-2' />
                {names[i]}
              </strong>
              {metric === 'step' && (
                <span>
                  End to cut{' '}
                  {extraDigit ? r.end.length.toFixed(3) + ' mm' : millimetres(r.end.length)}
                </span>
              )}
              {hems && (
                <span>
                  {hems.folds[i].turns === 2 ? '2 × ' : ''}
                  {millimetres(hems.folds[i].height)}
                </span>
              )}
              {metric === 'width' && (
                <span>{r.width ? millimetres(r.width.length) : 'Not measured'}</span>
              )}
            </div>
          ))}
        </figcaption>
      </figure>
      <div className='seam-tools'>
        {review ? (
          <>
            <div className='flex items-center flex-wrap gap-2'>
              <strong>Keep fixed</strong>
              <ViewSwitch
                label='Keep fixed'
                value={String(review.fixed)}
                options={names.map((label, i) => ({ label, value: String(i) }))}
                onChange={(v) => tryLevel(v === '1' ? 1 : 0)}
              />
            </div>
            {proposal && (
              <strong data-level-preview='' aria-live='polite'>
                {names[1 - proposal.fixed]} · {proposal.gap > 0 ? 'extend' : 'trim'}{' '}
                {millimetres(Math.abs(proposal.gap))}
              </strong>
            )}
            <div className='flex gap-2'>
              <Button
                type='button'
                variant='surface'
                size='sm'
                onClick={() => {
                  setTrial(undefined);
                  setFailure('');
                }}
              >
                Cancel
              </Button>
              <Button type='button' variant='main' size='sm' disabled={!proposal} onClick={apply}>
                APPLY TO {fixture.projection.sizeToken}
              </Button>
            </div>
          </>
        ) : (
          <>
            {choose}
            <strong aria-live='polite'>
              {metric === 'hem'
                ? hems
                  ? 'Gap at fold · ' + millimetres(hems.distance)
                  : 'Check both fold lines in Contour Edit'
                : metric === 'width'
                  ? '10 mm from the seam end'
                  : metric === 'angle'
                    ? 'Turn at seam ' + label
                    : Math.abs(step) < 0.005
                      ? 'Cut edges level'
                      : names[step > 0 ? 1 : 0] +
                        ' extends ' +
                        millimetres(Math.abs(step)) +
                        ' farther'}
            </strong>
            <ViewSwitch
              label='Inspect'
              value={metric}
              onChange={(v) => {
                setMetric(v);
                setFailure('');
              }}
              options={[
                { value: 'step', label: 'Cut step' },
                { value: 'angle', label: 'Angle' },
                { value: 'width', label: 'Allowance' },
                ...(showHem ? [{ value: 'hem', label: 'Turn hem' }] : []),
              ]}
            />
            {beginLevel && metric === 'step' && Math.abs(step) >= 0.005 && (
              <Button
                type='button'
                size='sm'
                variant='secondary'
                onClick={() => tryLevel(step > 0 ? 0 : 1)}
              >
                Preview level cuts
              </Button>
            )}
          </>
        )}
      </div>
      {hems && (
        <div className='seam-tools'>
          <span>
            {hems.first.saved ? 'Saved fold lines' : 'Try folding at stitching · preview only'}
          </span>
          {!hems.first.saved && (
            <ViewSwitch
              label='Hem turns'
              value={String(turns)}
              options={[
                { value: '1', label: 'Single turn' },
                { value: '2', label: 'Double turn' },
              ]}
              onChange={(v) => setTurns(v === '2' ? 2 : 1)}
            />
          )}
        </div>
      )}
      {proposal && (
        <p className='px-4 py-2 text-labelColor'>
          Original cut dashed · 30 mm blend · stitching unchanged
        </p>
      )}
      {failure && (
        <p role='alert' className='px-4 py-2 text-error'>
          {failure}
        </p>
      )}
    </>
  );
}
