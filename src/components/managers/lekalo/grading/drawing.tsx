import { GuideDimensions } from '../guide-dimensions';
import { AllowanceEdgePick, type AllowancePick } from './allowance-pick';
import { grainSymbol, grainHint } from './grain-symbol';
import { pieceCaption } from './piece-caption';
import { fitPointLabel } from './point-label';
import {
  cadTablePieceRigidTransformV1,
  type PatternImportDxfPhaseECadTablePieceLayoutV1,
} from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { notchGlyphs, notchLabel, previousStrokes } from './notch-glyphs';
import { SHEET_INK } from '../vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { notchStrokeHints } from './inspection-hints';
import { dist } from 'lib/grade-map/geom';
import { LineHints, tapOrInspect } from './line-hints';
import { gridLabel } from './height-grid';
import { pickInternal, type InternalRuler, type LinePick } from './internal-ruler';
import type { GradeScale } from './scale';
import {
  useLayoutEffect,
  useMemo,
  createContext,
  useContext,
  useRef,
  type PointerEvent,
} from 'react';
import type { ShirtPoint, GradeArtwork } from '../fixture';
import type { Layers, PriorOutlines } from './layers';
import {
  Artwork,
  line,
  faded,
  gradeHit,
  HardwareDrawing,
  AllowanceBand,
  sewingDash,
} from './artwork';
import type { hardwareDraft, Side } from './hardware';
import { stackPoint, stackSvg, type GradeStack, stackProtects } from './stack';
import { denseGradePoints, overlappingSizes, pointTrace, type GradeScene } from './view';
import { closestSegment, vertexChoices, type SegmentPick } from './stations';
import type { GradeEditPreview } from './operations';
import type { InfluenceGuide, ReachSide } from './influence';
import { InfluenceHandles } from './influence-handles';
import { WalkDrawing, type walkSample } from './walk';

export type GradeDisplay = {
  drawingChanges?: import('./internal-frame').DrawingChange[];
  pieceName?: string;
  cutLabels?: (size: string) => ReturnType<typeof import('./front-landmarks').gradeFrontLabels>;
  allowanceLine?: 'cut' | 'sewing';
  allowancePick?: AllowancePick;
  allowanceBefore?: readonly ShirtPoint[];
  previousMarks?: NonNullable<GradeEditPreview['allowancePreview']>['shifted'];
  allowanceFocus?: import('./marks').AllowanceMarkTrace;
  scale: GradeScale;
  focusPartner?: string;
  previewPieces?: readonly string[];
  fusing?: ReturnType<typeof import('./fusing').gradeFusing>;
  canShowFusing?: boolean;
  walking?: ReturnType<typeof walkSample>;
  walkCutPoint?: string;
  walkInsertAt?: ShirtPoint;
  stackOrigin?: string;
  onStackEdge?: (edge: SegmentPick) => void;
  stackGuide?: string;
  walkDestinations?: 'all' | readonly string[];
  scene: GradeScene;
  active: string;
  selected: string;
  pickingPoint?: string;
  revisionVertex?: number;
  checkedTurn?: { size: string; at: ShirtPoint };
  influence?: InfluenceGuide;
  onReach?: (side: ReachSide, mm: number) => void;
  guide?: { at: ShirtPoint; axis: ShirtPoint; pivot?: ShirtPoint; partner?: string };
  batchPoints?: readonly string[];
  batchPick?: {
    piece: string;
    anchors: ReadonlyMap<string, ShirtPoint>;
    outline: readonly ShirtPoint[];
    nearby?: readonly string[];
    corner?: ShirtPoint;
    focus?: string;
    artwork?: ReadonlyMap<string, GradeArtwork>;
    choose?: (ids: string[]) => void;
  };
  otherEdits?: readonly GradeEditPreview[];
  otherSelections?: ReadonlyMap<string, readonly string[]>;
  otherModels?: ReadonlyMap<string, GradeEditPreview['model']>;
  visible: readonly string[];
  color: (size: string) => string;
  opacity: (size: string) => number;
  layers: Layers;
  artwork: ReadonlyMap<string, GradeArtwork>;
  graphics?: ReadonlyMap<string, import('./graphics').GraphicView>;
  onGraphic?: (size: string) => void;
  editingGraphic?: boolean;
  previous?: PriorOutlines;
  markPosition?: ShirtPoint;
  focusedDrawing?: string;
  focusedPath?: readonly ShirtPoint[];
  locating?: boolean;
  ruler?: { points: readonly ShirtPoint[]; stitching: boolean; internal?: number };
  notchPreview?: readonly [ShirtPoint, ShirtPoint];
  movingNotch?: string;
  measuredNotches?: ReadonlyMap<string, import('./measured-notch').MeasuredSelection>;
  pickMeasured?: boolean;
  internalLines?: InternalRuler[];
  pickInternal?: (pick: LinePick) => void;
  landmarkPick?: { points: { id: string; at: ShirtPoint }[]; select: (id: string) => void };
  referenceFoot?: ShirtPoint;
  heightFoot?: ShirtPoint;
  distance?: number;
  hardware?: ReturnType<typeof hardwareDraft>;
  hardwareSide?: Side;
  onFastener?: (size: string, id: string, side: Side) => void;
  dartClosed?: readonly ShirtPoint[];
  foldedPleat?: readonly ShirtPoint[];
  creases?: readonly (readonly ShirtPoint[])[];
  markPath?: readonly ShirtPoint[];
  onMark: (
    s: string,
    label: string,
    pick?: { kind: 'notches' | 'drills' | 'internal'; index: number },
  ) => void;
  spans: readonly { side: 'before' | 'after'; points: readonly ShirtPoint[]; mm: number }[];
  onSpan: (side: 'before' | 'after') => void;
  stack?: GradeStack;
  aligning: boolean;
  bind?: string;
  editable: boolean;
  frozen: boolean;
  hover?: string;
  onHover: (size?: string) => void;
  highlight?: { size: string; points: readonly ShirtPoint[] };
  measured?: readonly { pieceId: string; points: readonly ShirtPoint[] }[];
  pairPaths?: readonly (readonly ShirtPoint[])[];
  pairFocus?: boolean;
  onPoint: (id: string) => void;
  onCandidates: (kind: 'sizes' | 'points', ids: string[], at: ShirtPoint) => void;
  onSize: (size: string) => void;
  onGridAxis: (axis: import('./height-grid').GridAxis) => void;
  onBind: (choices: number[], at?: ShirtPoint) => void;
  onEdge?: (pick: SegmentPick) => void;
  pick?: SegmentPick;
  candidates: number[];
  onDrag: (delta: ShirtPoint, finish: boolean) => void;
  adjustDistance?: (delta: ShirtPoint) => void;
  cancel: () => void;
};
export const GradeDisplayContext = createContext<GradeDisplay | null>(null);

export function PieceContext({
  pieceId,
  partner,
  active,
}: {
  pieceId: string;
  partner?: string;
  active: boolean;
}) {
  const view = useContext(GradeDisplayContext);
  const paired = view?.previewPieces
    ? view.previewPieces.includes(pieceId)
    : (view?.focusPartner ?? partner) === pieceId;
  const replaced = active || view?.batchPick?.piece === pieceId;
  return <g data-grade-context={replaced ? 'active' : paired ? 'pair' : 'other'} />;
}
const ink = 'var(--color-textColor)';
const accent = 'var(--color-highlightColor)';
const paper = 'var(--color-bgColor)';

// One path keeps the pointer surface independent of the number of RUL
// anchors. Map the tap through the actual piece placement (and Stack).
function BatchTargets({
  pick,
  unit,
  other,
}: {
  pick: NonNullable<GradeDisplay['batchPick']>;
  unit: number;
  other?: boolean;
}) {
  const { anchors, focus, piece } = pick;
  const marks = useMemo(
    () => Array.from(anchors.values(), (p) => 'M' + p.x + ' ' + -p.y + 'h0.001').join(''),
    [anchors],
  );
  const at = focus && anchors.get(focus);
  return (
    <g pointerEvents='none' data-batch-targets={piece}>
      {other && (
        <>
          <polygon
            points={line(pick.outline)}
            stroke={accent}
            fill='none'
            strokeWidth={1.5}
            vectorEffect='non-scaling-stroke'
          />
          <path d={marks} stroke={ink} strokeWidth={2 * unit} strokeLinecap='round' />
        </>
      )}
      {pick.corner && (
        <rect
          data-batch-origin=''
          x={pick.corner.x - 5 * unit}
          y={-pick.corner.y - 5 * unit}
          width={10 * unit}
          height={10 * unit}
          fill={ink}
          stroke={paper}
          strokeWidth={unit}
        />
      )}
      {pick.nearby?.map((id) => {
        const p = anchors.get(id);
        return (
          p && (
            <circle
              key={id}
              data-batch-nearby={id}
              cx={p.x}
              cy={-p.y}
              r={3 * unit}
              fill={paper}
              stroke={accent}
              strokeWidth={1.5 * unit}
            />
          )
        );
      })}
      {at && (
        <circle
          data-batch-locate={focus}
          cx={at.x}
          cy={-at.y}
          r={8 * unit}
          fill='none'
          stroke={accent}
          strokeWidth={2 * unit}
        />
      )}
      <path
        d={marks}
        fill='none'
        stroke='transparent'
        strokeWidth={44 * unit}
        strokeLinecap='round'
        pointerEvents={pick.choose ? 'stroke' : 'none'}
        className='cursor-pointer'
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey) return;
          const inverse = e.currentTarget.getScreenCTM()?.inverse();
          if (!inverse) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
          const entries = [...anchors];
          const ids = vertexChoices(
            entries.map(([, pos]) => pos),
            { x: p.x, y: -p.y },
            unit,
            e.pointerType === 'touch',
          ).map((i) => entries[i][0]);
          if (!ids.length) return;
          e.preventDefault();
          e.stopPropagation();
          tapOrInspect(e, () => pick.choose?.(ids));
        }}
      />
    </g>
  );
}

// Draw in the other piece's native local frame. Stack is a view operation
// for the primary piece only. Never copy that frame onto the destination.
export function GradeDestination({ pieceId, unit }: { pieceId: string; unit: number }) {
  const view = useContext(GradeDisplayContext);
  const measured = view?.measured?.filter((part) => part.pieceId === pieceId);
  if (measured?.length && !view?.otherEdits?.some((e) => e.model.sheet.pieceId === pieceId))
    return (
      <g pointerEvents='none' data-grade-destination={pieceId}>
        {measured.map((part, i) => (
          <polyline
            key={i}
            points={line(part.points)}
            fill='none'
            stroke={accent}
            strokeWidth={3}
            vectorEffect='non-scaling-stroke'
          />
        ))}
      </g>
    );
  if (view?.walking && view.walking.runs.some((r) => r.pieceId === pieceId))
    return (
      <g
        data-grade-destination={pieceId}
        display={
          view.walkDestinations === 'all' || view.walkDestinations?.includes(pieceId)
            ? undefined
            : 'none'
        }
        opacity={faded(view, 'lengths')}
      >
        <WalkDrawing sample={view.walking} pieceId={pieceId} unit={unit} />
      </g>
    );
  if (view?.hardware) {
    const target = [view.hardware.a, view.hardware.b].find(
      (p) => p.glyph.station.pieceId === pieceId,
    );
    if (target)
      return (
        <g pointerEvents='none' data-grade-destination={pieceId}>
          <polygon
            points={line(target.cut)}
            stroke={accent}
            fill='none'
            strokeWidth={1.5}
            vectorEffect='non-scaling-stroke'
          />
          {view.hardware.items.map((item) => {
            const g = item[target.glyph.side].glyph;
            return <HardwareDrawing key={g.id} glyph={g} color={accent} unit={unit} />;
          })}
        </g>
      );
  }
  const edit = view?.otherEdits?.find((p) => p.model.sheet.pieceId === pieceId);
  if (view && edit?.facingSheet)
    return (
      <g pointerEvents='none' data-grade-destination={pieceId}>
        {edit.targets.map((s) => {
          const cut = edit.changes.get(s);
          const face = edit.facingSheet!.rows.find((r) => r.size === s)?.facing;
          if (!face || !cut || !view.visible.includes(face.sourceSize)) return null;
          return (
            <g
              key={s}
              stroke={view.color(face.sourceSize)}
              fill='none'
              opacity={view.opacity(face.sourceSize)}
            >
              {view.layers.cut !== 'off' && (
                <polygon
                  data-grade-proposed={s}
                  points={line(cut)}
                  strokeWidth={1.6}
                  vectorEffect='non-scaling-stroke'
                />
              )}
              {face.sourceSize === view.active &&
                view.layers.sewing !== 'off' &&
                view.layers.cut !== 'off' && (
                  <g opacity={Math.min(faded(view, 'sewing'), faded(view, 'cut'))}>
                    <AllowanceBand cut={cut} sewing={face.sewing} />
                  </g>
                )}
              {view.layers.sewing !== 'off' && (
                <polygon
                  data-facing-sewing={s}
                  points={line(face.sewing)}
                  opacity={faded(view, 'sewing')}
                  strokeDasharray={sewingDash}
                  vectorEffect='non-scaling-stroke'
                />
              )}
            </g>
          );
        })}
      </g>
    );
  const picking = view?.batchPick?.piece === pieceId ? view.batchPick : undefined;
  const model = edit?.model ?? view?.otherModels?.get(pieceId);
  const ids =
    view?.otherSelections?.get(pieceId) ??
    (edit?.affected
      ? [...new Set([...edit.affected.values()].flat())]
      : edit
        ? [edit.pointId]
        : undefined);
  if (picking && view && picking.artwork) {
    const art = picking.artwork.get(view.active);
    const grain = grainSymbol(art?.features?.grain, picking.outline);
    return (
      <g data-grade-destination={pieceId} pointerEvents='none'>
        {art?.sewing && view.layers.sewing !== 'off' && view.layers.cut !== 'off' && (
          <AllowanceBand cut={picking.outline} sewing={art.sewing} />
        )}
        <Artwork
          view={{
            ...view,
            artwork: picking.artwork,
            graphics: undefined,
            fusing: undefined,
            drawingChanges: undefined,
          }}
          size={view.active}
          unit={unit}
          grain={grain}
        />
        <BatchTargets pick={picking} unit={unit} other />
        {ids?.map((id) => {
          const p = picking.anchors.get(id);
          return (
            p && (
              <circle
                key={id}
                data-batch-chosen={id}
                cx={p.x}
                cy={-p.y}
                r={5 * unit}
                fill={accent}
                stroke={paper}
                strokeWidth={unit}
              />
            )
          );
        })}
      </g>
    );
  }
  if (!view || !model || !ids?.length) return null;
  const size =
    edit && !edit.targets.includes(view.active)
      ? edit.targets.find((s) => view.visible.includes(s)) ?? view.active
      : view.active;
  if (!model.rings.has(size) || !view.visible.includes(size)) return null;
  const row = model.rings.get(size)!;
  return (
    <g pointerEvents='none' data-grade-destination={pieceId}>
      {measured?.map((part, i) => (
        <polyline
          key={i}
          points={line(part.points)}
          fill='none'
          stroke={accent}
          strokeWidth={3}
          vectorEffect='non-scaling-stroke'
        />
      ))}
      {view.layers.cut !== 'off' &&
        edit?.targets.map((s) => {
          const outline = edit.changes.get(s);
          if (!outline || !view.visible.includes(s)) return null;
          return (
            <polygon
              key={s}
              data-grade-proposed={s}
              points={line(outline)}
              fill='none'
              stroke={view.color(s)}
              strokeWidth={s === size ? 2 : 1.15}
              opacity={view.opacity(s) * faded(view, 'cut')}
              vectorEffect='non-scaling-stroke'
            />
          );
        })}
      {view.layers.points !== 'off' &&
        ids.map((id) => {
          const i = row.vertices.indexOf(row.bindings.get(id) ?? '');
          const at = (edit?.changes.get(size) ?? row.outline)[i];
          return (
            at && (
              <g key={id} transform={'translate(' + at.x + ' ' + -at.y + ')'}>
                <circle r={4 * unit} fill={accent} />
                <text
                  x={7 * unit}
                  y={-7 * unit}
                  fontSize={11 * unit}
                  stroke={paper}
                  strokeWidth={3 * unit}
                  paintOrder='stroke'
                  fill={ink}
                >
                  {id}
                </text>
              </g>
            )
          );
        })}
    </g>
  );
}

function PieceCaption({
  view,
  unit,
  cut,
  grain,
}: {
  view: GradeDisplay;
  unit: number;
  cut: readonly ShirtPoint[];
  grain: ReturnType<typeof grainSymbol>;
}) {
  const {
    active,
    scene: { sheet },
  } = view;
  const art = view.artwork.get(active);
  const title = view.pieceName ?? sheet.pieceId;
  const size = gridLabel(sheet, active);
  const { x, y, lines } = useMemo(
    () => pieceCaption(cut, art, grain, unit, title, size),
    [cut, art, grain, unit, title, size],
  );
  return (
    <text
      data-grade-caption={active}
      pointerEvents='none'
      textAnchor='middle'
      dominantBaseline='central'
      fill='var(--color-labelColor)'
      fontSize={12 * unit}
      opacity={faded(view, 'text')}
    >
      {lines.map((s, i) => (
        <tspan key={i} x={x} y={-y + (i - (lines.length - 1) / 2) * 14 * unit}>
          {s}
        </tspan>
      ))}
    </text>
  );
}

function pointGlyph({
  id,
  position,
  unit,
  opacity,
  subtle,
  hit,
  picked,
  anchor,
  lens,
  movable,
  label,
}: {
  id: string;
  position: ShirtPoint;
  unit: number;
  opacity: number;
  subtle?: boolean;
  hit: boolean;
  picked?: boolean;
  anchor?: boolean;
  lens?: boolean;
  movable?: boolean;
  label?: React.ReactNode;
}) {
  const r = (picked ? 4 : subtle ? 1 : 3) * unit;
  return (
    <g key={id} opacity={opacity} transform={'translate(' + position.x + ' ' + -position.y + ')'}>
      {picked && (
        <circle
          r={9 * unit}
          stroke={lens ? accent : ink}
          fill={paper}
          strokeWidth={1.2 * unit}
          pointerEvents='none'
        />
      )}
      <rect
        x={-r}
        y={-r}
        width={r * 2}
        height={r * 2}
        rx={anchor ? 0 : r}
        fill={picked ? accent : subtle ? ink : paper}
        data-grade-compact={subtle ? id : undefined}
        data-grade-selected={picked ? id : undefined}
        stroke={subtle ? 'none' : picked ? accent : ink}
        transform={anchor ? 'rotate(45)' : undefined}
        vectorEffect='non-scaling-stroke'
        pointerEvents='none'
      />
      {label}
      {hit && (
        <circle
          fill='transparent'
          r={22 * unit}
          data-grade-point={id}
          className={movable ? 'touch-none cursor-grab' : 'cursor-pointer'}
          pointerEvents='all'
        />
      )}
    </g>
  );
}

export function GradeOverlay({
  unit,
  lens = false,
  viewport,
  placed,
}: {
  unit: number;
  lens?: boolean;
  viewport?: import('components/managers/tech-card/components/pattern-import/sheet-viewport').ViewBox;
  placed?: PatternImportDxfPhaseECadTablePieceLayoutV1;
}) {
  const view = useContext(GradeDisplayContext);
  const drag = useRef<
    | {
        id: number;
        start: DOMPoint;
        inverse: DOMMatrix;
        x: number;
        y: number;
        pen: boolean;
        adjustDistance?: GradeDisplay['adjustDistance'];
        node: SVGCircleElement;
      }
    | undefined
  >(undefined);
  const scale = view?.scale;
  useLayoutEffect(() => {
    if (!lens) scale?.set(unit);
  }, [scale, unit, lens]);
  const cancel = view?.cancel;
  // Register before the parent studio's layout handler. Even a stationary
  // press owns Escape while captured, with no draft for the parent to see.
  useLayoutEffect(() => {
    function abort() {
      const d = drag.current;
      if (!d) return;
      drag.current = undefined;
      if (d.node.hasPointerCapture(d.id)) d.node.releasePointerCapture(d.id);
      cancel?.();
    }
    function another(e: globalThis.PointerEvent) {
      if (!drag.current || e.pointerId === drag.current.id) return;
      if (drag.current.pen && e.pointerType === 'touch') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      abort();
    }
    function key(e: KeyboardEvent) {
      if (e.key !== 'Escape' || !drag.current) return;
      e.preventDefault();
      e.stopPropagation();
      abort();
    }
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', another, true);
    window.addEventListener('blur', abort);
    window.addEventListener('resize', abort);
    document.addEventListener('visibilitychange', abort);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', another, true);
      window.removeEventListener('blur', abort);
      window.removeEventListener('resize', abort);
      document.removeEventListener('visibilitychange', abort);
      abort();
    };
  }, [cancel]);
  // Some RUL files bind every sampled vertex. Reuse unchanged glyphs in the
  // sheet and Lens, but always resolve pointer input against the current preview.
  const restAnchors =
    view &&
    !view.bind &&
    !view.focusedDrawing &&
    !view.heightFoot &&
    view.layers.points !== 'off' &&
    view.scene.points.length > 16
      ? view.scene.rows.get(view.active)?.source.anchors
      : undefined;
  const pointOpacity = view ? faded(view, 'points') : 1;
  const pointHit = !lens && view?.layers.points === 'pick' && !view.frozen;
  const passive = useMemo(() => {
    if (!restAnchors) return;
    const dense = denseGradePoints(restAnchors, unit);
    const marks = new Map(
      [...restAnchors].map(([id, position]) => [
        id,
        {
          position,
          node: pointGlyph({
            id,
            position,
            unit,
            opacity: pointOpacity,
            subtle: dense.has(id),
            hit: pointHit,
          }),
        },
      ]),
    );
    return { dense, marks };
  }, [restAnchors, unit, pointOpacity, pointHit]);
  if (!view) return null;
  const { scene, active, selected, visible, stack, bind, layers } = view;
  if (!lens && view.batchPick?.artwork) return null;
  const placement = placed && cadTablePieceRigidTransformV1(placed);
  const { sheet, rows } = scene;
  const target = bind ?? active;
  const cutNotch = view.notchPreview && !view.ruler?.stitching;
  const filled = view.ruler && !cutNotch;
  const labelLeft = view.markPosition && view.notchPreview?.some((p) => p.x > view.markPosition!.x);
  const centers = view.spans.map(({ points, mm }) => {
    let remaining = mm / 2;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length && remaining <= length) {
        return { x: a.x + (dx * remaining) / length, y: a.y + (dy * remaining) / length };
      }
      remaining -= length;
    }
    return points[0];
  });
  const source = rows.get(target);
  const origin = lens && view.walking ? selected : view.stackOrigin || selected;
  const stackFrom = !lens && view.stackGuide && source?.ring.anchors.get(origin);
  const stackTo = !lens && view.stackGuide && source?.ring.anchors.get(view.stackGuide);
  const combined =
    stackFrom &&
    stackTo &&
    Math.abs(stackFrom.x - stackTo.x) < 70 * unit &&
    Math.abs(stackFrom.y - stackTo.y) < 20 * unit;
  const dense =
    source && !bind && layers.points !== 'off'
      ? passive && source.ring.anchors === restAnchors
        ? passive.dense
        : denseGradePoints(source.ring.anchors, unit)
      : undefined;
  const labelBounds =
    !lens &&
    layers.text !== 'off' &&
    source &&
    source.ring.outline.reduce(
      (box, p) => ({
        minX: Math.min(box.minX, p.x),
        minY: Math.min(box.minY, p.y),
        maxX: Math.max(box.maxX, p.x),
        maxY: Math.max(box.maxY, p.y),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
  const order = [...visible.filter((s) => s !== target), target];
  // A palm may receive implicit capture over the same circle as the pen.
  // Its cancellation or release belongs only to that touch.
  function cancelDrag(e: PointerEvent<SVGGElement>) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = undefined;
    view?.cancel();
  }
  function move(e: PointerEvent<SVGGElement>, finish: boolean) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    if (finish) drag.current = undefined;
    const small = Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3;
    if (small && !d.adjustDistance) {
      view?.cancel();
      return;
    }
    // CTM already includes the camera, placement, Stack and Lens magnification.
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(d.inverse);
    const delta = { x: p.x - d.start.x, y: d.start.y - p.y };
    if (d.adjustDistance) d.adjustDistance(small ? { x: 0, y: 0 } : delta);
    else view?.onDrag(delta, finish);
  }
  const folded = view.dartClosed ?? view.foldedPleat;
  if (folded && source?.frame)
    return (
      <g
        data-shirt-inline-edit=''
        data-grade-overlay={lens ? 'lens' : 'sheet'}
        pointerEvents='none'
        transform={stackSvg(source.frame)}
      >
        <polygon
          points={line(source.ring.outline)}
          stroke={ink}
          opacity={0.45}
          vectorEffect='non-scaling-stroke'
          strokeDasharray='5 4'
          fill='none'
        />
        <polygon
          data-grade-dart-closed={view.dartClosed ? active : undefined}
          data-grade-pleat-closed={view.foldedPleat ? active : undefined}
          points={line(folded)}
          fill='var(--lekalo-pattern-fill)'
          fillOpacity={0.42}
          stroke={accent}
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
        />
        {view.creases?.map((crease, i) => (
          <polyline
            key={i}
            data-grade-crease={i}
            points={line(crease)}
            fill='none'
            stroke={accent}
            strokeWidth={1.5}
            strokeDasharray={i % 2 ? '4 3' : undefined}
            vectorEffect='non-scaling-stroke'
          />
        ))}
      </g>
    );
  return (
    <g data-shirt-inline-edit='' data-grade-overlay={lens ? 'lens' : 'sheet'}>
      {order.map((size) => {
        const row = rows.get(size);
        if (!row?.frame) return null;
        const color = view.color(size);
        const points = line(row.ring.outline);
        const art = view.artwork.get(size);
        const features = art?.features;
        const changing = size === active ? view.allowanceLine : undefined;
        const before = changing && view.allowanceBefore;
        const prior = view.previous?.get(size);
        const grain = size === active ? grainSymbol(features?.grain, row.ring.outline) : undefined;
        const original = sheet.rows.find((r) => r.size === size)?.original ?? row.source.outline;
        const frame = row.frame;
        const seam =
          size === active &&
          layers.sewing !== 'off' &&
          layers.cut !== 'off' &&
          view.artwork.get(size)?.sewing;
        const cut = gradeHit(view, 'cut', (e) => {
          const inverse = e.currentTarget.getScreenCTM()?.inverse();
          if (!inverse) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
          const at = stackPoint(frame, { x: p.x, y: -p.y });
          const hits = overlappingSizes(
            scene,
            visible,
            active,
            at,
            unit * (e.pointerType === 'touch' ? 10 : 5),
          );
          tapOrInspect(e, () => {
            if (hits.length > 1) view.onCandidates('sizes', hits, at);
            else view.onSize(hits[0] ?? size);
          });
        });
        return (
          <g key={size} transform={stackSvg(row.frame)} opacity={view.opacity(size)}>
            {view.opacity(size) > 0 && (
              <LineHints
                owner={(view.pieceName ?? sheet.pieceId) + ' · ' + gridLabel(sheet, size)}
                lines={[
                  ...(layers.cut !== 'off'
                    ? [
                        {
                          label: changing === 'cut' ? 'New cut' : 'Cut',
                          points: row.ring.outline,
                          runNames: view.cutLabels?.(size)?.names,
                          ring: true,
                          priority: size === active ? 1 : 0,
                        },
                      ]
                    : []),
                  ...(before
                    ? [
                        {
                          label: changing === 'cut' ? 'Previous cut' : 'Previous stitching',
                          points: before,
                          ring: true,
                          priority: -1,
                        },
                      ]
                    : []),
                  ...(before
                    ? (view.previousMarks ?? []).flatMap((m) =>
                        m.line
                          ? [
                              {
                                label: 'Previous internal line',
                                points: m.line.points,
                                ring: m.line.closed,
                                priority: -1,
                              },
                            ]
                          : [],
                      )
                    : []),
                  ...(layers.original !== 'off'
                    ? [{ label: 'Original cut', points: original, ring: true, priority: -1 }]
                    : []),
                  ...(layers.previous !== 'off' && prior
                    ? [{ label: 'Previous cut', points: prior, ring: true, priority: -1 }]
                    : []),
                  ...(layers.sewing !== 'off' &&
                  (size === active || layers.sewing === 'pick') &&
                  art?.sewing
                    ? [
                        {
                          label: changing === 'sewing' ? 'New stitching' : 'Stitching',
                          points: art.sewing,
                          ring: true,
                          priority: 1,
                        },
                      ]
                    : []),
                  ...(layers.internal !== 'off'
                    ? (features?.internal ?? []).flatMap((m, i) =>
                        art?.fastenerMarks?.has(m)
                          ? []
                          : [
                              {
                                label:
                                  size === active
                                    ? view.internalLines?.find((l) => l.index === i)?.name ??
                                      'Internal line'
                                    : 'Internal line',
                                points: m.pts,
                                ring: m.closed,
                                priority: size === active && view.internalLines?.length ? 2 : 0,
                              },
                            ],
                      )
                    : []),
                  ...(layers.internal !== 'off' && features?.fold
                    ? [{ label: 'Fold', points: [features.fold.a, features.fold.b] }]
                    : []),
                  ...(layers.grain !== 'off' && grain ? [grainHint(grain, features?.grain)] : []),
                  ...(layers.notches !== 'off' && features?.notches.length
                    ? notchStrokeHints(
                        layers.cut !== 'off' ? row.ring.outline : undefined,
                        features.notches,
                        notchGlyphs(features.notches, size === active ? unit : 0),
                      ).map((hint, index) => {
                        const id = features.notches[index]?.markId;
                        const saved =
                          size === active && id ? view.measuredNotches?.get(id) : undefined;
                        if (!saved) return hint;
                        const preview = id === view.movingNotch ? view.notchPreview : undefined;
                        return {
                          ...hint,
                          label: 'From ' + saved.start.toLowerCase(),
                          points: preview && view.markPath ? view.markPath : saved.trace,
                          lengthMm: preview ? view.distance : saved.mm,
                          target: preview ?? hint.target ?? hint.points,
                          onStitching: saved.stitching,
                          stroke: {
                            label: 'Notch depth',
                            lengthMm: dist(...(preview ?? features.notches[index]!.seg)),
                          },
                          priority: 3,
                        };
                      })
                    : []),
                  ...(layers.notches !== 'off' && before && changing === 'cut'
                    ? (view.previousMarks ?? []).flatMap((mark, group) => {
                        if (mark.kind !== 'notches') return [];
                        const { strokes, shape } = mark;
                        return notchStrokeHints(
                          before,
                          strokes.map((seg, index) => ({
                            at: seg[0],
                            seg,
                            authoredGroup: shape
                              ? { groupId: String(group), shape, index }
                              : undefined,
                          })),
                          previousStrokes(strokes, mark.at, unit).map((points, i) => ({
                            points,
                            label: notchLabel(shape),
                            lengthMm: dist(...strokes[i]),
                          })),
                          true,
                        );
                      })
                    : []),
                  ...(size === active && layers.lengths !== 'off'
                    ? (view.pairPaths ?? []).map((points) => ({
                        label: 'Seam',
                        points,
                        priority: 3,
                      }))
                    : []),
                  ...(size === active
                    ? (view.measured ?? [])
                        .filter((p) => p.pieceId === sheet.pieceId)
                        .map((p) => ({ label: 'Measurement', points: p.points, priority: 4 }))
                    : []),
                  ...(view.highlight?.size === size
                    ? [{ label: 'Selected edge', points: view.highlight.points, priority: 4 }]
                    : []),
                ]}
              />
            )}
            {layers.cut !== 'off' && (
              <polygon
                data-grade-size={size}
                opacity={
                  faded(view, 'cut') *
                  (size === active || view.hover === size ? 1 : size === sheet.base ? 0.8 : 0.52)
                }
                points={points}
                fill={size === active ? 'var(--color-textColor)' : 'none'}
                fillOpacity={0.018}
                strokeDasharray={size === sheet.base && size !== active ? '5 3' : undefined}
                stroke={
                  view.ruler || view.allowancePick
                    ? ink
                    : changing
                      ? changing === 'cut'
                        ? accent
                        : ink
                      : color
                }
                strokeWidth={
                  view.ruler
                    ? 1
                    : view.hover === size
                      ? 2.5
                      : size === active
                        ? 1.8
                        : size === sheet.base
                          ? 1.4
                          : 1
                }
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
            )}
            {before && (
              <polygon
                data-allowance-before={changing}
                points={line(before)}
                fill='none'
                stroke={ink}
                strokeWidth={1.2}
                strokeDasharray='4 4'
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
            )}
            {before &&
              layers.notches !== 'off' &&
              view.previousMarks?.map((mark, index) => {
                if (mark.kind !== 'notches') return null;
                return previousStrokes(mark.strokes, mark.at, unit).map((seg, i) => (
                  <polyline
                    key={index + ':' + i}
                    data-allowance-prior-mark='notches'
                    stroke={ink}
                    strokeWidth={1.5}
                    strokeDasharray='3 2'
                    vectorEffect='non-scaling-stroke'
                    pointerEvents='none'
                    fill='none'
                    points={line(seg)}
                  />
                ));
              })}
            {before &&
              view.previousMarks?.map(
                ({ at, kind, line: priorLine }, index) =>
                  kind !== 'notches' && (
                    <g
                      key={index}
                      data-allowance-prior-mark={kind}
                      stroke={ink}
                      fill='none'
                      pointerEvents='none'
                    >
                      {priorLine ? (
                        <polyline
                          points={line(
                            priorLine.closed
                              ? [...priorLine.points, priorLine.points[0]]
                              : priorLine.points,
                          )}
                          strokeDasharray='4 4'
                          vectorEffect='non-scaling-stroke'
                        />
                      ) : (
                        <circle
                          cx={at.x}
                          cy={-at.y}
                          r={4 * unit}
                          strokeDasharray='3 2'
                          vectorEffect='non-scaling-stroke'
                        />
                      )}
                    </g>
                  ),
              )}
            {cut && (
              <polygon
                points={points}
                fill='none'
                stroke='transparent'
                strokeWidth={10}
                vectorEffect='non-scaling-stroke'
                pointerEvents='stroke'
                className='cursor-pointer'
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') view.onHover(size);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === 'mouse') view.onHover();
                }}
                onPointerDown={cut}
              />
            )}
            {(['original', 'previous'] as const).map((key) => {
              const ref = key === 'previous' ? view.previous?.get(size) : original;
              if (!ref || layers[key] === 'off') return null;
              const hit = gradeHit(view, key, () => view.onMark(size, key.toUpperCase()));
              return (
                <polygon
                  key={key}
                  data-grade-layer={key}
                  points={line(ref)}
                  fill='none'
                  opacity={faded(view, key)}
                  stroke={key === 'original' ? ink : accent}
                  strokeDasharray={key === 'original' ? '5 4' : '2 2'}
                  vectorEffect='non-scaling-stroke'
                  pointerEvents={hit ? 'stroke' : 'none'}
                  onPointerDown={hit}
                />
              );
            })}
            {size === active && !view.ruler && view.markPath && (
              <polyline
                data-grade-mark-path={size}
                points={line(view.markPath)}
                pointerEvents='none'
                fill='none'
                stroke={accent}
                strokeWidth={4}
                opacity={0.65}
                vectorEffect='non-scaling-stroke'
              />
            )}
            {seam && (
              <g
                data-grade-allowance={size}
                opacity={Math.min(faded(view, 'sewing'), faded(view, 'cut'))}
              >
                <AllowanceBand cut={row.ring.outline} sewing={seam} />
              </g>
            )}
            <Artwork view={view} size={size} unit={unit} grain={grain} />
            {size === (sheet.projectSize ?? sheet.base) &&
              view.drawingChanges?.map((change) => {
                const blocked = !change.after.length;
                const path = blocked ? change.before : change.after;
                const color = blocked ? 'var(--color-error)' : accent;
                if (!path.length) return null;
                return (
                  <g key={change.id} data-grade-linked-mark={size} pointerEvents='none' fill='none'>
                    {!blocked && change.before.length > 1 && (
                      <polyline
                        points={line(change.before)}
                        stroke={ink}
                        strokeDasharray='3 3'
                        strokeWidth={unit}
                      />
                    )}
                    {path.length > 1 ? (
                      <polyline points={line(path)} stroke={color} strokeWidth={unit * 2.5} />
                    ) : (
                      <circle
                        cx={path[0].x}
                        cy={-path[0].y}
                        stroke={color}
                        strokeWidth={2 * unit}
                        fill={paper}
                        r={5 * unit}
                      />
                    )}
                  </g>
                );
              })}
            {labelBounds &&
              size === active &&
              !view.artwork
                .get(size)
                ?.features?.textMarks?.some((m) => !('generatedLandmarkLabel' in m)) && (
                <PieceCaption
                  view={view}
                  unit={unit}
                  cut={row.ring.outline}
                  grain={layers.grain === 'off' ? undefined : grain}
                />
              )}
            {size === active && view.walking && (
              <g opacity={faded(view, 'lengths')}>
                <WalkDrawing sample={view.walking} pieceId={sheet.pieceId} unit={unit} />
              </g>
            )}
            {size === active && view.ruler && (
              <g pointerEvents='none' stroke={accent} fill='none'>
                <polyline
                  data-grade-ruler-run={
                    view.ruler.internal !== undefined
                      ? 'internal'
                      : view.ruler.stitching
                        ? 'stitching'
                        : 'cut'
                  }
                  points={line(view.ruler.points)}
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
                {view.markPath && (
                  <polyline
                    data-grade-mark-path={size}
                    points={line(view.markPath)}
                    strokeWidth={4}
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                <circle
                  data-grade-ruler-origin={size}
                  cx={view.ruler.points[0].x}
                  cy={-view.ruler.points[0].y}
                  r={5 * unit}
                  fill={paper}
                  stroke={accent}
                  strokeWidth={2}
                  pointerEvents='none'
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            {size === active &&
              view.pickInternal &&
              view.internalLines?.map(({ path, index }) => (
                <polyline
                  key={index}
                  data-grade-line-pick={index}
                  points={line(path.closed ? [...path.pts, path.pts[0]] : path.pts)}
                  pointerEvents='stroke'
                  fill='none'
                  stroke='transparent'
                  strokeWidth={view.locating ? 24 : 12}
                  vectorEffect='non-scaling-stroke'
                  className='cursor-pointer'
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey)
                      return;
                    const matrix = e.currentTarget.getScreenCTM();
                    if (!matrix) return;
                    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
                    const next = pickInternal(
                      view.internalLines!,
                      { x: p.x, y: -p.y },
                      view.ruler?.internal,
                    );
                    if (!next) return;
                    e.stopPropagation();
                    tapOrInspect(e, () => view.pickInternal?.(next));
                  }}
                />
              ))}
            {size === active &&
              view.landmarkPick?.points.map(({ id, at }) => (
                <circle
                  key={id}
                  data-grade-point-pick={id}
                  cx={at.x}
                  cy={-at.y}
                  r={13 * unit}
                  fill='transparent'
                  stroke='none'
                  pointerEvents='all'
                  className='cursor-pointer'
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey)
                      return;
                    const matrix = e.currentTarget.getScreenCTM();
                    if (!matrix || !view.landmarkPick) return;
                    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
                    const q = { x: p.x, y: -p.y };
                    const closest = view.landmarkPick.points.reduce((a, b) =>
                      dist(q, a.at) <= dist(q, b.at) ? a : b,
                    );
                    e.stopPropagation();
                    tapOrInspect(e, () => view.landmarkPick?.select(closest.id));
                  }}
                />
              ))}
            {size === active && view.focusedPath && (
              <g pointerEvents='none' fill='none' strokeLinecap='round' strokeLinejoin='round'>
                <polyline
                  points={line(view.focusedPath)}
                  stroke={paper}
                  strokeWidth={4}
                  vectorEffect='non-scaling-stroke'
                />
                <polyline
                  data-grade-focused-path={size}
                  points={line(view.focusedPath)}
                  stroke={accent}
                  strokeWidth={2}
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            {size === active && view.referenceFoot && view.markPosition && (
              <g pointerEvents='none' stroke={accent} fill={paper}>
                {view.heightFoot && (
                  <g data-grade-height-guide={size}>
                    <polyline
                      points={line([
                        view.heightFoot,
                        { x: view.markPosition.x, y: view.heightFoot.y },
                        view.markPosition,
                      ])}
                      strokeDasharray='3 2'
                      strokeWidth={1.5}
                      fill='none'
                      vectorEffect='non-scaling-stroke'
                    />
                    <circle
                      cx={view.heightFoot.x}
                      cy={-view.heightFoot.y}
                      r={3 * unit}
                      strokeWidth={1.5}
                      vectorEffect='non-scaling-stroke'
                    />
                    {!lens && (
                      <g
                        fontSize={12 * unit}
                        fontWeight='bold'
                        fill={accent}
                        stroke={paper}
                        strokeWidth={4 * unit}
                        paintOrder='stroke'
                      >
                        <GuideDimensions
                          base={view.referenceFoot}
                          target={view.markPosition}
                          shoulder={view.heightFoot}
                          unit={unit}
                        />
                      </g>
                    )}
                  </g>
                )}
                <polyline
                  data-grade-point-offset={size}
                  points={line([view.referenceFoot, view.markPosition])}
                  strokeDasharray='3 2'
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
                <circle
                  cx={view.referenceFoot.x}
                  cy={-view.referenceFoot.y}
                  r={3 * unit}
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            {size === active && view.notchPreview && view.markPosition && (
              <g pointerEvents='none' fill='none'>
                {view.ruler?.stitching && (
                  <polyline
                    points={line([view.markPosition, view.notchPreview[0]])}
                    stroke={accent}
                    strokeDasharray='3 2'
                    vectorEffect='non-scaling-stroke'
                  />
                )}
                <polyline
                  data-grade-notch-preview={size}
                  points={line(view.notchPreview)}
                  stroke={SHEET_INK.red}
                  strokeWidth={2.5}
                  vectorEffect='non-scaling-stroke'
                />
              </g>
            )}
            {size === active && view.markPosition && view.distance !== undefined && (
              <text
                data-grade-distance={size}
                x={view.markPosition.x + (labelLeft ? -14 : 14) * unit}
                textAnchor={labelLeft ? 'end' : 'start'}
                y={-view.markPosition.y + 4 * unit}
                fontSize={12 * unit}
                fontWeight='bold'
                fill={accent}
                stroke={paper}
                strokeWidth={4 * unit}
                paintOrder='stroke'
                pointerEvents='none'
              >
                {view.distance} mm
              </text>
            )}
            {size === active && view.markPosition && (
              <circle
                data-grade-mark-preview={size}
                cx={view.markPosition.x}
                cy={-view.markPosition.y}
                r={(cutNotch ? 8 : view.ruler || view.focusedPath ? 5 : 10) * unit}
                fill={filled ? accent : view.focusedPath ? paper : 'none'}
                stroke={filled ? paper : accent}
                strokeWidth={view.focusedPath ? 2 : undefined}
                strokeDasharray={view.ruler || view.focusedPath ? undefined : '3 2'}
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
            )}
            {size === active &&
              !bind &&
              view.pairPaths?.map((path, i) => (
                <polyline
                  key={i}
                  points={line(path)}
                  data-grade-seam={size}
                  stroke={accent}
                  fill='none'
                  strokeWidth={4}
                  vectorEffect='non-scaling-stroke'
                  opacity={faded(view, 'lengths')}
                  pointerEvents='none'
                />
              ))}
            {/* A deliberate inspection has its own highlight even when static labels are off. */}
            {size === active &&
              view.measured
                ?.filter((part) => part.pieceId === sheet.pieceId)
                .map((part, i) => (
                  <polyline
                    key={i}
                    data-grade-measure={size}
                    points={line(part.points)}
                    fill='none'
                    stroke={accent}
                    strokeWidth={3}
                    vectorEffect='non-scaling-stroke'
                    pointerEvents='none'
                  />
                ))}
            {view.highlight?.size === size && (
              <polyline
                data-grade-length-highlight={size}
                opacity={faded(view, 'lengths')}
                points={line(view.highlight.points)}
                fill='none'
                stroke={accent}
                strokeWidth={3}
                vectorEffect='non-scaling-stroke'
                pointerEvents='none'
              />
            )}
            {!bind &&
              !view.ruler &&
              size === active &&
              layers.lengths !== 'off' &&
              view.spans.map(({ side, mm }, index) => {
                const p = centers[index],
                  other = centers[1 - index];
                const left = other && (p.x < other.x || (p.x === other.x && index === 0));
                const hit = gradeHit(view, 'lengths', () => view.onSpan(side));
                return (
                  <g
                    key={side}
                    data-grade-layer='lengths'
                    opacity={faded(view, 'lengths')}
                    transform={'translate(' + p.x + ' ' + -p.y + ')'}
                    pointerEvents={hit ? 'all' : 'none'}
                    onPointerDown={hit}
                    className={hit ? 'cursor-pointer' : undefined}
                  >
                    <text
                      data-grade-measure={side}
                      textAnchor={left ? 'end' : 'start'}
                      x={(left ? -8 : 8) * unit}
                      y={14 * unit}
                      fill={ink}
                      stroke={paper}
                      strokeWidth={3 * unit}
                      paintOrder='stroke'
                      fontSize={11 * unit}
                    >
                      {Math.round(mm * 10) / 10} mm
                    </text>
                  </g>
                );
              })}
          </g>
        );
      })}
      {!bind &&
        layers.vectors !== 'off' &&
        pointTrace(scene, visible, selected, active).map(({ size, from, at }) => {
          const hit = gradeHit(view, 'vectors', () => view.onMark(size, 'VECTOR ' + selected));
          return (
            <g
              key={size}
              data-grade-vector={size}
              opacity={faded(view, 'vectors') * view.opacity(size)}
              onPointerDown={hit}
              pointerEvents={hit ? 'painted' : 'none'}
              className={hit ? 'cursor-pointer' : undefined}
            >
              {from && (
                <line
                  x1={from.x}
                  y1={-from.y}
                  x2={at.x}
                  y2={-at.y}
                  stroke={accent}
                  strokeDasharray='3 2'
                  vectorEffect='non-scaling-stroke'
                />
              )}
              {size !== active && (
                <circle
                  cx={at.x}
                  cy={-at.y}
                  r={2.25 * unit}
                  fill={view.color(size)}
                  stroke={paper}
                  vectorEffect='non-scaling-stroke'
                />
              )}
            </g>
          );
        })}
      {source?.frame && (
        <g transform={stackSvg(source.frame)}>
          {view.checkedTurn?.size === target && view.checkedTurn && (
            <circle
              data-grade-checked-turn={target}
              cx={view.checkedTurn.at.x}
              cy={-view.checkedTurn.at.y}
              stroke={accent}
              strokeWidth={2 * unit}
              fill='none'
              r={9 * unit}
              pointerEvents='none'
            />
          )}
          {view.revisionVertex !== undefined && source.ring.outline[view.revisionVertex] && (
            <circle
              data-grade-revision-vertex={view.revisionVertex}
              cx={source.ring.outline[view.revisionVertex].x}
              cy={-source.ring.outline[view.revisionVertex].y}
              stroke={accent}
              strokeWidth={2 * unit}
              fill='none'
              r={7 * unit}
              pointerEvents='none'
            />
          )}
          {view.influence?.map(({ side, stations }) => (
            <g
              key={side}
              data-grade-influence={side}
              pointerEvents='none'
              fill={accent}
              stroke={accent}
            >
              {stations.slice(1).map(({ at, weight }, i) => {
                const prev = stations[i];
                return (
                  <g key={i}>
                    <polyline
                      points={line([prev.at, at])}
                      strokeWidth={4}
                      vectorEffect='non-scaling-stroke'
                      opacity={0.14 + (0.86 * (weight + prev.weight)) / 2}
                    />
                    {weight > 0 && (
                      <circle
                        cx={at.x}
                        cy={-at.y}
                        r={(1.5 + weight * 2) * unit}
                        stroke={paper}
                        vectorEffect='non-scaling-stroke'
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          {view.guide && (
            <g data-grade-direction={active} pointerEvents='none' stroke={accent} fill='none'>
              {view.guide.pivot && (
                <polyline
                  points={line([view.guide.pivot, view.guide.at])}
                  strokeDasharray='4 3'
                  vectorEffect='non-scaling-stroke'
                />
              )}
              <g
                transform={
                  'translate(' +
                  view.guide.at.x +
                  ' ' +
                  -view.guide.at.y +
                  ') rotate(' +
                  (-Math.atan2(view.guide.axis.y, view.guide.axis.x) * 180) / Math.PI +
                  ') scale(' +
                  unit +
                  ')'
                }
              >
                <path d='M-34 0H44 M36 -5L44 0L36 5' stroke={paper} strokeWidth={4} />
                <path d='M-34 0H44 M36 -5L44 0L36 5' strokeWidth={1.7} />
              </g>
            </g>
          )}
          {bind && (
            <>
              {source.ring.outline.map((p, i) => (
                <circle
                  data-grade-vertex={i}
                  key={i}
                  cx={p.x}
                  cy={-p.y}
                  r={2 * unit}
                  fill={ink}
                  pointerEvents='none'
                />
              ))}
              {view.pick && (
                <circle
                  data-grade-insertion=''
                  cx={view.pick.at.x}
                  cy={-view.pick.at.y}
                  r={5 * unit}
                  fill={accent}
                  pointerEvents='none'
                />
              )}
              {view.candidates.map((i) => {
                const p = source.ring.outline[i];
                return (
                  p && (
                    <circle
                      key={i}
                      cx={p.x}
                      cy={-p.y}
                      r={4 * unit}
                      fill={accent}
                      pointerEvents='none'
                    />
                  )
                );
              })}
              <polygon
                points={line(source.ring.outline)}
                stroke='transparent'
                strokeWidth={44}
                fill='none'
                vectorEffect='non-scaling-stroke'
                pointerEvents='stroke'
                className='cursor-crosshair'
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const inverse = e.currentTarget.getScreenCTM()?.inverse();
                  if (!inverse) return;
                  const click = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
                  const at = { x: click.x, y: -click.y };
                  if (view.onEdge) {
                    const pick = closestSegment(source.ring.outline, at);
                    if (pick) view.onEdge(pick);
                    return;
                  }
                  view.onBind(
                    vertexChoices(source.ring.outline, at, unit, e.pointerType === 'touch'),
                    at,
                  );
                }}
              />
            </>
          )}
          {!lens && view.onStackEdge && (
            <polygon
              data-grade-stack-edge=''
              points={line(source.ring.outline)}
              stroke='transparent'
              strokeWidth={44}
              fill='none'
              vectorEffect='non-scaling-stroke'
              pointerEvents='stroke'
              className='cursor-crosshair'
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey) return;
                const inverse = e.currentTarget.getScreenCTM()?.inverse();
                if (!inverse) return;
                const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
                const pick = closestSegment(source.ring.outline, { x: p.x, y: -p.y });
                if (!pick) return;
                e.preventDefault();
                e.stopPropagation();
                tapOrInspect(e, () => view.onStackEdge?.(pick));
              }}
            />
          )}
          {stackFrom && stackTo && layers.points !== 'off' && (
            <path
              data-grade-stack-guide={view.stackGuide}
              pointerEvents='none'
              d={'M' + stackFrom.x + ' ' + -stackFrom.y + 'L' + stackTo.x + ' ' + -stackTo.y}
              stroke={accent}
              strokeDasharray='5 4'
              vectorEffect='non-scaling-stroke'
            />
          )}
          {!bind && !view.focusedDrawing && !view.heightFoot && layers.points !== 'off' && (
            <g
              onPointerDown={(e) => {
                const node = e.target;
                if (!(node instanceof SVGCircleElement)) return;
                const id = node.dataset.gradePoint;
                if (!id) return;
                const position = source.ring.anchors.get(id);
                if (!position) return;
                const movable =
                  !view.aligning && (view.editable || !!view.adjustDistance) && id === selected;
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                e.stopPropagation();
                const inverse = node.getScreenCTM()?.inverse();
                if (!inverse) return;
                const { clientX: x, clientY: y, pointerId } = e;
                if (!lens && !view.adjustDistance) {
                  const p = new DOMPoint(x, y).matrixTransform(inverse);
                  const at = { x: p.x + position.x, y: position.y - p.y };
                  const anchors = [...source.ring.anchors.entries()];
                  // The transparent point handles cover the entire armhole.
                  // Compare the visible glyph with the closest vertex before
                  // offering a list of grading points behind the notch.
                  if (view.pickMeasured && view.measuredNotches?.size) {
                    const marks = view.artwork.get(active)?.features?.notches ?? [];
                    const nearest = notchGlyphs(marks, unit)
                      .map((g, index) => ({
                        index,
                        distance: closestSegment(g.points, at)?.distance ?? Infinity,
                      }))
                      .sort((a, b) => a.distance - b.distance);
                    const first = nearest[0],
                      second = nearest[1];
                    const key = first && marks[first.index]?.markId;
                    if (
                      first &&
                      key &&
                      view.measuredNotches.has(key) &&
                      first.distance < (e.pointerType === 'touch' ? 9 : 5) * unit &&
                      (!second || second.distance - first.distance > unit) &&
                      anchors.every(
                        ([name, q]) =>
                          dist(q, at) >
                          Math.max(first.distance, (name === selected ? 4 : 1) * unit),
                      )
                    ) {
                      tapOrInspect(e, () =>
                        view.onMark(active, 'Notch', {
                          kind: 'notches',
                          index: first.index,
                        }),
                      );
                      return;
                    }
                  }
                  const ids = vertexChoices(
                    anchors.map(([, p]) => p),
                    at,
                    unit,
                    e.pointerType === 'touch',
                  ).map((i) => anchors[i][0]);
                  if (ids.length > 1) {
                    tapOrInspect(e, () =>
                      view.onCandidates('points', ids, stackPoint(source.frame!, at)),
                    );
                    return;
                  }
                  if (ids[0] && ids[0] !== id) {
                    tapOrInspect(e, () => view.onPoint(ids[0]));
                    return;
                  }
                }
                if (!movable) {
                  tapOrInspect(e, () => view.onPoint(id));
                  return;
                }
                drag.current = {
                  id: pointerId,
                  x,
                  y,
                  node: node,
                  adjustDistance: view.adjustDistance,
                  pen: e.pointerType === 'pen',
                  inverse,
                  start: new DOMPoint(x, y).matrixTransform(inverse),
                };
                node.setPointerCapture(pointerId);
              }}
              onPointerMove={(e) => move(e, false)}
              onPointerUp={(e) => move(e, true)}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={cancelDrag}
            >
              {[...scene.points.filter((id) => id !== origin), origin].map((id) => {
                const position = source.ring.anchors.get(id);
                if (view.walkInsertAt && selected === id && !stackProtects(stack, id)) return null;
                if (!position || !id) return null;
                const movable =
                  !view.aligning && (view.editable || !!view.adjustDistance) && id === selected;
                const anchor = stackProtects(stack, id);
                const picked = view.pickingPoint
                  ? id === view.pickingPoint
                  : id === origin ||
                    (!!stackTo && id === view.stackGuide) ||
                    view.batchPoints?.includes(id);
                const focus = source.ring.anchors.get(view.pickingPoint ?? origin);
                const crowded =
                  !picked &&
                  focus &&
                  Math.abs(focus.x - position.x) < 40 * unit &&
                  Math.abs(focus.y - position.y) < 18 * unit;
                const subtle = !picked && !anchor && dense?.has(id);

                if (
                  passive &&
                  !picked &&
                  !anchor &&
                  id !== selected &&
                  id !== origin &&
                  passive.dense.has(id) === subtle
                ) {
                  const rest = passive.marks.get(id);
                  if (rest && rest.position.x === position.x && rest.position.y === position.y)
                    return rest.node;
                }
                return pointGlyph({
                  id,
                  position,
                  unit,
                  opacity: pointOpacity,
                  subtle,
                  picked,
                  anchor,
                  lens,
                  movable,
                  hit:
                    layers.points === 'pick' &&
                    (!view.frozen || (!!view.adjustDistance && id === selected)) &&
                    (!lens || id === origin),
                  label:
                    !view.influence &&
                    !(combined && id === view.stackGuide) &&
                    !crowded &&
                    (picked || anchor || (!lens && scene.points.length <= 16)) &&
                    (() => {
                      const label =
                        combined && id === origin
                          ? origin + ' · ' + view.stackGuide
                          : (id === view.walkCutPoint && picked ? 'Cut' : id) +
                            (lens
                              ? ' · ' + gridLabel(sheet, active)
                              : anchor && stack
                                ? ' · ' + stack.kind.toUpperCase()
                                : '');
                      const width = (label.length * 7 + 6) * unit;
                      const left =
                        labelBounds && position.x < (labelBounds.minX + labelBounds.maxX) / 2;
                      const bottom =
                        labelBounds &&
                        position.y <
                          labelBounds.minY + (labelBounds.maxY - labelBounds.minY) * 0.18;
                      // A fitted piece on a short screen can have less than a label's
                      // height above the top edge. Keep its IDs beside the points.
                      const beside =
                        labelBounds && labelBounds.maxY - labelBounds.minY < 235 * unit;
                      const gap = (beside ? 11 : 5) * unit;
                      const offset = {
                        x: lens ? -width / 2 : left ? -width - gap : gap,
                        y: (lens ? -31 : beside ? -8.5 : bottom && !left ? 7 : -24) * unit,
                      };
                      const fitted =
                        placement && viewport
                          ? fitPointLabel(
                              viewport,
                              placement.toDisplay(stackPoint(source.frame!, position)),
                              unit,
                              width,
                              offset,
                            )
                          : offset;
                      if (!fitted) return null;
                      const { x, y } = fitted;
                      const rotation =
                        (placed?.rotationDegrees ?? 0) +
                        (Math.atan2(source.frame!.sin, source.frame!.cos) * 180) / Math.PI;
                      return (
                        <g
                          pointerEvents='none'
                          data-grade-label={id}
                          transform={rotation ? 'rotate(' + rotation + ')' : undefined}
                        >
                          {picked && (
                            <rect x={x} y={y} width={width} height={17 * unit} fill={ink} />
                          )}
                          <text
                            x={x + 3 * unit}
                            y={y + 12 * unit}
                            fill={picked ? paper : ink}
                            stroke={picked ? 'none' : paper}
                            strokeWidth={3 * unit}
                            paintOrder='stroke'
                            fontWeight='bold'
                            fontSize={11 * unit}
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })(),
                });
              })}
            </g>
          )}
          {!lens && view.batchPick?.piece === sheet.pieceId && (
            <BatchTargets pick={view.batchPick} unit={unit} />
          )}
          {view.walkInsertAt && (
            <g
              data-lens-insert=''
              pointerEvents='none'
              stroke={accent}
              transform={
                'translate(' +
                view.walkInsertAt.x +
                ' ' +
                -view.walkInsertAt.y +
                ') scale(' +
                unit +
                ')'
              }
            >
              <circle r={8} fill={paper} strokeWidth={2} />
              <path d='M-4 0H4M0 -4V4' strokeWidth={2} />
            </g>
          )}
          {view.influence && view.onReach && (
            <InfluenceHandles guide={view.influence} unit={unit} onChange={view.onReach} />
          )}
        </g>
      )}
      {source?.frame && !bind && view.allowancePick?.size === active && (
        <g transform={stackSvg(source.frame)}>
          <AllowanceEdgePick pick={view.allowancePick} unit={unit} />
        </g>
      )}
    </g>
  );
}
