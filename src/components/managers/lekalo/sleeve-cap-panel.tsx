import { useId } from 'react';
import { Button, Close, EmptyCell } from 'ui';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import type { CapReviewSelection, CapSector, SleeveSide } from './sleeve-cap-review';
import type { sleeveCapReviews } from './sleeve-cap-review';
import type { ShirtSeam } from './fixture';

type Review = ReturnType<typeof sleeveCapReviews>[number];
type Lengths = NonNullable<Review['sum']>;

const labels = { front: 'Front', back: 'Back' };
const sideLabels = { right: 'Right', left: 'Left' };
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const mm = (value: number) => number.format(value);
function signed(value: number) {
  return Math.abs(value) < 0.005 ? '0' : (value < 0 ? '\u2212' : '+') + mm(Math.abs(value));
}

const cell = 'py-1.5 pl-1 text-right tabular-nums';
function LengthCells({ lengths }: { lengths?: Lengths }) {
  return (
    <>
      <td className={cell}>{lengths ? mm(lengths.cap) : <EmptyCell />}</td>
      <td className={cell}>{lengths ? mm(lengths.armhole) : <EmptyCell />}</td>
      <td className={cell}>{lengths ? signed(lengths.cap - lengths.armhole) : <EmptyCell />}</td>
    </>
  );
}

export function SleeveCapPanel({
  reviews,
  selection,
  height,
  onHeight,
  onSelect,
  onBack,
  onClose,
  onInspect,
}: {
  reviews: readonly Review[];
  selection: CapReviewSelection;
  height: number;
  onHeight: (height: number) => void;
  onSelect: (selection: CapReviewSelection) => void;
  onBack: () => void;
  onClose: () => void;
  onInspect: (seam: ShirtSeam) => void;
}) {
  const titleId = useId();
  const report = reviews.find(({ side }) => side === selection.side);

  function chooseSide(side: SleeveSide) {
    onSelect({ side, region: selection.region });
  }

  return (
    <CanvasBottomPanel
      id='lekalo-sleeve-cap'
      label='Sleeve cap ease'
      resizeLabel='Sleeve cap panel height'
      className='@container/sleeve'
      height={height}
      onHeight={onHeight}
      onClose={onBack}
    >
      <header className={canvasPanelHeaderClass}>
        <div className='flex min-w-0 items-center gap-2'>
          <Button
            type='button'
            size='xs'
            variant='underline'
            className='min-h-8 px-0! normal-case!'
            onClick={onBack}
            aria-label='Back to sewing lengths'
          >
            <span aria-hidden>{'\u2190'}</span> Back
            <span className='sr-only'> to sewing lengths</span>
          </Button>
          <h2
            id={titleId}
            data-sleeve-cap-title=''
            tabIndex={-1}
            className='text-small font-semibold'
          >
            Sleeve cap ease
          </h2>
        </div>
        <div className='ml-auto flex items-center gap-1.5'>
          <div role='group' aria-label='Sleeve' className='flex gap-0.5'>
            {reviews.map(({ side }) => (
              <Button
                key={side}
                type='button'
                size='xs'
                aria-pressed={side === selection.side}
                variant={side === selection.side ? 'main' : 'secondary'}
                className='min-h-7 normal-case!'
                onClick={() => chooseSide(side)}
              >
                {sideLabels[side]}
              </Button>
            ))}
          </div>
          <Close type='button' aria-label='Close sleeve cap check' onClick={onClose} />
        </div>
      </header>
      <div className={canvasPanelBodyClass + ' px-2 py-1 text-micro'}>
        {!report ? (
          <p role='status'>Connect the sleeve to the armhole to compare the stitch lengths.</p>
        ) : (
          <>
            <table
              aria-labelledby={titleId}
              className='w-full table-fixed border-collapse text-left'
              data-sleeve-cap-table=''
            >
              <thead className='text-labelColor'>
                <tr className='border-b border-hairline'>
                  <th scope='col' className='w-[43%] py-1 pr-1 font-medium'>
                    Section (mm)
                  </th>
                  <th scope='col' className='pl-1 text-right font-medium'>
                    Cap
                  </th>
                  <th scope='col' className='pl-1 text-right font-medium'>
                    Armhole
                  </th>
                  <th scope='col' className='pl-1 text-right font-medium'>
                    Ease
                  </th>
                </tr>
              </thead>
              {report.regions.map(({ key, sectors, sum, warnings }) => {
                const expanded = selection.region === key;
                const selected = sectors.find(({ id }) => id === selection.section);
                const activeSeam = selected?.seam;
                const notices = [
                  ...new Set(sectors.flatMap(({ warning }) => (warning ? [warning] : []))),
                ];
                return (
                  <tbody key={key} data-cap-region={key}>
                    <tr className='border-b border-hairline bg-pageBg font-semibold'>
                      <th scope='row'>
                        <Button
                          variant='surface'
                          aria-expanded={expanded}
                          className='flex min-h-8 w-full items-center gap-1.5 pr-1 text-left hover:bg-bgColor'
                          onClick={() =>
                            onSelect(
                              expanded
                                ? { side: selection.side }
                                : { side: selection.side, region: key },
                            )
                          }
                        >
                          <span aria-hidden className='w-2.5 text-labelColor'>
                            {expanded ? '\u25be' : '\u203a'}
                          </span>
                          {labels[key]}
                        </Button>
                      </th>
                      <LengthCells lengths={sum} />
                    </tr>
                    {expanded &&
                      sectors.map((sector) => (
                        <tr
                          key={sector.id}
                          data-cap-section={sector.id}
                          className={
                            'border-b border-hairline' + (sector === selected ? ' bg-pageBg' : '')
                          }
                        >
                          <th scope='row' className='pr-1 font-normal'>
                            <Button
                              variant='surface'
                              aria-pressed={sector === selected}
                              className='min-h-8 w-full py-0.5 pl-4 text-left hover:bg-pageBg aria-pressed:font-semibold'
                              onClick={() =>
                                onSelect({ side: selection.side, region: key, section: sector.id })
                              }
                            >
                              {sector.title}
                            </Button>
                          </th>
                          <LengthCells lengths={sector} />
                        </tr>
                      ))}
                    {expanded && (warnings.length > 0 || notices.length > 0 || selected) && (
                      <tr>
                        <td colSpan={4} className='space-y-1 px-1 py-1.5'>
                          {warnings.map(({ message, seam }) => (
                            <div key={message}>
                              <p role='status' className='text-labelColor'>
                                {message}
                              </p>
                              {seam && (
                                <Button
                                  type='button'
                                  size='xs'
                                  variant='underline'
                                  className='min-h-7 px-0! normal-case!'
                                  onClick={() => onInspect(seam)}
                                >
                                  Check {seam.name}
                                </Button>
                              )}
                            </div>
                          ))}
                          {notices.map((warning) => (
                            <p role='status' key={warning} className='text-labelColor'>
                              {warning}
                            </p>
                          ))}
                          {selected && <CapSectorDetails sector={selected} />}
                          {activeSeam && (
                            <Button
                              type='button'
                              size='xs'
                              variant='underline'
                              className='min-h-7 px-0! normal-case!'
                              onClick={() => onInspect(activeSeam)}
                            >
                              Open seam check
                            </Button>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                );
              })}
              <tfoot>
                <tr className='font-semibold'>
                  <th scope='row' className='py-1.5 text-left'>
                    Whole cap
                  </th>
                  <LengthCells lengths={report.sum} />
                </tr>
              </tfoot>
            </table>
            <p className='pb-1 text-labelColor'>
              Ease = cap length {'\u2212'} armhole length, along the stitch lines. Lengths and ease
              are rounded separately.
            </p>
          </>
        )}
      </div>
    </CanvasBottomPanel>
  );
}

function CapSectorDetails({ sector }: { sector: CapSector }) {
  if (sector.target === undefined) return null;
  return (
    <p className='tabular-nums text-labelColor'>
      Target {signed(sector.target)} mm <span aria-hidden>{'\u00b7'}</span> From target{' '}
      {signed(sector.cap - sector.armhole - sector.target)} mm
    </p>
  );
}

export function SleeveCapOverlay({
  sectors,
  pieceId,
  unit,
}: {
  sectors: readonly CapSector[];
  pieceId: string;
  unit: number;
}) {
  return (
    <g aria-hidden pointerEvents='none' data-sleeve-cap-overlay=''>
      {sectors.flatMap(({ id, runs, notchEnds }) =>
        runs.map(({ pieceId: idOnRun, points }, index) => {
          if (idOnRun !== pieceId || points.length < 2) return null;
          return (
            <g key={id + ':' + index} data-sleeve-cap-run=''>
              <polyline
                points={points.map(({ x, y }) => x + ',' + -y).join(' ')}
                stroke='var(--color-highlightColor)'
                strokeWidth={2.5}
                fill='none'
                vectorEffect='non-scaling-stroke'
              />
              <g stroke='var(--color-highlightColor)' fill='var(--color-bgColor)' strokeWidth={1.5}>
                {[points[0]!, points.at(-1)!].map(({ x, y }, i) => (
                  <circle
                    key={i}
                    cx={x}
                    cy={-y}
                    r={(notchEnds[i] ? 4 : 2) * unit}
                    vectorEffect='non-scaling-stroke'
                    data-sleeve-cap-notch={notchEnds[i] ? '' : undefined}
                  />
                ))}
              </g>
            </g>
          );
        }),
      )}
    </g>
  );
}
