import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  fitPaper,
  paperBox,
  PaperZoom,
  usePaperGestures,
  type PaperView,
} from './grading/fit-paper';
import * as THREE from 'three';
import { MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1 } from './vendor/components/shared/measurement-surface-fit-map-scale-v1';
import { edgeTitle, pieceTitle } from './grading/seam-board';
import {
  CheckboxCommon,
  Button,
  Close,
  Select,
  Toolbar,
  ConfirmationModal,
  ViewSwitch,
  ChevronDownIcon,
} from 'ui';
import { chestPomId } from './chest-adjustment';
import { inspectionHints } from './grading/inspection-hints';
import { registerFrames, registrationMarks, type Registration } from './grading/paper-registration';
import { PaperPicker } from './grading/paper-picker';
import { frontLandmarks, labelledEdge } from './grading/front-landmarks';
import { LineHints, type HintComparison } from './grading/line-hints';
import { inside } from './grading/containment';
import { fittingLayers, nearbyStitching, type FitLayer } from './grading/fit-readings';
import { FitHistory, patternVersion } from './grading/fit-history';
import { useFitRun, type FitColumn } from './grading/fit-run';
import { useFitBodies, type FitCatalog } from './grading/fit-bodies';
import './grading/fit-review.css';
import { FitSeamChecks, SeamPairDrawing, seamName } from './grading/fit-seam-checks';
import { PiecePreview, piecePreview, stitchingPreview } from './grading/piece-preview';
import { type ModelDisplayedTriangleBodyOwnedInputV1 } from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import { fitShirtSizeForComparison, type SizeFitSnapshot } from './size-range-fitting';
import { checkShirtSize } from './size-range';
import {
  moveOrbit,
  fittingSpan,
  pairedSizes,
  type FitEntry,
  type FitFocus,
  type Orbit,
} from './grading/comparison';
import { evaluateShirtPom, type ShirtPom } from './points-of-measure';

const angles = { Front: 0, Side: Math.PI / 2, Back: Math.PI } as const;
type View = keyof typeof angles;
type Shape = { bodyPositionsM: Float32Array; bodyTriangles: Uint32Array; frameHeightM: number };

export function SizeRangeCompare({
  sizes,
  history: session,
  draft = false,
  body,
  mannequinName,
  catalog,
  options,
  onClose,
  stale,
  poms,
  focus,
}: {
  focus?: FitFocus;
  history?: FitHistory;
  draft?: boolean;
  sizes: readonly FitEntry[];
  stale: boolean;
  poms: readonly ShirtPom[];
  mannequinName: string;
  catalog?: FitCatalog;
  body: ModelDisplayedTriangleBodyOwnedInputV1 | null;
  options: Parameters<typeof fitShirtSizeForComparison>[3];
  onClose: () => void;
}) {
  const [localHistory] = useState(() => new FitHistory());
  const history = session ?? localHistory;
  const [reference, setReference] = useState(history.reference);
  const [versions, setVersions] = useState(!!focus?.visit?.versions);
  const [sequential, setSequential] = useState(
    () => focus?.visit?.sequential ?? window.matchMedia('(any-pointer: coarse)').matches,
  );
  const [strain, setStrain] = useState(focus?.visit?.display === 'strain');
  const [review, setReview] = useState<string | undefined>(focus?.visit?.review);
  const [pickedSeam, pickSeam] = useState<string | undefined>(focus?.visit?.seam);
  const reviewId = useId();
  const reviewTrigger = useRef<HTMLDivElement | null>(null);
  const [running, setRunning] = useState(false);
  const [view, setView] = useState<Orbit>(focus?.visit?.view ?? { yaw: 0, pitch: 0, zoom: 1 });
  const [sizePair, setPair] = useState(() => pairedSizes(sizes));
  const live = reference && sizePair.find((s) => s.size === reference.entry.size);
  const [piece, setPiece] = useState(focus?.visit?.piece ?? focus?.piece ?? '');
  const [showPattern, setShowPattern] = useState(focus?.visit?.display === 'pattern');
  const [selectedPom, setPom] = useState(focus?.visit?.pom ?? focus?.pom ?? '');
  const [pieceWidth, setPieceWidth] = useState(focus?.visit?.pieceWidth ?? false);
  const [allowance, setAllowance] = useState(focus?.visit?.allowance);
  const allowanceId = useId();
  const [paper, setPaper] = useState(focus?.visit?.paper);
  const [alignment, setAlignment] = useState(focus?.visit?.alignment);
  const [picking, setPicking] = useState<{ key: string; first?: number }>();
  const [solo, setSolo] = useState<number | undefined>(() =>
    focus?.visit
      ? focus.visit.solo
      : window.matchMedia('(max-width:639px)').matches
        ? 0
        : undefined,
  );
  function resetFitting() {
    setShowPattern(false);
    setStrain(false);
    setReview(undefined);
  }
  const { bySize, assigned, slots, message, controls } = useFitBodies(
    sizePair,
    catalog,
    body,
    mannequinName,
    options.useDefaultTorso,
    running,
    resetFitting,
    focus?.visit?.mannequins,
  );
  const comparing = draft || !!(versions && live && reference && !bySize);
  const pair = useMemo<FitColumn[]>(
    () =>
      draft
        ? sizePair.map((entry, i) => ({ ...entry, column: i === 0 ? 'Current' : 'Preview' }))
        : comparing && live && reference
          ? [
              { ...reference.entry, column: live.size + ' · Before', reference: true },
              { ...live, column: live.size + ' · After' },
            ]
          : sizePair.map((entry) => ({ ...entry, column: entry.size })),
    [sizePair, comparing, live, reference, draft],
  );
  const paperKey = JSON.stringify([piece, ...pair.map((entry) => entry.column)]);
  const paperView = paper?.key === paperKey ? paper.view : fitPaper;
  const updatePaper = useCallback(
    (edit: (v: PaperView) => PaperView) => {
      setPaper((last) => ({
        key: paperKey,
        view: edit(last?.key === paperKey ? last.view : fitPaper),
      }));
    },
    [paperKey],
  );
  const notices = useMemo(
    () =>
      pair.map(({ fixture, issue }) => {
        if (issue || stale) return [];
        try {
          return checkShirtSize(fixture);
        } catch {
          return undefined;
        }
      }),
    [pair, stale],
  );
  const preparingBody = !bySize && slots[0].preparing;
  const enabled = !!(
    !message &&
    pair.length === 2 &&
    !pair.some((s) => s.issue) &&
    !notices.includes(undefined)
  );
  const {
    source,
    results,
    invalid,
    complete: done,
    changes,
    error: bodyError,
    cancel,
    start,
  } = useFitRun(
    pair,
    history,
    options,
    slots,
    bySize,
    stale,
    enabled,
    sequential,
    running,
    setRunning,
  );
  function toggleVersions(next: boolean) {
    setVersions(next);
    setPaper(undefined);
    setTools(false);
    setReview(undefined);
    setSolo(undefined);
  }
  function keep(s: FitEntry, index: number) {
    history.pin(s, focus, source?.versions[index]);
    setReference(history.reference);
    setTools(false);
  }
  function clear() {
    history.reference = undefined;
    setReference(undefined);
    setVersions(false);
    setPaper(undefined);
    setReview(undefined);
  }
  const optionsBySize = new Map(
    focus?.range?.options.map((o) => [o.source, o.label]) ?? sizes.map((s) => [s.size, s.size]),
  );
  const [pending, setPending] = useState<string[]>();
  const [loadError, setLoadError] = useState('');
  const loading = useRef<AbortController | null>(null);
  useEffect(() => {
    if (stale) setPending(undefined);
    return () => loading.current?.abort();
  }, [stale, sizes]);
  const displayed = pending ?? sizePair.map((s) => s.size);
  async function chooseSize(index: number, key: string) {
    if (comparing || running || stale || !optionsBySize.has(key) || key === displayed[1 - index])
      return;
    loading.current?.abort();
    const request = new AbortController();
    loading.current = request;
    const keys = displayed.map((s, i) => (i === index ? key : s));
    setLoadError('');
    if (keys.every((s, i) => pair[i].size === s)) {
      setPending(undefined);
      return;
    }
    setPending(keys);
    try {
      const next: FitEntry[] = [];
      for (const size of keys) {
        const entry =
          pair.find((s) => s.size === size) ??
          sizes.find((s) => s.size === size) ??
          (await focus?.range?.load(size));
        if (request.signal.aborted) return;
        if (!entry || entry.size !== size || entry.fixture.projection.sizeToken !== size)
          throw Error('No verified assembly for ' + size + '.');
        next.push(entry);
      }
      resetFitting();
      setPair(next);
      setPaper(undefined);
      if (solo !== undefined) setSolo(index);
    } catch (error) {
      if (!request.signal.aborted)
        setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (!request.signal.aborted) setPending(undefined);
    }
  }
  useEffect(() => {
    if (!stale && pair.length === 2)
      focus?.remember?.({
        pair: [sizePair[0].size, sizePair[1].size],
        versions: comparing,
        sequential,
        display: showPattern ? 'pattern' : strain ? 'strain' : 'garment',
        mannequins: { bySize, assigned },
        piece,
        view,
        solo,
        review,
        seam: pickedSeam,
        pom: selectedPom,
        paper,
        alignment,
        allowance,
        pieceWidth,
      });
  }, [
    sizePair,
    pair,
    comparing,
    sequential,
    showPattern,
    strain,
    piece,
    view,
    solo,
    review,
    pickedSeam,
    selectedPom,
    paper,
    alignment,
    allowance,
    pieceWidth,
    focus,
    stale,
    bySize,
    assigned,
  ]);
  const choices = poms.filter(
    (p) =>
      !p.excluded &&
      !p.spatial &&
      !p.torsoSection &&
      p.parts.some((part) => part.a.pieceId === piece || part.b.pieceId === piece),
  );
  const cut = focus?.piece === piece ? focus.cut : undefined;
  const pom = selectedPom
    ? choices.find((p) => p.id === selectedPom)
    : cut
      ? undefined
      : choices[0];
  const spans = useMemo(
    () =>
      new Map(
        pair.map((entry) => {
          const linked = entry.reference ? reference?.cut : focus;
          return [
            entry.column,
            linked?.cut && linked.piece === piece ? fittingSpan(entry, linked) : undefined,
          ] as const;
        }),
      ),
    [pair, focus, reference, piece],
  );
  const pieceIds = [...new Set(pair.flatMap((s) => s.fixture.pieces.map((p) => p.pieceId)))];
  const drawings = useMemo(
    () =>
      pair.map(({ fixture, issue }) =>
        !piece || issue ? undefined : piecePreview(fixture, piece),
      ),
    [pair, piece],
  );
  const stitched = useMemo(() => drawings.map((d) => d && stitchingPreview(d)), [drawings]);
  const missing = drawings.flatMap((d, i) => (d && !stitched[i] ? [pair[i].column] : []));
  const stitchOnly = !(allowance ?? (!!cut && !pom)) && !missing.length;
  const paperDrawings = stitchOnly ? stitched : drawings;
  const patterns = useMemo(() => inspectionFrames(paperDrawings), [paperDrawings]);
  const landmarks = useMemo(
    () =>
      drawings.map((drawing, i) => {
        if (!drawing || !piece || invalid || pair[i].issue) return;
        const { fixture } = pair[i];
        return {
          cut: frontLandmarks(fixture, piece, drawing.cut, false),
          sewing: drawing.sewing && frontLandmarks(fixture, piece, drawing.sewing, true),
        };
      }),
    [drawings, pair, piece, invalid],
  );
  function runFittings() {
    if (pending || running || !enabled || stale) return;
    setReview(undefined);
    setShowPattern(false);
    setTools(false);
    start();
  }
  const reviewed = pair.findIndex((entry) => entry.column === review);
  const reviewEntry = pair[reviewed];
  const checked = notices[reviewed];
  const warningsForReview = useMemo(
    () => checked?.filter((row) => row.unpairedNotches) ?? [],
    [checked],
  );
  const pleatsForReview = checked?.filter((row) => row.pleatIntakeMm !== undefined) ?? [];
  const confirmed =
    checked?.filter((row) => row.manualPairs !== undefined && !row.unpairedNotches) ?? [];
  const confirmedForReview = confirmed.length;
  const fitted = reviewEntry && results.get(reviewEntry.column)?.snapshot;
  const generalReview =
    !!reviewEntry &&
    !invalid &&
    !!checked &&
    !!(warningsForReview.length || pleatsForReview.length || confirmedForReview || fitted);
  const [location, setLocation] = useState<{
    column: string;
    snapshot: SizeFitSnapshot;
    layer: FitLayer;
  }>();
  useEffect(() => {
    if (location && results.get(location.column)?.snapshot !== location.snapshot)
      setLocation(undefined);
  }, [location, results]);

  const [nearId, setNearId] = useState<string>();
  const [hoverSeam, setHoverSeam] = useState<string>();
  const returnToSeam = useRef<string | undefined>(undefined);
  const index = pair.findIndex((s) => s.column === location?.column);
  const localDrawing = drawings[index];
  const localPick =
    location &&
    location.layer.id === piece &&
    location.snapshot === results.get(location.column)?.snapshot &&
    (solo === undefined || index === solo)
      ? location.layer
      : undefined;
  const point = localPick?.pointMm;
  const mark =
    point &&
    localDrawing &&
    inside(point, localDrawing.cut) &&
    !localDrawing.holes.some((h) => inside(point, h))
      ? point
      : undefined;
  const nearby = useMemo(
    () => (mark ? nearbyStitching(notices[index] ?? [], piece, mark) : []),
    [mark, notices, index, piece],
  );
  const nearbySelection =
    showPattern && !invalid && nearId ? nearby.find((n) => n.row.seam.id === nearId) : undefined;
  const showReview = generalReview || !!nearbySelection;
  const route =
    nearbySelection && !running && !pending && !pair[index].reference
      ? focus?.review?.resolve(pair[index].size, nearbySelection.row.seam, piece)
      : undefined;
  const seamDrawing = showReview
    ? [...warningsForReview, ...confirmed, ...pleatsForReview].find((w) => w.seam.id === pickedSeam)
    : undefined;
  function closeReview() {
    setNearId(undefined);
    setReview(undefined);
    requestAnimationFrame(() =>
      reviewTrigger.current
        ?.querySelector<HTMLButtonElement>(
          nearbySelection ? '[data-near-seam][data-return]' : '[data-seam-review]',
        )
        ?.focus({ preventScroll: true }),
    );
  }
  function changeView(next?: number) {
    if (next !== undefined && next !== reviewed) setReview(undefined);
    setSolo(next);
  }
  const canInspect = !!piece && !invalid && pair.some((s) => results.get(s.column)?.snapshot);
  const inspecting = canInspect && showPattern && !showReview;
  function inspectPiece(id: string, fromCloth?: typeof location) {
    setLocation(fromCloth);
    setNearId(undefined);
    setHoverSeam(undefined);
    setReview(undefined);
    if (id !== piece) pickSeam(undefined);
    setShowPattern(!!id);
    setStrain(false);
    setPiece(id);
    if (id !== piece || fromCloth) setPaper(undefined);
    if (id !== piece) {
      setPom('');
      setPieceWidth(false);
    }
  }
  const [sample, setSample] = useState<{
    column: string;
    snapshot: SizeFitSnapshot;
    view: Orbit;
    layers: FitLayer[];
    map: boolean;
  }>();
  const [tools, setTools] = useState(false);

  const pieceName = (id: string) => (pair[0] ? pieceTitle(pair[0].fixture, id) : id);
  // Frame the pair at one scale, including when both views share a portrait screen.
  // Use the widest projected envelope around the orbit, independent of the chosen panel.
  const frameAspect = useMemo(() => {
    let aspect = 0;
    pair.forEach(({ column: size }, i) => {
      const shape = source?.shapes[i];
      const cloth = results.get(size)?.snapshot?.positionsM;
      if (!shape || !cloth) return;
      const center = new THREE.Box3()
        .setFromArray(shape.bodyPositionsM)
        .getCenter(new THREE.Vector3());
      let radiusSquared = 0;
      for (let j = 0; j < cloth.length; j += 3) {
        radiusSquared = Math.max(
          radiusSquared,
          (cloth[j] - center.x) ** 2 + (cloth[j + 2] - center.z) ** 2,
        );
      }
      const distance = shape.frameHeightM * orbitDistance;
      if (radiusSquared > 0 && radiusSquared < distance ** 2) {
        const tangent = Math.sqrt(radiusSquared / (distance ** 2 - radiusSquared));
        aspect = Math.max(
          aspect,
          tangent / (0.92 * Math.tan(THREE.MathUtils.degToRad(cameraFov / 2))),
        );
      }
    });
    return aspect;
  }, [pair, results, source]);
  const strainReady = done && pair.every((s) => !!results.get(s.column)?.snapshot?.strain);
  const mapActive = strainReady && strain && !inspecting;
  const picked =
    sample &&
    !running &&
    !inspecting &&
    sample.view === view &&
    sample.map === mapActive &&
    (solo === undefined || pair[solo]?.column === sample.column) &&
    results.get(sample.column)?.snapshot === sample.snapshot
      ? sample
      : undefined;
  useEffect(() => {
    setSample(undefined);
  }, [view, pair, solo, inspecting, mapActive, running, source?.versions]);
  const scale = MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1.strain;
  const chosenSpan = pair[0] && cut?.sizes.get(pair[0].size);
  const displayName = cut
    ? cut.label ||
      (chosenSpan && edgeTitle(chosenSpan.points, chosenSpan.outline)) ||
      'Selected edge'
    : undefined;
  const firstPattern = useRef<SVGGElement>(null);
  const secondPattern = useRef<SVGGElement>(null);
  const requested = alignment?.key === paperKey ? alignment.by : undefined;
  const { values, hints } = useMemo(() => {
    const readings = pair.map((entry, i) => {
      if (invalid || entry.issue || !piece || !patterns[i]) return;
      if (pom) {
        const read = evaluateShirtPom(entry.fixture, pom, entry.size);
        const parts = read?.segments.filter((s) => s.pieceId === piece);
        return read && parts?.length ? { mm: read.mm, parts } : undefined;
      }
      const span = cut && !stitchOnly && spans.get(entry.column);
      return span ? { mm: span.mm, parts: [span] } : undefined;
    });
    const label = pom
      ? pom.id === chestPomId
        ? 'Chest width'
        : 'Measured segment'
      : displayName ?? 'Cut';
    const hints = inspectionHints(
      patterns.map((p) => p?.drawing),
      readings.map((r) => r?.parts ?? []),
      label,
      Array.isArray(requested) ? requested : undefined,
    );
    for (const [i, set] of hints.entries())
      for (const line of set.boundaries) {
        if (line.target) {
          if (stitchOnly) line.onStitching = true;
          continue;
        }
        const sewing = stitchOnly || line.label === 'Stitching';
        const edges = landmarks[i]?.[sewing ? 'sewing' : 'cut']?.edges;
        const name = !line.ring && labelledEdge(edges, line.points);
        line.label = (sewing ? 'Stitching' : 'Cut') + (name ? ' · ' + name : '');
      }
    return { values: readings.map((r) => r?.mm), hints };
  }, [
    pair,
    invalid,
    piece,
    patterns,
    pom,
    cut,
    spans,
    displayName,
    stitchOnly,
    requested,
    landmarks,
  ]);
  const marks = useMemo(
    () =>
      patterns.map((p, i) =>
        registrationMarks(p?.drawing.features?.notches ?? [], hints[i].boundaries),
      ),
    [patterns, hints],
  );
  const canPick = marks.length === 2 && marks.every((m) => m.length > 0);
  const front =
    pom?.id === chestPomId &&
    pom.parts.some((p) => p.a.kind === 'inside' && p.a.pieceId === piece) &&
    hints.length === 2 &&
    hints.every((h) => h.measured.length === 1 && h.measured[0].peer);
  const { mode, registered, shoulder, hem } = useMemo(() => {
    const onLine = landmarks.map((l) => l?.[stitchOnly ? 'sewing' : 'cut']);
    const pins = {
      center: [],
      front: front ? hints.map((h) => h.measured[0].points[0]) : [],
      shoulder: onLine.map((l) => l?.shoulder),
      hem: onLine.map((l) => l?.hem),
      notches: Array.isArray(requested)
        ? marks.map((m, i) => m.find((k) => k.id === requested[i])?.point)
        : [],
    };
    const available = (key: keyof typeof pins) =>
      pins[key].length === 2 && pins[key].every(Boolean);
    const preferred = Array.isArray(requested)
      ? 'notches'
      : requested ?? (front ? 'front' : 'center');
    const mode = available(preferred) ? preferred : 'center';
    return {
      mode,
      registered: registerFrames(patterns, pins[mode]),
      shoulder: available('shoulder'),
      hem: available('hem'),
    };
  }, [patterns, landmarks, stitchOnly, front, hints, marks, requested]);
  function align(by: Registration) {
    setAlignment({ key: paperKey, by });
    setPicking(undefined);
    setPaper(undefined);
    setSolo(undefined);
  }
  const paperLayers = pair.map((entry, i) => {
    const result = results.get(entry.column);
    const pattern = registered.frames[i];
    if (
      !pattern ||
      invalid ||
      running ||
      entry.issue ||
      (result?.snapshot ? !inspecting : result?.error)
    )
      return;
    return {
      pattern,
      entry,
      piece,
      canvas: i === 0 ? firstPattern : secondPattern,
      comparison:
        solo === undefined && pair[1 - i]
          ? {
              target: i === 0 ? secondPattern : firstPattern,
              here: entry.column,
              there: pair[1 - i].column,
              second: i === 1,
              piece: pieceTitle(entry.fixture, piece),
            }
          : undefined,
      hints: hints[i],
      sample: i === index ? localPick : undefined,
      mark: i === index ? mark : undefined,
      highlight:
        i === index ? nearby.find((n) => n.row.seam.id === hoverSeam)?.row.stitching : undefined,
    };
  });
  const visibleLayers = paperLayers.filter(
    (p, i): p is NonNullable<typeof p> => !!p && (solo === undefined || solo === i),
  );
  const visiblePaper = visibleLayers.length > 0;
  const sharedPaper = paperLayers.length === 2 && paperLayers.every(Boolean);
  const step = picking?.first === undefined ? 0 : 1;
  const picker =
    sharedPaper && !showReview && canPick && picking?.key === paperKey && patterns[step];
  const board = (
    <PatternBoard
      key={JSON.stringify([paperKey, stitchOnly, mode, requested])}
      origin={registered.origin}
      layers={visibleLayers}
      paperView={paperView}
      updatePaper={updatePaper}
      stitchOnly={stitchOnly}
    />
  );
  const widthKey = 'piece:' + chestPomId;
  const canCompareWidth =
    pom?.id === chestPomId &&
    !choices.some((p) => p.id === widthKey) &&
    hints.length === 2 &&
    hints.every(
      (h) =>
        h.measured.length === 1 && h.measured[0].peer && Number.isFinite(h.measured[0].lengthMm),
    );
  const localWidth = pieceWidth && canCompareWidth;
  const numbers = localWidth ? hints.map((h) => h.measured[0].lengthMm) : values;
  const difference =
    numbers[0] !== undefined && numbers[1] !== undefined ? numbers[1] - numbers[0] : undefined;
  const targets = pair.flatMap(({ column: size, issue }, i) => {
    const rows = notices[i];
    if (!rows || invalid || issue) return [];
    const marks = rows.filter((r) => r.unpairedNotches);
    if (
      !marks.length &&
      !results.get(size)?.snapshot &&
      !rows.some((r) => r.manualPairs !== undefined || r.pleatIntakeMm !== undefined)
    )
      return [];
    return [
      {
        size,
        i,
        count: marks.length,
        initial:
          marks.find((r) => r.seam.id === pickedSeam)?.seam.id ??
          marks.find((r) =>
            [
              r.seam.sideA,
              r.seam.sideB,
              ...(r.seam.sideATail ?? []),
              ...(r.seam.sideBTail ?? []),
            ].some((side) => side.pieceId === piece),
          )?.seam.id ??
          marks[0]?.seam.id ??
          rows.find((r) => r.manualPairs !== undefined)?.seam.id,
      },
    ];
  });
  const primary =
    targets.find((t) => t.i === (solo ?? 0)) ?? (solo === undefined ? targets[0] : undefined);
  const reviewSize = (size: string) => {
    setTools(false);
    pickSeam(targets.find((t) => t.size === size)?.initial);
    setReview(size);
  };
  const action = running ? (
    <Button type='button' size='xs' variant='secondary' onClick={cancel}>
      Stop calculation
    </Button>
  ) : (
    <Button
      type='button'
      size='xs'
      variant={done ? 'secondary' : 'main'}
      className='min-h-8'
      disabled={
        !!pending ||
        !!message ||
        slots.some((slot) => !slot.body) ||
        running ||
        stale ||
        pair.length !== 2 ||
        notices.includes(undefined) ||
        pair.some((s) => s.issue)
      }
      onClick={runFittings}
    >
      {done ? 'Run again' : results.size ? 'Calculate missing' : 'Run fittings'}
    </Button>
  );
  const page = (content: React.ReactNode) => (
    <ConfirmationModal
      open
      hideActions
      fullScreen
      hideHeader
      title='Compare size fittings'
      preventOutsideDismiss
      onEscapeKeyDown={(event) => {
        if (picker) {
          event.preventDefault();
          setPicking(undefined);
        } else if (showReview) {
          event.preventDefault();
          closeReview();
        } else if (inspecting) {
          event.preventDefault();
          setShowPattern(false);
        }
      }}
      contentData={{ 'data-grade-review': 'compare' }}
      onConfirm={onClose}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {content}
    </ConfirmationModal>
  );
  const firstMark = marks[0]?.find((m) => m.id === picking?.first);
  if (picker)
    return page(
      <PaperPicker
        key={step}
        frame={picker}
        marks={marks[step]}
        name={pieceName(piece)}
        column={pair[step].column}
        first={
          firstMark && patterns[0]
            ? { column: pair[0].column, frame: patterns[0], point: firstMark.point }
            : undefined
        }
        stitchOnly={stitchOnly}
        cancel={() => setPicking(undefined)}
        pick={(id) =>
          picking?.first === undefined
            ? setPicking({ key: paperKey, first: id })
            : align([picking.first, id])
        }
      />,
    );
  return page(
    <div
      ref={reviewTrigger}
      data-checks-open={showReview || undefined}
      className='grade-fit-page flex flex-col text-textBaseSize h-full min-h-0 overflow-auto'
    >
      <div className='seam-nav'>
        <strong>{draft ? 'Compare fit · ' + pair[0]?.size : 'Compare fit'}</strong>
        <div className='flex items-center gap-2 flex-wrap'>
          {' '}
          {live && !bySize && (
            <ViewSwitch
              label='Compare'
              disabled={running || !!pending}
              value={comparing ? 'versions' : 'sizes'}
              options={[
                { value: 'sizes', label: 'Sizes' },
                { value: 'versions', label: live.size + ' before / after' },
              ]}
              onChange={(next) => toggleVersions(next === 'versions')}
            />
          )}
          {comparing ? null : optionsBySize.size > 2 ? (
            <div className='flex items-center gap-1 [@media(pointer:coarse)]:[&_select]:min-h-11'>
              {pair.map(({ size }, i) => (
                <label key={i} className='flex items-center gap-1 text-control'>
                  {i === 1 && <span className='px-1 text-labelColor'>vs</span>}
                  <Select
                    native
                    className='w-auto max-w-28'
                    aria-label={i ? 'Second size' : 'First size'}
                    disabled={running || stale}
                    value={displayed[i] ?? size}
                    onChange={(e) => chooseSize(i, e.target.value)}
                  >
                    {Array.from(optionsBySize)
                      .filter(([key]) => key !== displayed[1 - i])
                      .map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                  </Select>
                </label>
              ))}
            </div>
          ) : (
            <strong>{pair.map((p) => p.size).join(' vs ')}</strong>
          )}
          <Button
            type='button'
            size='xs'
            variant={tools ? 'main' : 'secondary'}
            className='flex items-center gap-1 [@media(pointer:coarse)]:min-h-11'
            aria-expanded={tools}
            aria-label='View options'
            onClick={() => {
              if (showReview) {
                setReview(undefined);
                setNearId(undefined);
              }
              setTools(!tools);
            }}
          >
            Settings{' '}
            <ChevronDownIcon
              width={14}
              height={14}
              aria-hidden
              className={tools ? 'rotate-180' : undefined}
            />
          </Button>
        </div>
        {draft ? (
          <Button type='button' size='sm' variant='surface' onClick={onClose}>
            BACK TO ADJUSTMENT
          </Button>
        ) : (
          <Close type='button' aria-label='close' onClick={onClose} />
        )}
      </div>
      {pending && (
        <p role='status' className='px-stack py-2'>
          Loading {pending.join(' / ')} · showing {pair.map((p) => p.size).join(' / ')}
        </p>
      )}
      {loadError && (
        <p role='alert' className='px-stack py-2 text-error'>
          {loadError}
        </p>
      )}
      {!showReview && (
        <div className='seam-bar'>
          <ViewSwitch
            label='Compare view'
            value={solo === undefined ? 'both' : String(solo)}
            className='[@media(pointer:coarse)]:[&_[role=radio]]:min-h-11'
            options={[
              ...pair.map(({ column }, i) => ({ value: String(i), label: column })),
              { value: 'both', label: 'Both' },
            ]}
            onChange={(next) => changeView(next === 'both' ? undefined : Number(next))}
          />

          <div className='flex items-center gap-2 flex-wrap'>
            {(canInspect || done) && (
              <ViewSwitch
                label='Display'
                value={inspecting ? 'pattern' : mapActive ? 'strain' : 'garment'}
                options={[
                  { value: 'garment', label: 'Garment' },
                  ...(strainReady ? [{ value: 'strain', label: 'Strain' }] : []),
                  ...(canInspect ? [{ value: 'pattern', label: 'Pattern' }] : []),
                ]}
                onChange={(v) => {
                  setStrain(v === 'strain');
                  setShowPattern(v === 'pattern');
                }}
              />
            )}
            {done && !strainReady && (
              <span className='text-labelColor'>Strain unavailable for this pair</span>
            )}
            {visiblePaper && (
              <>
                {sharedPaper && solo === undefined && (front || canPick || shoulder || hem) && (
                  <Select
                    native
                    className='w-auto max-w-56 [@media(pointer:coarse)]:min-h-11'
                    aria-label='Align patterns by'
                    value={mode}
                    disabled={!!pending || stale}
                    onChange={(e) => {
                      const by = e.target.value;
                      if (by === 'pick') setPicking({ key: paperKey });
                      else if (
                        by === 'center' ||
                        by === 'front' ||
                        by === 'shoulder' ||
                        by === 'hem'
                      )
                        align(by);
                    }}
                  >
                    <option value='center'>ALIGN · CENTER</option>
                    {front && <option value='front'>ALIGN · CENTER FRONT</option>}
                    {shoulder && <option value='shoulder'>ALIGN · SHOULDER TIP</option>}
                    {hem && <option value='hem'>ALIGN · FRONT HEM</option>}
                    {mode === 'notches' && (
                      <option value='notches' disabled>
                        ALIGNED AT NOTCHES
                      </option>
                    )}
                    {canPick && <option value='pick'>CHOOSE NOTCHES…</option>}
                  </Select>
                )}
                <label
                  htmlFor={allowanceId}
                  className='flex min-h-11 items-center gap-2 text-control cursor-pointer'
                >
                  <CheckboxCommon
                    cell
                    className='w-5'
                    name={allowanceId}
                    checked={!stitchOnly}
                    locked={!!missing.length}
                    onChange={setAllowance}
                  />
                  Seam allowance
                </label>
                {missing.length > 0 && (
                  <span role='status' className='text-control text-labelColor'>
                    Cut only · no stitching line for {missing.join(' / ')}
                  </span>
                )}
                <PaperZoom view={paperView} update={updatePaper} />
              </>
            )}
            {!inspecting && done && (
              <Button
                variant='secondary'
                size='sm'
                type='button'
                aria-label='Zoom both sizes'
                onClick={() => setView({ ...view, zoom: view.zoom > 1 ? 1 : 1.55 })}
              >
                {view.zoom > 1 ? 'FIT' : 'ZOOM'}
              </Button>
            )}
          </div>
        </div>
      )}
      {tools && (
        <Toolbar className='border-x-0 border-t-0 gap-3'>
          <div
            role='group'
            aria-label='Camera for both sizes'
            className='flex flex-wrap items-center gap-1'
          >
            {visiblePaper && <span className='text-control text-labelColor'>3D</span>}
            {(Object.keys(angles) as View[]).map((angle) => (
              <Button
                key={angle}
                type='button'
                size='xs'
                variant={view.yaw === angles[angle] && !view.pitch ? 'main' : 'secondary'}
                aria-pressed={view.yaw === angles[angle] && !view.pitch}
                onClick={() => setView({ ...view, yaw: angles[angle], pitch: 0 })}
              >
                {angle}
              </Button>
            ))}
            <Button
              type='button'
              size='xs'
              variant='secondary'
              aria-label='Zoom out'
              onClick={() => setView(moveOrbit(view, 0, 0, 1 / 1.2))}
            >
              −
            </Button>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              aria-label='Reset camera'
              onClick={() => setView({ yaw: 0, pitch: 0, zoom: 1 })}
            >
              {Math.round(view.zoom * 100)}%
            </Button>
            <Button
              type='button'
              size='xs'
              variant='secondary'
              aria-label='Zoom in'
              onClick={() => setView(moveOrbit(view, 0, 0, 1.2))}
            >
              +
            </Button>
          </div>

          {!comparing && controls}
          <ViewSwitch
            label='Calculation order'
            value={sequential ? 'one' : 'both'}
            options={[
              { value: 'both', label: 'Parallel' },
              { value: 'one', label: 'One at a time' },
            ]}
            disabled={running}
            onChange={(next) => setSequential(next === 'one')}
          />
          {!draft &&
            !bySize &&
            !stale &&
            (reference ? (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                disabled={running || !!pending}
                onClick={clear}
              >
                Clear {reference.entry.size} reference
              </Button>
            ) : (
              sizePair.map((s, i) => (
                <Button
                  key={s.size}
                  type='button'
                  size='xs'
                  variant='secondary'
                  disabled={running || !!pending || !!s.issue}
                  onClick={() => keep(s, i)}
                >
                  Keep {s.size} as reference
                </Button>
              ))
            ))}

          <p className='text-control text-labelColor'>
            Linked camera · {options.buttoned ? 'Same fastener settings' : 'Placket open'}
          </p>
          {done && !running && action}
        </Toolbar>
      )}
      {comparing && live && reference && (
        <p className='text-control text-labelColor px-stack py-1'>
          {reference.pattern === patternVersion(live.fixture)
            ? 'Same pattern as the reference'
            : 'Both versions use the current fitting settings'}
          {!!changes.length && ' · Changed since reference: ' + changes.join(', ')}
        </p>
      )}
      {slots[0].host}
      {slots[1].host}
      {!stale && (bodyError || (message && !preparingBody)) && (
        <p role='status' className='px-stack py-1 text-control text-labelColor'>
          {bodyError || message}
        </p>
      )}
      {invalid && (
        <span role='alert'>
          Out of date.{' '}
          {stale
            ? 'Reopen the size range for the current cut.'
            : 'Run the fittings again with the current mannequin and settings.'}
        </span>
      )}
      {pair.map(
        (s) =>
          s.issue && (
            <span role='alert' key={s.column}>
              {s.size} · {s.issue}
            </span>
          ),
      )}

      {nearbySelection && mark && (
        <section className='flex flex-1 min-h-0 flex-col' aria-label='Seam at fabric point'>
          <div className='seam-bar'>
            <Button type='button' variant='surface' size='sm' onClick={closeReview}>
              ‹ BACK TO PATTERN
            </Button>
            <strong>
              {pair[index].column} · {seamName(nearbySelection.row)}
            </strong>
            <span>{Number(nearbySelection.mm.toFixed(2))} mm from 3D point</span>
            {route &&
              ('open' in route ? (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  className='ml-auto'
                  onClick={() => {
                    onClose();
                    route.open();
                  }}
                >
                  REVIEW
                </Button>
              ) : (
                <span className='text-labelColor'>{route.issue}</span>
              ))}
          </div>
          <SeamPairDrawing
            fixture={pair[index].fixture}
            row={nearbySelection.row}
            pin={{ pieceId: piece, point: mark, side: nearbySelection.side }}
          />
        </section>
      )}
      {generalReview && (
        <section
          key={review}
          id={reviewId}
          aria-label={'Seam checks · ' + review}
          className='flex min-h-0 flex-1 flex-col text-textBaseSize tabular-nums'
        >
          <div className='seam-bar'>
            <Button type='button' variant='surface' size='sm' onClick={closeReview}>
              ‹ BACK TO FIT
            </Button>
            <strong>
              {review} · {warningsForReview.length ? 'Check notches' : 'Fit details'}
            </strong>
            {targets.length > 1 && (
              <ViewSwitch
                label='Size to check'
                value={review!}
                options={targets.map((t) => ({
                  value: t.size,
                  label: t.size + ' (' + t.count + ')',
                }))}
                onChange={reviewSize}
              />
            )}
            {!!warningsForReview.length && (
              <span className='text-labelColor'>
                {fitted
                  ? 'Matched by endpoints only.'
                  : 'Until you match the notches, only the seam ends will align.'}
              </span>
            )}
            {pleatsForReview.map((row) => (
              <Button
                key={row.seam.id}
                type='button'
                variant='underline'
                size='xs'
                aria-label={'Show ' + seamName(row)}
                aria-pressed={seamDrawing?.seam.id === row.seam.id}
                onClick={() => pickSeam(pickedSeam === row.seam.id ? undefined : row.seam.id)}
              >
                {seamName(row)} · Pleat {row.pleatIntakeMm?.toFixed(2)} mm
              </Button>
            ))}
            {!!confirmedForReview && (
              <span>
                {confirmedForReview} {confirmedForReview === 1 ? 'seam' : 'seams'} matched manually
              </span>
            )}
            {fitted && (
              <span className='ml-auto'>
                {'3D seam gap max ' + fitted.maximumSeamGapMm.toFixed(1) + ' mm'}
                {fitted.buttonGapMm !== undefined &&
                  ' · Buttons ' + fitted.buttonGapMm.toFixed(1) + ' mm'}
              </span>
            )}
          </div>
          {seamDrawing && <SeamPairDrawing fixture={reviewEntry.fixture} row={seamDrawing} />}
          {!!(warningsForReview.length || confirmed.length) && (
            <div className='px-stack min-h-32 flex-1 overflow-y-auto overscroll-contain'>
              <FitSeamChecks
                piece={piece}
                entry={reviewEntry}
                warnings={warningsForReview}
                selected={seamDrawing?.seam.id}
                onSelect={(id) => pickSeam(id === pickedSeam ? undefined : id)}
                review={running || pending || reviewEntry.reference ? undefined : focus?.review}
                onClose={onClose}
              />
              {!!confirmed.length && (
                <>
                  <h3 className='pt-4'>Matched manually</h3>
                  <FitSeamChecks
                    piece={piece}
                    entry={reviewEntry}
                    warnings={confirmed}
                    selected={seamDrawing?.seam.id}
                    onSelect={pickSeam}
                    review={running || pending || reviewEntry.reference ? undefined : focus?.review}
                    onClose={onClose}
                  />
                </>
              )}
            </div>
          )}
        </section>
      )}

      {!showReview && (
        <>
          {sharedPaper && board}
          <div
            data-checking={showReview || undefined}
            data-inspecting={inspecting || undefined}
            data-view-options={(tools && !showReview) || undefined}
            className={
              sharedPaper
                ? 'flex flex-wrap justify-center gap-x-6 gap-y-1 px-3 py-2'
                : solo === undefined
                  ? 'relative grid flex-1 shrink-0 grid-cols-[50%_50%] after:absolute after:inset-y-0 after:left-1/2 after:border-l after:border-borderColor after:pointer-events-none'
                  : 'grid flex-1 shrink-0 grid-cols-1'
            }
          >
            {pair.map((entry, i) => {
              if (solo !== undefined && i !== solo) return null;
              const { column: size, issue } = entry;

              const warnings = notices[i]?.filter((row) => row.unpairedNotches);

              const result = invalid ? undefined : results.get(size);
              const snapshot = result?.snapshot;
              const shape = source?.shapes[i];
              const preview = Boolean(
                piece && !snapshot && !invalid && !issue && !running && !result?.error,
              );
              const openSeams = snapshot && snapshot.maximumSeamGapMm > 35;
              return (
                <section
                  key={size}
                  aria-label={'Size ' + size + ' fitting'}
                  className={
                    sharedPaper
                      ? 'flex min-w-0 items-center gap-2 text-control'
                      : 'flex min-w-0 flex-col justify-center'
                  }
                >
                  <div
                    className={
                      sharedPaper
                        ? 'flex items-center gap-2'
                        : 'flex flex-wrap items-center justify-between gap-2 px-3 py-2 [[data-checking]_&]:py-1'
                    }
                  >
                    <h3 className='text-textBaseSize font-semibold'>
                      {sharedPaper && solo === undefined && (
                        <span
                          aria-hidden='true'
                          className={
                            'mr-2 inline-block w-5 align-middle border-t-2 ' +
                            (i ? 'border-highlightColor' : 'border-dashed border-textColor')
                          }
                        />
                      )}
                      {size}{' '}
                      {bySize && (
                        <span className='text-labelColor font-normal mr-2'>
                          {slots[i].name || 'Choose in View'}
                        </span>
                      )}
                    </h3>
                    {solo !== undefined && !tools && (
                      <Button
                        type='button'
                        size='xs'
                        variant='surface'
                        className='ml-auto uppercase'
                        onClick={() => changeView(1 - i)}
                      >
                        Show {pair[1 - i].column}
                      </Button>
                    )}
                    <span
                      role='status'
                      className={
                        openSeams
                          ? 'text-control text-error'
                          : !invalid && !issue && (!result || snapshot)
                            ? 'sr-only'
                            : 'text-control text-labelColor'
                      }
                    >
                      {invalid
                        ? 'Out of date'
                        : issue
                          ? 'Not prepared'
                          : openSeams
                            ? 'Open seams'
                            : result?.status ?? 'Ready to fit'}
                    </span>
                  </div>
                  {result?.error && snapshot && (
                    <p role='alert'>Previous result · {result.error}</p>
                  )}
                  {!invalid && !warnings && (
                    <p role='alert' className='text-micro text-error'>
                      Check seam geometry before fitting.
                    </p>
                  )}
                  {snapshot && shape && !inspecting ? (
                    <FittingViewport
                      frameAspect={frameAspect}
                      strain={mapActive}
                      snapshot={snapshot}
                      shape={shape}
                      view={view}
                      size={size}
                      onView={setView}
                      piece={piece}
                      onLayers={(layers) => {
                        if (layers.length === 1 && !mapActive)
                          inspectPiece(layers[0].id, {
                            column: size,
                            snapshot,
                            layer: layers[0],
                          });
                        else
                          setSample(
                            layers.length
                              ? { column: size, snapshot, view, layers, map: mapActive }
                              : undefined,
                          );
                      }}
                    />
                  ) : preview || inspecting ? null : (
                    <div className='grid min-h-32 place-items-center bg-pageBg px-3 text-center text-micro text-labelColor sm:min-h-64'>
                      {result?.error ? (
                        <p role='alert' className='text-error'>
                          {result.error}
                        </p>
                      ) : issue || invalid ? (
                        'No current fitting.'
                      ) : running ? (
                        'The simulator is assembling this size.'
                      ) : (
                        'Run fittings to see this size.'
                      )}
                    </div>
                  )}

                  {(preview || (snapshot && inspecting)) && (
                    <>
                      {!sharedPaper &&
                        (paperLayers[i] ? board : <p>Piece missing in this size.</p>)}
                      <PatternCaption
                        localWidth={localWidth}
                        hints={hints[i]}
                        total={values[i]}
                        sample={i === index ? localPick : undefined}
                        mark={i === index ? mark : undefined}
                        other={pair[1 - i]}
                        otherSpan={spans.get(pair[1 - i]?.column)}
                        pom={pom}
                        label={displayName}
                        span={spans.get(size)}
                        stitchOnly={stitchOnly}
                      />
                    </>
                  )}
                  {openSeams && (
                    <p className='text-control text-error px-3'>Open seams distort the fit.</p>
                  )}
                </section>
              );
            })}
          </div>

          {inspecting && !!nearby.length && (
            <div
              className='seam-tools max-h-32 overflow-y-auto'
              role='group'
              aria-label='Nearby seams'
            >
              <span className='text-labelColor'>{pair[index].column} · Distance to seam</span>
              {nearby.map(({ row, mm }) => (
                <Button
                  key={row.seam.id}
                  type='button'
                  variant='surface'
                  size='sm'
                  data-near-seam={row.seam.operationNumber}
                  data-return={returnToSeam.current === row.seam.id || undefined}
                  onPointerEnter={() => setHoverSeam(row.seam.id)}
                  onPointerLeave={() => setHoverSeam(undefined)}
                  onFocus={() => setHoverSeam(row.seam.id)}
                  onBlur={() => setHoverSeam(undefined)}
                  onClick={() => {
                    setTools(false);
                    setHoverSeam(undefined);
                    returnToSeam.current = row.seam.id;
                    setNearId(row.seam.id);
                  }}
                >
                  {seamName(row)} · {Number(mm.toFixed(2))} mm
                </Button>
              ))}
            </div>
          )}
          {picked && (
            <div
              className='seam-tools max-h-32 overflow-y-auto'
              role='group'
              aria-label='Inspect fabric'
              data-fit-layers={picked.column}
            >
              <strong>
                {picked.column} ·{' '}
                {picked.layers.length > 1 ? 'Layers from front to back' : 'Open pattern'}
              </strong>
              {picked.layers.map((layer, i) => (
                <Button
                  key={i}
                  size='sm'
                  type='button'
                  variant='secondary'
                  onClick={() =>
                    inspectPiece(layer.id, {
                      column: picked.column,
                      snapshot: picked.snapshot,
                      layer,
                    })
                  }
                >
                  {picked.layers.length > 1 && i + 1 + ' · '}
                  {pieceName(layer.id)}
                  {picked.map &&
                    layer.lengthPercent !== undefined &&
                    ' · ' + Number(layer.lengthPercent.toFixed(1)) + '%'}
                </Button>
              ))}
              <Close
                type='button'
                aria-label='Clear fabric selection'
                onClick={() => setSample(undefined)}
              />
            </div>
          )}
          {mapActive && (
            <div className='seam-tools' data-strain-scale=''>
              <strong>Fabric length · {comparing ? 'both versions' : 'both sizes'}</strong>
              <div className='flex items-center gap-2'>
                ≤80%
                <span
                  className='h-2 w-16'
                  style={{
                    background:
                      'linear-gradient(to right,' + scale.minimum + ',' + scale.neutral + ')',
                  }}
                />
                100%
                <span
                  className='h-2 w-16'
                  style={{
                    background:
                      'linear-gradient(to right,' + scale.neutral + ',' + scale.maximum + ')',
                  }}
                />
                ≥120%
              </div>
              <span className='text-labelColor'>100% = unstretched</span>
            </div>
          )}
          <footer className='flex shrink-0 flex-wrap items-center gap-x-2 lg:gap-x-4 gap-y-2 border-t border-borderColor px-stack py-2'>
            <Select
              native
              className='w-auto max-w-48'
              aria-label='Inspect pattern piece'
              value={piece}
              onChange={(e) => inspectPiece(e.target.value)}
            >
              <option value=''>Inspect piece</option>
              {pieceIds.map((id) => (
                <option value={id} key={id}>
                  {pieceName(id)}
                </option>
              ))}
            </Select>

            {choices.length > 0 && (
              <Select
                native
                className='w-auto max-w-56'
                aria-label='Linked measurement'
                value={localWidth ? widthKey : pom?.id ?? ''}
                onChange={(e) => {
                  const width = canCompareWidth && e.target.value === widthKey;
                  if (cut && !e.target.value) setAllowance(true);
                  setPieceWidth(width);
                  setPom(width ? chestPomId : e.target.value);
                  setShowPattern(true);
                  setReview(undefined);
                }}
              >
                {cut && <option value=''>{displayName} · CUT</option>}
                {!cut && !pom && (
                  <option value='' disabled>
                    CHOOSE MEASUREMENT
                  </option>
                )}
                {canCompareWidth && <option value={widthKey}>Piece · Chest width</option>}
                {choices.map((p) => (
                  <option key={p.id} value={p.id} title={p.code + ' · ' + p.name}>
                    {p.id === chestPomId ? 'Garment' : p.code} · {p.name}
                  </option>
                ))}
              </Select>
            )}

            {(inspecting || !done) && cut && !pom && (!choices.length || stitchOnly) && (
              <span className='text-control text-labelColor'>
                {stitchOnly ? 'Show seam allowance to measure the cut' : displayName}
              </span>
            )}
            {(inspecting || !done) && difference !== undefined && (
              <strong
                data-fit-reading={localWidth ? 'piece' : pom ? 'garment' : 'cut'}
                className='text-textBaseSize tabular-nums'
              >
                {solo !== undefined && canCompareWidth
                  ? pair[solo].column + ' · ' + Number(numbers[solo]!.toFixed(2)) + ' mm'
                  : Math.abs(difference) < 0.005
                    ? localWidth
                      ? 'Same width'
                      : 'Same length'
                    : Number(Math.abs(difference).toFixed(2)) +
                      ' mm ' +
                      (localWidth ? 'wider' : pom ? 'more' : 'longer') +
                      ' in ' +
                      pair[difference > 0 ? 1 : 0].column}
              </strong>
            )}
            {primary && (
              <Button
                type='button'
                variant={done ? 'main' : 'secondary'}
                size='sm'
                className='ml-auto'
                data-seam-review={primary.size}
                aria-label={
                  (primary.count ? 'Check seams' : 'Fit details') +
                  ' · ' +
                  primary.size +
                  ' · ' +
                  primary.count
                }
                onClick={() => reviewSize(primary.size)}
              >
                {primary.count ? (
                  <span>
                    <span className='max-lg:hidden'>CHECK </span>SEAMS
                  </span>
                ) : (
                  'FIT DETAILS'
                )}{' '}
                {targets
                  .filter((t) => solo === undefined || t.i === solo)
                  .map((t) => t.size + (t.count ? ' (' + t.count + ')' : ''))
                  .join(' · ')}
              </Button>
            )}
            {(!done || running) && (
              <div className='ml-auto flex items-center gap-2'>
                {!stale && preparingBody && (
                  <span role='status' className='text-labelColor'>
                    {message}
                  </span>
                )}
                {action}
              </div>
            )}
          </footer>
        </>
      )}
    </div>,
  );
}

// One millimetre frame for both layers, independent of their placement on the DXF sheet.
function inspectionFrames(drawings: ReturnType<typeof stitchingPreview>[]) {
  const patterns = drawings.map((drawing) => {
    if (!drawing) return;
    const { cut } = drawing;
    const xs = cut.map((p) => p.x),
      ys = cut.map((p) => p.y);
    const left = Math.min(...xs),
      top = Math.max(...ys);
    const width = Math.max(...xs) - left,
      height = top - Math.min(...ys);
    return { drawing, x: left + width / 2, y: -top + height / 2, width, height };
  });
  const w = Math.max(...patterns.map((p) => p?.width ?? 0)) + 10;
  const h = Math.max(...patterns.map((p) => p?.height ?? 0)) + 10;
  return patterns.map((p) => p && { drawing: p.drawing, x: p.x, y: p.y, w, h });
}

type PatternLayer = {
  entry: FitColumn;
  piece: string;
  canvas: HintComparison['target'];
  comparison?: HintComparison;
  hints: ReturnType<typeof inspectionHints>[number];
  mark?: FitLayer['pointMm'];
  highlight?: ReturnType<typeof checkShirtSize>[number]['stitching'];
  pattern: NonNullable<ReturnType<typeof inspectionFrames>[number]>;
};
function PatternBoard({
  layers,
  origin,
  paperView,
  updatePaper,
  stitchOnly,
}: {
  layers: PatternLayer[];
  origin?: { x: number; y: number };
  paperView: PaperView;
  updatePaper: (edit: (v: PaperView) => PaperView) => void;
  stitchOnly: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  usePaperGestures(ref, updatePaper, true);
  const first = layers[0];
  const points = (a: typeof first.pattern.drawing.cut) => a.map((p) => p.x + ',' + -p.y).join(' ');
  const together = layers.length === 2;
  return (
    <div className='relative w-full flex-1 min-h-56'>
      <svg
        ref={ref}
        role='group'
        aria-label={
          pieceTitle(first.entry.fixture, first.piece) + (stitchOnly ? ' · Stitching' : ' · Cut')
        }
        data-pattern-zoom={paperView.zoom}
        viewBox={paperBox({ ...first.pattern, x: 0, y: 0 }, paperView)}
        className='absolute inset-0 w-full h-full p-3 touch-none overflow-hidden'
      >
        {together && (
          <path
            data-difference=''
            fillRule='evenodd'
            className='fill-highlightColor'
            opacity={0.12}
            d={layers
              .map(
                ({ pattern: p }) =>
                  'M' + p.drawing.cut.map((v) => v.x - p.x + ',' + (-v.y - p.y)).join(' ') + 'Z',
              )
              .join(' ')}
          />
        )}
        {layers.map(
          (
            {
              entry: { fixture, column },
              piece,
              canvas,
              pattern,
              comparison,
              mark,
              highlight,
              hints,
            },
            index,
          ) => {
            const { drawing } = pattern;
            const lines = hints.measured;
            const layer = together ? (index ? 'active' : 'reference') : undefined;
            return (
              <g
                ref={canvas}
                key={column}
                transform={`translate(${-pattern.x} ${-pattern.y})`}
                data-pattern-layer={column}
                role='img'
                aria-label={
                  pieceTitle(fixture, piece) +
                  ' · ' +
                  column +
                  ' pattern' +
                  (mark ? ' · point selected in 3D' : '')
                }
              >
                <PiecePreview
                  layer={layer}
                  stitchOnly={stitchOnly}
                  drawing={drawing}
                  owner={pieceTitle(fixture, piece) + ' · ' + column}
                  boundaries={hints.boundaries}
                  comparison={comparison}
                />
                <LineHints
                  owner={pieceTitle(fixture, piece) + ' · ' + column}
                  comparison={comparison}
                  lines={lines}
                />
                {lines.map((s, i) => (
                  <polyline
                    key={i}
                    data-fit-measure=''
                    points={points(s.points)}
                    fill='none'
                    className={layer === 'reference' ? 'stroke-textColor' : 'stroke-highlightColor'}
                    strokeDasharray={layer === 'reference' ? '6 4' : undefined}
                    vectorEffect='non-scaling-stroke'
                    strokeWidth={2}
                  />
                ))}
                {highlight
                  ?.flat()
                  .filter((s) => s.pieceId === piece)
                  .map((s, i) => (
                    <polyline
                      key={i}
                      points={points(s.samples)}
                      fill='none'
                      className='stroke-highlightColor'
                      vectorEffect='non-scaling-stroke'
                      strokeWidth={3}
                      pointerEvents='none'
                    />
                  ))}
                {mark && (
                  <g
                    transform={`translate(${mark.x} ${-mark.y})`}
                    data-fit-location={column}
                    strokeLinecap='round'
                    pointerEvents='none'
                  >
                    <path
                      d='M0 0h0'
                      className='stroke-bgColor'
                      vectorEffect='non-scaling-stroke'
                      strokeWidth={16}
                    />
                    <path
                      d='M0 0h0'
                      className='stroke-highlightColor'
                      vectorEffect='non-scaling-stroke'
                      strokeWidth={12}
                    />
                    <path
                      d='M0 0h0'
                      className='stroke-bgColor'
                      vectorEffect='non-scaling-stroke'
                      strokeWidth={5}
                    />
                  </g>
                )}
              </g>
            );
          },
        )}
        {origin && together && (
          <g
            transform={`translate(${origin.x} ${origin.y})`}
            data-pattern-origin=''
            strokeLinecap='round'
            pointerEvents='none'
          >
            <path
              d='M0 0h0'
              className='stroke-bgColor'
              vectorEffect='non-scaling-stroke'
              strokeWidth={14}
            />
            <path
              d='M0 0h0'
              className='stroke-highlightColor'
              vectorEffect='non-scaling-stroke'
              strokeWidth={10}
            />
            <path
              d='M0 0h0'
              className='stroke-bgColor'
              vectorEffect='non-scaling-stroke'
              strokeWidth={5}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
function PatternCaption({
  localWidth,
  hints,
  total,
  sample,
  mark,
  span,
  otherSpan,
  pom,
  other,
  label,
  stitchOnly,
}: {
  localWidth: boolean;
  hints: PatternLayer['hints'];
  total?: number;
  sample?: FitLayer;
  mark?: FitLayer['pointMm'];
  span?: ReturnType<typeof fittingSpan>;
  otherSpan?: ReturnType<typeof fittingSpan>;
  pom?: ShirtPom;
  other?: FitColumn;
  label?: string;
  stitchOnly: boolean;
}) {
  const hiddenCut = stitchOnly && !pom && label;
  const delta = span && otherSpan && label && !pom ? span.mm - otherSpan.mm : undefined;
  const lines = hints.measured;
  const local =
    pom &&
    lines.length === 1 &&
    total !== undefined &&
    lines[0].lengthMm !== undefined &&
    (pom.fullRound || pom.id === chestPomId || pom.parts.length > 1)
      ? lines[0]
      : undefined;
  return (
    <div className='text-control tabular-nums'>
      {localWidth && local && (
        <span data-fit-piece-mm='' className='tabular-nums'>
          {local.label} {Number(local.lengthMm!.toFixed(2))} mm
        </span>
      )}
      {sample && (
        <span className={mark ? 'ml-2 text-highlightColor' : 'ml-2 text-labelColor'}>
          {mark ? '◎ From 3D' : '3D location unavailable'}
          {mark &&
            sample.lengthPercent !== undefined &&
            ' · Fabric length ' + Number(sample.lengthPercent.toFixed(1)) + '%'}
        </span>
      )}
      {!hiddenCut && !localWidth && (pom || label) && (
        <p>
          {!pom && label
            ? span
              ? label + ' · 2D · ' + span.mm.toFixed(2) + ' mm'
              : label + ' · Check cut correspondence.'
            : !pom || total === undefined
              ? 'Measurement unavailable.'
              : (local ? 'Garment · ' : '') +
                (pom.name || pom.code) +
                ' · 2D · ' +
                Number(total.toFixed(2)) +
                ' mm'}
        </p>
      )}
      {!hiddenCut && other && delta !== undefined && (
        <p className='text-labelColor tabular-nums'>
          {delta >= 0.005 ? '+' : ''}
          {Number(delta.toFixed(2))} mm vs {other.column}
        </p>
      )}
    </div>
  );
}

const orbitDistance = 1.27;
const cameraFov = 36;

function FittingViewport({
  frameAspect,
  strain,
  snapshot,
  shape,
  view,
  size,
  onView,
  piece,
  onLayers,
}: {
  frameAspect: number;
  strain: boolean;
  snapshot: SizeFitSnapshot;
  shape: Shape;
  view: Orbit;
  size: string;
  onView: (v: Orbit) => void;
  piece: string;
  onLayers: (layers: FitLayer[]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const render = useRef<((view: Orbit, piece: string) => void) | null>(null);
  const pick = useRef<((x: number, y: number) => FitLayer[]) | null>(null);
  const drag = useRef<
    { id: number; x: number; y: number; initial: Orbit; moved: boolean } | undefined
  >(undefined);
  const angle = useRef(view);
  const active = useRef(piece);
  active.current = piece;
  const [error, setError] = useState(false);
  angle.current = view;
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError(true);
      return;
    }
    setError(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0xececeb);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.className = 'absolute inset-0 w-full h-full';
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const mannequin = new THREE.BufferGeometry();
    mannequin.setAttribute('position', new THREE.BufferAttribute(shape.bodyPositionsM, 3));
    mannequin.setIndex(new THREE.BufferAttribute(shape.bodyTriangles, 1));
    mannequin.computeVertexNormals();
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute('position', new THREE.BufferAttribute(snapshot.positionsM, 3));
    // Three interpolates uv at the ray intersection using triangle weights.
    // Use the original cutting chart in mm, not the normalized texture UV.
    if (snapshot.patternPositionsMm)
      cloth.setAttribute('uv', new THREE.BufferAttribute(snapshot.patternPositionsMm, 2));
    if (snapshot.normals)
      cloth.setAttribute('normal', new THREE.BufferAttribute(snapshot.normals, 3));
    else cloth.computeVertexNormals();
    const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xd8d8d5, roughness: 0.9 });
    const clothMaterial = new THREE.MeshStandardMaterial({
      color: 0xc3ac88,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const bodyMesh = new THREE.Mesh(mannequin, bodyMaterial);
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(cloth, clothMaterial);
    scene.add(bodyMesh, mesh);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x726f67, 2.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(1.5, 2.5, 1.5);
    scene.add(key);
    mannequin.computeBoundingBox();
    const bounds = mannequin.boundingBox!;
    const center = bounds.getCenter(new THREE.Vector3());
    const height = shape.frameHeightM;
    const targetY = bounds.min.y + height * 0.65;
    const radius = height * orbitDistance;
    const camera = new THREE.PerspectiveCamera(cameraFov, 1, 0.01, 20);
    const ray = new THREE.Raycaster();
    pick.current = (x, y) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          (2 * (x - rect.left)) / rect.width - 1,
          1 - (2 * (y - rect.top)) / rect.height,
        ),
        camera,
      );
      return fittingLayers(ray.intersectObjects([mesh, bodyMesh], false), mesh, snapshot);
    };
    let highlighted = '';
    const colors = new THREE.BufferAttribute(
      new Float32Array(snapshot.positionsM.length).fill(1),
      3,
    );
    cloth.setAttribute('color', colors);
    clothMaterial.vertexColors = true;
    if (strain && snapshot.strain) {
      const palette = MEASUREMENT_SURFACE_FIT_MAP_COLORS_V1.strain;
      const low = new THREE.Color(palette.minimum),
        high = new THREE.Color(palette.maximum),
        neutral = new THREE.Color(palette.neutral),
        color = new THREE.Color();
      snapshot.strain.forEach((v, i) => {
        color.copy(neutral).lerp(v < 0 ? low : high, Math.min(1, Math.abs(v) / 0.2));
        for (let corner = 0; corner < 3; corner++)
          colors.setXYZ(3 * i + corner, color.r, color.g, color.b);
      });
      clothMaterial.color.setHex(0xffffff);
      mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
    }
    render.current = (next, chosen) => {
      if (!strain && highlighted !== chosen) {
        highlighted = chosen;
        colors.array.fill(1);
        for (const p of snapshot.pieces)
          if (p.id === chosen) {
            for (let i = p.start * 3; i < (p.start + p.count) * 3; i++)
              colors.setXYZ(i, 0.28, 0.5, 1.3);
          }
        colors.needsUpdate = true;
      }
      const radians = next.yaw;
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.zoom = next.zoom * (frameAspect > camera.aspect ? camera.aspect / frameAspect : 1);
      camera.updateProjectionMatrix();
      const orbit = radius * Math.cos(next.pitch);
      camera.position.set(
        center.x + orbit * Math.sin(radians),
        targetY + 0.03 + radius * Math.sin(next.pitch),
        center.z + orbit * Math.cos(radians),
      );
      camera.lookAt(center.x, targetY, center.z);
      renderer.render(scene, camera);
    };
    render.current(angle.current, active.current);
    const resize = new ResizeObserver(() => render.current?.(angle.current, active.current));
    resize.observe(element);
    return () => {
      render.current = null;
      pick.current = null;
      resize.disconnect();
      mannequin.dispose();
      cloth.dispose();
      bodyMaterial.dispose();
      if (mesh.material !== clothMaterial) mesh.material.dispose();
      clothMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [shape, snapshot, strain, frameAspect]);
  useEffect(() => {
    render.current?.(view, piece);
  }, [view, piece]);
  const label =
    Object.entries(angles).find(([, v]) => v === view.yaw && !view.pitch)?.[0] ?? 'Custom';
  return (
    <div
      ref={host}
      role='img'
      aria-label={'Fitted shirt size ' + size + ', ' + label.toLowerCase() + ' view'}
      data-fit-camera={[view.yaw, view.pitch, view.zoom].join(',')}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, initial: view, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 5) return;
        d.moved = true;
        onView(moveOrbit(d.initial, dx, dy));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        drag.current = undefined;
        if (!d.moved) {
          onLayers(pick.current?.(e.clientX, e.clientY) ?? []);
        }
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = undefined;
      }}
      className='relative grow min-h-[min(48dvh,32rem)] min-w-0 touch-none cursor-grab overflow-hidden bg-pageBg'
    >
      {error && (
        <p role='alert' className='p-3 text-micro text-error'>
          This browser could not display the fitted cloth.
        </p>
      )}
    </div>
  );
}
