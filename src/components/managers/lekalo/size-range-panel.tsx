import { ChestRangeReview } from './grading/chest-range-review';
import type { ChestSeries } from './grading/chest-range';
import { seamChanges } from './grading/seam-report';
import { useEffect, useRef, useState } from 'react';
import { lengthResult, pieceTitle, seamTitle } from './grading/seam-board';
import { seamChains } from './seam-chain';
import {
  CheckboxCommon,
  InfoCircledIcon,
  Pencil1Icon,
  ResetIcon,
  Input,
  Button,
  Close,
  Select,
  ChevronDownIcon,
  DataTable,
  EmptyCell,
} from 'ui';
import { chestShares, blockedChestShare } from './grading/chest-review';
import assembly from './assembly.json';
import { gradeNumber } from './grading/rules';
import { ChestDesk, type ChestDrawing } from './grading/chest-drawing';
import {
  CanvasBottomPanel,
  defaultCanvasPanelHeight,
  canvasPanelBodyClass,
  canvasPanelHeaderClass,
  canvasPanelFooterClass,
} from './canvas-bottom-panel';
import type { checkShirtSize, ShirtSizeRangeEdits } from './size-range';

export type SizeRangeRow = {
  size: string;
  chestMm: number;
  fixture?: Parameters<typeof pieceTitle>[0];
  drawing?: ChestDrawing;
  panels: { pieceId: string; width: number; protection?: string }[];
  measured?: { pieceId: string; width: number }[];
  projectedMm?: number;
  checks: ReturnType<typeof checkShirtSize>;
  previousChecks?: ReturnType<typeof checkShirtSize>;
};
export type SizeRangeChange = { size: string; delta: number; independent: boolean };
const format = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const value = (n: number) => format.format(n);
const field = 'tabular-nums';
const action = 'min-h-8';

export function SizeRangePanel({
  rows,
  series,
  baseSize,
  saved,
  initial,
  ready,
  preview,
  error,
  expanded,
  onExpanded,
  onClear,
  onPreview,
  onApply,
  onClose,
  onOpenSeam,
  onFit,
}: {
  rows: readonly SizeRangeRow[];
  series?: ChestSeries;
  baseSize: string;
  saved: ShirtSizeRangeEdits;
  initial?: { delta: number; frontShare: number; only?: string };
  ready: boolean;
  preview: boolean;
  error?: string;
  expanded?: string;
  onExpanded: (size: string | undefined) => void;
  onClear: () => void;
  onPreview: (entries: readonly SizeRangeChange[], frontShare: number) => void;
  onApply: () => void;
  onClose: () => void;
  onOpenSeam: (size: string, seamId: string) => void;
  onFit: () => void;
}) {
  const only = initial?.only;
  const [reviewRange, setReviewRange] = useState(false);
  const [mode, setMode] = useState('add');
  const compactDefault = 23;
  const [hoveredSeam, setHoveredSeam] = useState<string>();
  const [mark, setMark] = useState<string>();
  const [hoverMark, setHoverMark] = useState<string>();
  const currentMark = hoverMark ?? mark;
  function resetMark() {
    setMark(undefined);
    setHoverMark(undefined);
    setHoveredSeam(undefined);
  }
  function readingProps(key: string) {
    return {
      'data-chest-reading': key,
      'data-active': currentMark === key || undefined,
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse') setHoverMark(key);
      },
      onPointerLeave: () => setHoverMark(undefined),
      onClick: () => setMark((prev) => (prev === key ? undefined : key)),
    };
  }
  function readingButton(key: string, title: string) {
    return (
      <Button
        type='button'
        variant='surface'
        className='w-full text-left'
        aria-pressed={mark === key}
        aria-label={'Highlight ' + title}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) setHoverMark(key);
        }}
        onBlur={() => setHoverMark(undefined)}
      >
        {title}
      </Button>
    );
  }
  const [showNotes, setShowNotes] = useState(false);
  const [pickedSide, setPickedSide] = useState('');
  const [expandedSeam, setExpandedSeam] = useState<string>();
  const expandedDefault = 50;
  const [height, setHeight] = useState(only ? compactDefault : 54);
  const [expandedHeight, setExpandedHeight] = useState<number>();
  const [detail, setDetail] = useState<'split' | 'seams'>();
  function reveal(next: 'split' | 'seams') {
    resetMark();
    setShowNotes(false);
    setDetail(detail === next ? undefined : next);
    if (next === 'seams') {
      setExpandedSeam(undefined);
      setShowAll(false);
      setShowPrevious(false);
    }
  }
  const [delta, setDelta] = useState(String(Number((initial?.delta ?? 0).toFixed(2))));
  const [share, setShare] = useState(String(initial?.frontShare ?? 50));
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [shared, setShared] = useState<Record<string, boolean>>({});
  const [readingSize, setReadingSize] = useState<string>();
  const [heldSize, setHeldSize] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const [showPrevious, setShowPrevious] = useState(false);
  const deltaInput = useRef<HTMLInputElement>(null);
  const overrideInput = useRef<HTMLInputElement>(null);
  const apply = useRef<HTMLButtonElement>(null);
  const backToSizes = useRef<HTMLButtonElement>(null);
  const returnToRow = useRef<HTMLButtonElement | null>(null);
  const rangeBody = useRef<HTMLDivElement>(null);
  useEffect(() => deltaInput.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (editing) overrideInput.current?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    if (preview) {
      setEditing(undefined);
      setHeldSize(undefined);
      apply.current?.focus({ preventScroll: true });
    }
  }, [preview]);
  useEffect(() => {
    if (rangeBody.current) rangeBody.current.scrollTop = 0;
    if (expanded) backToSizes.current?.focus({ preventScroll: true });
    else if (returnToRow.current) {
      returnToRow.current.focus({ preventScroll: true });
      returnToRow.current.scrollIntoView({ block: 'nearest' });
      returnToRow.current = null;
    }
  }, [expanded]);
  const checked = (size: string) =>
    only ? size === only : selection[size] ?? !saved[size]?.independent;
  const entry = gradeNumber(delta);
  const individual = rows.find((row) => row.size === only);
  const change =
    entry === undefined || (only && entry < 0)
      ? NaN
      : !only || mode === 'add'
        ? entry
        : mode === 'reduce'
          ? -entry
          : entry > 0 && individual
            ? entry - individual.chestMm
            : NaN;
  const changes = rows
    .filter(({ size }) => checked(size))
    .map(({ size }) => ({
      size,
      delta: overrides[size] === undefined ? change : gradeNumber(overrides[size]) ?? NaN,
      independent:
        !!only ||
        overrides[size] !== undefined ||
        (!shared[size] && Boolean(saved[size]?.independent)),
    }));
  const shareValue = gradeNumber(share) ?? NaN;
  const fraction = shareValue >= 0 && shareValue <= 100;
  const conflicts = changes.flatMap(({ size, delta }) => {
    const row = rows.find((r) => r.size === size);
    if (!row || !fraction || !Number.isFinite(delta) || Math.abs(delta) < 0.02) return [];
    const conflict = blockedChestShare(row.panels, delta, shareValue);
    return conflict ? [{ size, ...conflict }] : [];
  });
  const valid =
    ready &&
    conflicts.length === 0 &&
    shareValue >= 0 &&
    shareValue <= 100 &&
    changes.length > 0 &&
    changes.every(({ delta }) => Number.isFinite(delta)) &&
    changes.some(({ delta }) => Math.abs(delta) >= 0.02);
  const splitSize = readingSize ?? editing ?? heldSize;
  const splitChange = splitSize ? changes.find((item) => item.size === splitSize)?.delta : change;
  const shownSplit =
    fraction && splitChange !== undefined && Number.isFinite(splitChange)
      ? chestShares(splitChange, shareValue)
      : undefined;
  const selected = individual ?? rows.find(({ size }) => size === expanded);
  const selectedChange = changes.find(({ size }) => size === selected?.size)?.delta;
  const split =
    fraction && selectedChange !== undefined && Number.isFinite(selectedChange)
      ? chestShares(selectedChange, shareValue)
      : undefined;
  const signed = (n: number) => (Math.abs(n) < 0.005 ? '0' : (n > 0 ? '+' : '') + value(n));
  const affected = (row: SizeRangeRow) =>
    row.checks.filter(({ lengthIssue, notchIssue }) => lengthIssue || notchIssue);
  const panelName = (id: string) =>
    selected?.drawing?.panels.find((p) => p.pieceId === id)?.name ??
    (selected?.fixture ? pieceTitle(selected.fixture, id) : id);
  const previous = new Map(selected?.previousChecks?.map((c) => [c.seam.id, c]));
  const impact = seamChanges(
    selected?.checks ?? [],
    selected?.previousChecks,
    assembly.patternViews.sideSeams,
  );
  const relevant = only ? impact.relevant : selected ? affected(selected) : [];
  const unrelated = impact.other;
  const previousVisible = only && showPrevious && unrelated.length > 0;
  const visibleChecks = showAll ? impact.rows : previousVisible ? unrelated : relevant;
  const sharedChange = (size: string) => {
    const next = { ...overrides };
    delete next[size];
    setOverrides(next);
    setShared({ ...shared, [size]: true });
    setHeldSize(undefined);
    setSelection({ ...selection, [size]: true });
    setEditing(undefined);
    onClear();
  };

  const breakdown = selected && split && (
    <section
      aria-label={'Chest breakdown ' + selected.size}
      className='grid gap-2 border-y border-hairline py-2 tabular-nums'
    >
      <div className='flex flex-wrap justify-between gap-2'>
        <b>
          {!selectedChange ? 'Current' : selected.measured ? 'Measured' : 'Planned'} ·{' '}
          {selected.size}
        </b>
        {!only && <span>Half chest {value(selected.chestMm)} mm</span>}
        {selectedChange ? (
          <span>
            {selected.measured ? 'After' : 'Planned'}{' '}
            {value(selected.projectedMm ?? selected.chestMm + selectedChange)} mm
          </span>
        ) : (
          <span>{value(selected.chestMm)} mm</span>
        )}
      </div>
      {!!selectedChange && (
        <span>
          Front {signed(split.front)} mm · Back {signed(split.back)} mm
        </span>
      )}
      <DataTable className='grade-chest-values'>
        <thead>
          <tr>
            <th scope='col'>Width · mm</th>
            <th scope='col'>{selectedChange ? 'Before' : 'Current'}</th>
            {!!selectedChange && (
              <>
                <th scope='col'>{selected.measured ? 'After' : 'Planned'}</th>
                <th scope='col'>Change</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {selected.panels.map((part, i) => {
            const after = selected.measured?.[i]?.width ?? part.width + split.widths[i];
            const title = panelName(part.pieceId);
            return (
              <tr key={part.pieceId} {...(only ? readingProps(part.pieceId) : {})}>
                <td>
                  {only ? readingButton(part.pieceId, title) : title}
                  {part.protection ? ' · ' + part.protection : ''}
                </td>
                <td>{value(part.width)}</td>
                {!!selectedChange && (
                  <>
                    <td className='font-semibold'>{value(after)}</td>
                    <td>{signed(after - part.width)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </DataTable>
      <p className='text-labelColor'>
        Half the sum of both fronts and the full back. Shoulders and placket stay fixed.
      </p>
    </section>
  );
  const sideSeams = relevant.filter((row) => assembly.patternViews.sideSeams.includes(row.seam.id));
  const selectedCheck =
    detail === 'seams'
      ? visibleChecks.find((row) => row.seam.id === hoveredSeam) ??
        visibleChecks.find((row) => row.seam.id === expandedSeam) ??
        visibleChecks.find((row) => row.seam.id === pickedSide) ??
        visibleChecks[0]
      : undefined;
  const shownSeam = selectedCheck?.seam;
  const markedSide =
    shownSeam && currentMark?.startsWith(shownSeam.id + '/')
      ? Number(currentMark.slice(shownSeam.id.length + 1))
      : undefined;
  const filters = [
    {
      key: 'changes',
      title: relevant.length === sideSeams.length ? 'Side seams' : 'Affected seams',
      count: relevant.length,
    },
    ...(unrelated.length
      ? [
          {
            key: 'previous',
            title: preview ? 'Unchanged issues' : 'Other issues',
            count: unrelated.length,
          },
        ]
      : []),
    { key: 'all', title: 'All seams', count: impact.rows.length },
  ];
  const filterKey = showAll ? 'all' : previousVisible ? 'previous' : 'changes';
  const filterLabel = (item: (typeof filters)[number]) => item.title + ' (' + item.count + ')';
  const seamFilter = (
    <label className='grade-chest-toggle relative inline-flex min-h-8 items-center gap-2 [@media(any-pointer:coarse)]:min-h-11'>
      <span aria-hidden>{filterLabel(filters.find((f) => f.key === filterKey) ?? filters[0])}</span>
      <ChevronDownIcon width={14} height={14} aria-hidden />
      <Select
        native
        className='absolute inset-0 w-full cursor-pointer appearance-none border-0 p-0 opacity-0'
        aria-label='Seams to show'
        value={filterKey}
        onChange={(e) => {
          resetMark();
          setShowAll(e.target.value === 'all');
          setShowPrevious(e.target.value === 'previous');
          setExpandedSeam(undefined);
        }}
      >
        {filters.map((item) => (
          <option key={item.key} value={item.key}>
            {filterLabel(item)}
          </option>
        ))}
      </Select>
    </label>
  );
  const onlyNotchIssues =
    !only &&
    !showAll &&
    visibleChecks.length > 0 &&
    visibleChecks.every((row) => row.notchIssue && !row.lengthIssue);
  const currentSeam =
    only && expandedSeam ? visibleChecks.find((row) => row.seam.id === expandedSeam) : undefined;
  const checks = selected && (
    <section
      aria-label={'Seams and notches in ' + selected.size}
      className='grid min-w-0 content-start gap-1'
    >
      {!only && (
        <div className='flex flex-wrap items-center justify-between gap-1 border-b border-hairline pb-1'>
          <h3 className='font-semibold'>
            {showAll ? 'All seams' : onlyNotchIssues ? 'Check notches' : 'Checks'} (
            {visibleChecks.length})
          </h3>
          <Button
            type='button'
            size='sm'
            variant='surface'
            aria-pressed={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? 'Show only issues' : 'Show all seams'}
          </Button>
        </div>
      )}
      {impact.lost.map((item) => (
        <p role='alert' key={item.seam.id}>
          {item.seam.name} · Seam no longer linked. Check the pattern.
        </p>
      ))}
      {!showAll && !visibleChecks.length && !impact.lost.length && (
        <p>No issues in the checked seams.</p>
      )}
      <ul className='divide-y divide-hairline'>
        {(currentSeam ? [currentSeam] : visibleChecks).map(
          ({
            seam,
            lengths,
            report,
            lengthIssue,
            notchCount,
            notchIssue,
            manualPairs,
            pleatIntakeMm,
          }) => {
            const prior = previous.get(seam.id)?.lengths;
            const names = seamChains(seam).map((chain) =>
              [...new Set(chain.map((s) => panelName(s.pieceId)))].join(' + '),
            );
            const open = expandedSeam === seam.id;
            const side = sideSeams.some((row) => row.seam.id === seam.id);
            const state = impact.state.get(seam.id);
            const summary = lengths ? lengthResult(names, lengths[0], lengths[1]) : 'Not measured';
            return (
              <li
                key={seam.id}
                className='min-w-0'
                onPointerEnter={(event) => {
                  if (only && event.pointerType === 'mouse') setHoveredSeam(seam.id);
                }}
                onPointerLeave={() => setHoveredSeam(undefined)}
              >
                <Button
                  type='button'
                  variant='surface'
                  aria-expanded={open}
                  aria-label={only ? seam.name + ' · ' + summary : undefined}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(':focus-visible')) setHoveredSeam(seam.id);
                  }}
                  onBlur={() => setHoveredSeam(undefined)}
                  className='grade-chest-seam-row grid w-full items-center gap-3 px-1.5 text-left hover:bg-pageBg focus-visible:bg-pageBg'
                  onClick={() => {
                    resetMark();
                    if (side) setPickedSide(seam.id);
                    setExpandedSeam(open ? undefined : seam.id);
                  }}
                >
                  <strong>{seamTitle(seam)}</strong>
                  <span className='min-w-0 text-right'>
                    {lengths && Math.abs(lengths[0] - lengths[1]) >= 0.005 ? (
                      <>
                        {names[Number(lengths[1] > lengths[0])]} longer by{' '}
                        <b className='ml-2 whitespace-nowrap text-highlightColor'>
                          {Math.abs(lengths[1] - lengths[0]).toFixed(2)} mm
                        </b>
                      </>
                    ) : (
                      summary
                    )}
                    {state && state !== 'Changed' && <span className='ml-2'>{state}</span>}
                    {!onlyNotchIssues && (notchIssue || lengthIssue) && (
                      <span className='ml-2 inline-block text-error'>
                        {notchIssue ? 'Check notches' : 'Check length'}
                      </span>
                    )}
                  </span>
                  <ChevronDownIcon
                    width={14}
                    height={14}
                    aria-hidden
                    className={open ? 'rotate-180' : undefined}
                  />
                </Button>
                {open && (
                  <div className='grid min-w-0 gap-2 pb-2'>
                    {lengths && (
                      <div className='grid min-w-0 gap-2 tabular-nums'>
                        <DataTable className='grade-chest-values'>
                          <thead>
                            <tr>
                              <th scope='col'>
                                {seam.stitchOn === 'cut' ? 'Cut' : 'Stitching'} · mm
                              </th>
                              {prior && <th scope='col'>Before</th>}
                              <th scope='col'>{prior ? 'After' : 'Length'}</th>
                              {prior && <th scope='col'>Change</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {names.map((name, i) => {
                              const key = seam.id + '/' + i;
                              return (
                                <tr key={key} {...(only ? readingProps(key) : {})}>
                                  <td>{only ? readingButton(key, name) : name}</td>
                                  {prior && <td>{prior[i].toFixed(2)}</td>}
                                  <td className='font-semibold'>{lengths[i].toFixed(2)}</td>
                                  {prior && <td>{signed(lengths[i] - prior[i])}</td>}
                                </tr>
                              );
                            })}
                          </tbody>
                        </DataTable>
                        {!only && report.source === 'No target' && (
                          <span className='text-labelColor'>Ease not set</span>
                        )}
                        {lengthIssue && report.deviation !== undefined && (
                          <span className='text-error'>
                            Outside target by {value(Math.abs(report.deviation))} mm
                          </span>
                        )}
                      </div>
                    )}
                    {pleatIntakeMm !== undefined ? (
                      <p>Pleat intake {value(pleatIntakeMm)} mm</p>
                    ) : manualPairs !== undefined ? (
                      <p>
                        {manualPairs === 0
                          ? 'Ends confirmed'
                          : manualPairs + (manualPairs === 1 ? ' manual pair' : ' manual pairs')}
                      </p>
                    ) : (
                      !notchIssue && notchCount > 0 && <p>{notchCount} paired notches</p>
                    )}
                    {notchIssue && <p className='text-error'>{notchIssue}</p>}
                    {(!only || !preview) && (
                      <Button
                        type='button'
                        size='sm'
                        variant='surface'
                        className='w-fit underline'
                        aria-label={'Open ' + seam.name + ' in size ' + selected.size}
                        onClick={() => onOpenSeam(selected.size, seam.id)}
                      >
                        Open seam
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          },
        )}
      </ul>
    </section>
  );
  const commitButton = preview ? (
    <Button
      key='apply'
      ref={apply}
      type='button'
      size='xs'
      variant='main'
      className={action}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        onApply();
      }}
    >
      {only ? 'Apply to ' + only : 'Apply to selected sizes'}
    </Button>
  ) : (
    <Button
      key='preview'
      type='submit'
      size='xs'
      variant='main'
      className={action}
      disabled={!valid}
    >
      Preview changes
    </Button>
  );
  const distribution = (
    <label className='grid min-w-0 gap-1'>
      Front share (%)
      <Input
        inputMode='decimal'
        className={field}
        value={share}
        onChange={(event) => {
          setShare(event.currentTarget.value);
          onClear();
        }}
      />
    </label>
  );
  const messages = (
    <>
      {!ready && !error && <p role='status'>Loading graded patterns…</p>}
      {!fraction && share && <p role='alert'>Enter a front share between 0 and 100%.</p>}
      {conflicts.map(({ size, blocked, residual }) => (
        <p role='alert' key={size} className='text-error'>
          {size} · {blocked.map((p) => panelName(p.pieceId) + ' · ' + p.protection).join(', ')} ·
          Unallocated {signed(residual)} mm. Change the split
          {only ? '.' : ' or deselect this size.'}
        </p>
      ))}
    </>
  );
  if (only) {
    if (series && reviewRange) {
      return (
        <ChestRangeReview
          series={series}
          share={shareValue}
          saved={saved}
          preview={preview ? individual?.drawing?.fixture : undefined}
          initial={only}
          onBack={() => setReviewRange(false)}
        />
      );
    }
    const total =
      individual && split && selectedChange !== undefined
        ? individual.projectedMm ?? individual.chestMm + selectedChange
        : undefined;
    const issues = relevant.length;
    const updated = total !== undefined && total > 0 && Math.abs(change) >= 0.02;
    return (
      <ChestDesk
        size={only}
        base={baseSize}
        seam={shownSeam}
        hideLegend={detail === 'seams' && !showNotes}
        marking={detail === 'split' ? currentMark : undefined}
        onInspect={detail === 'split' ? setHoverMark : undefined}
        side={markedSide}
        checked={selectedCheck}
        otherSeam={!!shownSeam && !sideSeams.some((row) => row.seam.id === shownSeam.id)}
        drawing={individual?.drawing}
        onClose={onClose}
      >
        <CanvasBottomPanel
          id='lekalo-size-range'
          label='Size range'
          resizeLabel='Size range panel height'
          compactDetail={
            detail === 'seams' && !showNotes && (visibleChecks.length <= 2 || !!currentSeam)
          }
          height={
            detail
              ? expandedHeight ?? (detail === 'seams' ? defaultCanvasPanelHeight : expandedDefault)
              : height
          }
          minHeight={detail ? 30 : 18}
          resetHeight={
            detail === 'seams'
              ? defaultCanvasPanelHeight
              : detail
                ? expandedDefault
                : compactDefault
          }
          onHeight={detail ? setExpandedHeight : setHeight}
          onClose={onClose}
          className='min-h-40'
        >
          <form
            className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
            onSubmit={(event) => {
              event.preventDefault();
              if (valid && !preview) onPreview(changes, shareValue);
            }}
          >
            <div
              className={
                'mx-auto w-full px-2 py-2 sm:px-4 text-textBaseSize tabular-nums ' +
                (detail === 'seams' ? 'max-w-3xl' : 'max-w-5xl')
              }
            >
              {detail === 'seams' && (
                <div className='flex flex-wrap items-center gap-x-4 gap-y-1 px-1.5 pb-2'>
                  <Button
                    type='button'
                    variant='surface'
                    aria-label='Back to half chest'
                    className='grade-chest-toggle flex items-center gap-1 font-semibold'
                    onClick={() => reveal('seams')}
                  >
                    <ChevronDownIcon width={14} height={14} className='rotate-90' aria-hidden />
                    Half chest
                  </Button>
                  {seamFilter}
                  <Button
                    type='button'
                    variant='surface'
                    aria-label='Seam information'
                    className='ml-auto grid min-w-8 place-items-center text-labelColor hover:text-textColor'
                    aria-expanded={showNotes}
                    onClick={() => setShowNotes(!showNotes)}
                  >
                    <InfoCircledIcon width={16} height={16} aria-hidden />
                  </Button>
                  {preview && commitButton}
                  {showNotes && (
                    <div className='w-full py-2 text-labelColor'>
                      {selectedCheck?.report.source === 'No target' && (
                        <p>Ease not set. The difference compares the two lengths.</p>
                      )}
                      <p>{only} only · Separate cut · Spec unchanged</p>
                    </div>
                  )}
                </div>
              )}
              <div hidden={detail === 'seams'}>
                <div className='flex flex-wrap items-center gap-2 sm:gap-4'>
                  <div className='flex items-center gap-1'>
                    <Select
                      native
                      aria-label='Half chest action'
                      className='w-auto'
                      value={mode}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (next === 'target' || mode === 'target') setDelta('');
                        setMode(next);
                        onClear();
                      }}
                    >
                      <option value='add'>Add</option>
                      <option value='reduce'>Reduce</option>
                      <option value='target'>Target</option>
                    </Select>
                    <Button
                      type='button'
                      size='sm'
                      variant='secondary'
                      aria-label='Decrease chest value'
                      onClick={() => {
                        setDelta(String(Math.max(0, (entry ?? 0) - 1)));
                        onClear();
                      }}
                    >
                      −
                    </Button>
                    <Input
                      ref={deltaInput}
                      aria-label={
                        mode === 'target' ? 'Half chest target (mm)' : 'Half chest change (mm)'
                      }
                      inputMode='decimal'
                      className='w-20 text-center text-small'
                      value={delta}
                      onFocus={(e) => e.target.select()}
                      onChange={(event) => {
                        setDelta(event.currentTarget.value);
                        onClear();
                      }}
                    />
                    <Button
                      type='button'
                      size='sm'
                      variant='secondary'
                      aria-label='Increase chest value'
                      onClick={() => {
                        setDelta(String((entry ?? 0) + 1));
                        onClear();
                      }}
                    >
                      +
                    </Button>
                    <span className='text-labelColor'>mm</span>
                  </div>
                  {individual && (
                    <output className='flex items-center gap-4' aria-label='Half chest result'>
                      <span className='grid gap-0.5'>
                        <span className='text-control text-labelColor'>
                          {updated ? 'Before' : 'Half chest'}
                        </span>
                        <span className='text-small'>{value(individual.chestMm)} mm</span>
                      </span>
                      {updated && (
                        <span className='grid gap-0.5'>
                          <span className='text-control text-labelColor'>
                            {individual.measured ? 'After' : 'Planned'}
                          </span>
                          <b className='text-small text-highlightColor'>{value(total)} mm</b>
                        </span>
                      )}
                    </output>
                  )}
                  <div className='ml-auto flex items-center gap-2'>
                    <Button
                      type='button'
                      size='sm'
                      variant='surface'
                      aria-label='Back to grading'
                      className='hover:underline focus-visible:underline'
                      onClick={onClose}
                    >
                      Cancel
                    </Button>
                    {detail !== 'seams' && commitButton}
                  </div>
                </div>
                <div className='mt-2 flex flex-wrap items-center gap-x-3 border-t border-hairline'>
                  <Button
                    type='button'
                    variant='surface'
                    className='grade-chest-toggle flex items-center gap-2 lowercase'
                    aria-label='Width distribution'
                    aria-expanded={detail === 'split'}
                    onClick={() => reveal('split')}
                  >
                    {fraction
                      ? 'Front ' + value(shareValue) + '% · Back ' + value(100 - shareValue) + '%'
                      : 'Distribution'}
                    <ChevronDownIcon
                      width={14}
                      height={14}
                      aria-hidden
                      className={detail === 'split' ? 'rotate-180' : undefined}
                    />
                  </Button>
                  {individual && (
                    <Button
                      type='button'
                      variant='surface'
                      className='grade-chest-toggle flex items-center gap-2 lowercase'
                      aria-label='Check seams'
                      onClick={() => reveal('seams')}
                    >
                      Check seams ({issues})
                      <ChevronDownIcon width={14} height={14} aria-hidden className='-rotate-90' />
                    </Button>
                  )}
                  {series && individual?.drawing && (
                    <Button
                      type='button'
                      variant='surface'
                      className='grade-chest-toggle flex items-center gap-2 lowercase'
                      aria-label='Check range'
                      disabled={!preview && change !== 0}
                      onClick={() => {
                        resetMark();
                        setReviewRange(true);
                      }}
                    >
                      Check range
                      <ChevronDownIcon width={14} height={14} aria-hidden className='-rotate-90' />
                    </Button>
                  )}
                  {preview && individual?.measured && (
                    <Button
                      type='button'
                      variant='surface'
                      className='grade-chest-toggle flex items-center gap-2 lowercase'
                      aria-label='Compare fit before applying'
                      onClick={onFit}
                    >
                      check fit
                      <ChevronDownIcon width={14} height={14} aria-hidden className='-rotate-90' />
                    </Button>
                  )}
                  <span className='ml-auto text-labelColor'>
                    {only} only · Separate cut · Spec unchanged
                  </span>
                </div>
              </div>
              {messages}
              {error && (
                <p role='alert' className='text-error'>
                  {error}
                </p>
              )}
              {detail === 'split' && (
                <div className='grid gap-3 pt-3 sm:grid-cols-[1fr_3fr] items-start'>
                  {distribution}
                  {breakdown}
                </div>
              )}
              {detail === 'seams' && <div className='border-t border-hairline'>{checks}</div>}
            </div>
          </form>
        </CanvasBottomPanel>
      </ChestDesk>
    );
  }
  return (
    <CanvasBottomPanel
      resetHeight={54}
      id='lekalo-size-range'
      label='Size range'
      resizeLabel='Size range panel height'
      height={height}
      onHeight={setHeight}
      onClose={onClose}
      className='@container/sizes'
    >
      <form
        className='flex min-h-0 flex-1 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !preview) onPreview(changes, shareValue);
        }}
      >
        <header className={canvasPanelHeaderClass}>
          <div className='flex min-w-0 flex-wrap items-center gap-x-4'>
            {selected && (
              <Button
                type='button'
                ref={backToSizes}
                variant='surface'
                size='sm'
                className='flex items-center gap-1'
                onClick={() => onExpanded(undefined)}
              >
                <ChevronDownIcon className='rotate-90' width={14} height={14} aria-hidden />
                Back to sizes
              </Button>
            )}
            <h2 className='text-small font-semibold'>Half chest · {selected?.size ?? 'mm'}</h2>
            {!selected && <span className='text-micro text-labelColor'>Base {baseSize}</span>}
          </div>
          <Close
            type='button'
            className='cad-panel-close'
            aria-label='Close size range'
            onClick={onClose}
          />
        </header>
        <div className={canvasPanelBodyClass} ref={rangeBody}>
          <div hidden={!!selected}>
            <section
              aria-label='Adjust half chest across sizes'
              className='mx-auto grid max-w-5xl min-w-0 items-start gap-3 text-small @min-[46rem]/sizes:grid-cols-[minmax(12rem,1fr)_3fr] @min-[46rem]/sizes:gap-6'
            >
              <div className='grid grid-cols-2 items-end gap-3 @min-[46rem]/sizes:grid-cols-1'>
                <label className='grid min-w-0 gap-1'>
                  Shared change (mm)
                  <Input
                    aria-label='Half chest change (mm)'
                    ref={deltaInput}
                    inputMode='decimal'
                    className={field}
                    value={delta}
                    onChange={(event) => {
                      setDelta(event.currentTarget.value);
                      onClear();
                    }}
                  />
                </label>
                {distribution}
                {shownSplit && !!splitChange && (
                  <div
                    data-range-share={splitSize ?? 'shared'}
                    className='col-span-full flex flex-wrap justify-between gap-2 text-labelColor tabular-nums'
                  >
                    <b className={splitSize ? 'text-highlightColor' : ''}>
                      {splitSize ?? 'Shared'}
                    </b>
                    <span>Front {signed(shownSplit.front)} mm</span>
                    <span>Back {signed(shownSplit.back)} mm</span>
                  </div>
                )}
                <div className='col-span-full empty:hidden'>{messages}</div>
              </div>
              {rows.length > 0 && (
                <DataTable className='grade-range-sizes' hoverRows>
                  <thead>
                    <tr>
                      <th scope='col'>Size</th>
                      <th scope='col'>{preview ? 'Before' : 'Current'}</th>
                      <th scope='col'>Change</th>
                      <th scope='col'>{preview ? 'After' : 'Planned'}</th>
                      <th scope='col'>Seams</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const { size, chestMm, projectedMm } = row;
                      const count = affected(row).length;
                      const custom = overrides[size];
                      const independent =
                        custom !== undefined || (saved[size]?.independent && !shared[size]);
                      const deltaMm = changes.find((c) => c.size === size)?.delta;
                      const adjusted = deltaMm !== undefined && Number.isFinite(deltaMm);
                      const result = preview
                        ? projectedMm ??
                          (adjusted && Math.abs(deltaMm) < 0.02 ? chestMm : undefined)
                        : adjusted && fraction && !conflicts.some((c) => c.size === size)
                          ? chestMm + deltaMm
                          : undefined;
                      const amount = adjusted ? signed(deltaMm) : '—';
                      return (
                        <tr
                          key={size}
                          data-range-size={size}
                          data-active={expanded === size || heldSize === size || undefined}
                          onPointerEnter={(event) => {
                            if (event.pointerType === 'mouse') setReadingSize(size);
                          }}
                          onPointerLeave={() => setReadingSize(undefined)}
                          onFocus={(event) => {
                            if (event.target.matches(':focus-visible')) setReadingSize(size);
                          }}
                          onBlur={() => setReadingSize(undefined)}
                        >
                          <td>
                            <label className='inline-flex min-h-8 min-w-11 cursor-pointer items-center gap-2 font-semibold [@media(any-pointer:coarse)]:min-h-11'>
                              <CheckboxCommon
                                checked={checked(size)}
                                aria-label={'Apply to size ' + size}
                                onChange={(nextChecked) => {
                                  setSelection({ ...selection, [size]: nextChecked });
                                  if (!nextChecked && heldSize === size) setHeldSize(undefined);
                                  onClear();
                                }}
                              />
                              {size}
                            </label>
                          </td>
                          <td>{value(chestMm)}</td>
                          <td>
                            {size === baseSize ? (
                              <span className='inline-block pr-5'>{amount}</span>
                            ) : editing === size ? (
                              <div className='flex justify-end items-center'>
                                <Input
                                  ref={overrideInput}
                                  type='text'
                                  inputMode='decimal'
                                  className='max-w-16 min-w-0 text-right tabular-nums'
                                  aria-label={size + ' change (mm)'}
                                  value={custom ?? delta}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape' || e.key === 'Enter') {
                                      e.stopPropagation();
                                      e.preventDefault();
                                      setEditing(undefined);
                                    }
                                  }}
                                  onChange={(event) => {
                                    setSelection({ ...selection, [size]: true });
                                    setOverrides({
                                      ...overrides,
                                      [size]: event.currentTarget.value,
                                    });
                                    onClear();
                                  }}
                                />
                                <Button
                                  type='button'
                                  size='sm'
                                  variant='surface'
                                  aria-label='Use shared change'
                                  title='Use shared change'
                                  onClick={() => sharedChange(size)}
                                >
                                  <ResetIcon aria-hidden width={14} height={14} />
                                </Button>
                              </div>
                            ) : (
                              <Button
                                type='button'
                                size='sm'
                                variant='surface'
                                aria-label={'Adjust only ' + size}
                                title={
                                  independent
                                    ? 'Separate change for ' + size
                                    : 'Adjust only ' + size
                                }
                                className={
                                  'ml-auto flex items-center justify-end gap-1.5 tabular-nums ' +
                                  (independent ? 'text-highlightColor' : '')
                                }
                                onClick={() => {
                                  setEditing(size);
                                  setHeldSize(size);
                                }}
                              >
                                {independent && !checked(size)
                                  ? custom !== undefined
                                    ? 'Custom'
                                    : 'Saved'
                                  : amount}
                                <Pencil1Icon width={14} height={14} aria-hidden />
                              </Button>
                            )}
                          </td>
                          <td
                            className={
                              preview && result !== undefined
                                ? 'font-semibold text-highlightColor'
                                : ''
                            }
                          >
                            {result !== undefined ? (
                              <Button
                                type='button'
                                size='sm'
                                variant='surface'
                                aria-label={
                                  'Show width split for ' + size + ' · ' + value(result) + ' mm'
                                }
                                aria-pressed={heldSize === size}
                                onClick={() => {
                                  setEditing(undefined);
                                  setHeldSize(heldSize === size ? undefined : size);
                                }}
                                className={
                                  'ml-auto tabular-nums ' +
                                  (preview ? 'font-semibold text-highlightColor' : '')
                                }
                              >
                                {value(result)}
                              </Button>
                            ) : (
                              <EmptyCell />
                            )}
                          </td>
                          <td>
                            <Button
                              type='button'
                              size='sm'
                              variant='surface'
                              aria-label={'Check seams and notches in size ' + size}
                              aria-expanded={expanded === size}
                              className='ml-auto flex items-center justify-end gap-1.5'
                              onClick={(event) => {
                                returnToRow.current = event.currentTarget;
                                setExpandedSeam(undefined);
                                onExpanded(size);
                                setShowAll(false);
                              }}
                            >
                              {count ? count + ' to check' : 'Pass'}
                              <ChevronDownIcon
                                width={14}
                                height={14}
                                aria-hidden
                                className={expanded === size ? 'rotate-180' : undefined}
                              />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTable>
              )}
            </section>
          </div>
          {selected && (
            <div className='mx-auto grid max-w-5xl items-start gap-3 text-small @min-[46rem]/sizes:grid-cols-2 @min-[46rem]/sizes:gap-6'>
              {breakdown}
              {checks}
            </div>
          )}
        </div>
        {error && (
          <p role='alert' className='px-3 py-1 text-small text-error'>
            {error}
          </p>
        )}
        <footer className={canvasPanelFooterClass}>
          <Button
            type='button'
            size='xs'
            variant='secondary'
            className={action}
            disabled={!ready || preview}
            onClick={onFit}
          >
            Compare 3D fits
          </Button>
          {commitButton}
        </footer>
      </form>
    </CanvasBottomPanel>
  );
}
