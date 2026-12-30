import { LineHints } from './line-hints';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import './chest-drawing.css';
import { Button, Close, Select, ConfirmationModal, Toolbar, Text } from 'ui';
import type { ShirtSeam, ShirtFixture, ShirtPoint } from '../fixture';
import type { readShirtChest } from '../chest-adjustment';
import { piecePreview, PiecePreview } from './piece-preview';

import { shirtSeamDisplaySides } from '../sewing';
import { line } from './artwork';
import { SeamPairDrawing } from './fit-seam-checks';
import type { checkShirtSize } from '../size-range';
import { millimetres } from './seam-board';
type Chest = ReturnType<typeof readShirtChest>;

export function chestDrawing(
  fixture: ShirtFixture,
  before: Chest,
  next?: ShirtFixture,
  measured?: Chest,
) {
  const panels = before.frames.flatMap((frame, i) => {
    const { pieceId, along, across } = frame;
    const project = (point: ShirtPoint) => ({ x: across(point), y: -along(point) });
    const original = piecePreview(fixture, pieceId);
    const drawing = next ? piecePreview(next, pieceId) : original;
    if (!original || !drawing) return [];
    const prior = original.cut.map(project);
    const pattern = drawing.cut.map(project);
    const xAxis = project({ x: 1, y: 0 }),
      yAxis = project({ x: 0, y: -1 });
    const transform = 'matrix(' + [xAxis.x, xAxis.y, yAxis.x, yAxis.y, 0, 0].join(' ') + ')';
    const reading = measured?.frames[i] ?? frame;
    const line = reading.ends.map(project);
    const all = [...pattern, ...prior, ...line];
    const x = all.map((p) => p.x),
      y = all.map((p) => p.y);
    const left = Math.min(...x),
      top = Math.min(...y);
    const width = Math.max(...x) - left;
    const height = Math.max(...y) - top;
    return {
      pieceId,
      name:
        fixture.pieceDisplayNames.get(pieceId) ?? fixture.panelLayout?.labels?.[pieceId] ?? pieceId,
      prior,
      drawing,
      transform,
      line,
      left,
      top,
      width,
      height,
      mm: reading.width,
      delta: reading.width - frame.width,
    };
  });
  if (panels.length !== before.frames.length) return;
  return { panels, measured: !!measured, fixture: next ?? fixture };
}
export type ChestDrawing = ReturnType<typeof chestDrawing>;

export function ChestDesk({
  size,
  base,
  drawing,
  seam,
  side,
  marking,
  onInspect,
  checked,
  otherSeam,
  hideLegend,
  children,
  onClose,
}: {
  size: string;
  base: string;
  drawing?: ChestDrawing;
  seam?: ShirtSeam;
  side?: number;
  marking?: string;
  onInspect?: (piece?: string) => void;
  otherSeam?: boolean;
  hideLegend?: boolean;
  checked?: ReturnType<typeof checkShirtSize>[number];
  children: ReactNode;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<string>();
  const focused = seam || marking ? undefined : detail;
  const panels = drawing?.panels.filter((p) => !focused || p.pieceId === focused) ?? [];
  const edges =
    seam && drawing
      ? shirtSeamDisplaySides(drawing.fixture, seam).flatMap((chain, index) =>
          chain.map((edge) => ({ edge, index })),
        )
      : [];
  const svg = useRef<SVGSVGElement>(null);
  const captions = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = svg.current,
      labels = captions.current;
    if (!root || !labels) return;
    const place = () => {
      const frame = labels.getBoundingClientRect();
      const centers = Array.from(root.querySelectorAll('[data-cut-line]'), (piece) => {
        const b = piece.getBoundingClientRect();
        return b.left + b.width / 2 - frame.left;
      });
      Array.from(labels.children).forEach((el, i) => {
        const x = centers[i];
        if (x === undefined || !(el instanceof HTMLElement)) return;
        const space = Math.min(
          x - (centers[i - 1] ?? -x),
          (centers[i + 1] ?? 2 * frame.width - x) - x,
        );
        el.style.left = x + 'px';
        el.style.setProperty('--caption-width', Math.max(44, Math.floor(space) - 4) + 'px');
      });
    };
    const observer = new ResizeObserver(place);
    observer.observe(root);
    observer.observe(labels);
    place();
    // The bottom panel can change height without changing the pieces.
    // Reposition in this commit, before the next ResizeObserver delivery.
    return () => observer.disconnect();
  }, [drawing, focused, otherSeam, children]);
  const height = Math.max(1, ...panels.map((p) => p.height));
  const lineY = Math.max(0, ...panels.map((p) => p.line[0].y - p.top));
  const bottom = Math.max(0, ...panels.map((p) => p.height - (p.line[0].y - p.top)));
  const gap = height * 0.095;
  const width = panels.reduce((n, p) => n + p.width + gap, 0);
  const coords = (points: ShirtPoint[]) => points.map((p) => p.x + ',' + p.y).join(' ');
  return (
    <ConfirmationModal
      open
      fullScreen
      hideHeader
      hideActions
      preventOutsideDismiss
      title={'Grading half chest ' + size}
      contentData={{ 'data-grade-review': 'chest' }}
      onConfirm={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div className='flex h-full flex-col [--cad-dock:0rem] [@media(pointer:coarse)]:[&_button]:min-h-11 [@media(pointer:coarse)]:[&_input]:min-h-11 [@media(pointer:coarse)]:[&_select]:min-h-11'>
        <Toolbar layout='page' className='justify-start bg-pageBg px-stack'>
          <Text component='h1' size='small' className='font-semibold'>
            Half chest · {size}
          </Text>
          <Text component='span' variant='label' size='micro' className='hidden sm:inline'>
            Base {base}
          </Text>
          {drawing && !otherSeam && (
            <Select
              native
              className='ml-auto w-auto'
              aria-label='Focus piece'
              value={focused ?? ''}
              disabled={!!seam}
              onChange={(e) => setDetail(e.target.value || undefined)}
            >
              <option value=''>All pieces</option>
              {drawing.panels.map((p) => (
                <option key={p.pieceId} value={p.pieceId}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
          <Close
            type='button'
            aria-label='Close size range'
            onClick={onClose}
            className={drawing && !otherSeam ? 'min-w-9 min-h-9' : 'ml-auto min-w-9 min-h-9'}
          />
        </Toolbar>
        <div className='grade-chest-stage flex min-h-0 flex-1 flex-col items-center p-2 text-micro'>
          {!drawing && (
            <p role='status' className='m-auto text-textBaseSize'>
              The preview needs cut outlines for both fronts and the back.
            </p>
          )}
          {drawing && otherSeam && checked ? (
            <div className='grade-chest-other flex w-full flex-1 min-h-0' data-side={side}>
              <SeamPairDrawing fixture={drawing.fixture} row={checked} />
            </div>
          ) : (
            drawing && (
              <>
                <svg
                  ref={svg}
                  className='grade-chest-drawing min-h-0 w-full flex-1'
                  viewBox={'0 0 ' + width + ' ' + (lineY + bottom + gap)}
                  role='img'
                  aria-label={'Sewing lines and half chest in ' + size}
                >
                  {panels.map((p, i) => {
                    const x =
                      gap / 2 + panels.slice(0, i).reduce((n, item) => n + item.width + gap, 0);
                    return (
                      <g
                        key={p.pieceId}
                        data-chest-piece={p.pieceId}
                        data-reading-active={
                          marking
                            ? marking === p.pieceId
                            : side === undefined
                              ? undefined
                              : edges.some((e) => e.index === side && e.edge.pieceId === p.pieceId)
                        }
                        className={seam ? undefined : 'cursor-pointer'}
                        onPointerEnter={() => {
                          if (!seam && !detail) onInspect?.(p.pieceId);
                        }}
                        onPointerLeave={() => onInspect?.()}
                        onPointerCancel={() => onInspect?.()}
                        onPointerUp={(e) => {
                          if (e.pointerType !== 'mouse') onInspect?.();
                        }}
                        onClick={() => {
                          onInspect?.();
                          if (!seam) setDetail(detail ? undefined : p.pieceId);
                        }}
                        transform={'translate(' + (x - p.left) + ' ' + (lineY - p.line[0].y) + ')'}
                      >
                        <LineHints
                          owner={p.name + ' · ' + size}
                          yDown
                          lines={[
                            ...(!seam
                              ? [{ label: 'Chest width', points: p.line, priority: 4 }]
                              : []),
                            ...(drawing.measured && Math.abs(p.delta) >= 0.005
                              ? [{ label: 'Original cut', points: p.prior, ring: true }]
                              : []),
                          ]}
                        />
                        {drawing.measured && Math.abs(p.delta) >= 0.005 && (
                          <polygon
                            data-prior-cut=''
                            points={coords(p.prior)}
                            stroke='currentColor'
                            strokeDasharray='2 3'
                            strokeWidth={1.2}
                            vectorEffect='non-scaling-stroke'
                            fill='none'
                            pointerEvents='none'
                          />
                        )}
                        <g transform={p.transform}>
                          <PiecePreview drawing={p.drawing} active={drawing.measured && !seam} />
                          <LineHints
                            owner={p.name + ' · ' + size}
                            lines={edges
                              .filter(({ edge }) => edge.pieceId === p.pieceId)
                              .map(({ edge }) => ({
                                label: seam?.name ?? 'Stitching',
                                points: edge.samples,
                                priority: 3,
                              }))}
                          />
                          {edges
                            .filter(({ edge }) => edge.pieceId === p.pieceId)
                            .map(({ edge, index }, i) => (
                              <polyline
                                key={i}
                                points={line(edge.samples)}
                                fill='none'
                                data-active={side === index || undefined}
                                strokeWidth={side === index ? 5 : 3}
                                className='stroke-highlightColor'
                                vectorEffect='non-scaling-stroke'
                                data-chest-seam=''
                              />
                            ))}
                        </g>
                        {!seam && (
                          <>
                            <polyline
                              data-chest-width=''
                              points={coords(p.line)}
                              className='text-highlightColor'
                              stroke='currentColor'
                              strokeWidth={marking === p.pieceId ? 4 : 2}
                              vectorEffect='non-scaling-stroke'
                            />
                            {p.line.map((v, k) => (
                              <circle
                                key={k}
                                cx={v.x}
                                cy={v.y}
                                r={height / 120}
                                className='text-highlightColor'
                                fill='currentColor'
                              />
                            ))}
                          </>
                        )}
                      </g>
                    );
                  })}
                </svg>
                <div
                  ref={captions}
                  className='grade-chest-labels relative w-full'
                  role='group'
                  aria-label='Focus chest panels'
                >
                  {panels.map((p) => {
                    const link = edges.find((item) => item.edge.pieceId === p.pieceId);
                    const seamLength = link && checked?.lengths?.[link.index];
                    const highlighted =
                      marking === p.pieceId || (side !== undefined && link?.index === side);
                    return (
                      <Button
                        type='button'
                        key={p.pieceId}
                        variant='surface'
                        size='xs'
                        className='flex min-h-11 flex-col items-center justify-center'
                        disabled={!!seam}
                        data-chest-focus={p.pieceId}
                        aria-pressed={focused === p.pieceId}
                        aria-label={detail ? 'Show all pieces' : 'Focus ' + p.name}
                        onClick={() => setDetail(detail ? undefined : p.pieceId)}
                      >
                        <span
                          className={
                            highlighted
                              ? 'text-highlightColor text-textBaseSize font-semibold'
                              : 'text-textBaseSize font-semibold'
                          }
                        >
                          {p.name}
                        </span>
                        {seam ? (
                          seamLength !== undefined && (
                            <b className='text-highlightColor text-textBaseSize'>
                              {millimetres(seamLength)}
                            </b>
                          )
                        ) : (
                          <b className='text-highlightColor text-textBaseSize'>
                            {millimetres(p.mm)}
                            {Math.abs(p.delta) >= 0.005
                              ? ' (' + (p.delta > 0 ? '+' : '') + Number(p.delta.toFixed(2)) + ')'
                              : ''}
                          </b>
                        )}
                      </Button>
                    );
                  })}
                </div>
                {!hideLegend && (
                  <div className='grade-chest-legend flex flex-wrap justify-center items-center gap-x-4 gap-y-1 text-control text-labelColor'>
                    <span className='inline-flex items-center gap-1.5'>
                      <span
                        className={
                          'w-6 border-t ' +
                          (drawing.measured || seam ? 'border-highlightColor' : 'border-textColor')
                        }
                      />
                      {seam ? seam.name : drawing.measured ? 'Preview cut' : 'Cut'}
                    </span>
                    <span className='inline-flex items-center gap-1.5'>
                      <span className='w-6 border-t border-dashed border-textColor' />
                      Stitching
                    </span>
                    <span className='inline-flex items-center gap-1'>
                      <i className='border-t-2 border-error rotate-60 w-3' />
                      Notch
                    </span>
                    {drawing.measured && (
                      <span className='inline-flex items-center gap-1.5'>
                        <span className='w-6 border-t border-dotted border-textColor' />
                        Original cut
                      </span>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </div>
        {children}
      </div>
    </ConfirmationModal>
  );
}
