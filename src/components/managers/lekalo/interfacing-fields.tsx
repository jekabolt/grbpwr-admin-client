import { FinishMaterialField } from './catalog-picker';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button, FoldCaret, Input, Select, Text, ToggleSwitch, ViewSwitch } from 'ui';
import { blankFuse, type FusePolygon, type PieceFuseSpec } from 'lib/fusing-dxf/types';
import { fuseAreaMm2, signedArea, zoneRingsMm } from 'lib/fusing-dxf/geometry';
import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { FuseZoneFields } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/nesting/fuse-fields';
import {
  createZoneBus, isDrawnZone, type ZoneBus, type ZoneRingRef,
} from 'components/managers/tech-card/components/nesting/fuse-zone';
import { edgeRunsOf } from 'lib/fusing-dxf/edge-runs';
import type { ShirtPoint } from './fixture';
import {
  fusingZoneRings, interfacingGrains, interfacingSchema, previewShirtFusingGrade, projectShirtInterfacing, shirtFuseZone,
  type InterfacingSource, type ShirtInterfacing, type ShirtFuseZone,
} from './interfacing';

const NO_EDGES: readonly number[] = [];
const choices = ['Fusible tricot', 'Woven fusible', 'Nonwoven fusible'];
const material = (article?: string) => !article ? '' : choices.includes(article) ? article : 'custom';
const modes = [
  { value: 'none', label: 'No' },
  { value: 'whole', label: 'Whole' },
  { value: 'allowance', label: 'Allowance' },
  { value: 'strip', label: 'Strip' },
  { value: 'zone', label: 'Zone' },
] as const;
type Mode = typeof modes[number]['value'];
type PanelPoint = { x: number; y: number };
export type ShirtFusingPreview = {
  pieceId: string;
  path: string;
  grade?: { size: string; outline: readonly ShirtPoint[]; sewing?: readonly ShirtPoint[]; path: string; basePath: string };
};
export type ShirtFusingZoneCanvas = {
  pieceId: string;
  bus: ZoneBus;
  spec: PieceFuseSpec;
  outline: readonly ShirtPoint[];
  boundary: readonly ShirtPoint[];
  rings: readonly (readonly ShirtPoint[])[];
  lines: NonNullable<InterfacingSource['internals']>;
  onChange: (zone: ShirtFuseZone | null) => void;
};
const grainLabels = ['As piece', 'Lengthwise', 'Crosswise', 'Bias', 'Any'];
const modeOf = (value?: ShirtInterfacing): Mode => value ? value.shape?.mode ?? 'whole' : 'none';

export function fusingPath(regions: readonly FusePolygon[]) {
  return regions.flatMap(({ outer, holes }) => [outer, ...holes])
    .map((points) => 'M ' + points.map(({ x, y }) => x + ',' + -y).join(' ') + ' Z').join(' ');
}

function FusingModeBar({ surface, pieceId, manual, controls, children }: {
  surface: HTMLDivElement;
  pieceId: string;
  manual: RefObject<PanelPoint | null>;
  controls: ReactNode;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const positionPanel = useRef<() => void>(() => {});
  const drag = useRef<{ id: number; offset: PanelPoint; x: number; y: number; moved: boolean } | null>(null);
  function panelStart(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, offset: { x: event.clientX - rect.left, y: event.clientY - rect.top } };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function panelMove(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    if (!drag.current.moved && Math.hypot(event.clientX - drag.current.x, event.clientY - drag.current.y) < 4) return;
    drag.current.moved = true;
    const area = surface.getBoundingClientRect();
    manual.current = {
      x: event.clientX - area.left - drag.current.offset.x,
      y: event.clientY - area.top - drag.current.offset.y,
    };
    positionPanel.current();
  }
  function panelEnd(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    if (!drag.current.moved && event.type === 'pointerup' && event.pointerType !== 'mouse') {
      manual.current = null;
      positionPanel.current();
    }
    drag.current = null;
  }
  useLayoutEffect(() => {
    const svg = surface.querySelector('svg[data-sheet-viewport]');
    const piece = svg?.querySelector('[data-cad-zero-connect-piece="' + CSS.escape(pieceId) + '"]');
    const material = piece?.querySelector('[data-cad-zero-connect-material]');
    const bar = box.current;
    const toolbar = surface.querySelector('[data-lekalo-canvas-tools]');
    if (!svg || !piece || !material || !bar) return;
    let frame = 0;
    const position = () => {
      const area = surface.getBoundingClientRect();
      const bounds = material.getBoundingClientRect();
      const offScreen = bounds.left > area.right || bounds.right < area.left ||
        bounds.top > area.bottom || bounds.bottom < area.top;
      bar.style.visibility = offScreen && !manual.current ? 'hidden' : 'visible';
      const center = (bounds.left + bounds.right) / 2 - area.left;
      const left = Math.max(8, Math.min(area.width - bar.offsetWidth - 8, manual.current?.x ?? center - bar.offsetWidth / 2));
      const topLimit = Math.max(8, (toolbar?.getBoundingClientRect().bottom ?? area.top) - area.top + 8);
      const bottomLimit = area.height - 52;
      const available = Math.max(0, bottomLimit - topLimit);
      bar.style.maxHeight = available + 'px';
      bar.style.overflowY = bar.scrollHeight > available ? 'auto' : 'visible';
      const above = bounds.top - area.top - bar.offsetHeight - 12;
      const below = bounds.bottom - area.top + 12;
      const bottom = Math.max(topLimit, bottomLimit - bar.offsetHeight);
      const top = above >= topLimit && above <= bottom ? above
        : below >= topLimit && below <= bottom ? below : Math.max(topLimit, Math.min(bottom, above));
      const placed = manual.current ? Math.max(topLimit, Math.min(bottom, manual.current.y)) : top;
      bar.style.transform = `translate(${left}px, ${placed}px)`;
      if (drag.current) manual.current = { x: left, y: placed };
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const resize = new ResizeObserver(refresh);
    resize.observe(surface);
    resize.observe(bar);
    if (toolbar) resize.observe(toolbar);
    const mutations = new MutationObserver(refresh);
    mutations.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
    mutations.observe(piece, { attributes: true, attributeFilter: ['transform'] });
    mutations.observe(material, { attributes: true, attributeFilter: ['d'] });
    positionPanel.current = position;
    position();
    return () => { resize.disconnect(); mutations.disconnect(); cancelAnimationFrame(frame); };
  }, [surface, pieceId, manual]);
  return createPortal(<div ref={box} data-fusing-mode-bar='' style={{ visibility: 'hidden' }}
    className='absolute left-0 top-0 z-10 flex max-w-[calc(100%-1rem)] flex-col gap-1 border border-borderColor bg-bgColor p-1'>
    <div className='flex items-stretch gap-1'>
      {controls}
      <Button type='button' size='xs' variant='secondary' aria-label='Move Fusing panel'
        title='Drag to move. Tap to reset.'
        className='grid! h-7 w-7 shrink-0 cursor-grab touch-none place-items-center p-0! active:cursor-grabbing'
        onPointerDown={panelStart} onPointerMove={panelMove} onPointerUp={panelEnd}
        onLostPointerCapture={panelEnd} onPointerCancel={panelEnd}
        onDoubleClick={() => { manual.current = null; positionPanel.current(); }}
        onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
          if (event.key === 'Home') manual.current = null;
          else {
            const steps: Record<string, readonly [number, number]> = {
              ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12],
            };
            const step = steps[event.key];
            if (!step || !box.current) return;
            const area = surface.getBoundingClientRect();
            const rect = box.current.getBoundingClientRect();
            manual.current = { x: rect.left - area.left + step[0], y: rect.top - area.top + step[1] };
          }
          event.preventDefault();
          event.stopPropagation();
          positionPanel.current();
        }}>
        <svg viewBox='0 0 16 16' width={14} height={14} fill='currentColor' aria-hidden='true'>
          {[4, 8, 12].map((y) => <g key={y}><circle cx={6} cy={y} r={1} /><circle cx={10} cy={y} r={1} /></g>)}
        </svg>
      </Button>
    </div>
    {children}
  </div>, surface);
}

export function ShirtInterfacingFields({
  pieceId, surfaceRef, canvasVisible, value, outline, source, disabled, open,
  onOpenChange, onOpenCanvas, onFitPiece, onZoneCanvas, onChange, onDrawZone, onPickEdges, onPreview, stripSelection, drawingOutline,
  baseSize, gradeContours, gradeSources,
}: {
  pieceId: string;
  surfaceRef: RefObject<HTMLDivElement | null>;
  canvasVisible: boolean;
  value?: ShirtInterfacing;
  outline: readonly ShirtPoint[];
  source: InterfacingSource;
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenCanvas: () => void;
  onFitPiece: () => void;
  onZoneCanvas: (zone?: ShirtFusingZoneCanvas) => void;
  onChange: (value?: ShirtInterfacing) => void;
  onDrawZone: (value?: ShirtInterfacing) => void;
  onPickEdges: (edges?: readonly number[]) => void;
  onPreview: (preview?: ShirtFusingPreview) => void;
  baseSize: string;
  gradeContours?: ReadonlyMap<string, readonly ShirtPoint[]>;
  gradeSources?: ReadonlyMap<string, InterfacingSource>;
  stripSelection?: readonly number[];
  drawingOutline: boolean;
}) {
  const panelPosition = useRef<PanelPoint | null>(null);
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    setSurface(open && canvasVisible ? surfaceRef.current : null);
  }, [open, canvasVisible, surfaceRef]);
  const [gradeSize, setGradeSize] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [mode, setMode] = useState<Mode>(() => modeOf(value));
  const [zone, setZone] = useState(() => shirtFuseZone(value?.shape));
  const zoneBeforeOutline = useRef<typeof zone | undefined>(undefined);
  const [zoneBus] = useState(createZoneBus);
  const [kind, setKind] = useState(material(value?.article) || choices[0]);
  const [custom, setCustom] = useState(value?.article ?? '');
  const [stockArticle, setStockArticle] = useState(value?.stockArticle);
  const [inset, setInset] = useState(String(value?.insetMm ?? 0));
  const [net, setNet] = useState(Boolean(value?.insetNet));
  const [grain, setGrain] = useState(value?.grain ?? 'as_piece');
  const [width, setWidth] = useState(value?.shape?.mode === 'strip' ? value.shape.widthMm : 20);
  const [error, setError] = useState('');

  useEffect(() => {
    setMode(modeOf(value));
    setZone(shirtFuseZone(value?.shape));
    setKind(material(value?.article) || choices[0]);
    setCustom(value?.article ?? '');
    setStockArticle(value?.stockArticle);
    setInset(String(value?.insetMm ?? 0));
    setNet(Boolean(value?.insetNet));
    setGrain(value?.grain ?? 'as_piece');
    setWidth(value?.shape?.mode === 'strip' ? value.shape.widthMm : 20);
  }, [value]);

  const edges = stripSelection ?? (value?.shape?.mode === 'strip' ? value.shape.edges : NO_EDGES);
  const next = {
    article: kind === 'custom' ? custom : kind,
    weight: value?.weight,
    stockArticle,
    insetMm: mode === 'allowance' || net && mode !== 'strip' ? 0 : inset.trim() ? Number(inset) : NaN,
    insetNet: net && (mode === 'whole' || mode === 'zone') || undefined,
    grain,
  };
  const draft = useMemo(() => {
    const shape = mode === 'allowance' ? { mode } as const
      : mode === 'strip' ? { mode, widthMm: width, edges: [...edges], edgeCount: edgeRunsOf(outline).length } as const
      : mode === 'zone' && zone ? { mode, zone } as const
      : undefined;
    const parsed = interfacingSchema.safeParse({ ...next, shape });
    if (!parsed.success) return { error: 'Check the interlining, setback and width.' };
    if (mode === 'none' || mode === 'zone' && !shape) return { authored: parsed.data };
    try {
      return { authored: parsed.data, geometry: projectShirtInterfacing(parsed.data, outline, 1, source) };
    } catch (reason) {
      return { authored: parsed.data, error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [next.article, next.stockArticle, next.weight, next.insetMm, next.insetNet, next.grain, mode, width, edges, zone, outline, source]);

  const zoneSpec = useMemo(() => ({ ...blankFuse('zone'), zone }), [zone]);
  const zonePlan = useMemo(() => {
    if (!open || mode !== 'zone' || !Number.isFinite(next.insetMm)) return;
    try {
      return fusingZoneRings({ article: 'Interlining', insetMm: next.insetMm, insetNet: next.insetNet }, outline, source);
    } catch { return; }
  }, [open, mode, next.insetMm, next.insetNet, outline, source]);
  const boundary = zonePlan?.[0];
  const zoneGeometry = draft.geometry;
  const zoneArea = zoneGeometry?.areaMm2;

  useEffect(() => {
    if (!boundary || !zonePlan || gradeSize) { onZoneCanvas(undefined); return; }
    const lines = source.internals ?? [];
    zoneBus.setContour(pieceId, boundary);
    zoneBus.setLines(pieceId, lines);
    onZoneCanvas({ pieceId, bus: zoneBus, spec: zoneSpec, outline, boundary, rings: zonePlan, lines, onChange: setZone });
  }, [boundary, gradeSize, onZoneCanvas, outline, pieceId, source.internals, zoneBus, zonePlan, zoneSpec]);
  useEffect(() => () => onZoneCanvas(undefined), [onZoneCanvas]);
  useEffect(() => {
    if (!boundary || !zone) {
      zoneBus.setArea(pieceId, undefined);
      zoneBus.setRingAreas(pieceId, undefined);
      return;
    }
    zoneBus.setArea(pieceId, zoneArea === undefined ? null : zoneArea / 100);
    try {
      const area = (ring: readonly ShirtPoint[]) => Math.abs(signedArea(ring)) / 100;
      if ('rect' in zone) {
        zoneBus.setRingAreas(pieceId, { main: zoneArea === undefined ? null : zoneArea / 100 });
        return;
      }
      const { outers, holes } = zoneRingsMm(zone, boundary);
      const areas: Partial<Record<ZoneRingRef, number | null>> = {};
      outers.forEach((ring, i) => {
        const ref: ZoneRingRef = i === 0 ? 'main' : `island:${i - 1}`;
        const belongs = (point: ShirtPoint) =>
          pointInRing(point, ring) || distanceToPolyline(point, ring, true) < 0.05;
        const regions = zoneGeometry?.regions.filter(({ outer }) => outer.every(belongs));
        areas[ref] = regions ? fuseAreaMm2(regions) / 100 : null;
      });
      holes.forEach((ring, i) => { areas[`hole:${i}`] = area(ring); });
      zoneBus.setRingAreas(pieceId, areas);
    } catch { zoneBus.setRingAreas(pieceId, undefined); }
  }, [boundary, pieceId, zone, zoneArea, zoneBus, zoneGeometry]);

  const changed = JSON.stringify(draft.authored) !== JSON.stringify(value);
  useEffect(() => {
    if (drawingOutline) {
      zoneBeforeOutline.current = zone;
      return;
    }
    const before = zoneBeforeOutline.current;
    zoneBeforeOutline.current = undefined;
    if (before === undefined || before === zone || !changed || !zoneGeometry) return;
    const frame = requestAnimationFrame(() =>
      surface?.querySelector<HTMLButtonElement>('[data-apply-fusing-zone]')?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [drawingOutline, zone, changed, zoneGeometry, surface]);
  const gradeOutline = open && mode === 'zone' && gradeSize ? gradeContours?.get(gradeSize) : undefined;
  const gradeSource = gradeOutline ? gradeSources?.get(gradeSize) : undefined;
  const graded = useMemo(() => {
    if (!gradeOutline || !zoneGeometry) return;
    try {
      return { geometry: previewShirtFusingGrade(zoneGeometry, gradeOutline, gradeSource) };
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : String(reason) };
    }
  }, [gradeOutline, gradeSource, zoneGeometry]);
  const previewPath = open && mode !== 'none' && zoneGeometry && changed ? fusingPath(zoneGeometry.regions) : '';
  useEffect(() => {
    if (gradeOutline && zoneGeometry && graded?.geometry) {
      onPreview({ pieceId, path: previewPath, grade: {
        size: gradeSize, outline: gradeOutline, sewing: gradeSource?.sewing,
        path: fusingPath(graded.geometry.regions), basePath: fusingPath(zoneGeometry.regions),
      } });
    } else onPreview(previewPath ? { pieceId, path: previewPath } : undefined);
    return () => onPreview(undefined);
  }, [gradeOutline, gradeSize, gradeSource, graded, onPreview, pieceId, previewPath, zoneGeometry]);

  function apply(nextValue?: ShirtInterfacing) {
    try {
      onChange(nextValue);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  function drawZone(settings: ShirtInterfacing) {
    try {
      onDrawZone(settings);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const modeSwitch = <ViewSwitch label='Fusing area' value={mode} options={modes} disabled={disabled}
    className='[&>[role=radio]]:h-7 [&>[role=radio]]:px-1.5'
    onChange={(nextMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      setGradeSize('');
      setError('');
      onDrawZone();
      if (nextMode === 'strip') onPickEdges(edges);
      else onPickEdges();
      if (nextMode === 'none' && value) apply();
    }} />;

  const modeControls = <>
      {modeSwitch}
      <Button type='button' size='xs' variant='secondary' aria-label='Fit piece' title='Fit piece'
        className='grid! h-7 w-7 shrink-0 place-items-center p-0!' disabled={disabled} onClick={onFitPiece}>
        <svg viewBox='0 0 16 16' width={14} height={14} fill='none' stroke='currentColor' strokeWidth={1.4} aria-hidden='true'>
          <path d='M6 2H2v4m8-4h4v4M2 10v4h4m8-4v4h-4' />
        </svg>
      </Button>
  </>;
  const sizeItems = [...(gradeContours?.keys() ?? [])].filter((size) => size !== baseSize)
    .map((size) => ({ value: size, label: size }));
  const zoneControls = mode === 'zone' && boundary && <div className='w-72 max-w-full border-t border-hairline px-1 pt-1.5 pb-1'>
      {!gradeSize && <><FuseZoneFields spec={zoneSpec} ci={pieceId} bus={zoneBus} readOnly={disabled} compact
        toggleBox='min-h-7' guessed={new Set()}
        onChange={({ zone: nextZone }) => setZone(isDrawnZone(nextZone) ? nextZone : null)} />
      <div className='mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-hairline pt-1.5'>
        <Button type='button' size='xs' variant='underline' disabled={disabled || !draft.authored}
          onClick={() => { if (draft.authored) drawZone(draft.authored); }}>Draw outline</Button>
        {changed && (Boolean(draft.geometry) || !zone && value?.shape?.mode === 'zone') && (
          <Button type='button' size='xs' variant='main' disabled={disabled} data-apply-fusing-zone=''
            onClick={() => apply(zone ? draft.authored : undefined)}>
            Apply zone
          </Button>
        )}
      </div></>}
      {zoneGeometry && <div className='mt-1.5 grid gap-1 border-t border-hairline pt-1.5'>
        <label className='flex items-center justify-between gap-2 text-micro'>
          Grade preview
          {sizeItems.length > 0 ? <Select name='fusing-preview-size' aria-label='Grade preview' size='sm' className='w-28'
            value={gradeSize || '@base'} items={[{ value: '@base', label: baseSize + ' · Base' }, ...sizeItems]}
            onValueChange={(size) => setGradeSize(size === '@base' ? '' : size)} />
            : <span className='text-labelColor' title='Import a graded DXF or DXF with RUL to preview other sizes.'>
                {baseSize} only
              </span>}
        </label>
        {graded?.geometry && <Text component='p' size='micro' variant='label' role='status'>
          {baseSize} {Number((zoneGeometry.areaMm2 / 100).toFixed(1))} cm² →{' '}
          {gradeSize} {Number((graded.geometry.areaMm2 / 100).toFixed(1))} cm²
          {graded.geometry.guessedLine && ' · Internal line inferred'}
        </Text>}
        {graded?.error && <Text component='p' role='alert' variant='errorLabel'>{graded.error}</Text>}
      </div>}
    </div>;

  return (
    <div role='group' aria-label='Fusing' className='border-t border-hairline pt-2' data-shirt-fusing=''>
      <div className='flex min-h-7 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-control'>
        <span>{value ? 'Fusing · ' + value.article : 'Fusing'}</span>
        <Button type='button' size='xs' variant='underline' disabled={disabled}
          className='shrink-0 normal-case!'
          aria-label={open ? 'Close Fusing' : undefined}
          onClick={() => {
            if (open) { onDrawZone(); onPickEdges(); }
            else onOpenCanvas();
            onOpenChange(!open);
          }}>
          {open ? 'Close' : value ? 'Edit on canvas' : 'Set on canvas'}
        </Button>
      </div>
      {open && !drawingOutline && (surface ? <FusingModeBar surface={surface} pieceId={pieceId} manual={panelPosition} controls={modeControls}>{zoneControls}</FusingModeBar>
        : !canvasVisible && <><div className='flex items-stretch gap-1'>{modeControls}</div>{zoneControls}</>)}
      {open && (mode !== 'none' || error) && <form className='grid gap-2 pt-2' onSubmit={(event) => {
        event.preventDefault();
        if (changed && draft.geometry && draft.authored) apply(draft.authored);
      }}>
        {mode !== 'none' && <>
          <label className='grid gap-1 text-micro'>
            Interlining
            <Select name='fusible-material' aria-label='Interlining' value={kind}
              disabled={disabled}
              items={[...choices.map((value) => ({ value, label: value })), { value: 'custom', label: 'Custom article' }]}
              onValueChange={(value) => { setKind(value); setError(''); }} />
          </label>


          {kind === 'custom' && (
            <label className='grid gap-1 text-micro'>Article name
              <Input required maxLength={80} value={custom} disabled={disabled}
                onChange={(event: ChangeEvent<HTMLInputElement>) => setCustom(event.target.value)} />
            </label>
          )}
          {mode === 'strip' && <>
            <label className='flex items-center justify-between gap-2 text-micro'>Width (mm)
              <Input type='number' value={width || ''} min={1} max={100} step='any' className='w-20'
                required disabled={disabled} onChange={(event: ChangeEvent<HTMLInputElement>) => setWidth(Number(event.target.value))} />
            </label>
            <div className='flex items-center justify-between gap-2'>
              <Button type='button' size='xs' variant={stripSelection ? 'main' : 'secondary'} disabled={disabled}
                aria-pressed={Boolean(stripSelection)} onClick={() => onPickEdges(edges)}>Pick edges</Button>
              <Text component='span' size='micro' variant='label'>{edges.length ? edges.length + ' selected' : 'Entire outline'}</Text>
            </div>
          </>}
          {mode !== 'zone' && changed && draft.geometry && <Button type='submit' size='xs' variant='secondary' disabled={disabled}>
            {value ? 'Update fusing' : 'Apply fusing'}
          </Button>}
          <details onToggle={(event) => setAdvanced(event.currentTarget.open)}>
            <summary className='flex cursor-pointer list-none items-center gap-1 text-micro text-labelColor [&::-webkit-details-marker]:hidden'>
              Cut settings <FoldCaret open={advanced} />
            </summary>
            <div className='grid gap-2 pt-2'>
              {mode !== 'allowance' && <>
                {mode !== 'strip' && source.sewing && (
                  <ToggleSwitch label='Use sewing contour' checked={net} disabled={disabled} onCheckedChange={setNet} />
                )}
                {(!net || mode === 'strip') && (
                  <label className='flex items-center justify-between gap-2 text-micro'>Inset (mm)
                    <Input type='number' value={inset} min={0} max={100} step='any' className='w-20'
                      required disabled={disabled} onChange={(event: ChangeEvent<HTMLInputElement>) => setInset(event.target.value)} />
                  </label>
                )}
              </>}
              <label className='grid gap-1 text-micro'>Interlining grain
                <Select name='fuse-grain' aria-label='Interlining grain' value={grain} disabled={disabled}
                  items={interfacingGrains.map((value, i) => ({ value, label: grainLabels[i]! }))}
                  onValueChange={(value) => { if (interfacingGrains.some((item) => item === value)) setGrain(value as typeof grain); }} />
              </label>
            </div>
          </details>
        </>}
        {(error || draft.error && mode !== 'none') &&
          <Text component='p' role='alert' variant='errorLabel'>{error || draft.error}</Text>}
      </form>}
      {open && mode !== 'none' && <FinishMaterialField group='interfacing' article={stockArticle}
        onChange={(choice) => setStockArticle(choice?.article)} />}

    </div>
  );
}

