import { useMemo, useRef, useState } from 'react';
import { Button, ChevronDownIcon, Close, EmptyCell, Input, Text } from 'ui';
import { FitPatternIcon } from './finishing-review';
import {
  CanvasBottomPanel,
  canvasPanelBodyClass,
  canvasPanelFooterClass,
  canvasPanelHeaderClass,
} from './canvas-bottom-panel';
import type { ShirtFixture, ShirtSeam } from './fixture';
import { surfaceStitchPlan } from './sheet-surfaces';
import { foldedStitchEdges } from './sheet-fold-plies';
import { checkFoldedEdges } from './sheet-stitch-preview';
import {
  reviewPieceNames,
  reviewStep,
  sheetConnections,
  sheetPieceSteps,
} from './sheet-connections';
import type { DraftMarkRepair, SleeveCapRepair, StitchLineChoice } from './seam-length-repairs';

export type SeamRepairPreview =
  | { kind: 'cap' | 'neckline' | 'armhole-marks'; pieceId: string }
  | { kind: 'stitch'; pieceId: string; option: number };

export type SeamSpanRepair = (
  | (SleeveCapRepair & { kind: 'cap' })
  | (DraftMarkRepair & { kind: 'neckline' | 'armhole-marks' })
) & { label: string };

export type SeamLengthRepairs = {
  spans: readonly SeamSpanRepair[];
  stitchLines: readonly { pieceId: string; label: string; choices: readonly StitchLineChoice[] }[];
  preview?: SeamRepairPreview;
  notice?: { message: string; error?: true };
  previewError?: string;
  onPreview: (preview?: SeamRepairPreview) => void;
  onApply: () => void;
};
import {
  firstMeasuredPiece,
  hasNotchWarning,
  notchLandings,
  repeatedSeamSpans,
  sheetEdgeDistances,
  sewingDifferenceOutsideTolerance,
  type SeamLengthDiagnostic,
  type SeamLengthUnit,
} from './seam-length-check';

const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const number = (value: number) => decimal.format(value);
function signedDelta(delta: number, unit: SeamLengthUnit) {
  const amount = Math.abs(delta) < 0.005 ? '0' : (delta < 0 ? '−' : '+') + number(Math.abs(delta));
  return amount + (unit === 'mm' ? ' mm' : '%');
}
function warningDelta(value: number, unit: SeamLengthUnit, limit: number) {
  const magnitude = Math.abs(value);
  const suffix = unit === 'mm' ? ' mm' : '%';
  const sign = value < 0 ? '−' : '+';
  for (let digits = 2; digits <= 8; digits += 1) {
    if (Number(magnitude.toFixed(digits)) > limit)
      return sign + magnitude.toLocaleString('en', { maximumFractionDigits: digits }) + suffix;
  }
  return value < 0 ? `Below −${limit}${suffix}` : `Above +${limit}${suffix}`;
}

const surfaceMm = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });

function EdgeDistances({
  fixture,
  seam,
  label,
}: {
  fixture: ShirtFixture;
  seam: ShirtSeam;
  label: (id: string) => string;
}) {
  const rows = useMemo(() => sheetEdgeDistances(fixture, seam), [fixture, seam]);
  if (!rows.length) return null;
  const reading = ({ mm, seams }: (typeof rows)[number]['before']) =>
    (mm > 1e-8 && mm < 0.005 ? '<0.01' : number(mm)) +
    ' mm to ' +
    (seams.length ? seams.map((n) => '#' + n).join(', ') : 'edge end');
  return (
    <table
      aria-label='Edge distances'
      className='mt-3 w-full border-collapse text-left tabular-nums'
    >
      <thead className='border-y border-hairline text-labelColor'>
        <tr>
          <th scope='col' className='py-1 pr-2 font-medium'>
            Same DXF edge
          </th>
          <th scope='col' className='px-1 text-right font-medium'>
            Before start
          </th>
          <th scope='col' className='pl-1 text-right font-medium'>
            After end
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className='border-b border-hairline'>
            <th scope='row' className='py-1 pr-2 font-normal [overflow-wrap:anywhere]'>
              {row.side} · {label(row.piece)}
            </th>
            <td className='px-1 text-right'>{reading(row.before)}</td>
            <td className='pl-1 text-right'>{reading(row.after)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FoldStitches({
  fixture,
  seam,
  label,
  onPartner,
}: {
  fixture: ShirtFixture;
  seam: ShirtSeam;
  label: (id: string) => string;
  onPartner: (id: string) => void;
}) {
  const pair = useMemo(() => checkFoldedEdges(fixture, seam.id), [fixture, seam.id]);
  if (pair)
    return (
      <div className='mb-2' role='status'>
        {pair.operation !== undefined && (
          <span className='font-semibold'>Step {pair.operation} · </span>
        )}
        {pair.status === 'matched' ? (
          <>
            Both layers ·{' '}
            <Button variant='underline' onClick={() => onPartner(pair.partner.id)}>
              See seam #{pair.partner.operationNumber}
            </Button>
            <p>
              {pair.count} matching stitches
              {pair.later.length > 0 && <> · Shared with step {pair.later.join(', ')}</>}
            </p>
          </>
        ) : (
          <span className='text-error'>
            {pair.status === 'missing' ? 'Fold not in fit' : 'Check fold · stitches not verified'}
          </span>
        )}
      </div>
    );
  const sheets = fixture.sheetLayers;
  const key = sheets?.card?.seams.find((row) => row.seam_key === seam.id)?.throughFold;
  if (!key) return null;
  const mark = sheets?.folds?.find((m) => m.id === key);
  const extra = foldedStitchEdges(fixture).get(seam.id)?.extra.foldPly;
  const sewn = fixture.seams.some((row) => row.id === seam.id);
  return (
    <p className='mb-2' role='status'>
      {mark && <span className='font-semibold'>{label(mark.pieceId)} · </span>}
      {!sewn ? (
        'Seam skipped'
      ) : extra ? (
        `Both layers · ${extra.pairs.length} added stitches`
      ) : (
        <span className='text-error'>Check fold · second layer missing</span>
      )}
    </p>
  );
}

function PieceConnections({
  fixture,
  label,
}: {
  fixture: ShirtFixture;
  label: (id: string) => string;
}) {
  const groups = useMemo(
    () =>
      fixture.sheetLayers && fixture.pieces.length > 1 ? sheetConnections(fixture) : undefined,
    [fixture],
  );
  if (!groups) return null;
  const { edges, stitched, closed, unchecked } = groups;
  if (unchecked.length)
    return (
      <p className='mb-2'>
        Piece connections unverified · {unchecked.map((n) => '#' + n).join(', ')}
      </p>
    );
  if (edges.length < 2) return null;

  const isolated = closed.filter((group) => group.length === 1).map((group) => group[0]!);
  const joined = closed.filter((group) => group.length > 1);
  const sizes = (rows: string[][]) => rows.map((row) => row.length).join(' + ');
  return (
    <section className='mt-2 border-t border-hairline' aria-label='Piece connections'>
      <h4 className='py-1.5 wrap-anywhere'>
        <span className='font-semibold'>Piece connections</span>{' '}
        <span className='ml-2'>
          {closed.length === 1
            ? 'All ' + fixture.pieces.length + ' connected'
            : isolated.length === 1 && joined.length === 1
              ? label(isolated[0]!) + ' separate'
              : closed.length + ' separate groups'}
        </span>
      </h4>
      <p className='pb-1 text-labelColor'>
        Edge seams {sizes(edges)}
        {stitched.length !== edges.length && <> · With surface seams {sizes(stitched)}</>}
        {closed.length !== stitched.length && <> · With closed fasteners {sizes(closed)}</>}
      </p>
      <ul className='divide-y divide-hairline'>
        {isolated.map((id) => {
          const steps = sheetPieceSteps(fixture, id);
          return (
            <li key={id} className='py-1.5 wrap-anywhere'>
              <span className='font-semibold'>{label(id)}</span> · No joining seam
              {steps.length > 0 && (
                <span className='ml-2 text-labelColor'>
                  {steps.length === 1 ? 'Step ' : 'Steps '}
                  {steps.join(', ')}
                </span>
              )}
            </li>
          );
        })}
        {joined.map((unit) => (
          <li key={unit[0]} className='py-1.5 wrap-anywhere'>
            <span className='font-semibold'>{unit.length} pieces</span> ·{' '}
            {unit.map(label).join(', ')}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SurfaceLengthCheck({
  fixture,
  label,
  unit,
  limit,
}: {
  fixture: ShirtFixture;
  label: (id: string) => string;
  unit: SeamLengthUnit;
  limit: number;
}) {
  const rows = useMemo(() => surfaceStitchPlan(fixture), [fixture]);
  if (!rows.length) return null;
  const paths = rows.flatMap((r) => r.paths);
  const stations = paths.reduce((total, p) => total + p.stations, 0);
  const outside = (p: (typeof paths)[number]) => sewingDifferenceOutsideTolerance(p, unit, limit);
  const missing = rows.filter((r) => r.missing).length;
  const over = paths.filter(outside).length;
  return (
    <section className='mt-2 border-t border-hairline' aria-label='Surface seams'>
      <h4 className='py-1.5'>
        <span className='font-semibold'>Surface seams</span>{' '}
        <span className='ml-2 text-labelColor'>
          {paths.length} {paths.length === 1 ? 'path' : 'paths'} · {stations} stitches
        </span>
        {missing > 0 && <span className='ml-2'>{missing} incomplete</span>}
        {over > 0 && <span className='ml-2'>{over} outside tolerance</span>}
      </h4>
      <ul className='divide-y divide-hairline'>
        {rows.map(({ key, steps, paths, missing, unavailable }) => (
          <li key={key} className='py-1.5'>
            <span className='font-medium'>
              {steps.length ? 'Step ' + steps.join(', ') : 'No step assigned'}
            </span>
            {missing && (
              <span className='ml-2'>{unavailable ? 'Path unavailable' : 'Missing from fit'}</span>
            )}
            {paths.map((p) => (
              <div
                key={p.id}
                className='mt-1 grid gap-x-3 gap-y-0.5 tabular-nums @min-[42rem]/sewing:grid-cols-[1fr_auto_1fr]'
              >
                <span className='min-w-0 wrap-anywhere'>
                  {label(p.part)} ↔ {label(p.host)}
                </span>
                <span>
                  {surfaceMm.format(p.a)} ↔ {surfaceMm.format(p.b)} mm
                </span>
                <span className='text-labelColor @min-[42rem]/sewing:text-right'>
                  {p.after !== undefined && <>After seam #{p.after} · </>}
                  {p.stations} stitches ·{' '}
                  {p.insetA
                    ? 'End insets ' + number(p.insetA) + ' ↔ ' + number(p.insetB) + ' mm'
                    : p.corners
                      ? 'Ends and turns stitched'
                      : 'Ends stitched'}
                </span>
                {outside(p) && (
                  <span className='col-span-full'>
                    Outside tolerance ·{' '}
                    {warningDelta(
                      unit === 'mm' ? p.differenceMm : p.differencePercent,
                      unit,
                      limit,
                    )}
                  </span>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SeamLengthCheckIcon() {
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden
    >
      <path d='M3 5h14M3 5v4m14-4v4M3 12h7m-7 0v3m8-1 2 2 4-5' />
    </svg>
  );
}

export function SeamLengthCheckPanel({
  fitAssembly,
  measured,
  unavailable,
  unverifiedPieces,
  warnings,
  pieceLabels,
  height,
  onHeight,
  repairs,
  selected,
  limit,
  unit,
  value,
  valid,
  onUnit,
  onValue,
  onSelect,
  onBack,
  onFit,
  onMatchNotches,
  onWalk,
  shoulderBalance,
  sleeveCap,
  fromSleeveCap,
  sizeRange,
  onClose,
}: {
  fitAssembly: ShirtFixture;
  measured: readonly SeamLengthDiagnostic[];
  unavailable: readonly ShirtSeam[];
  unverifiedPieces: readonly string[];
  warnings: readonly SeamLengthDiagnostic[];
  pieceLabels: ReadonlyMap<string, string>;
  height: number;
  onHeight: (height: number) => void;
  repairs: SeamLengthRepairs;
  selected?: string;
  limit: number;
  unit: SeamLengthUnit;
  value: string;
  valid: boolean;
  onUnit: (unit: SeamLengthUnit) => void;
  onValue: (value: string) => void;
  onSelect: (id: string) => void;
  onBack: () => void;
  onFit: (id: string) => void;
  onMatchNotches: (id: string, reverse: boolean) => void;
  onWalk: (seam: ShirtSeam) => void;
  shoulderBalance?: { open: (seam: ShirtSeam) => void; ref: React.Ref<HTMLButtonElement> };
  sleeveCap?: { open: (seam?: ShirtSeam) => void; ref: React.Ref<HTMLButtonElement> };
  fromSleeveCap?: boolean;
  sizeRange?: { notchIssue?: string; onBack: () => void };
  onClose: () => void;
}) {
  const notchChecks = measured.filter(({ notches }) => notches);
  const notchWarnings = valid
    ? notchChecks.filter((entry) => hasNotchWarning(entry, unit, limit))
    : [];
  const lengths = new Set(warnings.map(({ seam }) => seam.id));
  const shared = repeatedSeamSpans(measured.map(({ seam }) => seam));
  const inFit = new Set(fitAssembly.seams.map((s) => s.intervalOf ?? s.joinedPlyOf ?? s.id));
  const omitted = new Set(
    measured.filter(({ seam }) => !inFit.has(seam.id)).map(({ seam }) => seam.operationNumber),
  );
  // Keep archived repeats in the row details. A duplicate stitch requires
  // two active operations on the same pair of edges.
  const repeated = omitted.size
    ? repeatedSeamSpans(measured.map((r) => r.seam).filter((s) => inFit.has(s.id)))
    : shared;
  const affected = new Set([
    ...lengths,
    ...notchWarnings.map(({ seam }) => seam.id),
    ...repeated.keys(),
  ]);
  const sharedLabel = (seam: ShirtSeam) => {
    const others = shared.get(seam.id);
    return (
      others &&
      'same edges as ' +
        [...others].map((n) => '#' + n + (omitted.has(n) ? ' (skipped)' : '')).join(', ')
    );
  };
  const hasRepairs =
    repairs.spans.length > 0 || repairs.stitchLines.some(({ choices }) => choices.length > 0);
  const [filter, setFilter] = useState<'all' | 'review' | 'notches'>(() =>
    affected.size ? 'review' : 'all',
  );
  const active = !repairs.preview ? measured.find(({ seam }) => seam.id === selected) : undefined;
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const previousRow = useRef<HTMLButtonElement>(null);
  const focusDetail = () => {
    const title = detailTitle.current;
    const panel = title?.closest('.cad-resizable-panel');
    if (panel) panel.scrollTop = 0;
    title?.focus({ preventScroll: true });
  };
  const count = measured.length;
  const total = count + unavailable.length;
  const currentFilter =
    (filter === 'review' && !affected.size) || (filter === 'notches' && !notchChecks.length)
      ? 'all'
      : filter;
  const rows =
    currentFilter === 'review'
      ? measured.filter(({ seam }) => affected.has(seam.id))
      : currentFilter === 'notches'
        ? notchChecks
        : measured;
  const status = !valid
    ? 'Enter a tolerance of zero or more.'
    : !total
      ? 'Sew two edges to check their lengths.'
      : !count
        ? 'Stitch lines need review'
        : affected.size
          ? affected.size + ' of ' + count + ' seams to review'
          : omitted.size
            ? count - omitted.size + ' within tolerance · ' + omitted.size + ' skipped'
            : count + ' within tolerance';
  const labels = useMemo(
    () => reviewPieceNames(fitAssembly, pieceLabels),
    [fitAssembly, pieceLabels],
  );
  const seamLabel = (id: string) => labels.get(id) ?? id;
  const step = active && reviewStep(fitAssembly, active.seam, inFit.has(active.seam.id));
  const rowTitle = (seam: ShirtSeam) =>
    (seam.proportional || shared.has(seam.id) ? '#' + seam.operationNumber + ' ' : '') +
    seam.name +
    (inFit.has(seam.id) ? '' : ' · Skipped in fit');
  const partName = (id: string, extra = 0) => seamLabel(id) + (extra ? ' +' + extra : '');

  return (
    <CanvasBottomPanel
      id='lekalo-seam-lengths'
      label='Check sewing length'
      resizeLabel='Sewing lengths panel height'
      height={height}
      onHeight={onHeight}
      onClose={onClose}
      className='@container/sewing'
      compactDetail={Boolean(active && valid)}
    >
      <header className={canvasPanelHeaderClass + (active && valid ? ' gap-x-1!' : '')}>
        {active && valid ? (
          <>
            <Button
              type='button'
              variant='surface'
              size='xs'
              aria-label='Back to seams'
              title='Back to seams'
              className='grid! size-[var(--panel-action)] shrink-0 place-items-center p-0!'
              onClick={() => {
                onBack();
                requestAnimationFrame(() => previousRow.current?.focus());
              }}
            >
              <ChevronDownIcon className='size-4 rotate-90' aria-hidden />
            </Button>
            <h2
              ref={detailTitle}
              tabIndex={-1}
              title={rowTitle(active.seam)}
              className='min-w-0 flex-1 text-center text-small font-semibold [overflow-wrap:anywhere] focus:outline-none'
            >
              {rowTitle(active.seam)}
            </h2>
          </>
        ) : (
          <div className='grid min-w-0 flex-1 gap-0.5'>
            <Text component='h2' size='small' className='font-semibold'>
              Sewing lengths
            </Text>
            <Text component='p' size='micro' className='text-labelColor' role='status'>
              {status}
            </Text>
          </div>
        )}
        <Close
          type='button'
          className='cad-panel-close'
          aria-label='Close sewing length check'
          onClick={onClose}
        />
      </header>
      <div id='lekalo-seam-tolerance' hidden={Boolean(active && valid)}>
        <div className='flex items-center gap-1 border-b border-hairline px-2 py-1.5 md:px-3 [&>label]:max-w-72'>
          <label className='flex min-w-0 flex-1 items-center gap-2 text-control'>
            Tolerance
            <Input
              type='number'
              value={value}
              min={0}
              step='any'
              className='w-0 min-w-16 flex-1 tabular-nums'
              aria-invalid={!valid || undefined}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                onValue(event.currentTarget.value)
              }
            />
          </label>
          <div role='group' aria-label='Tolerance unit' className='flex gap-0.5'>
            {(['mm', '%'] as const).map((next) => (
              <Button
                key={next}
                type='button'
                size='xs'
                variant={unit === next ? 'main' : 'secondary'}
                aria-pressed={unit === next}
                aria-label={next === 'mm' ? 'Millimetres' : 'Percent'}
                className='size-[var(--panel-field)] normal-case!'
                onClick={() => onUnit(next)}
              >
                {next}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className='cad-panel-columns flex min-h-0 flex-1 text-micro'>
        <div
          className={
            canvasPanelBodyClass +
            ' min-w-0 ' +
            (active
              ? 'cad-seam-sidebar hidden w-56 flex-none border-r border-hairline'
              : '')
          }
        >
          {repairs.notice && (
            <p role={repairs.notice.error ? 'alert' : 'status'} className='mb-2'>
              {repairs.notice.message}
            </p>
          )}
          {unverifiedPieces.length > 0 && (
            <p role='alert' className='mb-2'>
              Verify the stitch line on {unverifiedPieces.join(', ')}.
            </p>
          )}
          {hasRepairs && <SeamLengthRepairActions {...repairs} />}
          {unavailable.length > 0 && (
            <p className='my-2 text-labelColor'>
              Stitch path unavailable for {unavailable.map(({ name }) => name).join(', ')}.
            </p>
          )}
          {valid && count > 0 && !repairs.preview && (
            <>
              {(affected.size > 0 || notchChecks.length > 0) && (
                <div role='group' aria-label='Filter seams' className='mb-2 flex flex-wrap gap-1'>
                  {(
                    [
                      ['all', 'All', count],
                      ['review', 'Review', affected.size],
                      ['notches', 'Notches', notchChecks.length],
                    ] as const
                  ).map(([key, title, amount]) =>
                    amount ? (
                      <Button
                        key={key}
                        type='button'
                        size='xs'
                        variant={currentFilter === key ? 'main' : 'secondary'}
                        aria-pressed={currentFilter === key}
                        className='min-w-0 flex-1 tabular-nums'
                        onClick={() => setFilter(key)}
                      >
                        {title} {amount}
                      </Button>
                    ) : null,
                  )}
                </div>
              )}
              {rows.length > 0 ? (
                <ul aria-label='Sewing seams' className='border-t border-hairline'>
                  {rows.map((entry) => {
                    const { seam, notches } = entry;
                    const out = lengths.has(seam.id);
                    const delta = unit === 'mm' ? entry.differenceMm : entry.differencePercent;
                    const sections = notches?.sections?.length;
                    const notchWarning = hasNotchWarning(entry, unit, limit);
                    const notchWarningLabel = notches?.sections?.some(
                      ({ easeMm }) => easeMm !== undefined,
                    )
                      ? 'Check section ease'
                      : 'Check notch match';
                    return (
                      <li key={seam.id} className='border-b border-hairline'>
                        <Button
                          variant='surface'
                          aria-current={active?.seam.id === seam.id || undefined}
                          className='flex! w-full items-center gap-2 px-1 py-1.5 text-left text-control! hover:bg-pageBg aria-current:bg-pageBg!'
                          onClick={(event) => {
                            previousRow.current = event.currentTarget;
                            onSelect(seam.id);
                            requestAnimationFrame(focusDetail);
                          }}
                        >
                          <span className='grid min-w-0 flex-1 gap-0.5'>
                            <span className='font-semibold [overflow-wrap:anywhere]'>
                              {rowTitle(seam)}
                            </span>
                            {seam.proportional && (
                              <span className='text-labelColor [overflow-wrap:anywhere]'>
                                {partName(firstMeasuredPiece(entry, 'a'), seam.sideATail?.length)}{' '}
                                ↔{' '}
                                {partName(firstMeasuredPiece(entry, 'b'), seam.sideBTail?.length)}
                              </span>
                            )}
                            {shared.has(seam.id) && <span>{sharedLabel(seam)}</span>}
                            {entry.references && (
                              <span className='text-labelColor'>
                                {entry.references.length === 1
                                  ? '1 control mark'
                                  : entry.references.length + ' control marks'}
                                {entry.referenceSections && ' · 2 sections'}
                              </span>
                            )}
                            {entry.passes && (
                              <span className='text-labelColor'>
                                {entry.combined
                                  ? entry.passes.length + ' separate runs'
                                  : 'Both layers · checked separately'}
                              </span>
                            )}
                            {!entry.passes && !out && !notchWarning && sections && (
                              <span className='text-labelColor'>{sections} sections</span>
                            )}
                            {notchWarning && notches && (
                              <span>
                                {entry.referenceSections
                                  ? 'Check join lengths'
                                  : entry.passes || notches.countA === notches.countB
                                    ? notchWarningLabel
                                    : 'notches ' + notches.countA + ' ↔ ' + notches.countB}
                              </span>
                            )}
                          </span>
                          <span
                            className={
                              'shrink-0 tabular-nums ' +
                              (out ? 'font-semibold text-error' : 'text-labelColor')
                            }
                          >
                            {out ? warningDelta(delta, unit, limit) : signedDelta(delta, unit)}
                          </span>
                          <span aria-hidden className='text-labelColor'>
                            ›
                          </span>
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className='py-1 text-labelColor'>No paired notches on the measured seams.</p>
              )}
            </>
          )}
          {!active && !repairs.preview && (
            <PieceConnections fixture={fitAssembly} label={seamLabel} />
          )}
          {valid && !active && !repairs.preview && (
            <SurfaceLengthCheck fixture={fitAssembly} label={seamLabel} unit={unit} limit={limit} />
          )}
        </div>
        {valid && active && (
          <div key={active.seam.id} className={canvasPanelBodyClass + ' min-w-0'}>
            <FoldStitches
              fixture={fitAssembly}
              seam={active.seam}
              label={seamLabel}
              onPartner={(id) => {
                if (!rows.some((row) => row.seam.id === id)) setFilter('all');
                onSelect(id);
                requestAnimationFrame(focusDetail);
              }}
            />
            {shared.has(active.seam.id) && (
              <p className='mb-2' role='status'>
                #{active.seam.operationNumber} · {sharedLabel(active.seam)}
              </p>
            )}
            {fromSleeveCap && (
              <p className='mb-2 text-labelColor'>
                Sleeve cap ease uses cap {'\u2212'} armhole. The difference compares side B with
                side A or its target.
              </p>
            )}
            {sizeRange?.notchIssue && sizeRange.notchIssue !== active.notches?.message && (
              <p className='mb-2 text-error' role='alert'>
                {sizeRange.notchIssue}
              </p>
            )}
            {active.combined && (
              <>
                <NotchSectionDetails
                  entry={active.combined}
                  start={active}
                  label={seamLabel}
                  limit={limit}
                  unit={unit}
                  onMatch={onMatchNotches}
                  onWalk={onWalk}
                />
                {!!active.ends?.length && (
                  <table aria-label='Notch offsets' className='mt-3 w-full text-left tabular-nums'>
                    <thead className='border-b border-hairline text-labelColor'>
                      <tr>
                        <th className='py-1 font-medium'>Distance to notch</th>
                        <th className='text-right font-medium'>A</th>
                        <th className='text-right font-medium'>B</th>
                      </tr>
                    </thead>
                    <tbody>
                      {active.ends.map((mark) => (
                        <tr key={mark.run + mark.end} className='border-b border-hairline'>
                          <th scope='row' className='py-1 font-normal'>
                            Run {mark.run + 1} · {mark.end}
                          </th>
                          {[mark.a, mark.b].map((mm, i) => (
                            <td key={i} className='text-right'>
                              {mm > 0 && mm < 0.001 ? '<0.001' : surfaceMm.format(mm)} mm
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
            {active.passes ? (
              active.passes.map((pass, index) => (
                <div key={pass.seam.id} className='mt-3 border-t border-hairline pt-2'>
                  <h4 className='mb-2 font-semibold [overflow-wrap:anywhere]'>
                    {active.combined
                      ? 'Run ' +
                        (index + 1) +
                        ' · ' +
                        seamLabel(firstMeasuredPiece(pass, 'a')) +
                        ' ↔ ' +
                        seamLabel(firstMeasuredPiece(pass, 'b'))
                      : 'Layer ' + (index + 1) + ' of ' + active.passes!.length}
                  </h4>
                  <NotchSectionDetails
                    entry={pass}
                    label={seamLabel}
                    limit={limit}
                    unit={unit}
                    onMatch={onMatchNotches}
                    onWalk={onWalk}
                  />
                </div>
              ))
            ) : (
              <NotchSectionDetails
                entry={active}
                label={seamLabel}
                limit={limit}
                unit={unit}
                fit={fitAssembly}
                onMatch={onMatchNotches}
                onWalk={onWalk}
              />
            )}
            {(!active.passes || active.combined) && (
              <EdgeDistances fixture={fitAssembly} seam={active.seam} label={seamLabel} />
            )}
            {(step || sizeRange || sleeveCap || shoulderBalance) && (
              <div className='mt-2 flex flex-wrap items-center justify-between gap-2'>
                {step && (
                  <span className='text-labelColor tabular-nums' data-seam-step>
                    {step}
                  </span>
                )}
                {sizeRange && (
                  <Button
                    type='button'
                    size='xs'
                    variant='underline'
                    className='min-h-8'
                    onClick={sizeRange.onBack}
                  >
                    Back to size range
                  </Button>
                )}
                {sleeveCap && (
                  <Button
                    ref={sleeveCap.ref}
                    type='button'
                    size='xs'
                    variant='secondary'
                    className='min-h-8'
                    onClick={() => sleeveCap.open(active.seam)}
                  >
                    Sleeve cap ease
                  </Button>
                )}
                {shoulderBalance && (
                  <Button
                    ref={shoulderBalance.ref}
                    type='button'
                    size='xs'
                    variant='secondary'
                    className='min-h-8'
                    onClick={() => shoulderBalance.open(active.seam)}
                  >
                    Shoulder balance
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {active && valid && (
        <footer className={canvasPanelFooterClass}>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            aria-label='Fit seam'
            className='flex! items-center justify-center gap-2'
            onClick={() => onFit(active.seam.id)}
          >
            <FitPatternIcon /> Fit seam
          </Button>
        </footer>
      )}
      {!active && !repairs.preview && sleeveCap && (
        <footer className={canvasPanelFooterClass}>
          <Button
            ref={sleeveCap.ref}
            type='button'
            size='xs'
            variant='secondary'
            className='min-h-8'
            onClick={() => sleeveCap.open()}
          >
            Sleeve cap ease
          </Button>
        </footer>
      )}
    </CanvasBottomPanel>
  );
}

function UnpairedNotches({ entry }: { entry: SeamLengthDiagnostic }) {
  const { positions, notches } = entry;
  if (!positions || !notches) return null;
  const side = notches.countA ? 'a' : 'b';
  const marks = positions[side];
  if (!marks?.length) return <p>Check notches on side {side.toUpperCase()}.</p>;
  const distance = (mm: number | undefined) => {
    if (mm === undefined || mm < 0) return 'Check';
    return (mm > 0 && mm < 0.01 ? '<0.01' : number(mm)) + ' mm';
  };
  return (
    <table aria-label='Unpaired notches' className='w-full border-collapse text-left tabular-nums'>
      <thead className='border-y border-hairline text-labelColor'>
        <tr>
          <th scope='col' className='py-1 font-medium'>
            Unpaired notch
          </th>
          <th scope='col' className='text-right font-medium'>
            From start
          </th>
          {marks.length > 1 && (
            <th scope='col' className='text-right font-medium'>
              From previous
            </th>
          )}
          <th scope='col' className='text-right font-medium'>
            To end
          </th>
        </tr>
      </thead>
      <tbody>
        {marks.map((mm, i) => {
          const previous = marks[i - 1];
          const directed = positions.directed?.[side === 'a' ? 0 : 1]?.[i];
          return (
            <tr key={i} className='border-b border-hairline'>
              <th scope='row' className='py-1 font-normal'>
                {side.toUpperCase()}
                {i + 1}
                {directed && '*'}
                {mm === 0 ? ' · Start' : mm === entry[side] ? ' · End' : ''}
              </th>
              <td className='text-right'>{distance(mm)}</td>
              {marks.length > 1 && (
                <td className='text-right'>
                  {!i ? (
                    <EmptyCell />
                  ) : (
                    distance(mm !== undefined && previous !== undefined ? mm - previous : undefined)
                  )}
                </td>
              )}
              <td className='text-right'>
                {distance(mm !== undefined ? entry[side] - mm : undefined)}
              </td>
            </tr>
          );
        })}
        {positions.directed && (
          <tr>
            <td colSpan={marks.length > 1 ? 4 : 3} className='pt-1 text-labelColor'>
              * Along the notch direction.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function NotchLandings({
  readings,
  mark,
}: {
  readings: NonNullable<ReturnType<typeof notchLandings>>;
  mark?: 'a' | 'b';
}) {
  const maximum = Math.max(...readings.map((r) => Math.abs(r.offset)));
  const mm = (value: number) => (value < 0.005 ? '< 0.01' : number(value));
  return (
    <section className='min-w-0 tabular-nums'>
      <h4 className='py-1'>Notch alignment · {mm(maximum)} mm max offset</h4>
      <p className='my-1 text-labelColor'>
        Distances from the start in mm. Follow {mark === 'b' ? 'the A join' : 'each A notch'} across
        the planned stitches to B.
      </p>
      <table aria-label='Notch alignment' className='w-full border-collapse text-right'>
        <thead className='border-y border-hairline text-labelColor'>
          <tr>
            <th scope='col' className='py-1 text-left font-medium'>
              No.
            </th>
            <th scope='col' className='font-medium'>
              A {mark === 'b' ? 'join' : 'notch'}
            </th>
            <th scope='col' className='font-medium'>
              B {mark === 'a' ? 'join' : 'notch'}
            </th>
            <th scope='col' className='font-medium'>
              A on B
            </th>
            <th scope='col' className='font-medium'>
              Offset
            </th>
          </tr>
        </thead>
        <tbody>
          {readings.map(({ a, b, onB, offset }, i) => (
            <tr key={i} className='border-b border-hairline'>
              <th scope='row' className='py-1 text-left font-normal'>
                {i + 1}
              </th>
              <td>{number(a)}</td>
              <td>{number(b)}</td>
              <td>{number(onB)}</td>
              <td>
                {Math.abs(offset) < 0.005
                  ? mm(Math.abs(offset))
                  : (offset < 0 ? '−' : '+') + number(Math.abs(offset))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className='mt-1 text-labelColor'>− before the B notch · + past it</p>
    </section>
  );
}

function NotchSectionDetails({
  entry,
  start = entry,
  label,
  limit,
  unit,
  onMatch,
  onWalk,
  fit,
}: {
  start?: SeamLengthDiagnostic;
  fit?: ShirtFixture;
  entry: SeamLengthDiagnostic;
  label: (id: string) => string;
  limit: number;
  unit: SeamLengthUnit;
  onMatch: (id: string, reverse: boolean) => void;
  onWalk: (seam: ShirtSeam) => void;
}) {
  const { seam, notches } = entry;
  const landings = useMemo(() => fit && notchLandings(fit, entry), [entry, fit]);
  const aligned = landings && fit?.seams.some((s) => s.id === seam.id && s.notchPlan);
  const needsReview = hasNotchWarning(entry, unit, limit);
  const reverse =
    needsReview &&
    Boolean(notches?.opposite?.length) &&
    notches!.opposite!.every((part) => !sewingDifferenceOutsideTolerance(part, unit, limit));
  const accept =
    !needsReview && Boolean(notches?.sections?.length) && !seam.notchSections && !seam.proportional;
  const { positions } = entry;
  const compact = Boolean(landings || positions);
  const sideName = (id: string, extra = 0) => {
    if (!extra) return label(id);
    return positions ? extra + 1 + ' spans' : label(id) + ' +' + extra;
  };
  const sideA = sideName(firstMeasuredPiece(start, 'a'), seam.sideATail?.length);
  const sideB = sideName(firstMeasuredPiece(start, 'b'), seam.sideBTail?.length);
  const details = [
    ...(entry.referenceSections?.map((part, i) => ({
      ...part,
      label: i ? 'Join → end' : 'Start → join',
    })) ?? []),
    ...(notches?.sections?.map((part, i, sections) => ({
      ...part,
      label:
        (i === 0 ? 'Start' : 'Notch ' + i) +
        ' → ' +
        (i === sections.length - 1 ? 'End' : 'Notch ' + (i + 1)),
    })) ?? []),
  ];
  const delta = unit === 'mm' ? entry.differenceMm : entry.differencePercent;
  const outside = sewingDifferenceOutsideTolerance(entry, unit, limit);
  const planned =
    entry.ratio !== 1 || notches?.sections?.some(({ easeMm }) => easeMm !== undefined);

  return (
    <section
      aria-label='Stitch line measurements'
      className={compact ? 'grid gap-1.5' : 'grid gap-3'}
    >
      <dl
        className='grid min-w-0 gap-1.5 text-control tabular-nums'
        aria-label={'Stitch lengths for ' + seam.name}
      >
        {(
          [
            ['A', sideA, entry.a],
            ['B', sideB, entry.b],
          ] as const
        ).map(([side, name, length]) => (
          <div key={side} className='flex items-baseline justify-between gap-2'>
            <dt className='min-w-0 [overflow-wrap:anywhere]'>
              <span className='text-labelColor'>{side} · </span>
              {name}
            </dt>
            <dd className='shrink-0'>{number(length)} mm</dd>
          </div>
        ))}
        <div
          className={
            'flex flex-wrap items-baseline justify-between gap-1 border-t border-hairline pt-1.5 font-semibold' +
            (outside ? ' text-error' : '')
          }
        >
          <dt>
            {planned ? 'From target' : 'Difference'}
            <span className='sr-only'>{planned ? ' (B minus target)' : ' (B minus A)'}</span>
          </dt>
          <dd>{outside ? warningDelta(delta, unit, limit) : signedDelta(delta, unit)}</dd>
        </div>
      </dl>
      {outside && (
        <p className='text-error' role='status'>
          Outside tolerance
        </p>
      )}
      {(Boolean(notches?.sections?.length) || entry.ratio !== 1) && (
        <p className='text-labelColor'>
          {notches?.sections?.length
            ? aligned && positions?.joins.length
              ? 'notch on join'
              : aligned
                ? 'notches aligned'
                : landings && seam.notchSections
                  ? 'notches share stitch'
                  : landings
                    ? 'marks in order'
                    : positions
                      ? 'notches only'
                      : 'between notches'
            : null}
          {entry.ratio !== 1 && ' Compared with the planned length (' + number(entry.ratio) + '×).'}
        </p>
      )}
      {notches?.message && (
        <p role='alert'>
          {notches.message}
          {notches.countA !== notches.countB &&
            ' (A ' + notches.countA + ', B ' + notches.countB + ')'}
        </p>
      )}
      {!seam.joinedPlyOf &&
        !seam.intervalOf &&
        ((notches?.sections?.length ?? 0) > 1 || seam.sectionEase?.length) && (
          <div className='flex flex-wrap items-start gap-x-3 gap-y-1'>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              className='uppercase'
              onClick={() => onWalk(seam)}
            >
              Walk seam
            </Button>
            {landings && <NotchLandings readings={landings} />}
          </div>
        )}
      {landings && entry.referenceSections && (
        <NotchLandings readings={landings} mark={entry.references?.find((r) => r.split)?.side} />
      )}
      {details.length > 0 && (
        <div className='min-w-0 overflow-x-auto'>
          <table
            aria-label={'Stitch sections for ' + seam.name}
            className='w-full border-collapse text-left tabular-nums'
          >
            <thead className='border-y border-hairline text-labelColor'>
              <tr>
                <th scope='col' className='py-2 pr-2 font-medium'>
                  Section
                </th>
                <th scope='col' className='px-1 text-right font-medium'>
                  A (mm)
                </th>
                <th scope='col' className='px-1 text-right font-medium'>
                  B (mm)
                </th>
                <th scope='col' className='pl-1 text-right font-medium'>
                  Δ ({unit})
                </th>
              </tr>
            </thead>
            <tbody>
              {details.map((part) => {
                const out = sewingDifferenceOutsideTolerance(part, unit, limit);
                const delta = unit === 'mm' ? part.differenceMm : part.differencePercent;
                return (
                  <tr key={part.label} className='border-b border-hairline'>
                    <th
                      scope='row'
                      className={compact ? 'py-1 pr-2 font-normal' : 'py-2 pr-2 font-normal'}
                    >
                      {part.label}
                    </th>
                    <td className='whitespace-nowrap px-1 text-right'>{number(part.a)}</td>
                    <td className='whitespace-nowrap px-1 text-right'>{number(part.b)}</td>
                    <td
                      className={'pl-1 text-right ' + (out ? 'font-semibold' : 'text-labelColor')}
                    >
                      {out ? warningDelta(delta, unit, limit) : signedDelta(delta, unit)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {entry.references && (
        <table aria-label='Control marks' className='w-full border-collapse text-left tabular-nums'>
          <thead className='border-y border-hairline text-labelColor'>
            <tr>
              <th scope='col' className='py-1 font-medium'>
                Mark
              </th>
              <th scope='col' className='font-medium'>
                Reference
              </th>
              <th scope='col' className='text-right font-medium'>
                From start
              </th>
              <th scope='col' className='text-right font-medium'>
                Offset
              </th>
            </tr>
          </thead>
          <tbody>
            {entry.references.map(({ at, side, kind, offset }, i) => (
              <tr key={i} className='border-b border-hairline'>
                <th scope='row' className='py-1 font-normal'>
                  {side.toUpperCase()}
                  {entry.references!.slice(0, i + 1).filter((r) => r.side === side).length}
                </th>
                <td>
                  {
                    {
                      line: 'DXF line',
                      corner: 'Edge end',
                      opening: 'Opening join',
                      join: 'Opposite join',
                    }[kind]
                  }
                </td>
                <td className='text-right'>{number(at)} mm</td>
                <td className='text-right'>{number(offset)} mm</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {positions && !positions.joins.length && !entry.references && (
        <UnpairedNotches entry={entry} />
      )}
      {positions && positions.joins.length > 0 && (
        <table
          aria-label='Stitch positions'
          className='w-full border-collapse text-left tabular-nums'
        >
          <thead className='border-y border-hairline text-labelColor'>
            <tr>
              <th scope='col' className='py-1 pr-2 font-medium'>
                Stitch positions · mm from start
              </th>
              <th scope='col' className='px-1 text-right font-medium'>
                A
              </th>
              <th scope='col' className='pl-1 text-right font-medium'>
                B
              </th>
            </tr>
          </thead>
          <tbody>
            {positions.joins.map((join, i) => (
              <tr key={i} className='border-b border-hairline'>
                <th scope='row' className='py-1 pr-2 font-normal [overflow-wrap:anywhere]'>
                  Join {join.side.toUpperCase()} · {label(join.from)} → {label(join.to)}
                </th>
                <td className='px-1 text-right'>{number(join.a)}</td>
                <td className='pl-1 text-right'>{number(join.b)}</td>
              </tr>
            ))}
            <tr className='bg-pageBg'>
              <th scope='row' className='py-1 pr-2 font-normal'>
                Notches
              </th>
              {[positions.a, positions.b].map((marks, i) => (
                <td key={i} className={i ? 'pl-1 text-right' : 'px-1 text-right'}>
                  {marks
                    ? marks
                        .map((mm, j) =>
                          mm === undefined
                            ? '?'
                            : number(mm) + (positions.directed?.[i]?.[j] ? '*' : ''),
                        )
                        .join(' · ') || <EmptyCell />
                    : 'Check marks'}
                </td>
              ))}
            </tr>
            {positions.directed && (
              <tr>
                <td colSpan={3} className='pt-1 text-labelColor'>
                  * Notch direction only
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {reverse && (
        <p>
          {notches?.canReverse
            ? 'These notches match in the opposite direction.'
            : 'These notches match in the opposite direction. Review the adjoining seams before reversing.'}
        </p>
      )}
      {!seam.joinedPlyOf && !seam.zipper && ((reverse && notches?.canReverse) || accept) && (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          className='w-full'
          onClick={() => onMatch(seam.id, reverse)}
        >
          {reverse ? 'Reverse and match notches' : 'Use notch pairs'}
        </Button>
      )}
    </section>
  );
}

function SeamLengthRepairActions({
  spans,
  stitchLines,
  preview,
  previewError,
  onPreview,
  onApply,
}: SeamLengthRepairs) {
  const span =
    preview &&
    preview.kind !== 'stitch' &&
    spans.find(({ pieceId, kind }) => pieceId === preview.pieceId && kind === preview.kind);
  const neckline = span && span.kind === 'neckline';
  const armholeMarks = span && span.kind === 'armhole-marks';
  const stitch =
    preview?.kind === 'stitch' && stitchLines.find(({ pieceId }) => pieceId === preview.pieceId);
  const actionClass = 'h-auto min-h-7 justify-start! whitespace-normal px-2 py-1 text-left';
  return (
    <section
      aria-label='Sewing repairs'
      className='grid gap-2 border-y border-hairline py-2 text-micro'
    >
      {span ? (
        <div className='grid gap-1'>
          <Text component='h3' size='micro' className='font-semibold'>
            {span.label} ·{' '}
            {neckline
              ? 'Align neckline joins'
              : armholeMarks
                ? 'Update armhole notches'
                : 'Reconnect cap'}
          </Text>
          <p>
            {neckline
              ? 'Align the three seams at the shoulder notches and keep the centre notch pair.'
              : armholeMarks
                ? 'Remove two projected marks from the old seam layout. Keep the sewn spans and their matching notches.'
                : 'Reconnect ' + span.seams.length + ' seams at the original notches.'}
          </p>
          {!armholeMarks && (
            <p className='tabular-nums text-labelColor'>
              {neckline ? 'Largest difference' : 'Largest section difference'}{' '}
              {number(span.worstBefore)} → {number(span.worstAfter)} mm
            </p>
          )}
        </div>
      ) : stitch && preview?.kind === 'stitch' ? (
        <fieldset className='grid gap-1'>
          <legend className='font-semibold'>Stitch line · {stitch.label}</legend>
          {stitch.choices.map(({ label }, option) => (
            <label key={label} className='flex min-h-7 cursor-pointer items-start gap-2 px-1 py-1'>
              <Input
                type='radio'
                name='seam-length-stitch-line'
                checked={preview.option === option}
                onChange={() => onPreview({ ...preview, option })}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <>
          {stitchLines
            .filter(({ choices }) => choices.length)
            .map(({ pieceId, label }) => (
              <Button
                key={pieceId}
                type='button'
                size='xs'
                variant='secondary'
                className={actionClass}
                onClick={() => onPreview({ kind: 'stitch', pieceId, option: 0 })}
              >
                Choose stitch line · {label}
              </Button>
            ))}
          {spans.map(({ pieceId, label, kind }) => (
            <Button
              key={kind + pieceId}
              type='button'
              size='xs'
              variant='secondary'
              className={actionClass}
              onClick={() => onPreview({ kind, pieceId })}
            >
              {kind === 'neckline'
                ? 'Align neckline joins'
                : kind === 'armhole-marks'
                  ? 'Update armhole notches'
                  : 'Reconnect cap'}{' '}
              · {label}
            </Button>
          ))}
        </>
      )}
      {previewError && <p role='alert'>{previewError}</p>}
      {(span || stitch) && (
        <div className='cad-panel-actions flex flex-wrap gap-2'>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className={actionClass}
            onClick={() => onPreview()}
          >
            Cancel
          </Button>
          <Button
            type='button'
            size='xs'
            variant='main'
            className={actionClass}
            disabled={Boolean(previewError)}
            onClick={onApply}
          >
            {span
              ? neckline
                ? 'Apply neckline repair'
                : armholeMarks
                  ? 'Update notches'
                  : 'Apply cap repair'
              : 'Use stitch line'}
          </Button>
        </div>
      )}
    </section>
  );
}
