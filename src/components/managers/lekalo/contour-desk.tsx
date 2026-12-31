import { deskVersion, type GradeOrigin } from './contour-session';
import { draftRuler } from './grading/draft-ruler';
import { AlignIcon } from './canvas-input';
import { EnterFullScreenIcon } from 'ui';
import { checkChangedPieces } from './studio-check';
import { CheckBoard } from './studio-check-view';
import { StudioBoard } from './studio-board';
import { GrabContour, useLayoutMemory, useLayoutTable, LayoutBar, TableInk } from './desk-layout';
import { linkWarnings } from './desk-links';
import { tasks, resolveLandmark } from './desk-landmarks';
import { FitBoard, type FitMode } from './desk-fit-view';
import { DeskState, Surface } from './desk-surface';
import type { DeskTool } from './desk-tools';
import type { ShirtPoint as DeskPoint } from './fixture';
import type { BoundaryReference } from './point-line-binding';
import { InternalEditor } from './internal-editor';
import { internalPatch } from './internal-desk';
import { Sizes, GradeInk, rangeIntent, type RangeSelection } from './desk-sizes';
import { gradeCommit } from './desk-grading';
import { AlignedPiece, JointGuide, useAlignment } from './desk-joint';
import type { Alignment } from './desk-align';
import { RulerContext, MeasureInk } from './desk-ruler';
import { readWatch, type Watch } from './desk-measures';
import { GradeChecks } from './hand-grades';
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { shirtWorkspaceIdentity } from './fixture';
import { contourBackup, contourStamp } from './contour-storage';
import { bboxOf } from 'lib/grade-map/geom';
import type { ShirtFixture } from './fixture';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { shownPrecisionCut } from './precision-pattern-preview';
import { DraftImpact } from './contour-impact';
import { seamBrief, seamLabel, namedSeam, seamHeadline } from './contour-pair';
import { seamWithinTolerance } from './contour-seams';
import { Command, useContourSurface } from './contour-controls';
import {
  coords,
  reviewContour,
  ReviewNotes,
  type ContourPlan,
  type Proposal,
} from './contour-review';
import type { Change } from './contour-fit';
import {
  beginDesk,
  draftResult,
  readDeskPreview,
  restoreDesk,
  stageDesk,
  travelDesk,
  commitDesk,
  type DeskCommand,
} from './contour-session';
import type { Tolerance } from './contour-seams';

export type Entry = {
  first: string;
  change: Pick<Change, 'id'>;
  steps: DeskCommand[];
};
export type DeskBinding = {
  shared?: boolean;
  seamId?: string;
  aligned?: boolean;
  peerPreview?: (next?: ShirtFixture) => void;
  accept: { current: (() => void) | undefined };
  pending: { current: (() => Proposal | undefined | false) | undefined };
  preview: (review: ReturnType<typeof reviewContour> | undefined) => void;
  ruler?: ReturnType<typeof draftRuler>;
  stage: (steps: DeskCommand[], peer?: string, returnTo?: GradeOrigin) => void;
  interrupt: { current: (() => void) | undefined };
};
type Camera = { x: number; y: number; zoom: number; unit?: number; pinpoint?: boolean };
export type BoardDrawing = Omit<PaneProps, 'cameras'> & { hideSeamLabel?: boolean };
export type PaneProps = {
  companions?: string[];
  annotate?: (piece: string, unit: number) => ReactNode;
  lengths?: Map<string, string>;
  relatedChange?: Change;
  seamId?: string;
  choosePiece?: (id: string) => void;
  canEdit?: boolean;
  field?: { key: string; frame: XY[]; render: (unit: number) => ReactNode };
  pick?: (point: XY, unit: number) => void;
  lines?: boolean;
  id: string;
  source: ShirtFixture;
  fixture: ShirtFixture;
  change?: Change;
  active: boolean;
  fit: number;
  cameras: Map<string, Camera>;
  activate: () => void;
  interrupt: () => void;
  aligned?: Alignment;
  focus?: XY;
  measure?: ReturnType<typeof readWatch>;
  inspect?: XY[];
  handles: (unit: number) => ReactNode;
};
type XY = { x: number; y: number };
const middle = (a: XY, b: XY) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const span = (a: XY, b: XY) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
export function PieceInk({
  id,
  source,
  fixture,
  active,
  unit,
  inspect,
  change,
}: Pick<PaneProps, 'id' | 'source' | 'fixture' | 'active' | 'inspect' | 'change'> & {
  unit: number;
}) {
  const piece = fixture.pieces.find((p) => p.pieceId === id)!;
  const cut = shownPrecisionCut(fixture, piece);
  const before = shownPrecisionCut(source, source.pieces.find((p) => p.pieceId === id) ?? piece);
  const sewing = shirtStitchingContour(fixture, id);
  const features = shirtConstructionFeatures(fixture, id);
  const rings = [
    cut,
    ...(fixture.tableProjection.pieces
      .find((p) => p.pieceId === id)
      ?.contours.filter((c) => c.role === 'hole')
      .map((c) => c.vertices.map((v) => v.pointMm)) ?? []),
  ];
  return (
    <g pointerEvents='none' fill='none'>
      <path
        d={rings.map((r) => 'M' + coords(r) + 'Z').join(' ')}
        fillRule='evenodd'
        fill='var(--color-pageBg)'
        stroke='var(--color-textColor)'
        vectorEffect='non-scaling-stroke'
      />
      <polygon
        fill={active && source !== fixture ? 'var(--color-highlightColor)' : 'none'}
        fillOpacity={0.05}
        points={coords(before)}
        stroke='var(--color-labelColor)'
        strokeDasharray='4 4'
        vectorEffect='non-scaling-stroke'
      />
      {features && (
        <CadTablePieceFeatureMarks
          features={features}
          materialRings={rings}
          unit={unit}
          hiddenLayers={
            new Set([
              'pieceLabel',
              'materialLabel',
              'textMarks',
              ...(active && !inspect ? (['notches'] as const) : []),
            ])
          }
          notchDisplay={{ showAllowance: true, resolveId: () => '', onSelect: () => {} }}
        />
      )}
      {sewing && (
        <polygon
          points={coords(sewing)}
          stroke='var(--color-labelColor)'
          strokeDasharray='3 3'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {(change?.row?.sides ?? change?.sides ?? [])
        .flat()
        .filter((p) => p.pieceId === id)
        .map((part, i) => (
          <polyline
            key={i}
            points={coords(part.samples)}
            stroke={active ? 'var(--color-highlightColor)' : 'var(--color-textColor)'}
            strokeDasharray={active ? undefined : '6 3'}
            strokeWidth={active ? 2.5 : 2}
            vectorEffect='non-scaling-stroke'
          />
        ))}
    </g>
  );
}
type EdgeEntry = DeskPoint & { inverse?: DOMMatrix };
function makePaper() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'h-full min-h-0 w-full min-w-0 touch-none');
  return {
    svg,
    contact: { current: undefined as globalThis.PointerEvent | undefined },
    anchor: undefined as { pointer: number; at: XY; unit: number } | undefined,
  };
}
const Paper = createContext<ReturnType<typeof makePaper> | null>(null);
function Pane({
  field,
  lines,
  pick,
  id,
  source,
  fixture,
  active,
  fit,
  cameras,
  change,
  activate,
  interrupt,
  handles,
  inspect,
  measure,
  aligned,
  focus,
}: PaneProps) {
  const paper = useContext(Paper)!;
  const { svg, contact } = paper;
  const slot = useRef<HTMLDivElement>(null);
  const view = useRef(svg);
  useLayoutEffect(() => {
    slot.current!.appendChild(svg);
    return () => svg.remove();
  }, [svg]);
  const [layer, setLayer] = useState<SVGGElement | null>(null);
  const cancel = useRef<(() => void) | undefined>(undefined);
  const [inspection, inspectCut] = useState<readonly DeskPoint[]>();
  const piece = fixture.pieces.find((p) => p.pieceId === id)!;
  const cut = shownPrecisionCut(fixture, piece);
  const before = shownPrecisionCut(source, source.pieces.find((p) => p.pieceId === id) ?? piece);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const viewId = field?.key ?? id;
  const [normal, setNormal] = useState<Camera | undefined>(() => cameras.get(viewId));
  const [detail, setDetail] = useState<Camera>();
  const stored = aligned || inspection ? detail : normal;
  const setCamera = aligned || inspection ? setDetail : setNormal;
  useLayoutEffect(() => setDetail(undefined), [!!aligned, aligned?.progress, inspection]);
  const lastFit = useRef(fit);
  useLayoutEffect(() => {
    if (normal) cameras.set(viewId, normal);
    else cameras.delete(viewId);
  }, [normal, cameras, viewId]);
  const touches = useRef(new Map<number, XY>());
  const handoff = useRef<{ at: XY; unit: number; client: XY } | undefined>(undefined);
  useLayoutEffect(() => {
    const event = contact.current;
    if (!event) return;
    const client = { x: event.clientX, y: event.clientY };
    touches.current.set(event.pointerId, client);
    if (paper.anchor?.pointer === event.pointerId) handoff.current = { ...paper.anchor, client };
    paper.anchor = undefined;
  }, [contact]);
  // A finger on an edge can be the first contact of a pinch. Keep the
  // current tool until a tap ends or a one-finger drag crosses the tap slop.
  const pendingGrab = useRef<
    | {
        start: globalThis.PointerEvent;
        grab: (contact?: globalThis.PointerEvent) => void;
      }
    | undefined
  >(undefined);
  const moving = useRef(false);
  const tap = useRef<XY | undefined>(undefined);
  const reset = () => {
    tap.current = undefined;
    contact.current = undefined;
    handoff.current = undefined;
    pendingGrab.current = undefined;
    touches.current.clear();
    moving.current = false;
  };
  const resize = useCallback(() => {
    const svg = view.current;
    if (!svg) return;
    // Header and tool rows settle after the editor mounts. Re-anchor the
    // drawing on each resize until the original contact ends.
    if (handoff.current) {
      const { at, unit, client } = handoff.current;
      const r = svg.getBoundingClientRect();
      const x = at.x + (r.left + r.width / 2 - client.x) * unit;
      const y = at.y + (r.top + r.height / 2 - client.y) * unit;
      setNormal((prev) =>
        prev?.x === x && prev.y === y && prev.unit === unit ? prev : { x, y, zoom: 1, unit },
      );
    }
    const w = Math.max(1, svg.clientWidth);
    const h = Math.max(1, svg.clientHeight);
    setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
  }, []);
  useLayoutEffect(() => {
    const svg = view.current!;
    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(svg);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('resize', reset);
    return () => {
      obs.disconnect();
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('blur', reset);
      window.removeEventListener('resize', reset);
    };
  }, []);
  useLayoutEffect(() => {
    if (lastFit.current !== fit) setCamera(undefined);
    lastFit.current = fit;
  }, [fit, setCamera]);
  useLayoutEffect(() => {
    if (layer && handoff.current) resize();
  }, [layer, resize]);
  const { w, h } = size;
  const box = bboxOf(
    field?.frame.map((p) => ({ x: p.x, y: -p.y })) ??
      (inspection ? [...inspection] : [...cut, ...before, ...(inspect ?? [])]),
  );
  const base = aligned
    ? 150 / Math.min(w, h)
    : Math.max(
        (box.maxX - box.minX) / Math.max(w - 68, w * 0.66),
        (box.maxY - box.minY) / Math.max(h - 68, h * 0.66),
        0.001,
      );
  // An explicit pan or zoom uses paper units per pixel. A tool can resize
  // its controls without silently changing the drawing scale.
  const camera = stored?.unit ? { ...stored, zoom: base / stored.unit } : stored;
  const center =
    camera ??
    (aligned
      ? { x: (focus ?? aligned.fixed.at).x, y: -(focus ?? aligned.fixed.at).y, zoom: 1 }
      : { x: (box.maxX + box.minX) / 2, y: -(box.maxY + box.minY) / 2, zoom: 1 });
  const unit = base / center.zoom;
  function zoom(at: XY, to: XY, factor: number) {
    const rect = view.current!.getBoundingClientRect();
    setCamera((prev) => {
      const c = prev?.unit ? { ...prev, zoom: base / prev.unit } : prev ?? center;
      const z = Math.min(150, Math.max(aligned ? 0.04 : 0.5, c.zoom * factor));
      const x = rect.x + w / 2,
        y = rect.y + h / 2;
      return {
        zoom: z,
        unit: base / z,
        x: c.x + base * ((at.x - x) / c.zoom - (to.x - x) / z),
        y: c.y + base * ((at.y - y) / c.zoom - (to.y - y) / z),
      };
    });
  }
  useEffect(() => {
    const svg = view.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (touches.current.size) return;
      const at = { x: e.clientX, y: e.clientY };
      zoom(at, at, Math.exp(-e.deltaY * 0.002));
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  });
  const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
  function start(e: PointerEvent<SVGGElement>) {
    // The toolbar, keypad and seam inspector are React portals. Only contacts
    // on the actual sheet belong to the pattern camera.
    if (!e.nativeEvent.composedPath().includes(e.currentTarget)) return;
    const t = touches.current;
    handoff.current = undefined;
    pendingGrab.current = undefined;
    t.set(e.pointerId, point(e));
    const hit = e.target instanceof Element ? e.target.closest('[data-layout-piece]') : null;
    tap.current =
      t.size === 1 && e.button === 0 && (!hit || hit.getAttribute('data-layout-piece') === id)
        ? point(e)
        : undefined;
    if (
      t.size >= 2 ||
      e.button === 1 ||
      (e.target instanceof Element && e.target.hasAttribute('data-paper-background'))
    ) {
      if (t.size === 2) {
        tap.current = undefined;
        cancel.current?.();
        interrupt();
      }
      moving.current = true;
      for (const key of t.keys())
        if (e.currentTarget.isConnected) e.currentTarget.setPointerCapture(key);
      e.stopPropagation();
    }
  }
  function move(e: PointerEvent<SVGGElement>) {
    const t = touches.current;
    if (!t.has(e.pointerId)) return;
    const pending = pendingGrab.current;
    if (pending?.start.pointerId === e.pointerId) {
      t.set(e.pointerId, point(e));
      const { start, grab } = pending;
      if (Math.hypot(start.clientX - e.clientX, start.clientY - e.clientY) > 5) {
        pendingGrab.current = undefined;
        grab(start);
      }
      return;
    }
    if (tap.current && span(tap.current, point(e)) > 5) tap.current = undefined;
    const a = Array.from(t.values());
    t.set(e.pointerId, point(e));
    if (!moving.current) return;
    e.stopPropagation();
    const b = Array.from(t.values());
    if (t.size === 2)
      zoom(middle(a[0]!, a[1]!), middle(b[0]!, b[1]!), span(b[0]!, b[1]!) / span(a[0]!, a[1]!));
    if (t.size === 1) zoom(a[0]!, b[0]!, 1);
  }
  function end(e: PointerEvent) {
    const t = touches.current;
    if (!t.has(e.pointerId)) return;
    const pending = pendingGrab.current;
    if (pending?.start.pointerId === e.pointerId) {
      pendingGrab.current = undefined;
      if (e.type === 'pointerup') pending.grab();
    }
    if (
      pick &&
      tap.current &&
      t.size === 1 &&
      e.type === 'pointerup' &&
      span(tap.current, point(e)) < 6
    ) {
      const local =
        field &&
        Array.from(svg.querySelectorAll<SVGGElement>('[data-layout-piece]')).find(
          (el) => el.dataset.layoutPiece === id,
        );
      const matrix = (local || svg).getScreenCTM();
      if (matrix) {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
        pick({ x: p.x, y: -p.y }, unit);
      }
    }
    if (contact.current?.pointerId === e.pointerId) contact.current = undefined;
    handoff.current = undefined;
    t.delete(e.pointerId);
    if (!t.size) moving.current = false;
  }
  useLayoutEffect(() => {
    svg.dataset.deskPiece = id;
    if (active) svg.dataset.active = 'true';
    else delete svg.dataset.active;
    svg.setAttribute(
      'viewBox',
      [center.x - (w * unit) / 2, center.y - (h * unit) / 2, w * unit, h * unit].join(' '),
    );
  }, [svg, id, active, center.x, center.y, w, h, unit]);
  return (
    <div ref={slot} className='contents'>
      {createPortal(
        <g
          onPointerDownCapture={(e) => {
            if (normal?.pinpoint) setNormal({ ...normal, pinpoint: false });
            start(e);
          }}
          onPointerMoveCapture={move}
          onPointerUpCapture={end}
          onPointerCancelCapture={end}
          onLostPointerCaptureCapture={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) end(e);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!active && tap.current) activate();
          }}
        >
          <rect
            data-paper-background=''
            x={center.x - w * unit}
            y={center.y - h * unit}
            width={2 * w * unit}
            height={2 * h * unit}
            fill='transparent'
          />
          {!field && !lines && (
            <PieceInk {...{ source, fixture, id, active, unit, inspect, change }} />
          )}
          {aligned && (
            <AlignedPiece aligned={aligned} source={source} unit={unit} measure={measure} />
          )}
          {!active && <MeasureInk reading={measure} id={id} unit={unit} />}
          <g ref={setLayer} data-pattern-layer='' />
          {active && layer && w > 1 && h > 1 && (
            <Surface.Provider
              value={{
                layer,
                contact,
                deferGrab: (start, grab) => {
                  tap.current = undefined;
                  pendingGrab.current = { start, grab };
                },
                center,
                w,
                h,
                base,
                resize,
                setView: (next) => setCamera(next && { ...next, unit: base / next.zoom }),
                pan: zoom,
                cancel,
                inspect: inspectCut,
              }}
            >
              {field ? field.render(unit) : handles(unit)}
            </Surface.Provider>
          )}
          {stored?.pinpoint && (
            <circle
              data-desk-location=''
              cx={stored.x}
              cy={stored.y}
              r={15 * unit}
              stroke='var(--color-highlightColor)'
              strokeWidth={1.5 * unit}
              strokeDasharray={4 * unit + ' ' + 3 * unit}
              fill='none'
              pointerEvents='none'
            />
          )}
          {aligned && <JointGuide aligned={aligned} unit={unit} />}
        </g>,
        svg,
      )}
    </div>
  );
}

// Boards supply tools and annotations. The paper, pose store and viewport
// belong to the editing session, including when a tool focuses a joint.
function BoardSheet({
  drawing,
  source,
  ids,
  memory,
  cameras,
  name,
  edit,
}: {
  drawing: BoardDrawing;
  source: ShirtFixture;
  ids: string[];
  memory: ReturnType<typeof useLayoutMemory>;
  cameras: PaneProps['cameras'];
  name: (id: string) => string;
  edit: (id: string, at: XY, event?: globalThis.PointerEvent) => void;
}) {
  const { id, fixture, change, seamId, choosePiece, canEdit } = drawing;
  const [reset, refit] = useState(0);
  const [arranging, setArranging] = useState<string>();
  const target = arranging && ids.includes(arranging) ? arranging : id;
  const table = useLayoutTable(source, ids, target, () => refit((r) => r + 1), memory, seamId);
  const multi = ids.length > 1 && !drawing.aligned;
  useLayoutEffect(() => {
    table.abort();
    table.move(false);
    setArranging(undefined);
  }, [table.key, multi]);
  if (!multi)
    return (
      <Pane
        key={id}
        {...drawing}
        cameras={cameras}
        handles={(unit) => (
          <>
            {canEdit && !drawing.aligned && (
              <GrabContour source={fixture} id={id} unit={unit} edit={edit} />
            )}
            {drawing.annotate?.(id, unit)}
            {drawing.handles(unit)}
          </>
        )}
      />
    );
  return (
    <div className='relative flex min-w-0 flex-1' data-board-table=''>
      <Pane
        {...drawing}
        key={table.key}
        cameras={cameras}
        fit={drawing.fit + reset}
        pick={table.moving ? undefined : drawing.pick}
        interrupt={() => {
          table.abort();
          drawing.interrupt();
        }}
        field={{
          key: table.key,
          frame: table.frame,
          render: (unit) => (
            <TableInk
              table={table}
              source={fixture}
              active={table.moving ? target : id}
              name={name}
              unit={unit}
              lengths={drawing.lengths}
              change={change}
              related={drawing.relatedChange}
              seam={seamId}
              brief={
                drawing.hideSeamLabel ? undefined : change && seamBrief(namedSeam(change, name))
              }
              select={(other) => (table.moving ? setArranging(other) : choosePiece?.(other))}
              edit={canEdit ? edit : undefined}
              editActive
              render={(part) => (
                <>
                  <PieceInk
                    source={drawing.source}
                    fixture={fixture}
                    id={part}
                    unit={unit}
                    inspect={[]}
                    active={part === id}
                    change={change}
                  />
                  {drawing.annotate?.(part, unit)}
                  {part === id && (
                    <g style={table.moving ? { pointerEvents: 'none', opacity: 0.25 } : undefined}>
                      {drawing.handles(unit)}
                    </g>
                  )}
                </>
              )}
            />
          ),
        }}
      />
      <div className='absolute bottom-1 left-1 flex max-w-full items-center overflow-x-auto bg-bgColor'>
        <Command
          label='Arrange pieces'
          pressed={table.moving}
          onClick={() => {
            table.abort();
            setArranging(undefined);
            table.move(!table.moving);
          }}
        >
          {table.moving ? 'Done' : 'Arrange'}
        </Command>
        {table.moving && (
          <>
            <Command label='Rotate left' onClick={() => table.rotate(-15)}>
              −15°
            </Command>
            <Command label='Rotate right' onClick={() => table.rotate(15)}>
              +15°
            </Command>
            <Command onClick={table.clear}>Reset</Command>
            <Command onClick={table.fit}>Fit all</Command>
          </>
        )}
      </div>
    </div>
  );
}
type Binding = DeskBinding & {
  openLines: (reference?: BoundaryReference, focus?: string, tool?: DeskTool) => void;
  nativeIds: Map<string, string>;
  selections: Map<string, import('./contour-editor').ContourSelection>;
  enterEdge?: EdgeEntry;
  covered: boolean;
  session: boolean;
  linked: boolean;
  join: (entry: Entry) => void;

  active: string;
  ids: string[];
  plan: ContourPlan;
  fit: () => void;
  leave: () => void;
  select: (id: string) => void;
  undo?: () => void;
  redo?: () => void;
};
type Props = {
  origin?: GradeOrigin;

  resumeGrade?: (link: GradeOrigin, raw: string) => void;
  returnToPiece: (id: string) => void;
  dxfSource?: import('./export-project').ShirtDxfSource;
  initialInternal?: boolean;
  initialDetail?: XY;
  first: string;
  canvas: HTMLDivElement;
  unit: number;
  root: ContourPlan;
  poms: readonly import('./points-of-measure').ShirtPom[];

  current: ShirtFixture;
  skipped: ReadonlySet<string>;
  tolerance: Tolerance;
  labels: { id: string; label: string }[];
  exit: () => void;
  grades?: import('./hand-grades').GradeReader;
  editor: (binding: Binding, unit: number) => ReactNode;
};
function draftSnapshot(next: ReturnType<typeof beginDesk>) {
  const outlines = [
    ...new Set(
      next.past.flatMap((step) =>
        'fitting' in step
          ? step.steps.map((p) => p.pieceId)
          : 'pair' in step
            ? step.pair.map((s) => s.pieceId)
            : 'internal' in step
              ? [step.pieceId, ...step.internal.put.map((m) => m.pieceId)]
              : [step.pieceId],
      ),
    ),
  ].flatMap((id) => {
    const fixture = next.plan.candidate;
    const piece = fixture.pieces.find((p) => p.pieceId === id);
    if (!piece) return [];
    const ring = shownPrecisionCut(fixture, piece);
    const stride = Math.ceil(ring.length / 256);
    return [
      {
        id,
        points: ring
          .filter((_, k) => k % stride === 0)
          .map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2) })),
      },
    ];
  });
  return { outlines, result: draftResult(next.plan) };
}

const restoringPreview = (panel?: string) =>
  panel === 'restore' || panel === 'conflict' || panel === 'forget';
export function ContourDesk({
  origin,
  resumeGrade,
  returnToPiece,
  initialInternal = false,
  initialDetail,
  first,
  canvas,
  unit,
  root,
  current,
  skipped,
  tolerance,
  labels,
  exit,
  grades,
  dxfSource,
  poms,
  editor,
}: Props) {
  const [paper] = useState(makePaper);
  const [selections] = useState(
    () => new Map<string, import('./contour-editor').ContourSelection>(),
  );
  const memory = useLayoutMemory();
  const [snapping, snap] = useState(true);
  const [points, setPoints] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [startTool, setStartTool] = useState<DeskTool | 'row' | 'links'>();
  const [fitSeam, setFitSeam] = useState<string>();
  const [enterEdge, setEnterEdge] = useState<EdgeEntry>();

  const [internal, setInternal] = useState(initialInternal);
  const [shared, setShared] = useState(initialInternal);
  const [edgeStart, setEdgeStart] = useState<BoundaryReference>();
  const [markId, setMarkId] = useState<string>();
  const [nativeIds] = useState(() => new Map<string, string>());
  const [history, setState] = useState<ReturnType<typeof beginDesk>>();
  const initial = useMemo(() => beginDesk(current, root), [current, root]);
  const state = history ?? initial;
  const [snapshots] = useState(() => new WeakMap<typeof state, ReturnType<typeof draftSnapshot>>());
  const source = state.source;
  const [pins, setPins] = useState<Watch[]>([]);
  const [active, setActive] = useState(first);
  const [selected, setSelected] = useState<string>();
  const [backup] = useState(() =>
    contourBackup(shirtWorkspaceIdentity(current) + ':' + current.projection.sizeToken),
  );
  const [follow, setFollow] = useState<import('./contour-review').ConstructionRequest>();
  const [panel, setPanel] = useState<
    | 'fitting'
    | 'sizes'
    | 'confirmDiscard'
    | 'warnings'
    | 'changes'
    | 'discard'
    | 'restore'
    | 'conflict'
    | 'forget'
    | undefined
  >(() => (backup.read() ? 'restore' : undefined));
  useLayoutEffect(() => {
    if (panel !== 'warnings') setFollow(undefined);
  }, [panel]);
  const [constructionStart, setConstructionStart] = useState<{
    mode: 'spread' | 'dart' | 'pivot';
    dart?: string;
  }>();
  const [fitMode, setFitMode] = useState<FitMode | 'Construct' | 'Check'>('Shape');
  const board = panel === 'sizes' || panel === 'fitting';
  useEffect(() => {
    if (board) setEnterEdge(undefined);
  }, [board]);
  const [resumeSizes, setResumeSizes] = useState<import('./contour-session').SizeIntent>();
  const [sizeFocus, setSizeFocus] = useState<{
    size?: string;
    issue?: import('./production-issue').ProductionIssue;
  }>();
  const [selection, setRange] = useState<RangeSelection>();
  const [gradeCameras] = useState(() => new Map<string, Camera>());
  const range = selection?.plan === state.plan ? selection : undefined;
  const hasBase = !!state.past.length;
  const appliedSizes = [
    ...(hasBase ? [source.projection.sizeToken] : []),
    ...(range?.rows.map((r) => r.size) ?? []),
  ];
  const cancelSize = useRef<(() => boolean) | undefined>(undefined);
  const [message, setMessage] = useState('');
  const [unsaved, setUnsaved] = useState(false);
  useEffect(() => {
    // Surface a stale draft when returning to the canvas, before the next gesture.
    const recheck = () => {
      if (document.hidden) return;
      try {
        backup.check();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : String(error));
      }
    };
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key.endsWith(backup.key)) recheck();
    };
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [backup]);
  const [peer, setPeer] = useState<ShirtFixture>();
  const [inspected, highlight] = useState<import('./contour-dependencies').MeasurementChange>();
  const inspection =
    panel === 'changes' && inspected
      ? { mm: inspected.after, segments: inspected.segments }
      : undefined;
  const [preview, setPreview] = useState<ReturnType<typeof reviewContour>>();
  const [fit, setFit] = useState<Record<string, number>>({});
  const [cameras] = useState(() => {
    const initial = new Map<string, Camera>();
    if (initialDetail) {
      initial.set(first, { x: initialDetail.x, y: -initialDetail.y, zoom: 4, pinpoint: true });
    }
    return initial;
  });
  const pending = useRef<DeskBinding['pending']['current']>(undefined);
  const accept = useRef<(() => void) | undefined>(undefined);
  const interrupt = useRef<(() => void) | undefined>(undefined);
  const review = useMemo(
    () =>
      reviewContour(
        source,
        state.plan.candidate,
        first,
        skipped,
        tolerance,
        undefined,
        undefined,
        selected ? new Set([selected]) : undefined,
      ),
    [source, state.plan, first, skipped, tolerance.limit, tolerance.unit, selected],
  );
  const change = selected ? review.seams.find((s) => s.id === selected) : undefined;
  const live = preview?.seams.find((s) => s.id === selected) ?? change;
  const issues = review.seams.filter((s) => !seamWithinTolerance(s, tolerance));
  const unknown = review.notices.filter(
    (n) => n.status === 'Not measured' || n.status === 'Removed',
  );
  const sizes = [
    ...new Set([
      ...source.sizeOptions,
      ...review.otherSizes,
      ...(source.gradeContours.get(active)?.keys() ?? []),
    ]),
  ].filter((s) => s !== review.size);
  const anchorsChanged =
    JSON.stringify(state.plan.geometry?.fitLandmarks ?? []) !==
    JSON.stringify(root.geometry?.fitLandmarks ?? []);
  const rulesChanged = JSON.stringify(state.plan.rules ?? []) !== JSON.stringify(root.rules ?? []);
  const copy = useMemo(
    () => (restoringPreview(panel) ? readDeskPreview(backup.read()) : undefined),
    [panel, backup],
  );
  const conflict = useRef(false);
  const [abandon, setAbandon] = useState(false);
  const linkAlerts = useMemo(
    () => linkWarnings(state.plan, review.changedIds, skipped),
    [state.plan, review, skipped],
  );
  const attention = issues.length > 0 || unknown.length > 0 || linkAlerts.length > 0;
  const reviewRegion = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!panel || !reviewRegion.current || panel === 'sizes') return;
    const previous = document.activeElement;
    const surface = reviewRegion.current;
    const lock = restoringPreview(panel);
    // A new interaction outside the confirmation abandons discard, never the draft.
    const resume = (event: Event) => {
      if (event.target instanceof Node && !surface.contains(event.target)) setPanel(undefined);
    };
    if (panel === 'confirmDiscard') {
      document.addEventListener('pointerdown', resume, true);
      document.addEventListener('focusin', resume, true);
    }
    const blocked = lock
      ? Array.from(
          canvas.querySelectorAll<HTMLElement>(
            ':scope > [data-contour-tools]:not([inert]),:scope > [data-cad-zero-connect-canvas-v1]:not([inert])',
          ),
        )
      : [];
    for (const element of blocked) element.inert = true;
    surface.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', resume, true);
      document.removeEventListener('focusin', resume, true);
      for (const element of blocked) element.inert = false;
      if (
        previous instanceof HTMLElement &&
        previous.isConnected &&
        surface.contains(document.activeElement)
      )
        previous.focus({ preventScroll: true });
    };
  }, [panel, canvas]);
  const members = (s: Change) =>
    [...new Set(s.sides.flat().map((part) => part.pieceId))].filter(
      (id) => labels.some((p) => p.id === id) && source.pieces.some((p) => p.pieceId === id),
    );
  const [layoutIds, showTable] = useState<string[]>();
  const related = change
    ? members(change)
    : shared || internal
      ? [active]
      : [...new Set([shared ? active : first, ...state.past.map((p) => p.pieceId)])].filter((id) =>
          labels.some((l) => l.id === id),
        );
  const ids = layoutIds && !internal ? [...new Set([...layoutIds, active])] : related;
  if (!ids.includes(active)) ids.unshift(active);
  const onTable = !!layoutIds || ids.length > 1;
  const solo = !root.internal && !shared && !selected && active === first && !layoutIds;
  const [refit, setRefit] = useState(0);
  const [tableCameras] = useState(() => new Map<string, Camera>());
  const table = useLayoutTable(
    source,
    ids,
    active,
    () => {
      tableCameras.clear();
      setRefit((r) => r + 1);
    },
    memory,
    selected,
  );
  const tabs = [...new Set([first, ...ids, active, ...review.changedIds])].filter((id) =>
    labels.some((p) => p.id === id),
  );
  const session = !!history;
  const restoring = restoringPreview(panel);
  useContourSurface(canvas);

  const name = (id: string) =>
    labels.find((p) => p.id === id)?.label ?? state.plan.candidate.pieceDisplayNames.get(id) ?? id;
  const alignment = useAlignment(state.plan.candidate, source, change?.id, active, name, peer);
  const stack = useRef<HTMLDivElement>(null);
  const noticeRow = useRef<HTMLDivElement>(null);
  const hasNotice = !!(message || unsaved);
  useLayoutEffect(() => {
    const rows = [stack.current, noticeRow.current].filter((n): n is HTMLDivElement => !!n);
    if (!rows.length) return;
    const sync = () =>
      canvas.style.setProperty(
        '--desk-rows',
        rows.reduce((height, row) => height + row.offsetHeight, 0) + 'px',
      );
    const observer = new ResizeObserver(sync);
    rows.forEach((row) => observer.observe(row));
    sync();
    return () => {
      observer.disconnect();
      canvas.style.removeProperty('--desk-rows');
    };
  }, [canvas, session, restoring, board, internal, !!change, ids.length, !!layoutIds, hasNotice]);
  function guard(fn: () => void) {
    try {
      setMessage('');
      fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }
  function version(plan: ContourPlan) {
    return contourStamp([plan.version, tolerance.unit, tolerance.limit, [...skipped].sort()]);
  }
  function save(
    next: typeof state,
    id = active,
    seam: string | null | undefined = selected,
    watches = pins,
    lines = internal,
    focus: string | undefined = active === id && internal === lines ? markId : undefined,
    returnTo = origin,
    selectedRange = next.plan === state.plan ? range : undefined,
  ) {
    backup.check();
    setEnterEdge(undefined);
    setMeasuring(false);
    const previousIntent = rangeIntent(range);
    const recheck =
      !selectedRange &&
      (previousIntent?.local?.length
        ? previousIntent
        : resumeSizes?.local?.length
          ? resumeSizes
          : undefined);
    if (recheck) setResumeSizes(recheck);
    if (next.plan !== state.plan) setRange(undefined);
    setState(next);
    setMarkId(focus);
    setActive(id);
    if (alignment.on && selected !== seam) alignment.toggle();
    setSelected(seam ?? undefined);
    setPanel(undefined);
    try {
      if (!next.past.length && !next.future.length && !selectedRange?.rows.length && !recheck) {
        if (range?.rows.length || resumeSizes) backup.clear();
        return;
      }
      // Switching a selection changes the recovery target, not the geometry.
      const snapshot = snapshots.get(next) ?? draftSnapshot(next);
      snapshots.set(next, snapshot);
      backup.save({
        // Persist intent only. Recompute the size documents and guards on resume.
        sizeIntent: rangeIntent(selectedRange) ?? recheck,
        watches,
        savedAt: Date.now(),
        ...snapshot,
        origin: returnTo,
        version: deskVersion(version(next.root), returnTo),
        active: id,
        internal: lines,
        markId: focus || undefined,
        seam: seam ?? undefined,
        past: next.past,
        future: next.future,
      });
      setUnsaved(false);
      setMessage(
        recheck
          ? 'Size changes kept. Review sizes before applying.'
          : next.plan !== state.plan && range?.rows.length
            ? 'Draft changed. Review sizes again. Only ' + review.size + ' is selected.'
            : '',
      );
    } catch {
      setUnsaved(true);
    }
  }
  function restore() {
    try {
      backup.check();
      const saved = restoreDesk(backup.read()!, current, root, version(root));
      if (!labels.some((p) => p.id === saved.active)) throw new Error('Piece unavailable.');
      if (saved.origin) {
        if (!resumeGrade) throw Error('Open the graded piece to resume.');
        resumeGrade(saved.origin, backup.read()!);
      }
      setPins(saved.watches ?? []);
      setState(saved.state);
      setActive(saved.active);
      setInternal(!!saved.internal);
      setShared(!!saved.internal || saved.state.past.some((s) => 'internal' in s));
      setMarkId(saved.markId);
      setSelected(saved.seam);
      setRange(undefined);
      const resume = saved.origin ? undefined : saved.sizeIntent;
      setSizeFocus(undefined);
      setResumeSizes(resume);
      setPanel(resume ? 'sizes' : undefined);
      setMessage('');
    } catch (e) {
      conflict.current = true;
      setPanel('conflict');
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }
  function close(applied = false) {
    conflict.current = false;
    let notice = '';
    try {
      backup.clear();
    } catch (error) {
      // The write to the pattern has already succeeded. Do not offer Apply twice.
      if (!applied) throw error;
      notice = 'Pattern updated. Local draft could not be cleared. Check it before resuming.';
    }
    setUnsaved(false);
    setRange(undefined);
    setResumeSizes(undefined);
    setState(undefined);
    setPanel(undefined);
    setActive(first);
    setSelected(undefined);
    setMessage(notice);
    setPins([]);
    cameras.clear();
    selections.clear();
    setShared(false);
    setInternal(false);
    setMarkId(undefined);
    showTable(undefined);
    table.clear();
    if (alignment.on) alignment.toggle();
    if (origin && origin.pieceId !== first) returnToPiece(origin.pieceId);
  }
  function stage(steps: DeskCommand[], peer?: string, returnTo = origin) {
    save(stageDesk(state, steps), peer, selected, pins, internal, undefined, returnTo);
  }
  function join(entry: Entry) {
    save(stageDesk(state, entry.steps), entry.first, entry.change.id);
  }
  function withInput() {
    const proposal = pending.current?.();
    if (proposal === false) return;
    if (!proposal) return state;
    const next = stageDesk(state, [{ pieceId: active, proposal }]);
    backup.check();
    accept.current?.();
    return next;
  }
  function select(id: string, seam?: Change, at?: DeskPoint, event?: globalThis.PointerEvent) {
    guard(() => {
      const next = withInput();
      if (!next) return;
      if (onTable) showTable([...new Set([...ids, id, ...(seam ? members(seam) : [])])]);
      save(next, id, seam?.id ?? (change && !members(change).includes(id) ? null : selected));
      if (at) {
        paper.contact.current = event;
        setEnterEdge(at);
      }
    });
  }
  const travel = (redo: boolean) =>
    guard(() => {
      save(travelDesk(state, redo));
    });
  const cancelFitting = useRef<(() => boolean) | undefined>(undefined);
  const leave = () => {
    if (restoring || !session) exit();
    else if (panel) setPanel(undefined);
    else if (state.past.length || range?.rows.length || resumeSizes?.local?.length)
      setPanel('discard');
    else
      guard(() => {
        close();
        exit();
      });
  };
  useEffect(() => {
    function switchPiece(e: KeyboardEvent) {
      if (internal && !panel) return;
      if (board && (e.metaKey || e.ctrlKey) && ['KeyZ', 'KeyY'].includes(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (panel && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (panel === 'fitting' && cancelFitting.current?.()) return;
        if (panel === 'forget') setPanel(conflict.current ? 'conflict' : 'restore');
        else if (panel === 'sizes') {
          if (!cancelSize.current?.()) closeSizes();
        } else if (restoring) exit();
        else if (panel === 'confirmDiscard') setPanel('discard');
        else setPanel(undefined);
        return;
      }
      if (
        panel ||
        !e.altKey ||
        (e.key !== 'PageUp' && e.key !== 'PageDown') ||
        ids.length < 2 ||
        document.querySelector('[data-pair-table]')
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      select(ids[(ids.indexOf(active) + (e.key === 'PageUp' ? -1 : 1) + ids.length) % ids.length]!);
    }
    window.addEventListener('keydown', switchPiece, true);
    return () => window.removeEventListener('keydown', switchPiece, true);
  });
  useEffect(() => {
    if (panel !== 'changes') return;
    const dismiss = (e: globalThis.PointerEvent) => {
      if (
        e.target instanceof Element &&
        !e.target.closest('[data-desk-panel],[aria-label="Draft changes"]')
      )
        setPanel(undefined);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [panel]);
  const binding: Binding = {
    shared: onTable,
    selections,
    nativeIds,
    enterEdge,
    covered: !!panel,
    openLines: (reference, focus, tool) =>
      guard(() => {
        setEdgeStart(reference);
        const next = withInput();
        if (!next) return;
        save(
          next,
          active,
          selected,
          pins,
          true,
          reference ? undefined : focus ?? (tool ? undefined : markId),
        );
        setStartTool(tool);
        if (tool === 'direct' || tool === 'select') setPoints(tool === 'direct');
        setShared(true);
        setInternal(true);
      }),
    seamId: selected,
    aligned: alignment.on,
    peerPreview: setPeer,
    ruler: origin?.view.ruler && active === origin.pieceId ? draftRuler(state, origin) : undefined,
    session,
    join,
    linked: !solo,
    active,
    ids,
    plan: state.plan,
    stage,
    pending,
    accept,
    preview: setPreview,
    interrupt,
    select,
    leave,
    fit:
      onTable && !internal && !alignment.on
        ? table.fit
        : () => setFit({ ...fit, [active]: (fit[active] ?? 0) + 1 }),
    undo: state.past.length ? () => travel(false) : undefined,
    redo: state.future.length ? () => travel(true) : undefined,
  };
  function linkedIds(seam: ShirtFixture['seams'][number]) {
    return [
      ...new Set(
        [seam.sideA, ...(seam.sideATail ?? []), seam.sideB, ...(seam.sideBTail ?? [])].map(
          (side) => side.pieceId,
        ),
      ),
    ].filter(
      (id) => labels.some((l) => l.id === id) && source.pieces.some((p) => p.pieceId === id),
    );
  }
  function toggleTable() {
    guard(() => {
      const next = withInput();
      if (!next) return;
      const seam = change ?? review.seams.find((s) => members(s).includes(active));
      save(next, active, onTable ? null : seam?.id);
      if (onTable) setShared(true);
      if (alignment.on) alignment.toggle();
      showTable(
        onTable ? undefined : [...new Set([active, ...tabs, ...(seam ? members(seam) : [])])],
      );
      table.move(false);
      table.fit();
    });
  }
  function openFit(mode: FitMode | 'Construct' | 'Check') {
    guard(() => {
      const next = withInput();
      if (!next) return;
      if (!session || next !== state) save(next);
      setConstructionStart(undefined);
      setFitSeam(undefined);
      setFitMode(mode);
      setPanel('fitting');
    });
  }
  function closeSizes() {
    guard(() => {
      if (!resumeSizes) return setPanel(undefined);
      save(state, active, selected, pins, internal, markId, origin, {
        plan: state.plan,
        rows: [],
        scale: false,
      });
      setResumeSizes(undefined);
      setMessage('Only ' + review.size + ' selected. Reopen Sizes to include other sizes.');
    });
  }
  function openSizes() {
    inspectSize();
  }
  function inspectSize(size?: string, issue?: import('./production-issue').ProductionIssue) {
    guard(() => {
      const next = withInput();
      if (!next) return;
      if (!session || next !== state) save(next);
      gradeCameras.clear();
      setSizeFocus({ size, issue });
      setPanel('sizes');
    });
  }
  const [cutWarnings, setCutWarnings] = useState<string[]>([]);
  const needsReview =
    attention ||
    cutWarnings.length > 0 ||
    !!range?.rows.some(
      (row) => row.warnings.length || row.audit?.findings.length || row.audit?.lost.length,
    );
  const targets = appliedSizes.length === 1 ? appliedSizes[0] : appliedSizes.length + ' sizes';
  const confirmLabel = follow
    ? 'Apply & open tool'
    : range?.rows.length
      ? 'Apply ' + targets
      : 'Apply anyway';
  function applyDesk(confirm = false, launch?: import('./contour-review').ConstructionRequest) {
    guard(() => {
      const next = withInput();
      if (!next) return;
      if (resumeSizes?.local?.length) {
        if (next !== state) save(next);
        setPanel('sizes');
        return;
      }
      if (
        !range?.rows.length &&
        (!next.past.length ||
          (next === state && !review.changedIds.size && !rulesChanged && !anchorsChanged))
      )
        throw new Error('No changes to apply.');
      if (next !== state) {
        save(next);
        if (range?.rows.length) {
          setPanel('sizes');
          return;
        }
      }
      const report =
        next === state
          ? review
          : reviewContour(source, next.plan.candidate, first, skipped, tolerance);
      const cuts = checkChangedPieces(source, next.plan.candidate, report.changedIds);
      setCutWarnings(cuts);
      const risk =
        cuts.length > 0 ||
        linkWarnings(next.plan, report.changedIds, skipped).length > 0 ||
        !!range?.rows.length ||
        report.seams.some((s) => !seamWithinTolerance(s, tolerance)) ||
        report.notices.some((n) => n.status === 'Not measured' || n.status === 'Removed');
      if (risk && (!confirm || next !== state)) {
        setFollow(launch);
        setInternal(false);
        setPanel('warnings');
        return;
      }
      setPanel(undefined);
      backup.check();
      if (origin && range?.rows.length)
        throw Error('Apply this grading change before transferring other sizes.');
      commitDesk(
        next,
        current,
        origin
          ? backup.read()
          : range?.rows.length
            ? gradeCommit(next.plan.geometry!, range.rows)
            : undefined,
      );
      close(true);
      if (launch) {
        exit();
        root.construction?.(launch);
      }
    });
  }
  const drawing = state.plan.internal;
  const lines =
    internal && !restoring && drawing ? (
      <InternalEditor
        canvas={canvas}
        first={active}
        source={drawing.source}
        original={drawing.marks}
        darts={drawing.darts}
        labels={new Map(labels.map(({ id, label }) => [id, label]))}
        close={() => {
          close();
          exit();
        }}
        apply={() => {
          backup.check();
          const cuts = checkChangedPieces(source, state.plan.candidate, review.changedIds);
          setCutWarnings(cuts);
          if (attention || range?.rows.length || cuts.length) {
            setInternal(false);
            setPanel('warnings');
            return;
          }
          commitDesk(state, current);
          close(true);
          exit();
        }}
        desk={{
          construction: root.construction
            ? (request) => {
                if (
                  request.kind === 'transfer' ||
                  request.kind === 'spread' ||
                  request.kind === 'pivot'
                ) {
                  save(state, active, null, pins, false);
                  setInternal(false);
                  setConstructionStart(
                    request.kind === 'transfer'
                      ? { mode: 'dart', dart: request.dartId }
                      : { mode: request.kind },
                  );
                  setFitMode('Construct');
                  setPanel('fitting');
                  return;
                }
                if (state.past.length) applyDesk(false, request);
                else {
                  close();
                  exit();
                  root.construction?.(request);
                }
              }
            : undefined,
          extract: (operation) => {
            const next = stageDesk(state, [{ pieceId: active, operation }]);
            save(next, active, null, pins, false);
            setInternal(false);
            setPanel('changes');
          },
          changePiece: (id, focus, context) => {
            setStartTool(context);
            setShared(true);
            setEdgeStart(undefined);
            save(state, id, null, pins, true, focus);
          },
          past: state.past,
          future: state.future,
          markId,
          startTool,
          unsaved,
          edgeStart,
          ids: nativeIds,
          keep: () => {
            backup.check();
            exit();
          },
          stage: (snap, beforeId, replace) => {
            const parent = replace ? travelDesk(state, false) : state;
            const patch = internalPatch(
              parent.plan.internal!,
              snap.marks,
              snap.darts,
              beforeId,
              snap.id,
            );
            const next = stageDesk(parent, [{ pieceId: snap.pieceId, internal: patch }]);
            save(next, snap.pieceId, selected, pins, true, snap.id);
          },
          travel: (redo) => {
            setStartTool(undefined);
            setEdgeStart(undefined);
            const step = (redo ? state.future : state.past).at(-1)!;
            save(
              travelDesk(state, redo),
              step.pieceId,
              selected,
              pins,
              true,
              'internal' in step ? (redo ? step.internal.id : step.internal.beforeId) : undefined,
            );
          },
          switchTo: (id, focus, review, at, measure) => {
            setStartTool(undefined);
            save(
              state,
              id,
              change && !members(change).includes(id) ? null : selected,
              pins,
              false,
              focus,
            );
            setInternal(false);
            setShared(true);
            setEnterEdge(at);
            setMeasuring(!!measure);
            if (review) setPanel('changes');
          },
        }}
      />
    ) : null;
  function showDraft() {
    guard(() => {
      if (panel === 'changes') {
        setPanel(undefined);
        return;
      }
      const next = withInput();
      if (!next) return;
      if (next !== state) save(next);
      setInternal(false);
      setPanel('changes');
    });
  }
  function boardCanvas(props: BoardDrawing) {
    const seamId = props.seamId ?? (onTable && !props.companions?.length ? selected : undefined);
    const seam = source.seams.find((v) => v.id === seamId);
    const set = [
      ...new Set([
        ...(layoutIds ?? (onTable && seamId === selected ? ids : [])),
        ...(seam ? linkedIds(seam) : []),
        ...(props.companions ?? []),
        props.id,
      ]),
    ].filter((id) => props.fixture.pieces.some((p) => p.pieceId === id));
    const drawing = {
      ...props,
      seamId,
      change:
        props.change ??
        (props.fixture === state.plan.candidate
          ? review.seams.find((v) => v.id === seamId)
          : undefined),
    };
    return (
      <BoardSheet
        drawing={drawing}
        source={source}
        memory={memory}
        name={name}
        ids={set}
        cameras={set.length > 1 && !props.aligned ? tableCameras : cameras}
        edit={(id, at, event) =>
          guard(() => {
            save(state, id, seamId ?? null, pins, false);
            setShared(true);
            showTable(set.length > 1 ? set : undefined);
            const matrix = paper.svg.getScreenCTM();
            if (matrix && event)
              paper.anchor = {
                pointer: event.pointerId,
                at: new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()),
                unit: 1 / Math.hypot(matrix.a, matrix.b),
              };
            paper.contact.current = event;
            setEnterEdge({
              ...at,
              inverse:
                event?.target instanceof SVGGraphicsElement
                  ? event.target.getScreenCTM()?.inverse()
                  : undefined,
            });
          })
        }
      />
    );
  }
  function keepBoard(next: typeof state, id: string, seam?: string, route?: string[]) {
    guard(() => {
      save(next, id, seam ?? null);
      const item = next.plan.candidate.seams.find((v) => v.id === seam);
      if (item || route?.length) {
        const path =
          route?.filter(
            (v) => labels.some((l) => l.id === v) && source.pieces.some((p) => p.pieceId === v),
          ) ?? [];
        showTable([
          ...new Set([...(layoutIds ?? []), ...path, ...(item ? linkedIds(item) : []), id]),
        ]);
        table.move(false);
      }
    });
  }

  function openDrawing(id: string, key?: string) {
    guard(() => {
      const next = withInput();
      if (!next) return;
      save(next, id, null, pins, true, key);
      setStartTool(undefined);
      setEdgeStart(undefined);
      setShared(true);
      setInternal(true);
    });
  }

  function checkBoard(
    seam: string | undefined,
    back: () => void,
    balance: (id: string) => void,
    trial?: typeof state,
  ) {
    return (
      <CheckBoard
        source={dxfSource}
        grades={sizes.length && !trial ? inspectSize : undefined}
        onDrawing={state.plan.internal && !trial ? openDrawing : undefined}
        editAt={
          trial
            ? undefined
            : (id, at) =>
                guard(() => {
                  save(state, id, null, pins, false);
                  setShared(true);
                  setEnterEdge(at);
                })
        }
        cancelFitting={cancelFitting}
        state={trial ?? state}
        preview={!!trial}
        active={active}
        selected={seam}
        name={name}
        skipped={skipped}
        tolerance={tolerance}
        close={back}
        balance={trial ? undefined : balance}
        message={message}
        keep={keepBoard}
        canvas={boardCanvas}
      />
    );
  }
  const overlay = (
    <div
      data-desk-session={session || undefined}
      data-contour-desk={restoring ? 'recover' : board ? panel : solo ? 'solo' : 'linked'}
      className='absolute inset-x-0 z-10 flex min-h-0 flex-col bg-bgColor text-small'
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {panel === 'fitting' &&
        fitMode === 'Check' &&
        checkBoard(
          selected,
          () => setPanel(undefined),
          (id) => {
            setFitSeam(id);
            setFitMode('Balance');
          },
        )}
      {panel === 'fitting' && fitMode === 'Construct' && (
        <StudioBoard
          start={constructionStart}
          cancelFitting={cancelFitting}
          state={state}
          active={active}
          selected={selected}
          name={name}
          skipped={skipped}
          tolerance={tolerance}
          close={() => setPanel(undefined)}
          message={message}
          keep={keepBoard}
          canvas={boardCanvas}
        />
      )}
      {panel === 'fitting' && fitMode !== 'Construct' && fitMode !== 'Check' && (
        <FitBoard
          cancelFitting={cancelFitting}
          state={state}
          active={active}
          initial={fitMode}
          remember={(task, landmark) =>
            guard(() => {
              const next = stageDesk(state, [{ pieceId: active, task, landmark }]);
              save(next);
              setPanel('fitting');
            })
          }
          check={checkBoard}
          selected={fitSeam ?? selected}
          name={name}
          skipped={skipped}
          tolerance={tolerance}
          close={() => setPanel(undefined)}
          message={message}
          keep={keepBoard}
          canvas={boardCanvas}
        />
      )}
      {panel === 'sizes' && (
        <Sizes
          state={state}
          active={active}
          review={review}
          sizes={sizes}
          load={grades}
          pins={pins}
          previous={range}
          initial={sizeFocus?.size}
          initialIssue={sizeFocus?.issue}
          resume={resumeSizes}
          label={name}
          close={closeSizes}
          join={(seam, id, selection) =>
            guard(() => {
              save(state, id, seam, pins, internal, markId, origin, selection);
              setRange(selection);
              setResumeSizes(undefined);
            })
          }
          cancelSize={cancelSize}
          canvas={({ id, fit, shape, size, paths, issue, edit }) => (
            <Pane
              key={id}
              id={id}
              fit={fit}
              source={source}
              fixture={state.plan.candidate}
              active
              cameras={gradeCameras}
              activate={() => {}}
              interrupt={() => {}}
              inspect={shape?.overlay ?? []}
              measure={pins[0] ? readWatch(state.plan.candidate, pins[0], poms) : undefined}
              handles={(u) => (
                <>
                  {pins[0] && (
                    <MeasureInk
                      reading={readWatch(state.plan.candidate, pins[0], poms)}
                      id={id}
                      unit={u}
                    />
                  )}
                  {shape && (
                    <GradeInk shape={shape} unit={u} size={size} paths={paths} issue={issue} />
                  )}
                  {edit?.(u)}
                </>
              )}
            />
          )}
          done={(next) =>
            guard(() => {
              save(state, active, selected, pins, internal, markId, origin, next);
              setResumeSizes(undefined);
              setRange(next);
            })
          }
        />
      )}
      {!restoring && !lines && !board && (layoutIds || change || ids.length > 1) && (
        <div
          ref={stack}
          className='shrink-0'
          data-session-stack=''
          data-table-tools={onTable && !alignment.on ? '' : undefined}
          inert={restoring || panel === 'confirmDiscard'}
        >
          <div
            data-session-bar=''
            inert={restoring}
            className='flex shrink-0 items-center gap-1 border-b border-borderColor bg-bgColor px-1'
          >
            <div data-desk-tabs='' className='flex min-w-0 flex-1 overflow-x-auto'>
              {tabs
                .filter((id) => !onTable || id !== active)
                .map((id) => (
                  <Command
                    key={id}
                    pressed={id === active}
                    label={'Edit ' + name(id)}
                    onClick={() => select(id)}
                  >
                    <span className='normal-case'>{name(id)}</span>
                  </Command>
                ))}
            </div>
          </div>
          {!panel && (change || onTable) && (
            <div data-table-actions=''>
              {change && (
                <Command label='Align seam' pressed={alignment.on} onClick={alignment.toggle}>
                  <AlignIcon />
                </Command>
              )}
              {onTable && !alignment.on && (
                <Command label='Fit all' onClick={table.fit}>
                  <EnterFullScreenIcon /> <span className='hidden sm:inline'>fit table</span>
                </Command>
              )}
            </div>
          )}
          {onTable && !alignment.on && (
            <LayoutBar
              selected={selected}
              seams={state.plan.candidate.seams.filter(
                (s) => !skipped.has(s.id) && linkedIds(s).includes(active),
              )}
              join={(key) =>
                guard(() => {
                  const next = withInput();
                  if (!next) return;
                  const seam = next.plan.candidate.seams.find((v) => v.id === key);
                  save(next, active, key || null);
                  if (seam) {
                    showTable([...new Set([...ids, ...linkedIds(seam)])]);
                    table.fit();
                  }
                })
              }
              table={table}
              active={active}
              labels={labels.filter((l) => source.pieces.some((p) => p.pieceId === l.id))}
              add={(id) => {
                select(id);
                table.fit();
              }}
              remove={() =>
                guard(() => {
                  const next = withInput();
                  if (!next) return;
                  const keep = ids.filter((id) => id !== active);
                  save(next, keep[0]!, null);
                  showTable(keep);
                  table.fit();
                })
              }
              exit={toggleTable}
            />
          )}
          {alignment.bar}
        </div>
      )}
      {hasNotice && (
        <div
          ref={noticeRow}
          data-draft-notice=''
          role='alert'
          className='flex w-full flex-wrap items-center border-b border-borderColor px-2 py-1'
        >
          <span className='min-w-0 flex-auto py-1 text-error'>
            {message || 'Draft in memory only. Free local space before closing.'}
            {message.startsWith('Not saved.') &&
              session &&
              ' Your draft is still open. Retry Apply all.'}
          </span>
          <div className='ml-auto flex flex-wrap items-center'>
            {unsaved && !restoring && (
              <Command onClick={() => guard(() => save(state))}>Retry local save</Command>
            )}
            {message.startsWith('Not saved.') && !panel && (
              <Command onClick={() => applyDesk()}>Retry</Command>
            )}
            {message && !restoring && <Command onClick={() => setMessage('')}>Dismiss</Command>}
          </div>
        </div>
      )}
      {!solo && !board && !restoring && (
        <div
          data-desk-panes=''
          data-shared-table={onTable && !lines && !alignment.on ? '' : undefined}
          data-aligned={alignment.aligned ? '' : undefined}
          inert={restoring}
          className='flex min-h-0 flex-1'
        >
          {onTable && !lines && !alignment.on ? (
            <Pane
              id={active}
              key={table.key}
              source={source}
              fixture={state.plan.candidate}
              active
              fit={refit}
              cameras={tableCameras}
              activate={() => {}}
              interrupt={() => {
                table.abort();
                interrupt.current?.();
              }}
              handles={() => null}
              field={{
                key: table.key,
                frame: table.frame,
                render: (unit) => (
                  <TableInk
                    table={table}
                    active={active}
                    source={peer ?? state.plan.candidate}
                    unit={unit}
                    name={name}
                    select={select}
                    edit={(id, at, event) => select(id, undefined, at, event)}
                    change={live}
                    seam={selected}
                    brief={live && seamBrief(namedSeam(live, name))}
                    render={(id) => (
                      <>
                        <PieceInk
                          id={id}
                          source={source}
                          fixture={id !== active && peer ? peer : state.plan.candidate}
                          active={id === active && !table.moving}
                          change={live}
                          unit={unit}
                        />
                        {id !== active && pins[0] && (
                          <MeasureInk
                            reading={readWatch(peer ?? state.plan.candidate, pins[0], poms)}
                            id={id}
                            unit={unit}
                          />
                        )}
                        {id === active && (
                          <g
                            style={
                              table.moving ? { pointerEvents: 'none', opacity: 0.25 } : undefined
                            }
                          >
                            {editor(binding, unit)}
                          </g>
                        )}
                      </>
                    )}
                  />
                ),
              }}
            />
          ) : (
            <Pane
              key={active}
              id={active}
              source={source}
              fixture={state.plan.candidate}
              change={change}
              active
              fit={fit[active] ?? 0}
              cameras={cameras}
              activate={() => {}}
              interrupt={() => interrupt.current?.()}
              aligned={!lines ? alignment.aligned : undefined}
              focus={alignment.focus}
              measure={
                inspection ??
                (pins[0] && alignment.aligned
                  ? readWatch(peer ?? state.plan.candidate, pins[0], poms)
                  : undefined)
              }
              lines={!!lines}
              handles={(unit) => lines ?? editor(binding, unit)}
            />
          )}
        </div>
      )}
      {panel && !board && (
        <div
          data-desk-panel={panel}
          data-drawing-summary={
            panel === 'changes' && state.past.every((step) => 'internal' in step) ? '' : undefined
          }
          ref={reviewRegion}
          tabIndex={-1}
          role='region'
          aria-label={
            restoring
              ? 'Local draft'
              : panel === 'changes'
                ? 'Draft changes'
                : panel === 'warnings'
                  ? 'Review before applying'
                  : 'Leave draft'
          }
          className='absolute right-1 top-12 max-h-[calc(100%-3.25rem)] w-80 max-w-full overflow-auto border border-borderColor bg-bgColor p-2'
        >
          {restoring ? (
            <>
              <div className='px-2 py-stack'>
                Contour draft · {review.size}
                {copy && (
                  <div className='text-labelColor'>
                    Saved on this device ·{' '}
                    {new Date(copy.savedAt).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </div>
                )}
              </div>
              {!!copy?.outlines.length && (
                <div data-copy-preview='' className='px-2'>
                  <div className='flex flex-wrap gap-3'>
                    <span className='flex items-center gap-1 text-highlightColor'>
                      <span className='w-4 border-t border-current' />
                      Draft
                    </span>
                    <span className='flex items-center gap-1'>
                      <span className='w-4 border-t border-dashed border-current' />
                      Pattern
                    </span>
                  </div>
                  <div className='grid grid-cols-3 gap-1 py-stack'>
                    {copy.outlines.map(({ id, points }) => {
                      const piece = current.pieces.find((p) => p.pieceId === id);
                      const now = piece ? shownPrecisionCut(current, piece) : [];
                      const box = bboxOf([...points, ...now]);
                      return (
                        <div key={id} className='break-words text-center'>
                          <svg
                            aria-hidden='true'
                            className='h-24 w-full'
                            viewBox={[
                              box.minX - 10,
                              -box.maxY - 10,
                              box.maxX - box.minX + 20,
                              box.maxY - box.minY + 20,
                            ].join(' ')}
                          >
                            <polygon
                              points={coords(points)}
                              fill='var(--color-pageBg)'
                              stroke='var(--color-highlightColor)'
                              vectorEffect='non-scaling-stroke'
                            />
                            <polygon
                              points={coords(now)}
                              fill='none'
                              stroke='currentColor'
                              strokeDasharray='3 3'
                              vectorEffect='non-scaling-stroke'
                            />
                          </svg>
                          {name(id)}
                          {!piece && ' · unavailable'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className='px-2 py-stack'>
                {panel === 'restore'
                  ? 'Resume your local draft? Changes stay in the draft until you apply them.'
                  : panel === 'forget'
                    ? 'Discard the changes saved on this device? The pattern will stay as it is.'
                    : 'This draft could not be restored. Back to pattern keeps the local copy.'}
              </div>
              <div className='flex flex-wrap justify-end'>
                <Command onClick={exit}>Back to pattern</Command>
                {panel === 'forget' ? (
                  <>
                    <Command onClick={() => setPanel(conflict.current ? 'conflict' : 'restore')}>
                      Cancel
                    </Command>
                    <Command main onClick={() => guard(close)}>
                      Discard
                    </Command>
                  </>
                ) : (
                  <>
                    <Command onClick={() => setPanel('forget')}>Discard draft</Command>
                    {panel === 'restore' && (
                      <Command main onClick={restore}>
                        Resume
                      </Command>
                    )}
                  </>
                )}
              </div>
            </>
          ) : panel === 'warnings' ? (
            <>
              <div data-warning-list='' data-range-review={range?.rows.length || undefined}>
                <div className='px-2 py-stack' role='alert'>
                  {!!range?.rows.length && (
                    <div>
                      {appliedSizes.join(' + ')} ·{' '}
                      {hasBase ? (range.scale ? 'Proportional' : 'Same mm') : 'Individual changes'}
                      <div className='mt-1 flex flex-col divide-y divide-borderColor'>
                        {range.rows.map((r) => {
                          const existing = r.audit?.findings.filter((f) => f.existing).length ?? 0;
                          // Warnings for unlocatable seams are already in the audit.
                          const changed =
                            (r.checks?.filter((item) => item.issue && !item.existing).length ?? 0) +
                            r.warnings.filter((text) => !text.startsWith('Existing · ')).length;
                          return (
                            <Command
                              key={r.size}
                              label={'Review size ' + r.size}
                              onClick={() => inspectSize(r.size)}
                            >
                              <span
                                data-size-impact=''
                                className='flex w-full items-center gap-2 normal-case'
                              >
                                <span className='shrink-0'>{r.size}</span>
                                <span className='flex min-w-0 flex-1 flex-col items-start gap-1 whitespace-normal text-left'>
                                  <span>
                                    {changed
                                      ? changed + ' to check'
                                      : existing
                                        ? 'No new issues'
                                        : r.audit
                                          ? 'No issues found'
                                          : 'Cut only'}
                                    {!!existing && ' · ' + existing + ' existing'}
                                  </span>
                                  <span className='text-labelColor'>
                                    {r.audit ? r.audit.total + ' seams' : 'Cut only'}
                                    {!!r.moves?.length &&
                                      ' · ' +
                                        r.moves.length +
                                        (r.moves.length === 1 ? ' adjustment' : ' adjustments')}
                                    {!!r.references?.length &&
                                      ' · ' +
                                        r.references.length +
                                        (r.references.length === 1 ? ' reference' : ' references')}
                                  </span>
                                </span>
                                <span aria-hidden='true'>→</span>
                              </span>
                            </Command>
                          );
                        })}
                      </div>
                      {range.rows.some((r) => r.audit?.unplanned) && (
                        <div className='text-labelColor'>
                          Seams without planned ease · lengths only
                        </div>
                      )}
                    </div>
                  )}
                  {!!cutWarnings.length && (
                    <Command onClick={() => openFit('Check')}>
                      {cutWarnings[0]} · Check pattern →
                    </Command>
                  )}
                  {issues.length
                    ? issues.length +
                      ' seam' +
                      (issues.length === 1 ? '' : 's') +
                      ' to check in ' +
                      review.size
                    : unknown.length
                      ? 'Some seams could not be checked'
                      : ''}
                </div>
                {linkAlerts.map((item, i) => (
                  <Command key={i} onClick={() => openFit('Check')}>
                    <span className='whitespace-normal text-left normal-case'>
                      {name(item.id)} · {item.title} · {item.why}
                    </span>
                  </Command>
                ))}
                {issues.map((s) => (
                  <Command
                    key={s.id}
                    disabled={!members(s).length}
                    onClick={() => select(members(s).includes(active) ? active : members(s)[0]!, s)}
                  >
                    <span className='w-full whitespace-normal text-left normal-case'>
                      {seamLabel(s.name)} · {seamHeadline(namedSeam(s, name))} →
                    </span>
                  </Command>
                ))}
                <ReviewNotes review={review} hideSizes={!!range?.rows.length} />
              </div>
              <div
                data-review-actions=''
                className='flex items-center gap-1 border-t border-borderColor'
              >
                <Command onClick={() => setPanel(undefined)}>Cancel</Command>
                <div className='ml-auto flex items-center gap-1'>
                  <Command main={needsReview} onClick={() => setPanel('changes')}>
                    Review draft
                  </Command>
                  <Command
                    label={confirmLabel}
                    main={!needsReview}
                    onClick={() => applyDesk(true, follow)}
                  >
                    {confirmLabel}
                  </Command>
                </div>
              </div>
            </>
          ) : panel === 'confirmDiscard' ? (
            <>
              <div className='px-2 py-stack'>
                {abandon
                  ? 'Exit without saving your latest changes? The saved copy will stay on this device.'
                  : 'Discard all changes to ' +
                    review.changedIds.size +
                    (review.changedIds.size === 1 ? ' piece' : ' pieces') +
                    '? This deletes the local draft.'}
              </div>
              <div className='flex flex-wrap justify-end'>
                <Command onClick={() => (abandon ? exit() : guard(close))}>
                  {abandon ? 'Exit without saving' : 'Discard draft'}
                </Command>
                <Command main onClick={() => setPanel(undefined)}>
                  Continue editing
                </Command>
              </div>
            </>
          ) : panel === 'discard' ? (
            <>
              <div className='px-2 py-stack'>
                Keep the draft on this device or discard your changes? The pattern will stay as it
                is.
              </div>
              <div className='flex flex-wrap justify-end'>
                <Command onClick={() => setPanel(undefined)}>Continue editing</Command>
                <Command
                  disabled={unsaved}
                  onClick={() =>
                    guard(() => {
                      backup.check();
                      exit();
                    })
                  }
                >
                  Keep &amp; exit
                </Command>

                {(message || unsaved) && (
                  <Command
                    onClick={() => {
                      setAbandon(true);
                      setPanel('confirmDiscard');
                    }}
                  >
                    Exit without saving
                  </Command>
                )}
                <Command
                  onClick={() => {
                    setAbandon(false);
                    setPanel('confirmDiscard');
                  }}
                >
                  Discard
                </Command>
              </div>
            </>
          ) : (
            <>
              <div className='flex items-center justify-between'>
                {unsaved ? 'In memory' : 'Local draft'} · {review.changedIds.size}{' '}
                {review.changedIds.size === 1 ? 'piece' : 'pieces'}
                <Command label='Close draft' onClick={() => setPanel(undefined)}>
                  ×
                </Command>
              </div>
              <div data-draft-body=''>
                {attention && (
                  <div className='px-1 pb-2 text-highlightColor'>
                    {issues.length > 0
                      ? issues.length + ' seam' + (issues.length === 1 ? '' : 's') + ' to check'
                      : unknown.length
                        ? 'Review unmeasured seams'
                        : linkAlerts.length + ' linked items to review'}
                  </div>
                )}
                {!!review.changedIds.size && (
                  <Command label='Review affected pieces' onClick={() => openFit('Check')}>
                    Review affected pieces →
                  </Command>
                )}
                {anchorsChanged && <div className='px-2 py-1'>Fit references changed</div>}
                {state.plan.geometry?.fitLandmarks?.map((a) => (
                  <div key={a.pieceId + '-' + a.task} className='px-2 py-1'>
                    {name(a.pieceId)} · {tasks[a.task]} ·{' '}
                    {resolveLandmark(state.plan.candidate, a)
                      ? 'reference saved'
                      : 'choose points again'}
                  </div>
                ))}
                {!!(state.plan.rules?.length || rulesChanged) && (
                  <div className='p-2'>
                    Constraints · {state.plan.rules?.length ?? 0}
                    {state.plan.rules?.map((r, i) => (
                      <div key={r.id}>
                        {i + 1} · {name(r.pieceId)} · {r.label}
                      </div>
                    ))}
                  </div>
                )}
                {!!sizes.length && (
                  <Command onClick={openSizes}>
                    Size range ·{' '}
                    {[review.size, ...(range?.rows.map((r) => r.size) ?? [])].join(' + ')}
                  </Command>
                )}
                <GradeChecks
                  review={review}
                  base={source}
                  now={state.plan.candidate}
                  load={grades}
                />
                <ReviewNotes review={review} hideSizes />
                {review.seams.length > 0 && (
                  <div className='flex border-y border-borderColor'>
                    <Command onClick={() => openFit('Balance')}>Balance seam</Command>
                    <Command onClick={() => openFit('Join')}>True seam</Command>
                  </div>
                )}
                <DraftImpact
                  source={source}
                  plan={state.plan}
                  onDrawing={openDrawing}
                  steps={state.past}
                  highlight={highlight}
                  ids={[...review.changedIds]}
                  name={name}
                  onPiece={(id) =>
                    select(
                      id,
                      review.seams.find((s) => members(s).includes(id)),
                    )
                  }
                  seamCount={review.seams.length}
                >
                  {[...issues, ...review.seams.filter((s) => !issues.includes(s))].map((s) => {
                    const pair = members(s);
                    return (
                      <Command
                        key={s.id}
                        disabled={!pair.length}
                        onClick={() => select(pair.includes(active) ? active : pair[0]!, s)}
                      >
                        <span className='flex w-full flex-col items-start whitespace-normal text-left normal-case'>
                          <span>{seamLabel(s.name)}</span>
                          <span
                            className={
                              seamWithinTolerance(s, tolerance)
                                ? 'text-labelColor'
                                : 'text-highlightColor'
                            }
                          >
                            {seamHeadline(namedSeam(s, name))}
                          </span>
                        </span>
                      </Command>
                    );
                  })}
                </DraftImpact>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
  return (
    <Paper.Provider value={paper}>
      <DeskState.Provider
        value={{
          snapping,
          snap,
          points,
          setPoints,
          size: review.size,
          draft: showDraft,
          sizes: sizes.length
            ? () => {
                setInternal(false);
                openSizes();
              }
            : undefined,
          apply: () => applyDesk(),
          applyLabel: range?.rows.length ? 'Review ' + targets : 'Apply all',
          review:
            panel === 'warnings'
              ? range?.rows.length
                ? 'Check sizes'
                : 'Check changes'
              : panel === 'discard' || panel === 'confirmDiscard'
                ? 'Leave draft'
                : undefined,
          count: review.changedIds.size,
          hasChanges: !!(
            range?.rows.length ||
            (state.past.length && (review.changedIds.size || rulesChanged || anchorsChanged))
          ),
          attention,
          measuring,
        }}
      >
        <RulerContext.Provider
          value={{
            source,
            poms,
            pins,
            label: name,
            hide: !!panel,
            inspection,
            rules: state.plan.rules,
            overlay: range?.overlay,
            table: toggleTable,
            fitting: openFit,
            fullscreen: board,
            sizes: sizes.length ? openSizes : undefined,
            session,
            update: (list) => {
              setPins(list);
              if (session && (state.past.length || state.future.length))
                guard(() => save(state, active, selected, list));
            },
          }}
        >
          {solo && !restoring && editor(binding, unit)}
          {(!solo || session || restoring || message) && createPortal(overlay, canvas)}
        </RulerContext.Provider>
      </DeskState.Provider>
    </Paper.Provider>
  );
}
