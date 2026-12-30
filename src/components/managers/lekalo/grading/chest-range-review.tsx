import { useMemo, useState } from 'react';
import { Button, ChevronDownIcon, DataTable, EmptyCell, Select, ViewSwitch } from 'ui';
import { CanvasBottomPanel } from '../canvas-bottom-panel';
import type { ShirtFixture } from '../fixture';
import type { ShirtSizeRangeEdits } from '../size-range';
import { ChestDesk, chestDrawing } from './chest-drawing';
import { chestRange, type ChestSeries } from './chest-range';
import { samePieceEdges } from './edge-names';
import { seamChains } from '../seam-chain';
import { millimetres, pieceTitle, seamTitle } from './seam-board';

const mm = (value: number) => value.toFixed(2);

export function ChestRangeReview({
  series,
  share,
  saved,
  preview,
  initial,
  onBack,
}: {
  series: ChestSeries;
  share: number;
  saved: ShirtSizeRangeEdits;
  preview?: ShirtFixture;
  initial: string;
  onBack: () => void;
}) {
  const [height, setHeight] = useState(46);
  const [selected, setSelected] = useState(initial);
  const [seamId, pick] = useState('');
  const [mode, setMode] = useState('local');
  const canProject = !!preview && !!series.stepInputs && Number.isFinite(share);
  const projection = canProject && mode === 'steps' ? share : undefined;
  const { base } = series;
  const rows = useMemo(
    () => chestRange(series, saved, preview, projection),
    [series, saved, preview, projection],
  );
  const row = rows.find((r) => r.size === selected);
  const active = row?.data;
  const hidden = rows.filter((r) => r.hidden).map((r) => r.size);
  const drawing = useMemo(
    () =>
      active &&
      chestDrawing(
        active.original,
        active.before,
        active.changed ? active.current : undefined,
        active.changed ? active.measured : undefined,
      ),
    [active],
  );
  const choices = new Map(
    rows.flatMap(({ data }) => data?.checks.map(({ seam }) => [seam.id, seam] as const) ?? []),
  );
  const reference = choices.get(seamId);
  const names =
    reference &&
    (samePieceEdges(base, reference) ??
      seamChains(reference).map((chain) =>
        [...new Set(chain.map((s) => pieceTitle(base, s.pieceId)))].join(' + '),
      ));
  const ids = reference && seamChains(reference).map((chain) => chain.map((s) => s.pieceId));
  const checked = seamId ? active?.checks.find((r) => r.seam.id === seamId) : undefined;
  const spec = active?.spec;
  const delta = spec && active ? active.half - spec.target : undefined;
  const sections = !reference && rows.some((r) => r.data?.worst);
  return (
    <ChestDesk
      size={selected}
      base={series.base.projection.sizeToken}
      drawing={drawing}
      checked={checked}
      seam={checked?.seam}
      otherSeam={!!checked}
      hideLegend
      onClose={onBack}
    >
      <CanvasBottomPanel
        id='lekalo-chest-range'
        label='Size comparison'
        resizeLabel='Comparison height'
        height={height}
        resetHeight={46}
        minHeight={28}
        onHeight={setHeight}
        onClose={onBack}
      >
        <div className='mx-auto w-full max-w-3xl px-2 sm:px-4 text-textBaseSize tabular-nums'>
          <div className='flex flex-wrap items-center gap-x-4 gap-y-1 pb-2'>
            <Button
              type='button'
              variant='surface'
              aria-label='Back to adjustment'
              className='grade-chest-toggle flex items-center gap-1 font-semibold'
              onClick={onBack}
            >
              <ChevronDownIcon width={14} height={14} className='rotate-90' aria-hidden /> Half
              chest
            </Button>
            {canProject ? (
              <ViewSwitch
                label='Preview scope'
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'local', label: initial + ' only' },
                  { value: 'steps', label: 'Keep steps' },
                ]}
              />
            ) : (
              <span>{preview ? 'Preview · ' + initial + ' only' : 'Current patterns'}</span>
            )}
            <Select
              native
              aria-label='Compare line'
              className='ml-auto max-w-full w-auto'
              value={seamId}
              onChange={(event) => pick(event.target.value)}
            >
              <option value=''>Chest line</option>
              {Array.from(choices.values(), (seam) => (
                <option key={seam.id} value={seam.id}>
                  {seamTitle(seam)}
                </option>
              ))}
            </Select>
          </div>
          {projection !== undefined && (
            <p role='status' className='pb-2'>
              {row?.reason
                ? selected + ' · ' + row.reason
                : 'Forecast only · Keep half chest increments from ' + initial + ' outwards'}
              {hidden.length > 0 && ' · Hidden in grading: ' + hidden.join(', ')}
            </p>
          )}
          <DataTable className='grade-chest-values' hoverRows>
            <thead>
              <tr>
                <th scope='col'>Size</th>
                <th scope='col' data-align='left'>
                  Source
                </th>
                <th scope='col'>{names?.[0] ?? 'Half chest'} · mm</th>
                <th scope='col'>{names?.[1] ?? 'Full chest'} · mm</th>
                <th scope='col'>{names ? 'Longer edge' : 'Changed seams'}</th>
                {sections && <th scope='col'>Largest deviation</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ size, data, source, error }) => {
                const pair = data?.checks.find((r) => r.seam.id === seamId);
                const sameSides =
                  pair &&
                  JSON.stringify(
                    seamChains(pair.seam).map((chain) => chain.map((s) => s.pieceId)),
                  ) === JSON.stringify(ids);
                const lengths = sameSides && pair.lengths;
                const gap = lengths ? lengths[1] - lengths[0] : 0;
                return (
                  <tr
                    key={size}
                    data-range-size={size}
                    data-chest-reading={data ? size : undefined}
                    data-active={selected === size || undefined}
                    onClick={data ? () => setSelected(size) : undefined}
                  >
                    <td>
                      {data ? (
                        <Button
                          type='button'
                          variant='surface'
                          size='xs'
                          className='min-w-11 font-semibold'
                          aria-pressed={selected === size}
                          aria-label={'Inspect ' + size}
                        >
                          {size}
                        </Button>
                      ) : (
                        size
                      )}
                    </td>
                    {data ? (
                      <>
                        <td data-align='left'>{source}</td>
                        {names ? (
                          lengths ? (
                            <>
                              <td>{mm(lengths[0])}</td>
                              <td>{mm(lengths[1])}</td>
                              <td>
                                {Math.abs(gap) < 0.005
                                  ? 'Equal'
                                  : names[gap > 0 ? 1 : 0] + ' +' + mm(Math.abs(gap)) + ' mm'}
                              </td>
                            </>
                          ) : (
                            <td colSpan={3}>
                              {!pair
                                ? 'Seam unavailable'
                                : sameSides
                                  ? 'Length unavailable'
                                  : 'Different pieces'}
                            </td>
                          )
                        ) : (
                          <>
                            <td className='font-semibold'>{mm(data.half)}</td>
                            <td>{mm(data.half * 2)}</td>
                            <td>{data.changedCount}</td>
                          </>
                        )}
                        {sections && (
                          <td>
                            {data.worst ? (
                              <Button
                                type='button'
                                variant='surface'
                                onClick={() => pick(data.worst!.seam.id)}
                              >
                                {seamTitle(data.worst.seam)} · {data.worst.section.index + 1} ·{' '}
                                {millimetres(data.worst.mm)}
                              </Button>
                            ) : (
                              <EmptyCell />
                            )}
                          </td>
                        )}
                      </>
                    ) : (
                      <td colSpan={sections ? 5 : 4} data-align='left'>
                        {error}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          {seamId && !checked && <p role='status'>This seam is unavailable in {selected}.</p>}
          {!seamId && spec && delta !== undefined && (
            <div className='flex flex-wrap gap-x-4 py-2'>
              <span>Half chest target {millimetres(spec.target)}</span>
              <span>
                Difference {delta > 0 ? '+' : ''}
                {millimetres(delta)}
              </span>
              {spec.lower !== undefined && <span>Below by up to {millimetres(spec.lower)}</span>}
              {spec.upper !== undefined && <span>Above by up to {millimetres(spec.upper)}</span>}
            </div>
          )}
        </div>
      </CanvasBottomPanel>
    </ChestDesk>
  );
}
