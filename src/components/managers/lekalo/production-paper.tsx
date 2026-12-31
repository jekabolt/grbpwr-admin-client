import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'ui';
import { ZoomControls } from 'components/shared/zoom-controls';
import { bboxOf, closestOnPolyline } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { useSeamCamera } from './grading/seam-camera';
import { fitPaper, movePaper, paperBox } from './grading/fit-paper';
import { productionLayers } from './production-layers';
import { coords } from './contour-review';
import type { ReviewMark } from './production-marks';
import { markOnCut } from './native-marks';
import type { PairGuide, pairNotches } from './production-pair';

type Props = {
  finding?: import('./production-issue').ProductionIssue;
  fixture: ShirtFixture;
  id: string;
  paths?: Point[][];
  highlightLocation?: boolean;
  highlightGrain?: boolean;
  pair?: {
    before?: Point[];
    gauge?: PairGuide;
    notches: ReturnType<typeof pairNotches>;
    active?: number;
    measure: (p: Point) => void;
  };
  item?: ReviewMark;
  choices?: readonly ReviewMark[];
  target?: Point;
  internal?: boolean;
  onPlace?: (p: Point) => void;
  onGesture: (active: boolean) => void;
};

export function ProductionPaper({
  fixture,
  id,
  paths,
  highlightLocation,
  highlightGrain,
  finding,
  pair,
  item,
  choices,
  target,
  internal,
  onPlace,
  onGesture,
}: Props) {
  const key = item?.key ?? id;
  const clip = useId();
  const arrow = useId();
  const grainFocus = highlightGrain || finding?.code === 'grain';
  const { size, ref, view, reset, update } = useSeamCamera(key);
  const drag = useRef<{ id: number; start: Point; origin: Point } | undefined>(undefined);
  const [moving, move] = useState<Point>();
  const layers = useMemo(() => {
    const piece = fixture.tableProjection.pieces.find((p) => p.pieceId === id);
    if (piece) return productionLayers(fixture, piece);
  }, [fixture, id]);
  const mark = item?.mark;
  const anchor = moving ?? target;
  // Show previously accepted marks on the same source frame. Suppress the
  // active stroke here because the overlay renders its original and proposal.
  const neighbors = useMemo(() => {
    if (!layers?.features || !mark) return layers?.features;
    const decisions = new Map(
      choices?.filter((row) => row.id === id).map((row) => [row.mark.index, row]),
    );
    const lines = layers.features.internal.map((line) => line.pts);
    const notches = layers.features.notches.flatMap((n, index) => {
      if (index === mark.index) return [];
      const row = decisions.get(index);
      if (!row?.choice) return [n];
      if (row.choice.action === 'internal') {
        lines.push([...n.seg]);
        return [];
      }
      return [markOnCut(layers.cut, n, row.choice.at ?? row.mark.q)];
    });
    return { internal: lines.map((pts) => ({ pts })), notches };
  }, [layers, choices, mark, id]);
  // Source choices always refer to the untransformed DXF. Changes to the
  // authored allowance are checked again on the final, transformed fixture.
  const cut = item?.cut ?? layers?.cut;
  const seam = item ? item.seam : layers?.seam;
  const detail = pair?.active === undefined ? undefined : pair.notches[pair.active];
  const gauge = pair?.gauge;
  const frame = useMemo(() => {
    const outline = cut?.length ? (mark ? [...cut, mark.n.at] : cut) : [{ x: 0, y: 0 }];
    const box = bboxOf(pair ? [...outline, ...(pair.before ?? []), ...(seam ?? [])] : outline);
    const unit = Math.max(1, box.maxX - box.minX, 0.01) / Math.max(size.width - 72, 1);
    const padding = pair && size.height < 270 ? 28 : size.width < 520 ? 116 : 94;
    const fit = Math.max(unit, (box.maxY - box.minY) / Math.max(size.height - padding, 1));
    return {
      x: (box.maxX + box.minX) / 2,
      y: -(box.minY + box.maxY) / 2,
      w: size.width * fit,
      h: size.height * fit,
    };
  }, [cut, mark, size, pair?.before, seam]);
  const unit = frame.w / size.width / view.zoom;
  const location = highlightLocation ? paths?.find((p) => p.length === 1)?.[0] : undefined;
  const focus = () => {
    const a = detail?.at ?? mark?.n.at ?? location;
    const b = detail?.moved ?? detail?.station ?? detail?.at ?? target ?? location;
    if (!a || !b) return reset();
    const zoom = Math.max(
      1,
      Math.min(8, frame.w / (Math.abs(b.x - a.x) + 125), frame.h / (Math.abs(b.y - a.y) + 125)),
    );
    const x = ((a.x + b.x) / 2 - frame.x) / frame.w;
    const y = (-(a.y + b.y) / 2 - frame.y) / frame.h;
    update(() => movePaper(fitPaper, zoom, { x, y }, { x: 0, y: 0 }));
  };
  useLayoutEffect(() => {
    if (size.width > 1 && size.height > 1) focus();
  }, [key, size.width, size.height, pair?.active]);
  function end() {
    if (!drag.current) return;
    drag.current = undefined;
    move(undefined);
    onGesture(false);
  }
  useLayoutEffect(() => {
    function cancel(e: KeyboardEvent) {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault();
        e.stopPropagation();
        end();
      }
    }
    window.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', end);
      end();
    };
  }, [key]);
  function local(e: { clientX: number; clientY: number }) {
    const matrix = ref.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix);
    return { x: p.x, y: -p.y };
  }
  function snap(e: React.PointerEvent) {
    const d = drag.current!;
    const p = local(e);
    return closestOnPolyline(
      { x: d.origin.x + p.x - d.start.x, y: d.origin.y + p.y - d.start.y },
      cut!,
      true,
    ).q;
  }
  const tip = mark && anchor && cut && markOnCut(cut, mark.n, anchor).seg[1];
  const point = (p: Point) => ({ cx: p.x, cy: -p.y });
  const ghost = mark?.n.at;
  const offset = ghost && anchor ? Math.hypot(anchor.x - ghost.x, anchor.y - ghost.y) : 0;
  const miniature = Math.min(120, size.width * 0.21, size.height * 0.25);
  const miniUnit = Math.max(frame.h, frame.w) / miniature;
  return (
    <div className='relative flex flex-1 min-h-0 overflow-hidden'>
      <svg
        ref={ref}
        data-production-paper=''
        aria-label='Pattern detail'
        onClick={pair && seam ? (e) => pair.measure(local(e)) : undefined}
        className='size-full touch-none select-none'
        viewBox={paperBox(frame, view)}
      >
        {cut && (
          <g
            data-seam-piece=''
            fill='none'
            stroke='currentColor'
            strokeWidth={unit}
            onPointerDown={(e) => {
              if (
                !anchor ||
                !onPlace ||
                !e.isPrimary ||
                e.button !== 0 ||
                !(e.target as Element).closest('[data-seam-drag]')
              )
                return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id: e.pointerId, start: local(e), origin: anchor };
              onGesture(true);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d?.id !== e.pointerId) return;
              const p = local(e);
              if (moving || Math.hypot(p.x - d.start.x, p.y - d.start.y) >= 3 * unit) move(snap(e));
            }}
            onPointerUp={(e) => {
              if (drag.current?.id !== e.pointerId) return;
              const p = local(e);
              const start = drag.current.start;
              const placed =
                Math.hypot(p.x - start.x, p.y - start.y) >= 3 * unit ? snap(e) : undefined;
              end();
              if (placed) onPlace?.(placed);
            }}
            onPointerCancel={end}
            onLostPointerCapture={(e) => {
              if (e.pointerId === drag.current?.id) end();
            }}
          >
            <polygon
              points={coords(cut)}
              fill={pair && seam ? 'var(--color-highlightColor)' : 'var(--color-pageBg)'}
              fillOpacity={pair && seam ? 0.13 : 1}
              stroke={pair && layers?.pendingCut ? 'var(--color-highlightColor)' : 'currentColor'}
              strokeDasharray={pair && layers?.pendingCut ? 5 * unit : undefined}
            />
            {seam && (
              <polygon
                points={coords(seam)}
                fill={pair ? 'var(--color-pageBg)' : undefined}
                stroke={pair ? 'var(--color-highlightColor)' : 'var(--color-labelColor)'}
                strokeWidth={pair ? 1.5 * unit : undefined}
                strokeDasharray={4 * unit + ' ' + 3 * unit}
              />
            )}
            {pair?.before && (
              <polygon
                points={coords(pair.before)}
                stroke='var(--color-labelColor)'
                strokeDasharray={2 * unit}
              />
            )}
            {pair && (
              <defs>
                <clipPath id={clip}>
                  <polygon points={coords(cut)} />
                </clipPath>
              </defs>
            )}
            {highlightGrain && (
              <defs>
                <marker
                  id={arrow}
                  viewBox='0 0 8 8'
                  refX='7'
                  refY='4'
                  markerWidth='5'
                  markerHeight='5'
                  orient='auto'
                >
                  <path
                    d='M1 1L7 4L1 7'
                    stroke='var(--color-highlightColor)'
                    strokeWidth='1.25'
                    fill='none'
                  />
                </marker>
              </defs>
            )}
            {layers?.features?.grain && (
              <polyline
                clipPath={pair ? 'url(#' + clip + ')' : undefined}
                stroke={grainFocus ? 'var(--color-highlightColor)' : 'var(--color-labelColor)'}
                strokeWidth={grainFocus ? 2 * unit : undefined}
                markerEnd={highlightGrain ? 'url(#' + arrow + ')' : undefined}
                points={coords([layers.features.grain.a, layers.features.grain.b])}
              />
            )}
            {neighbors?.internal.map((line, i) => (
              <polyline
                key={i}
                points={coords(line.pts)}
                stroke={
                  finding?.code === 'G16-glyphs' || finding?.code === 'G20-nested-piece'
                    ? 'var(--color-highlightColor)'
                    : 'var(--color-labelColor)'
                }
                strokeDasharray={2 * unit}
              />
            ))}
            {layers?.features?.drills.map((d, i) => (
              <circle key={i} {...point(d.at)} r={2 * unit} />
            ))}
            {neighbors?.notches.map((n, i) => (
              <polyline
                key={i}
                points={coords(n.seg)}
                stroke='var(--color-error)'
                strokeWidth={1.5 * unit}
              />
            ))}
            {pair?.notches.map(({ at, moved, off, collision }, i) => (
              <g
                key={i}
                stroke={off || collision ? 'var(--color-error)' : 'var(--color-highlightColor)'}
              >
                {moved && (
                  <>
                    <polyline points={coords([moved, at])} strokeDasharray={2 * unit} />
                    <circle {...point(moved)} r={2.5 * unit} fill='var(--color-bgColor)' />
                  </>
                )}
                <circle
                  {...point(at)}
                  r={(i === pair.active ? 6 : 2) * unit}
                  strokeWidth={1.5 * unit}
                />
              </g>
            ))}
            {gauge && (
              <g data-pair-gauge='' stroke='var(--color-highlightColor)'>
                <polyline points={coords([gauge.start, gauge.end])} strokeWidth={1.5 * unit} />
                <circle {...point(gauge.start)} r={2.5 * unit} fill='var(--color-bgColor)' />
                <circle {...point(gauge.end)} r={2.5 * unit} fill='var(--color-highlightColor)' />
                <text
                  x={gauge.start.x + (gauge.start.x < frame.x ? 10 : -10) * unit}
                  y={-gauge.start.y + (-gauge.start.y < frame.y ? 15 : -9) * unit}
                  fontSize={12 * unit}
                  textAnchor={gauge.start.x < frame.x ? 'start' : 'end'}
                  fill='var(--color-highlightColor)'
                  stroke='var(--color-bgColor)'
                  strokeWidth={4 * unit}
                  paintOrder='stroke'
                  pointerEvents='none'
                >
                  {gauge.label}
                </text>
              </g>
            )}
            {finding?.at && (
              <circle
                data-production-location=''
                {...point(finding.at)}
                r={8 * unit}
                stroke='var(--color-highlightColor)'
                strokeWidth={2 * unit}
                pointerEvents='none'
              />
            )}
            {paths?.map((p, i) =>
              p.length === 1 ? (
                <circle
                  key={i}
                  cx={p[0]!.x}
                  cy={-p[0]!.y}
                  r={8 * unit}
                  stroke='var(--color-error)'
                  strokeWidth={2 * unit}
                  fill='none'
                />
              ) : (
                <polyline
                  key={i}
                  points={coords(p)}
                  stroke='var(--color-highlightColor)'
                  strokeWidth={2 * unit}
                />
              ),
            )}
            {mark && ghost && anchor && tip && (
              <>
                <polyline
                  points={coords(mark.n.seg)}
                  stroke={internal ? 'var(--color-highlightColor)' : 'var(--color-error)'}
                  strokeWidth={2 * unit}
                />
                <circle
                  {...point(ghost)}
                  r={6 * unit}
                  stroke={internal ? 'var(--color-highlightColor)' : 'var(--color-error)'}
                />
                {!internal && (
                  <>
                    {offset > 82 * unit && (
                      <text
                        x={(anchor.x + ghost.x) / 2}
                        y={-(anchor.y + ghost.y) / 2 - 9 * unit}
                        fontSize={12 * unit}
                        textAnchor='middle'
                        fill='var(--color-highlightColor)'
                        stroke='var(--color-bgColor)'
                        strokeWidth={4 * unit}
                        paintOrder='stroke'
                        pointerEvents='none'
                      >
                        {offset.toFixed(2)} mm
                      </text>
                    )}
                    <polyline
                      points={coords([ghost, anchor])}
                      strokeDasharray={4 * unit}
                      stroke='var(--color-highlightColor)'
                    />
                    <polyline
                      points={coords([anchor, tip])}
                      stroke='var(--color-highlightColor)'
                      strokeWidth={2 * unit}
                    />
                    <circle
                      {...point(anchor)}
                      r={6 * unit}
                      fill='var(--color-bgColor)'
                      stroke='var(--color-highlightColor)'
                      strokeWidth={1.5 * unit}
                    />
                    <circle
                      {...point(anchor)}
                      r={2 * unit}
                      fill='var(--color-highlightColor)'
                      stroke='none'
                    />
                    {onPlace && (
                      <circle
                        data-seam-drag=''
                        data-notch-target=''
                        {...point(anchor)}
                        r={22 * unit}
                        stroke='none'
                        fill='transparent'
                        className='cursor-grab active:cursor-grabbing'
                      />
                    )}
                  </>
                )}
              </>
            )}
          </g>
        )}
      </svg>
      {cut && ((ghost && anchor) || detail) && view.zoom > 1.4 && miniature >= 60 && (
        <Button
          type='button'
          size='sm'
          variant='surface'
          aria-label='Show whole piece'
          className='absolute right-2 top-2 h-auto bg-bgColor p-0'
          onClick={reset}
          disabled={!!moving}
        >
          <svg
            width={miniature}
            height={miniature}
            viewBox={paperBox(frame, fitPaper)}
            aria-hidden='true'
          >
            <polygon
              points={coords(cut)}
              fill='var(--color-pageBg)'
              stroke='currentColor'
              strokeWidth={miniUnit}
            />
            <circle
              {...point(detail?.at ?? (internal ? ghost! : anchor!))}
              r={3.5 * miniUnit}
              fill='var(--color-highlightColor)'
            />
          </svg>
        </Button>
      )}
      <div className='absolute bottom-2 left-2 flex gap-1 bg-bgColor'>
        <ZoomControls
          canZoomOut={view.zoom > 1}
          canZoomIn={view.zoom < 12}
          onZoomOut={() => update((v) => movePaper(v, 1 / 1.5))}
          onZoomIn={() => update((v) => movePaper(v, 1.5))}
        >
          <Button
            type='button'
            variant='secondary'
            size='sm'
            aria-label='Fit pattern'
            onClick={reset}
          >
            {Math.round(view.zoom * 100)}%
          </Button>
        </ZoomControls>
        {(mark || location) && (
          <Button
            type='button'
            variant='surface'
            size='sm'
            aria-label={mark ? 'Focus notch' : 'Focus issue'}
            onClick={focus}
          >
            focus
          </Button>
        )}
      </div>
      {moving && ghost && offset <= 82 * unit && (
        <span className='absolute top-2 inset-x-0 text-center pointer-events-none'>
          <span className='bg-bgColor px-2'>
            {Math.hypot(moving.x - ghost.x, moving.y - ghost.y).toFixed(2)} mm
          </span>
        </span>
      )}
    </div>
  );
}
