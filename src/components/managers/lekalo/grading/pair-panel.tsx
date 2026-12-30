import { samePieceEdges } from './edge-names';
import { EaseReading, easeReading } from './ease-reading';
import { gradeRun, gridLabel } from './height-grid';
import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { gradeArtwork } from './layers';
import { markOverlay } from './marks';
import { Button, EmptyCell, Input, Select, DataTable, ChevronRightIcon, ViewSwitch } from 'ui';
import type { GradeArtwork, ShirtFixture } from '../fixture';
import { bboxOf } from 'lib/grade-map/geom';
import { PiecePreview, preparePreview } from './piece-preview';
import { inspectionHints } from './inspection-hints';
import {
  defaultSeamLengthLimits,
  seamLengthDiagnostics,
  type SeamLengthUnit,
} from '../seam-length-check';
import type { PieceGrading } from './operations';
import type { FitEntry, LoadGradeSize } from './comparison';
import { gradeScene, type GradeScene, type GradePreview } from './view';
import { seamReport } from './seam-report';
import { pairReadings, pieceSeams, pairStatus, type PairReading } from './pairs';
import { signed } from './panels';
import { seamChains } from '../seam-chain';
import {
  SeamBoard,
  SeamPaper,
  pieceTitle,
  ZoomSeam,
  lengthResult,
  sideTitle,
  seamTitle,
  millimetres,
} from './seam-board';
import { SeamThumbnail } from './fit-seam-checks';
import { depthSide } from './armhole-depth';
import { edgeHistory } from './edge-history';
import { GradeEdgeEditor, type EdgeSession } from './offset-panel';
import { seamEdges, type BeginOffset } from './seam-offset';
import { gradeNumber } from './rules';
import { walkMaterial, type WalkLocation } from './walk-anchor';
import type { WalkFocus } from './walk-point';
import { makeGradeWalk, GradeSeamWalk, type GradeWalk } from './walk';
import { pleatIntakes } from './walk-model';

export const initialReview = {
  seam: '',
  unit: 'mm' as SeamLengthUnit,
  limits: defaultSeamLengthLimits,
  problems: false,
  open: false,
  follow: '',
  returnLens: false,
  lensFocus: undefined as WalkFocus | undefined,
  walk: '',
  walkView: { joined: false, zoom: false },
  localStitching: '',
  progress: 0,
  location: undefined as WalkLocation | undefined,
};
export type ReviewState = typeof initialReview;

export function useGradePairs(
  fixture: ShirtFixture,
  model: PieceGrading | undefined,
  scene: GradeScene | undefined,
  draft: GradePreview | undefined,
  review: ReviewState,
  loadSize?: LoadGradeSize,
  inspectHeight?: string,
) {
  const enabled = review.open || !!review.follow;
  const seams = useMemo(
    () => (enabled && model ? pieceSeams(fixture, model.sheet.pieceId) : []),
    [enabled, model, fixture],
  );
  const seam = seams.find((s) => s.id === review.seam) ?? (!review.seam ? seams[0] : undefined);
  const source = useMemo(() => {
    if (!loadSize || !seams.length || !model) return;
    const sheet = model.sheet;
    const keys = sheet.sizes.filter(
      (size) =>
        size !== fixture.projection.sizeToken &&
        fixture.sizeOptions.includes(size) &&
        !sheet.heightGrid?.cells.some((c) => c.key === size) &&
        !sheet.omitted?.includes(size) &&
        !sheet.rows.some((r) => r.size === size && r.sourceSize && r.sourceSize !== size),
    );
    if (keys.length) return { keys, loadSize, fixture };
  }, [fixture, loadSize, model, seams.length]);
  const [loaded, setLoaded] = useState<{ source: typeof source; entries: Map<string, FitEntry> }>();
  useEffect(() => {
    if (!source) {
      setLoaded(undefined);
      return;
    }
    let cancelled = false;
    const entries = new Map<string, FitEntry>();
    async function read(index: number) {
      if (cancelled || !source) return;
      const size = source.keys[index];
      try {
        entries.set(size, await source.loadSize(size));
      } catch {
        entries.set(size, { size, fixture: source.fixture, issue: 'Review size assembly' });
      }
      if (cancelled) return;
      if (index + 1 < source.keys.length) window.setTimeout(() => void read(index + 1), 0);
      else setLoaded({ source, entries });
    }
    const timer = window.setTimeout(() => void read(0), 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source]);
  const assemblies = loaded?.source === source ? loaded?.entries : undefined;
  const diagnostic = useMemo(() => {
    const cache = new WeakMap<ShirtFixture, ReturnType<typeof seamLengthDiagnostics>>();
    return (source: ShirtFixture) => {
      let result = cache.get(source);
      if (!result) {
        result = seamLengthDiagnostics(source);
        cache.set(source, result);
      }
      return result.measured.find((d) => d.seam.id === seam?.id);
    };
  }, [seam]);
  const request = useMemo(
    () =>
      model && scene && seam && (!source || assemblies)
        ? () =>
            pairReadings(
              fixture,
              model,
              scene,
              seam,
              draft,
              diagnostic,
              undefined,
              assemblies,
              inspectHeight,
            )
        : undefined,
    [fixture, model, scene, seam, draft, diagnostic, source, assemblies, inspectHeight],
  );
  const [last, setLast] = useState<{ request: typeof request; rows: PairReading[] }>();
  useEffect(() => {
    if (!request) {
      setLast(undefined);
      return;
    }
    const task = window.setTimeout(() => setLast({ request, rows: request() }), 40);
    return () => window.clearTimeout(task);
  }, [request]);
  const rows =
    last && last.request === request
      ? last.rows.map((r) =>
          r.stitchingPreview && r.stitchingPreview.localStitching === review.localStitching
            ? r.stitchingPreview
            : r,
        )
      : undefined;
  const limit = gradeNumber(review.limits[review.unit]);
  return {
    fixture,
    scene,
    series: scene?.series,
    piece: model?.sheet.pieceId ?? '',
    seams,
    seam,
    assemblies,
    rows,
    limit,
    status: (row: PairReading) => pairStatus(row, review.unit, limit),
    caption: (row: PairReading) => {
      return seam
        ? seamTitle(seam) +
            ' · ' +
            (row.notchIssue
              ? 'Check notches'
              : row.a !== undefined && row.b !== undefined
                ? millimetres(Math.abs(row.b - row.a))
                : 'Review')
        : 'Seams';
    },
  };
}
export type ReviewScroll = { top: number; left: number };
export function pairLabel(row: PairReading, unit: SeamLengthUnit) {
  const difference = unit === 'mm' ? row.differenceMm : row.differencePercent;
  return difference === undefined ? row.reason ?? 'Not checked' : signed(difference) + ' ' + unit;
}

// A base-size seam is not a measurement of a missing partner.
function SelectedCuts({
  scene,
  active,
  art,
  fixture,
  partner,
}: {
  scene: GradeScene;
  active: string;
  art?: GradeArtwork;
  fixture: ShirtFixture;
  partner?: PairReading['partnerCut'];
}) {
  const cut = scene.rows.get(active)?.ring.outline;
  const drawings = useMemo(() => {
    if (!cut) return [];
    const pieces = [preparePreview(scene.sheet.pieceId, cut, art)];
    if (partner) {
      const { model, outline } = partner;
      const { pieceId, projectSize, base, marks } = model.sheet;
      const raw = gradeArtwork(fixture, pieceId, projectSize ?? base);
      const applied = marks?.length ? markOverlay(gradeScene(model), raw) : undefined;
      const features = (applied?.artwork ?? raw).get(active);
      pieces.push(preparePreview(pieceId, outline, features));
    }
    // Equal scale, independent hints. Two different pattern pieces do not
    // necessarily have corresponding edges, even if the vertex counts agree.
    return pieces.map((drawing) => ({
      drawing,
      box: bboxOf(drawing.cut),
      owner: pieceTitle(fixture, drawing.id) + ' · ' + gridLabel(scene.sheet, active),
      hints: inspectionHints([drawing], [[]], '')[0].boundaries,
    }));
  }, [scene, cut, active, art, fixture, partner]);
  if (!drawings.length) return null;
  return (
    <div className='seam-board'>
      <SeamPaper
        parts={drawings.map(({ box }) => ({ outline: box, seam: box }))}
        title={gridLabel(scene.sheet, active)}
        identity={JSON.stringify(drawings.map((p) => p.drawing.id))}
        readings={(index, order, shift) => (
          <strong
            key={drawings[index].drawing.id}
            className='seam-panel relative text-center'
            style={{ order, left: shift }}
          >
            {drawings[index].owner}
          </strong>
        )}
      >
        {({ placed }) =>
          drawings.map(({ drawing, owner, hints }, index) => (
            <g
              key={drawing.id}
              data-cut-preview={drawing.id}
              transform={'translate(' + placed[index].x + ' ' + placed[index].y + ')'}
              role='img'
              aria-label={owner}
            >
              <PiecePreview drawing={drawing} owner={owner} boundaries={hints} />
            </g>
          ))
        }
      </SeamPaper>
    </div>
  );
}

export function GradeSeamReview({
  artwork,
  openHeights,
  book,
  navigation,
  beginOffset,
  onOffset,
  match,
  pathMismatch,
  walk,
  walkProgress,
  data,
  state,
  active,
  disabled,
  onChange,
  onSelect,
  onBack,
  onLens,
  onMeasurements,
  position,
}: {
  artwork?: ReadonlyMap<string, GradeArtwork>;
  openHeights?: (target: NonNullable<PairReading['missingHeight']>) => void;
  navigation: React.ReactNode;
  book: import('./edge-measure').EdgeBook;
  beginOffset?: BeginOffset;
  onOffset: (open: boolean) => void;
  match?: { saved: boolean; open: () => void };
  pathMismatch?: { side: string; length: number; sewn: number };
  walk?: GradeWalk;
  walkProgress?: number;
  data: ReturnType<typeof useGradePairs>;
  state: ReviewState;
  active: string;
  disabled: boolean;
  onChange: (s: ReviewState) => void;
  onSelect: (s: string) => void;
  onBack: () => void;
  onLens: () => void;
  onMeasurements: () => void;
  position: MutableRefObject<ReviewScroll | undefined>;
}) {
  const { fixture, seams, seam, rows, limit, status, series } = data;
  const label = (size: string) => (series ? gridLabel(series, size) : size);
  const lane = series?.heightGrid ? gradeRun(series, active).keys : undefined;
  const comparingHeights = lane && series?.gridAxis === 'height';

  const { problems, unit, limits } = state;
  const [list, setList] = useState(false);
  const [expanded, setExpanded] = useState(!!position.current);
  const restoreTable = useCallback(
    (table: HTMLDivElement | null) => {
      if (table && position.current) table.scrollTo(position.current.left, position.current.top);
    },
    [position],
  );
  const [zoom, setZoom] = useState(false);
  const [flat, setFlat] = useState(false);
  const row = rows?.find((r) => r.size === active);
  const report = row && seamReport(row, unit, limit);
  const source = row?.walkSource;
  const pleat = row?.pleat;
  const foldedLength = pleat?.side === 0 ? row?.a : row?.b;
  const foldedPlan = useMemo(() => (row?.pleat ? makeGradeWalk(row)?.plan : undefined), [row]);
  const armSide = useMemo(
    () => (source && seam ? depthSide(source, seam.id, (id) => seamEdges(source, id)) : undefined),
    [source, seam],
  );
  const [offset, setOffset] = useState<EdgeSession>();
  const [failure, setFailure] = useState('');
  useEffect(() => () => onOffset(false), [onOffset]);
  useEffect(() => setFailure(''), [source, seam]);
  const [tools, setTools] = useState(false);
  const sides = row?.diagnostic?.sides;
  // A shared stop has no side of its own. Use the same first matching
  // piece as Move Edge until a gesture explicitly chooses a side.
  const walkAxis =
    state.location?.axis ??
    (sides?.findIndex((side) => side.some((s) => s.pieceId === data.piece)) === 1 ? 'b' : 'a');
  const edgeNames = seam && samePieceEdges(source ?? fixture, row?.diagnostic?.seam ?? seam);
  const names =
    edgeNames ??
    (sides ?? (seam ? seamChains(seam) : [])).map((chain) => sideTitle(source ?? fixture, chain));
  const change = (next: Partial<ReviewState>) => onChange({ ...state, ...next });
  const selectSeam = (id: string) => {
    setZoom(false);
    setFlat(false);
    setList(false);
    change({ seam: id, walk: '', localStitching: '', location: undefined });
  };
  const trouble = limit === undefined || limit < 0;
  const settings = (
    <div className='seam-tools'>
      <Button
        size='sm'
        type='button'
        variant={problems ? 'main' : 'secondary'}
        aria-pressed={problems}
        disabled={disabled}
        onClick={() => change({ problems: !problems })}
      >
        ISSUES
      </Button>
      <div className='flex flex-wrap items-center gap-2'>
        <label className='flex items-center gap-2'>
          Tolerance ±
          <Input
            className='w-16'
            aria-label='Seam tolerance'
            inputMode='decimal'
            disabled={disabled}
            aria-invalid={trouble}
            value={limits[unit]}
            onChange={(e) => change({ limits: { ...limits, [unit]: e.target.value } })}
          />
        </label>
        <Select
          native
          className='w-16'
          aria-label='Seam tolerance unit'
          value={unit}
          disabled={disabled}
          onChange={(e) => change({ unit: e.target.value as SeamLengthUnit })}
        >
          <option value='mm'>mm</option>
          <option value='%'>%</option>
        </Select>
      </div>
      {trouble && (
        <span role='alert' className='text-error'>
          Enter a non-negative tolerance.
        </span>
      )}
    </div>
  );
  const ordered = lane && rows ? lane.flatMap((s) => rows.filter((r) => r.size === s)) : rows;
  const filtered = ordered?.filter((r) => {
    if (!problems || r.size === active) return true;
    const check = seamReport(r, unit, limit);
    return (
      check.notchWarning ||
      check.length === 'OUTSIDE' ||
      (check.length === 'NOT CHECKED' && (check.raw === undefined || r.source !== 'No target'))
    );
  });
  const hasLengths = filtered?.some((r) => r.a !== undefined || r.b !== undefined);
  const result = (r: PairReading) =>
    r.a !== undefined && r.b !== undefined
      ? lengthResult(names, r.a, r.b)
      : r.missingHeight
        ? pieceTitle(fixture, r.missingHeight.piece) +
          (r.missingHeight.setupOnly ? ' needs a height for ' : ' needs a cut for ') +
          label(r.size)
        : r.partnerCut &&
            (r.reason === 'Review updated sewing paths' ||
              r.reason === 'Requires graded sewing paths')
          ? 'Stitching not verified for ' + label(r.size)
          : r.reason ?? 'Unavailable';
  const notice = (r: PairReading) =>
    r.notchIssue
      ? 'Check notches'
      : r.pleat
        ? 'Pleat · ' + millimetres(r.pleat.intakeMm)
        : r.source === 'No target'
          ? r.a !== undefined && r.b !== undefined
            ? 'Ease not set'
            : 'Not checked'
          : status(r);
  const selectSize = (s: string) => {
    setFlat(false);
    if (state.localStitching && s !== active)
      change({ localStitching: '', walk: '', location: undefined });
    onSelect(s);
  };
  const toggle = () => {
    position.current = expanded ? undefined : { top: 0, left: 0 };
    setExpanded(!expanded);
  };
  const saved = match?.saved && !row?.notchIssue;
  function editPair(depth: boolean, location?: WalkLocation) {
    const target = depth ? armSide : seam;
    if (!source || !seam || !target || !beginOffset) return;
    try {
      const edges = seamEdges(source, target.id);
      const initial = location
        ? location.axis === 'a'
          ? 0
          : 1
        : Math.max(
            0,
            edges.findIndex((e) => e.piece === data.piece),
          );
      const plan = beginOffset(
        source,
        edges[initial].piece,
        data.assemblies?.get(active)?.document,
      );
      setFailure('');
      setOffset({
        source,
        seam: target,
        origin: seam,
        depth,
        edges,
        initial,
        plan,
        history: edgeHistory(plan, target.id),
        fromWalk: !!location,
        mark: location && walkMaterial(location),
      });
      if (location) change({ location });
      onOffset(true);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e));
    }
  }
  if (offset)
    return (
      <GradeEdgeEditor
        session={offset}
        unit={unit}
        limit={limit}
        book={book}
        stale={offset.source !== source || offset.origin !== seam || !beginOffset}
        close={() => {
          setOffset(undefined);
          onOffset(false);
        }}
      />
    );
  const overview = row && seam && (
    <>
      <div className='seam-bar'>
        <div className='flex items-center gap-2 min-w-0'>
          <Select
            native
            aria-label='Seam pair'
            className='max-w-60 w-auto font-semibold'
            value={seam.id}
            disabled={disabled}
            onChange={(e) => selectSeam(e.target.value)}
          >
            {seams.map((s) => (
              <option key={s.id} value={s.id}>
                {seamTitle(s)}
              </option>
            ))}
          </Select>
          <Select
            native
            aria-label='Seam size'
            className='max-w-28 w-auto'
            value={active}
            disabled={disabled}
            onChange={(e) => selectSize(e.target.value)}
          >
            {rows?.map((r) => (
              <option key={r.size} value={r.size}>
                {label(r.size)}
              </option>
            ))}
          </Select>
        </div>
        {pleat && (
          <ViewSwitch
            label='Pleat'
            value={flat ? 'flat' : 'sewn'}
            options={[
              { value: 'flat', label: 'Flat' },
              { value: 'sewn', label: 'Pleat folded' },
            ]}
            onChange={(v) => setFlat(v === 'flat')}
          />
        )}
        {sides && <ZoomSeam zoom={zoom} toggle={() => setZoom(!zoom)} />}
      </div>
      {source && sides ? (
        <SeamBoard
          edgeNames={edgeNames}
          fixture={source}
          title={seamTitle(seam)}
          zoom={zoom}
          sides={sides.map((chain, i) => {
            const axis = i ? 'b' : 'a';
            const folded = pleat?.side === i;
            const runs = pleat
              ? flat
                ? [{ pieceId: pleat.input[axis].piece, samples: pleat.input[axis].points }]
                : foldedPlan?.sections.flatMap((s) =>
                    s[axis].map((r) => ({
                      pieceId: r.pieceId,
                      samples: r.stations.map((s) => s.pointMm),
                    })),
                  ) ?? chain
              : chain;
            return {
              runs,
              intakes: folded ? pleatIntakes(pleat) : undefined,
              length: folded && flat ? pleat.flatMm : row[axis],
              note: folded
                ? flat
                  ? 'Before folding'
                  : 'After folding'
                : chain.length > 1
                  ? 'Combined length'
                  : row.line === 'Cut'
                    ? 'Cut edge'
                    : 'Stitching line',
            };
          })}
        />
      ) : data.scene && artwork && data.scene.rows.has(active) ? (
        <SelectedCuts
          scene={data.scene}
          active={active}
          art={artwork.get(active)}
          fixture={fixture}
          partner={row.partnerCut}
        />
      ) : (
        <p className='p-4 flex-1'>{names.join(' · ')}</p>
      )}
      <div className='seam-actions' data-grade-pair={active} aria-live='polite'>
        <div className='min-w-0 flex-1'>
          <strong>
            {row.stitchingPreview
              ? 'Check both stitching lines · ' + label(active)
              : pleat && flat
                ? 'After folding · ' + result(row)
                : result(row)}
          </strong>
          {row.independent && (
            <p className='text-labelColor'>Separate cut · {label(active)} only</p>
          )}
          {pleat && (
            <p>
              {names[pleat.side]} ·{' '}
              {flat && foldedLength !== undefined
                ? millimetres(foldedLength) + ' folded'
                : millimetres(pleat.flatMm) + ' flat'}{' '}
              · {millimetres(pleat.intakeMm)} in pleat
            </p>
          )}
          {pathMismatch ? (
            <p>
              {names[pathMismatch.side === 'A' ? 0 : 1]} · {millimetres(pathMismatch.length)} flat ·{' '}
              {millimetres(pathMismatch.sewn)} sewn. Check the fold before matching.
            </p>
          ) : row.notchIssue ? (
            <p className='text-labelColor'>
              {row.notchCounts && row.notchCounts[0] !== row.notchCounts[1]
                ? row.notchCounts
                    .map(
                      (count, i) =>
                        names[i] +
                        (count
                          ? ' · ' + count + (count === 1 ? ' notch' : ' notches')
                          : ' · no matching notch'),
                    )
                    .join('   /   ')
                : row.notchIssue}
            </p>
          ) : saved ? (
            <p>Notches checked for {label(active)}</p>
          ) : (
            row.diagnostic?.notches?.message && <p>{row.diagnostic.notches.message}</p>
          )}
          {report?.source === 'No target' && report.raw !== undefined && (
            <p className='text-labelColor'>
              {row.localStitching
                ? '2D preview · Ease not set'
                : 'Ease not set · length difference only'}
            </p>
          )}
          {row.target !== undefined && (
            <>
              <EaseReading reading={easeReading(names[1], row.b, row.differenceMm, unit, limit)} />
              <span className='text-labelColor'>
                {row.source}
                {report?.notchWarning && ' · Check notches'}
              </span>
            </>
          )}
          {!source && row.a !== undefined && row.b !== undefined && (
            <p>
              {names[0]} {millimetres(row.a)} · {names[1]} {millimetres(row.b)}
            </p>
          )}
        </div>
        <div className='flex items-center gap-2 flex-wrap'>
          {row.missingHeight && openHeights && (
            <Button
              type='button'
              size='sm'
              variant='secondary'
              disabled={disabled}
              onClick={() => openHeights(row.missingHeight!)}
            >
              <span className='inline-flex items-center gap-1'>
                Open {pieceTitle(fixture, row.missingHeight.piece)}
                <ChevronRightIcon width={16} height={16} aria-hidden />
              </span>
            </Button>
          )}
          {(row.stitchingPreview || row.localStitching) && (
            <Button
              type='button'
              size='sm'
              variant={row.localStitching ? 'surface' : 'main'}
              disabled={disabled}
              onClick={() => {
                setZoom(false);
                change({
                  localStitching: row.stitchingPreview?.localStitching ?? '',
                  walk: '',
                  location: undefined,
                });
              }}
            >
              {row.localStitching ? 'Show cuts' : 'Show stitching'}
            </Button>
          )}
          {source && !row.notchIssue && (
            <Button
              type='button'
              size='sm'
              variant='main'
              aria-label='WALK'
              disabled={disabled}
              onClick={() => {
                setFlat(false);
                setFailure('');
                change({
                  walk: active,
                  walkView: initialReview.walkView,
                  progress: 0,
                  location: undefined,
                });
              }}
            >
              ▶ WALK SEAM
            </Button>
          )}
          {match && (
            <Button
              type='button'
              size='sm'
              disabled={disabled}
              aria-label='Review seam marks'
              variant={saved ? 'secondary' : 'main'}
              onClick={match.open}
            >
              {saved ? 'EDIT MATCH' : 'MATCH NOTCHES'}
            </Button>
          )}
        </div>
      </div>
      {expanded && (
        <>
          {settings}
          <div
            className='seam-table'
            ref={restoreTable}
            onScroll={({ currentTarget }) => {
              if (position.current)
                position.current = { top: currentTarget.scrollTop, left: currentTarget.scrollLeft };
            }}
          >
            <DataTable>
              <thead>
                <tr>
                  <th>{comparingHeights ? 'Height' : 'Size'}</th>
                  {hasLengths ? (
                    <>
                      <th>
                        {names[0]}
                        {pleat?.side === 0 && ' folded'} · mm
                      </th>
                      <th>
                        {names[1]}
                        {pleat?.side === 1 && ' folded'} · mm
                      </th>
                      <th>Difference</th>
                      <th>Check</th>
                    </>
                  ) : (
                    <th className='w-full'>
                      <div className='text-left'>Not checked</div>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered?.map((r) => (
                  <tr
                    key={r.size}
                    data-grade-size-check={r.size}
                    className={active === r.size ? 'bg-pageBg' : ''}
                  >
                    <td>
                      <Button
                        type='button'
                        size='sm'
                        variant={active === r.size ? 'main' : 'secondary'}
                        disabled={disabled}
                        aria-label={'Check size ' + label(r.size)}
                        aria-pressed={active === r.size}
                        onClick={() => selectSize(r.size)}
                      >
                        {label(r.size)}
                      </Button>
                    </td>
                    {r.a === undefined && r.b === undefined ? (
                      <td colSpan={hasLengths ? 4 : 1}>
                        <div className='text-left'>{result(r)}</div>
                      </td>
                    ) : (
                      <>
                        <td>{r.a?.toFixed(2) ?? <EmptyCell />}</td>
                        <td>{r.b?.toFixed(2) ?? <EmptyCell />}</td>
                        <td>{result(r)}</td>
                        <td>
                          {notice(r)}
                          {r.target !== undefined && ' · ' + pairLabel(r, unit)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </div>
        </>
      )}
    </>
  );
  return (
    <div className='grade-review-page' data-seam-desk=''>
      {navigation}
      {walk && walkProgress !== undefined ? (
        <GradeSeamWalk
          sizeLabel={label(walk.row.size)}
          view={state.walkView}
          onView={(walkView) => change({ walkView })}
          beginLevel={
            beginOffset && source && !disabled && !pleat
              ? (piece) => beginOffset(source, piece, data.assemblies?.get(active)?.document)
              : undefined
          }
          onMove={
            beginOffset && source && !disabled && !pleat
              ? () =>
                  editPair(false, {
                    walk,
                    progress: walkProgress,
                    axis: walkAxis,
                  })
              : undefined
          }
          failure={failure}
          walk={walk}
          onClose={() => {
            setFailure('');
            change({ walk: '', location: undefined });
          }}
          onLens={onLens}
          progress={walkProgress}
          unit={unit}
          limit={limit}
          onProgress={(progress, axis) =>
            change({
              progress,
              location: { walk, progress, axis: axis ?? walkAxis },
            })
          }
        />
      ) : list || !seam ? (
        <>
          <div className='seam-bar'>
            <strong>Choose a seam · {pieceTitle(fixture, data.piece)}</strong>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={seam ? () => setList(false) : onBack}
            >
              BACK
            </Button>
          </div>
          <div className='mx-auto w-full max-w-4xl px-4'>
            {!seams.length && <p className='py-4'>No paired seams on this piece.</p>}
            {seams.map((s) => (
              <Button
                type='button'
                variant='surface'
                key={s.id}
                className='seam-choice'
                aria-pressed={seam?.id === s.id}
                onClick={() => selectSeam(s.id)}
              >
                <SeamThumbnail fixture={fixture} seam={s} />
                <div>
                  <strong>{seamTitle(s)}</strong>
                  <p className='text-labelColor'>
                    {(
                      samePieceEdges(fixture, s) ?? seamChains(s).map((c) => sideTitle(fixture, c))
                    ).join(' · ')}
                  </p>
                </div>
                <ChevronRightIcon width={16} height={16} aria-hidden />
              </Button>
            ))}
          </div>
        </>
      ) : (
        <>
          {state.walk === active && rows && (walkProgress === undefined || !walk) && (
            <p className='px-4 py-2 text-error' role='alert'>
              {walk?.message ??
                'The previous point is no longer on this seam. Restart the walk to choose a new point.'}
            </p>
          )}
          {overview || (
            <div role='status' className='flex-1 p-4'>
              Checking seam lengths…
            </div>
          )}
          {failure && (
            <p role='alert' className='text-error px-4 py-2'>
              {failure}
            </p>
          )}
          <div className='seam-tools'>
            {beginOffset && source && seam && (
              <Button
                type='button'
                variant='surface'
                size='sm'
                disabled={disabled || !!pleat}
                onClick={() => editPair(false)}
              >
                MOVE EDGE
              </Button>
            )}
            {armSide && beginOffset && (
              <Button
                type='button'
                variant='surface'
                size='sm'
                disabled={disabled || !!pleat}
                onClick={() => editPair(true)}
              >
                ARMHOLE DEPTH
              </Button>
            )}
            <Button
              type='button'
              size='sm'
              variant='surface'
              aria-expanded={expanded}
              onClick={toggle}
            >
              {comparingHeights
                ? expanded
                  ? 'HIDE HEIGHTS'
                  : 'COMPARE HEIGHTS'
                : expanded
                  ? 'HIDE SIZES'
                  : 'COMPARE SIZES'}
            </Button>
            <Button
              type='button'
              size='sm'
              variant='surface'
              aria-expanded={tools}
              onClick={() => setTools(!tools)}
            >
              TOOLS {tools ? '−' : '+'}
            </Button>
            {tools && (
              <>
                <Button
                  type='button'
                  size='sm'
                  variant='surface'
                  disabled={disabled || !rows}
                  onClick={onLens}
                >
                  TO LENS
                </Button>
                <Button
                  type='button'
                  size='sm'
                  variant='surface'
                  disabled={disabled}
                  onClick={onMeasurements}
                >
                  MEASURES & FIT
                </Button>
                <Button
                  type='button'
                  size='sm'
                  variant='surface'
                  disabled={disabled}
                  onClick={onBack}
                >
                  ‹ LENGTHS
                </Button>
              </>
            )}
            <Button
              type='button'
              size='sm'
              variant='surface'
              disabled={disabled}
              onClick={() => setList(true)}
            >
              ALL SEAMS ›
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
