import { samePieceEdges } from './edge-names';
import { memo } from 'react';
import { Button, ChevronRightIcon } from 'ui';
import { shirtSeamCheckGeometry, shirtSeamDisplaySides } from '../sewing';
import type { SavedSewingSide } from '../pair-sewing-paths';
import { line } from './artwork';
import { previewCut } from './piece-preview';
import type { ShirtSide, ShirtFixture, ShirtPoint } from '../fixture';
import type { checkShirtSize } from '../size-range';
import type { FitEntry, FitFocus } from './comparison';

import { SeamBoard, pieceTitle, seamTitle } from './seam-board';
export function SeamThumbnail({
  fixture,
  seam,
}: {
  fixture: ShirtFixture;
  seam: ShirtFixture['seams'][number];
}) {
  return (
    <div className='flex items-center'>
      {shirtSeamDisplaySides(fixture, seam).map((chain, i) => (
        <SeamSide key={i} fixture={fixture} chain={chain} />
      ))}
    </div>
  );
}
function SeamSide({
  fixture,
  chain,
  count,
  side,
}: {
  fixture: ShirtFixture;
  chain: readonly ShirtSide[];
  count?: number;
  side?: SavedSewingSide;
}) {
  const ids = [...new Set(chain.map((s) => s.pieceId))];
  return (
    <div className='flex min-w-0 items-center gap-2 flex-wrap flex-1'>
      <div className='flex flex-wrap gap-1 w-full'>
        {ids.map((id) => {
          const drawing = previewCut(fixture, id);
          if (!drawing) return null;
          const xs = drawing.cut.map((p) => p.x),
            ys = drawing.cut.map((p) => -p.y);
          const x = Math.min(...xs),
            y = Math.min(...ys);
          const w = Math.max(...xs) - x,
            h = Math.max(...ys) - y;
          const pad = Math.max(w, h) / 12;
          if (!pad) return null;
          return (
            <svg
              key={id}
              aria-hidden='true'
              data-seam-piece={id}
              className='w-full h-14 overflow-visible'
              viewBox={[x - pad, y - pad, w + 2 * pad, h + 2 * pad].join(' ')}
            >
              <polygon
                points={line(drawing.cut)}
                stroke='currentColor'
                fill='currentColor'
                fillOpacity={0.035}
                vectorEffect='non-scaling-stroke'
              />
              {chain
                .filter((s) => s.pieceId === id)
                .map((side, i) => (
                  <polyline
                    key={i}
                    points={line(side.samples)}
                    fill='none'
                    strokeWidth={3}
                    strokeLinecap='round'
                    className='stroke-highlightColor'
                    vectorEffect='non-scaling-stroke'
                  />
                ))}
              {side?.notches?.map(
                ({ point, spanIndex }, i) =>
                  side.spans[spanIndex]?.pieceId === id && (
                    <circle
                      key={i}
                      data-seam-notch=''
                      cx={point.x}
                      cy={-point.y}
                      r={pad * 0.8}
                      className='fill-error stroke-bgColor'
                      strokeWidth={1}
                      vectorEffect='non-scaling-stroke'
                    />
                  ),
              )}
            </svg>
          );
        })}
      </div>
      {count !== undefined && (
        <span data-notch-count={count} className='sr-only'>
          {count === 0 ? 'No notches' : count === 1 ? '1 notch' : count + ' notches'}
        </span>
      )}
    </div>
  );
}

type Check = ReturnType<typeof checkShirtSize>[number];
export const seamName = (row: Check) => seamTitle(row.seam);
export function SeamPairDrawing({
  fixture,
  row,
  pin,
}: {
  fixture: ShirtFixture;
  row: Check;
  pin?: { pieceId: string; point: ShirtPoint; side: number };
}) {
  const pleat = row.pleatIntakeMm !== undefined;
  const sides =
    (pin && row.stitching) ||
    (pleat && shirtSeamCheckGeometry(fixture, row.seam)?.sides) ||
    shirtSeamDisplaySides(fixture, row.seam);
  return (
    <div data-seam-drawing={row.seam.operationNumber} className='flex flex-col flex-1 min-h-0'>
      <SeamBoard
        fixture={fixture}
        zoom={false}
        title={seamName(row)}
        legend={seamName(row)}
        sides={sides.map((chain, i) => {
          const side = row.notchSides?.[i];
          const count = row.notchCounts?.[i];
          return {
            runs: chain,
            pins: pin?.side === i ? [{ ...pin, label: '3D', hollow: true }] : undefined,
            length: row.lengths?.[i],
            note:
              count === undefined
                ? undefined
                : count === 0
                  ? 'No notches'
                  : count === 1
                    ? '1 notch'
                    : count + ' notches',
            notches: side?.notches?.flatMap((m) => {
              const pieceId = side.spans[m.spanIndex]?.pieceId;
              return pieceId ? [{ pieceId, point: m.point }] : [];
            }),
          };
        })}
      />
    </div>
  );
}
export const FitSeamChecks = memo(function FitSeamChecks({
  piece,
  entry: { fixture, size },
  warnings,
  selected,
  onSelect,
  review,
  onClose,
}: {
  piece: string;
  entry: FitEntry;
  warnings: ReturnType<typeof checkShirtSize>;
  selected?: string;
  onSelect: (id: string) => void;
  review?: FitFocus['review'];
  onClose: () => void;
}) {
  return (
    <div className='w-full max-w-4xl mx-auto'>
      {warnings.map(({ seam, notchCounts, notchSides, notchIssue, ...rest }) => {
        const chains = shirtSeamDisplaySides(fixture, seam);
        const edgeNames = samePieceEdges(fixture, seam);
        const route = review?.resolve(size, seam, piece);
        const row = { seam, notchCounts, notchSides, notchIssue, ...rest };
        return (
          <div
            key={seam.id}
            data-seam-operation={seam.operationNumber}
            className='flex items-center gap-2 border-b border-hairline'
          >
            <Button
              type='button'
              className='seam-choice flex-1 min-w-0'
              variant='surface'
              aria-label={'Show ' + seamName(row)}
              aria-pressed={selected === seam.id}
              onClick={() => onSelect(seam.id)}
            >
              <div className='flex items-center'>
                {chains.map((chain, i) => (
                  <SeamSide
                    key={i}
                    fixture={fixture}
                    chain={chain}
                    count={notchCounts?.[i]}
                    side={notchSides?.[i]}
                  />
                ))}
              </div>
              <div>
                <b>{seamName(row)}</b>
                <p className='text-labelColor'>
                  {chains
                    .map(
                      (chain, i) =>
                        (edgeNames?.[i] ??
                          [...new Set(chain.map((s) => pieceTitle(fixture, s.pieceId)))].join(
                            ' + ',
                          )) +
                        (notchCounts
                          ? ' · ' +
                            (!notchCounts[i]
                              ? 'no notches'
                              : notchCounts[i] === 1
                                ? '1 notch'
                                : notchCounts[i] + ' notches')
                          : ''),
                    )
                    .join(' / ')}
                </p>
                {!notchCounts && <p>{notchIssue}</p>}
              </div>
              <ChevronRightIcon width={16} height={16} aria-hidden />
            </Button>
            {route && 'issue' in route && (
              <span className='text-labelColor max-w-36'>{route.issue}</span>
            )}
            {route && 'open' in route && (
              <Button
                type='button'
                size='sm'
                variant='secondary'
                aria-label={'Review ' + seam.name + ' in ' + size}
                onClick={() => {
                  onClose();
                  route.open();
                }}
              >
                REVIEW
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
});
