import { v4 as uuidv4 } from 'uuid';
import { ToolHelp } from './finish-tool-picker';
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Button, CheckIcon, DotsHorizontalIcon, EyeOpenIcon, Input, Select, Text, ToggleSwitch } from 'ui';
import type { ShirtPoint } from './fixture';
import {
  draftDirections,
  draftLineKinds,
  draftSheetsSchema,
  nextDraftPointName,
  resolveDraftPoints,
  type DraftDirection,
  type DraftLineKind,
  type DraftPointRule,
  type DraftSheet,
} from './draft-sheets';

const width = 558.8;
const height = 711.2;
const measure = (value: number) => Number((value / 10).toFixed(2));
const lineLabels = { guideline: 'Guideline', pattern: 'Pattern line', point: 'Point only' };
type Position = { at: ShirtPoint; tolerance: number };
type Selection = { sheetId: string; pointId?: string };
type DraftDrag = {
  id: number;
  svg: SVGSVGElement;
  sheet: DraftSheet;
  pointId?: string;
  start: Position;
  x: number;
  y: number;
};
type DraftContext = { left: number; top: number; world: ShirtPoint; sheetId?: string; pointId?: string };

function canvasSvg(target: EventTarget | null) {
  return target instanceof Element ? target.closest<SVGSVGElement>('svg[data-sheet-viewport]') : null;
}

function position(svg: SVGSVGElement, x: number, y: number): Position | undefined {
  const view = svg.getScreenCTM();
  if (!view) return;
  const point = new DOMPoint(x, y).matrixTransform(view.inverse());
  return { at: { x: point.x, y: -point.y }, tolerance: 8 / Math.hypot(view.a, view.b) };
}

function local(sheet: DraftSheet, point: ShirtPoint): ShirtPoint {
  return { x: point.x - sheet.origin.x, y: sheet.origin.y - point.y };
}

function hitSheet(sheets: readonly DraftSheet[], sample: Position) {
  return sheets.findLast((sheet) => {
    const { x, y } = local(sheet, sample.at);
    const tolerance = sample.tolerance;
    return x >= -tolerance && x <= sheet.width + tolerance && y >= -tolerance && y <= sheet.height + tolerance;
  });
}

function snappedPoint(sheet: DraftSheet, point: ShirtPoint, tolerance: number, moving?: string) {
  const movingIds = new Set(moving ? [moving] : []);
  for (const { id, rule } of sheet.points) {
    if (rule.type === 'offset' && (movingIds.has(rule.from) || (rule.toward && movingIds.has(rule.toward))))
      movingIds.add(id);
  }
  const candidates = Array.from(resolveDraftPoints(sheet), ([id, at]) => movingIds.has(id) ? undefined : at)
    .filter((at) => at !== undefined);
  function snap(value: number, limit: number, axis: 'x' | 'y') {
    const nearest = [0, limit, ...candidates.map((point) => point[axis])].reduce(
      (best, valueAt) => Math.abs(valueAt - value) < Math.abs(best - value) ? valueAt : best,
    );
    return Math.max(0, Math.min(limit, Math.abs(value - nearest) <= tolerance ? nearest : Math.round(value * 10) / 10));
  }
  return { x: snap(point.x, sheet.width, 'x'), y: snap(point.y, sheet.height, 'y') };
}

function pointRule(sheet: DraftSheet, at: ShirtPoint): DraftPointRule {
  if (at.y === 0) return { type: 'edge', edge: 'top', distance: sheet.width - at.x };
  if (at.y === sheet.height) return { type: 'edge', edge: 'bottom', distance: at.x };
  if (at.x === 0) return { type: 'edge', edge: 'left', distance: at.y };
  if (at.x === sheet.width) return { type: 'edge', edge: 'right', distance: sheet.height - at.y };
  return { type: 'fixed', at };
}

function pointHit(sheet: DraftSheet, point: ShirtPoint, tolerance: number) {
  return [...resolveDraftPoints(sheet)].filter(([, at]) => Math.hypot(at.x - point.x, at.y - point.y) <= tolerance)
    .sort((a, b) => Math.hypot(a[1].x - point.x, a[1].y - point.y) -
      Math.hypot(b[1].x - point.x, b[1].y - point.y))[0]?.[0];
}

export function DraftPointIcon() {
  return (
    <svg viewBox='0 0 20 20' width={18} height={18} fill='none' stroke='currentColor' strokeWidth='1.45' strokeLinejoin='round' aria-hidden>
      <path d='M4 3.8 7 3c.4 2.8 5.3 2.8 6 0l3 .8c-.4 3 .4 5.3 2 6.3l-1.6 6.8h-4.9l-1.5-5-1.5 5H3.6L2 10.1c1.6-1 2.4-3.3 2-6.3Z' />
      <path d='M1.5 10h17M10 5.4v5.1' strokeDasharray='2 1.5' />
    </svg>
  );
}

function LineKindIcon({ kind }: { kind: DraftLineKind }) {
  if (kind === 'guideline') return <DotsHorizontalIcon width={16} height={16} aria-hidden />;
  return (
    <svg viewBox='0 0 18 18' width={16} height={16} fill='none' stroke='currentColor' strokeWidth='1.4' aria-hidden>
      {kind === 'point' ? <circle cx={9} cy={9} r={3} /> : <>
        <path d='m5 13 8-8' />
        <circle cx={4} cy={14} r={1.6} />
        <circle cx={14} cy={4} r={1.6} />
      </>}
    </svg>
  );
}

export function DraftPointMenu({ kind, guidelines, onSheet, onPickLocation, onKind, onGuidelines }: {
  kind: DraftLineKind;
  guidelines: boolean;
  onSheet: () => void;
  onPickLocation?: () => void;
  onKind: (next: DraftLineKind) => void;
  onGuidelines: (visible: boolean) => void;
}) {
  const [help, setHelp] = useState(false);
  return (
    <div className='space-y-2' aria-label='Draft point options'>
      <div className='flex items-center justify-between gap-2 text-micro font-bold'>
        <span>Draft point</span>
        <ToolHelp label='Draft point' shortcut='K' expanded={help} onToggle={() => setHelp(!help)} />
      </div>
      {help && <Text component='p' size='micro'>Tap to add, drag to move. Select a point to build from it.</Text>}
      <Button type='button' size='xs' variant='secondary' className='min-h-8 w-full text-left!' onClick={onSheet}>
        <span className='flex items-center gap-2'>
          <svg viewBox='0 0 18 18' width={16} height={16} fill='none' stroke='currentColor' strokeWidth='1.4' strokeLinejoin='round' aria-hidden>
            <path d='M4 2h6l4 4v10H4V2Zm6 0v4h4M9 8v5M6.5 10.5h5' />
          </svg>
          New draft sheet
        </span>
      </Button>
      {onPickLocation && (
        <Button type='button' size='xs' variant='secondary' className='min-h-8 w-full' onClick={onPickLocation}>
          Place sheet
        </Button>
      )}
      <div role='group' aria-label='New lines' className='space-y-1'>
        <Text component='p' size='micro'>New lines</Text>
        {draftLineKinds.map((value) => (
          <Button key={value} type='button' size='xs' variant={value === kind ? 'main' : 'secondary'}
            aria-pressed={value === kind} className='min-h-7 w-full text-left!' onClick={() => onKind(value)}>
            <span className='flex items-center gap-2'>
              <LineKindIcon kind={value} />
              <span className='grow'>{lineLabels[value]}</span>
              {value === kind && <CheckIcon width={14} height={14} aria-hidden />}
            </span>
          </Button>
        ))}
      </div>
      <div className='flex items-center gap-2 border-t border-borderColor pt-2'>
        <EyeOpenIcon width={16} height={16} aria-hidden />
        <div className='grow [&>div]:flex-row-reverse [&>div]:items-center [&>div]:gap-1 [&_label]:text-micro'>
          <ToggleSwitch label='Guidelines' checked={guidelines} onCheckedChange={onGuidelines} />
        </div>
      </div>
    </div>
  );
}

export function useDraftPoint(
  sheets: readonly DraftSheet[],
  onChange: (sheets: DraftSheet[]) => void,
  onTrace: (sheet: DraftSheet) => void,
  getMeasurements: () => DraftSheet['measurements'],
) {
  const [pickLocation, setPickLocation] = useState(false);
  const [active, setActive] = useState(false);
  const [kind, setKind] = useState<DraftLineKind>('guideline');
  const [guidelines, setGuidelines] = useState(true);
  const [selected, setSelected] = useState<Selection>();
  const [hover, setHover] = useState<{ sheetId: string; at: ShirtPoint }>();
  const [preview, setPreview] = useState<{ sheetId: string; pointId: string; at: ShirtPoint }>();
  const [context, setContext] = useState<DraftContext>();
  const [form, setForm] = useState<{ sheetId: string; pointId: string; type: 'offset' | 'connect'; direction?: DraftDirection }>();
  const [error, setError] = useState('');
  const drag = useRef<DraftDrag | undefined>(undefined);

  function cancelDrag() {
    const capture = drag.current;
    drag.current = undefined;
    if (capture?.svg.hasPointerCapture(capture.id)) capture.svg.releasePointerCapture(capture.id);
    setPreview(undefined);
  }
  function begin(next = false) {
    cancelDrag();
    setPickLocation(false);
    setActive(next);
    setHover(undefined);
    setContext(undefined);
    setForm(undefined);
    setError('');
  }
  function reset() {
    begin();
    setSelected(undefined);
  }
  function commit(value: DraftSheet[], after?: () => void) {
    try {
      draftSheetsSchema.parse(value);
      onChange(value);
      setError('');
      after?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  function replace(sheet: DraftSheet, after?: () => void) {
    commit(sheets.map((item) => item.id === sheet.id ? sheet : item), after);
  }
  function createSheet(svg?: SVGSVGElement | null, at?: ShirtPoint) {
    setPickLocation(false);
    const box = svg?.viewBox.baseVal;
    const origin = at ?? { x: (box ? box.x + box.width / 2 : 0) - width / 2, y: (box ? -box.y - box.height / 2 : 0) + height / 2 };
    let number = sheets.length + 1;
    while (sheets.some((sheet) => sheet.name === `Draft ${number}`)) number++;
    const step = 60;
    const offsets = sheets.filter((sheet) => Math.abs(sheet.origin.x - origin.x) < width &&
      Math.abs(sheet.origin.y - origin.y) < height).length;
    const sheet: DraftSheet = {
      id: uuidv4(), name: `Draft ${number}`,
      origin: { x: origin.x + offsets * step, y: origin.y - offsets * step },
      width, height, grain: 90, notes: '', measurements: getMeasurements(), points: [], lines: [],
    };
    commit([...sheets, sheet], () => {
      setSelected({ sheetId: sheet.id });
      setContext(undefined);
      setForm(undefined);
      setActive(true);
    });
  }
  function appendPoint(sheet: DraftSheet, rule: DraftPointRule, from?: string, lineKind = kind) {
    const point = { id: uuidv4(), name: nextDraftPointName(sheet.points), rule };
    const lines = from && lineKind !== 'point' ? [...sheet.lines, { from, to: point.id, kind: lineKind }] : sheet.lines;
    replace({ ...sheet, points: [...sheet.points, point], lines }, () => {
      setSelected({ sheetId: sheet.id, pointId: point.id });
      setForm(undefined);
    });
  }
  function movePoint(sheet: DraftSheet, pointId: string, at: ShirtPoint) {
    replace({ ...sheet, points: sheet.points.map((point) => point.id === pointId ? { ...point, rule: pointRule(sheet, at) } : point) });
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!active) return false;
    const capture = drag.current;
    const svg = capture?.svg ?? canvasSvg(event.target);
    if (!svg) {
      setHover(undefined);
      return false;
    }
    const sample = position(svg, event.clientX, event.clientY);
    if (!sample) return false;
    if (capture) {
      if (capture.pointId && Math.hypot(event.clientX - capture.x, event.clientY - capture.y) > 4)
        setPreview({ sheetId: capture.sheet.id, pointId: capture.pointId, at: snappedPoint(capture.sheet, local(capture.sheet, sample.at), sample.tolerance, capture.pointId) });
      return true;
    }
    const sheet = hitSheet(sheets, sample);
    setHover(sheet ? { sheetId: sheet.id, at: snappedPoint(sheet, local(sheet, sample.at), sample.tolerance) } : undefined);
    return Boolean(sheet);
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!active || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const svg = canvasSvg(event.target);
    const sample = svg && position(svg, event.clientX, event.clientY);
    if (!svg || !sample) return false;
    if (pickLocation) {
      event.preventDefault();
      event.stopPropagation();
      createSheet(svg, sample.at);
      return true;
    }
    const sheet = hitSheet(sheets, sample);
    setContext(undefined);
    if (!sheet) {
      setSelected(undefined);
      setForm(undefined);
      return false;
    }
    const pointId = pointHit(sheet, local(sheet, sample.at), sample.tolerance);
    drag.current = { sheet, pointId, svg, id: event.pointerId, start: sample, x: event.clientX, y: event.clientY };
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const capture = drag.current;
    if (!capture || capture.id !== event.pointerId) return false;
    const dragged = Math.hypot(event.clientX - capture.x, event.clientY - capture.y) > 4;
    cancelDrag();
    if (cancelled) return true;
    const { sheet, pointId } = capture;
    setError('');
    if (pointId) {
      setSelected({ sheetId: sheet.id, pointId });
      if (dragged) {
        const sample = position(capture.svg, event.clientX, event.clientY);
        if (sample) movePoint(sheet, pointId, snappedPoint(sheet, local(sheet, sample.at), sample.tolerance, pointId));
      }
    } else if (!dragged) {
      appendPoint(sheet, pointRule(sheet, snappedPoint(sheet, local(sheet, capture.start.at), capture.start.tolerance)));
    } else setSelected({ sheetId: sheet.id });
    return true;
  }
  function contextMenu(event: MouseEvent<HTMLDivElement>) {
    if (!active) return false;
    const svg = canvasSvg(event.target);
    const sample = svg && position(svg, event.clientX, event.clientY);
    if (!sample) return false;
    const sheet = hitSheet(sheets, sample);
    const pointId = sheet && pointHit(sheet, local(sheet, sample.at), sample.tolerance);
    const frame = event.currentTarget.getBoundingClientRect();
    event.preventDefault();
    setContext({ left: event.clientX - frame.left, top: event.clientY - frame.top, world: sample.at, sheetId: sheet?.id, pointId });
    if (sheet) setSelected({ sheetId: sheet.id, pointId });
    return true;
  }
  function openForm(sheetId: string, pointId: string, type: 'offset' | 'connect', direction?: DraftDirection) {
    setSelected({ sheetId, pointId });
    setForm({ sheetId, pointId, type, direction });
    setContext(undefined);
    setError('');
  }
  function escape() {
    if (drag.current) cancelDrag();
    else if (context) setContext(undefined);
    else if (form) setForm(undefined);
    else return false;
    return true;
  }
  function removePoint(sheet: DraftSheet, pointId: string) {
    if (sheet.points.some(({ rule }) => rule.type === 'offset' && [rule.from, rule.toward].includes(pointId))) {
      setError('This point is used by a later step.');
      return;
    }
    replace({
      ...sheet,
      points: sheet.points.filter(({ id }) => id !== pointId),
      lines: sheet.lines.filter(({ from, to }) => from !== pointId && to !== pointId),
    }, () => {
      setSelected({ sheetId: sheet.id });
      setContext(undefined);
    });
  }

  const sheet = sheets.find(({ id }) => id === selected?.sheetId);
  const point = sheet?.points.find(({ id }) => id === selected?.pointId);
  const formSheet = form && sheets.find(({ id }) => id === form.sheetId);
  const formPoint = formSheet && form && formSheet.points.find(({ id }) => id === form.pointId);
  const targetSheet = sheets.find(({ id }) => id === context?.sheetId);
  const targetPoint = targetSheet?.points.find(({ id }) => id === context?.pointId);

  const controls = active && (pickLocation ? (
    <div className='absolute bottom-12 left-2 z-20 flex items-center gap-2 border border-borderColor bg-bgColor px-2 text-micro'>
      Tap the sheet origin.
      <Button type='button' size='xs' variant='underline' onClick={() => setPickLocation(false)}>Cancel</Button>
    </div>
  ) : <>
    {!sheets.length && !context && <Text component='p' size='micro'
      className='pointer-events-none absolute bottom-44 left-9 z-10 md:bottom-12 border border-borderColor bg-bgColor px-2 py-1'>
      Choose New draft sheet in the Draft point menu.
    </Text>}
    {error && <Text component='p' size='micro' role='alert' className='absolute top-36 left-9 z-20 border border-borderColor bg-bgColor px-2 py-1'>{error}</Text>}
    {form && formSheet && formPoint ? (
      <DraftRuleForm key={`${formPoint.id}:${form.type}`} sheet={formSheet} point={formPoint}
        type={form.type} defaultKind={kind} defaultDirection={form.direction} onCancel={() => setForm(undefined)}
        onOffset={(direction, toward, distance, lineKind) => appendPoint(formSheet, { type: 'offset', from: formPoint.id, direction, toward, distance }, formPoint.id, lineKind)}
        onConnect={(target, lineKind) => {
          if (formSheet.lines.some(({ from, to }) => (from === formPoint.id && to === target) || (to === formPoint.id && from === target))) {
            setError('These points are already connected.');
            return;
          }
          replace({ ...formSheet, lines: [...formSheet.lines, { from: formPoint.id, to: target, kind: lineKind }] }, () => setForm(undefined));
        }}
      />
    ) : sheet ? (
      <DraftInspector key={`${sheet.id}:${point?.id ?? ''}`} sheet={sheet} point={point}
        onUpdate={replace} onSelectSheet={() => setSelected({ sheetId: sheet.id })}
        onSelectPoint={(pointId) => setSelected({ sheetId: sheet.id, pointId })}
        onFromPoint={() => point && openForm(sheet.id, point.id, 'offset')}
        onConnect={() => point && openForm(sheet.id, point.id, 'connect')}
        onDeletePoint={() => point && removePoint(sheet, point.id)}
        onUseMeasurements={() => replace({ ...sheet, measurements: getMeasurements() })}
        onTrace={() => {
          try {
            onTrace(sheet);
            setError('');
          } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        }}
      />
    ) : null}
    {context && (
      <div className='absolute z-20 grid w-48 max-w-full gap-1 border border-borderColor bg-bgColor p-2 text-micro'
        style={{ left: `clamp(8px, ${context.left}px, max(8px, calc(100% - 200px)))`,
          top: `clamp(8px, ${context.top}px, max(8px, calc(100% - 175px)))` }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setContext(undefined); }
        }}>
        {targetSheet && targetPoint ? <>
          <Text component='span' size='micro' className='font-bold'>Point {targetPoint.name}</Text>
          <Button type='button' size='xs' variant='secondary' onClick={() => openForm(targetSheet.id, targetPoint.id, 'offset')}>Point from here…</Button>
          <Button type='button' size='xs' variant='secondary' onClick={() => openForm(targetSheet.id, targetPoint.id, 'offset', 'square')}>Square from here…</Button>
          <Button type='button' size='xs' variant='secondary' onClick={() => openForm(targetSheet.id, targetPoint.id, 'connect')}>Line toward a point…</Button>
          <Button type='button' size='xs' variant='underline' onClick={() => removePoint(targetSheet, targetPoint.id)}>Delete point</Button>
        </> : !targetSheet ? (
          <Button type='button' size='xs' variant='secondary' onClick={() => createSheet(undefined, context.world)}>New draft sheet</Button>
        ) : <Button type='button' size='xs' variant='secondary' onClick={() => {
          setContext(undefined);
          try { onTrace(targetSheet); }
          catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        }}>Trace pattern lines</Button>}
      </div>
    )}
  </>);

  return {
    active, begin, reset, setPickLocation, kind, setKind, guidelines, setGuidelines, createSheet, pick, move, finish, escape, contextMenu, controls,
    overlay: <DraftSheetOverlay sheets={sheets} selected={active ? selected : undefined}
      guidelines={guidelines} preview={preview} hover={active ? hover : undefined} />,
  };
}

function previewDraftPositions(sheet: DraftSheet, moved?: { pointId: string; at: ShirtPoint }) {
  if (moved) {
    try {
      return resolveDraftPoints({
        ...sheet,
        points: sheet.points.map((point) => point.id === moved.pointId
          ? { ...point, rule: pointRule(sheet, moved.at) } : point),
      });
    } catch {
      // A drag can pass through a coincident reference without committing an undefined direction.
    }
  }
  return resolveDraftPoints(sheet);
}

function DraftSheetOverlay({ sheets, selected, guidelines, preview, hover }: {
  sheets: readonly DraftSheet[];
  selected?: Selection;
  guidelines: boolean;
  preview?: { sheetId: string; pointId: string; at: ShirtPoint };
  hover?: { sheetId: string; at: ShirtPoint };
}) {
  const overlay = useRef<SVGGElement>(null);
  const [unit, setUnit] = useState(1);
  useLayoutEffect(() => {
    const svg = overlay.current?.ownerSVGElement;
    if (!svg) return;
    function update() {
      const current = Number(svg?.dataset.sheetViewportUnit);
      if (Number.isFinite(current) && current > 0) setUnit(current);
    }
    const observer = new MutationObserver(update);
    observer.observe(svg, { attributes: true, attributeFilter: ['data-sheet-viewport-unit'] });
    update();
    return () => observer.disconnect();
  }, []);
  return (
    <g ref={overlay} pointerEvents='none'>
      {sheets.map((sheet) => {
        const chosen = selected?.sheetId === sheet.id;
        const moved = preview?.sheetId === sheet.id ? preview : undefined;
        const positions = previewDraftPositions(sheet, moved);
        const cursor = hover?.sheetId === sheet.id ? hover.at : undefined;
        const accent = 'var(--color-highlightColor)';
        const ink = 'var(--color-textColor)';
        return (
          <g key={sheet.id} data-draft-sheet={sheet.id} transform={`translate(${sheet.origin.x} ${-sheet.origin.y})`}>
            <rect data-draft-paper='' width={sheet.width} height={sheet.height}
              fill='var(--color-bgColor)' fillOpacity={0.7}
              stroke={chosen ? accent : 'var(--color-borderColor)'} vectorEffect='non-scaling-stroke' />
            <text x={8 * unit} y={14 * unit} fontSize={11 * unit} fill={ink}>{sheet.name}</text>
            {sheet.lines.map(({ from, to, kind }) => {
              if (kind === 'guideline' && !guidelines) return null;
              const a = positions.get(from)!;
              const b = positions.get(to)!;
              return <line key={[from, to].sort().join(':')} data-draft-line={kind} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke={kind === 'guideline' ? accent : ink} strokeWidth={kind === 'guideline' ? 1 : 1.6}
                strokeDasharray={kind === 'guideline' ? '4 4' : undefined} vectorEffect='non-scaling-stroke' />;
            })}
            {cursor && guidelines && <path
              d={`M0 ${cursor.y}H${sheet.width} M${cursor.x} 0V${sheet.height}`}
              fill='none' stroke={accent} strokeDasharray='2 5' strokeOpacity={0.42} vectorEffect='non-scaling-stroke'
            />}
            {sheet.points.map(({ id, name }) => {
              const point = positions.get(id)!;
              const picked = chosen && selected?.pointId === id;
              return <g key={id} data-draft-point={id} data-draft-point-name={name}>
                <circle cx={point.x} cy={point.y} r={(picked ? 4 : 3) * unit}
                  fill={picked ? accent : 'var(--color-bgColor)'} stroke={chosen ? accent : ink} vectorEffect='non-scaling-stroke' />
                <text x={point.x + 6 * unit} y={point.y - 4 * unit} fontSize={10 * unit} fill={ink}
                  stroke='var(--color-bgColor)' strokeWidth={2 * unit} paintOrder='stroke'>{name}</text>
              </g>;
            })}
            {cursor && !moved && <circle data-draft-point-cursor='' cx={cursor.x} cy={cursor.y} r={4 * unit}
              fill='none' stroke={accent} vectorEffect='non-scaling-stroke' />}
          </g>
        );
      })}
    </g>
  );
}

function DraftInspector({ sheet, point, onUpdate, onSelectSheet, onSelectPoint, onFromPoint, onConnect, onDeletePoint, onUseMeasurements, onTrace }: {
  sheet: DraftSheet;
  point?: DraftSheet['points'][number];
  onUpdate: (sheet: DraftSheet) => void;
  onSelectSheet: () => void;
  onSelectPoint: (pointId: string) => void;
  onFromPoint: () => void;
  onConnect: () => void;
  onDeletePoint: () => void;
  onUseMeasurements: () => void;
  onTrace: () => void;
}) {
  const local = point && resolveDraftPoints(sheet).get(point.id);
  const positionKey = local && `${local.x}:${local.y}`;
  if (point && local) {
    return (
      <form aria-label='Draft point dimensions' className='absolute right-2 bottom-44 z-20 md:bottom-12 flex max-w-[calc(100%-var(--spacing)*4)] flex-wrap items-end gap-2 border border-borderColor bg-bgColor p-2 text-micro'
        key={`${point.name}:${positionKey}`}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const name = String(fields.get('point-name')).trim();
          const rule = point.rule.type === 'edge'
            ? { ...point.rule, distance: Number(fields.get('edge-distance')) * 10 }
            : point.rule.type === 'offset' ? { ...point.rule, distance: String(fields.get('rule-distance') ?? point.rule.distance).trim() } : point.rule;
          onUpdate({ ...sheet, points: sheet.points.map((other) => other.id === point.id ? { ...point, name, rule } : other) });
        }}>
        <label>Point
          <Input name='point-name' aria-label='Point name' defaultValue={point.name} maxLength={40} required className='w-16' />
        </label>
        {point.rule.type === 'edge' ? (
          <label>Distance along {point.rule.edge} edge (cm)
            <Input name='edge-distance' type='number' step='any' min={0} required defaultValue={measure(point.rule.distance)} className='w-20' />
          </label>
        ) : point.rule.type === 'offset' ? (
          <label>Offset distance (cm or formula)
            <Input name='rule-distance' required defaultValue={point.rule.distance} className='w-36' />
          </label>
        ) : null}
        <Button type='submit' size='xs' variant='main'>Apply</Button>
        <Button type='button' size='xs' variant='secondary' onClick={onFromPoint}>Point from here</Button>
        <Button type='button' size='xs' variant='secondary' disabled={sheet.points.length < 2} onClick={onConnect}>Connect point</Button>
        <Button type='button' size='xs' variant='underline' onClick={onSelectSheet}>Draft sheet</Button>
        <Button type='button' size='xs' variant='underline' onClick={onDeletePoint}>Delete point</Button>
      </form>
    );
  }
  return (
    <form aria-label='Draft sheet settings' className='absolute right-2 bottom-44 z-20 md:bottom-12 flex max-w-[calc(100%-var(--spacing)*4)] flex-wrap items-end gap-2 border border-borderColor bg-bgColor p-2 text-micro'
      key={`${sheet.name}:${sheet.width}:${sheet.height}:${sheet.grain}`}
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        onUpdate({
          ...sheet, name: String(fields.get('sheet-name')).trim(), width: Number(fields.get('draft-width')) * 10,
          height: Number(fields.get('draft-height')) * 10, grain: Number(fields.get('draft-grain')),
          notes: String(fields.get('notes')).trim(),
        });
      }}>
      <label>Name
        <Input name='sheet-name' required maxLength={80} defaultValue={sheet.name} className='w-24' />
      </label>
      <label>Width (cm)
        <Input name='draft-width' type='number' step='any' min={1} max={10000} required defaultValue={measure(sheet.width)} className='w-20' />
      </label>
      <label>Height (cm)
        <Input name='draft-height' type='number' step='any' min={1} max={10000} required defaultValue={measure(sheet.height)} className='w-20' />
      </label>
      <label>Grain (°)
        <Input name='draft-grain' type='number' step='any' min={-360} max={360} required defaultValue={sheet.grain} className='w-16' />
      </label>
      <label>Notes
        <Input name='notes' maxLength={2000} defaultValue={sheet.notes} className='w-24' />
      </label>
      <Button type='submit' size='xs' variant='main'>Apply</Button>
      <Button type='button' size='xs' variant='secondary' onClick={onTrace}>Trace pattern lines</Button>
      <Button type='button' size='xs' variant='underline' onClick={onUseMeasurements}>Use mannequin sizes</Button>
      <details className='relative py-1'>
        <summary aria-label='Draft steps' className='cursor-pointer'>{sheet.points.length} steps</summary>
        <ol className='absolute right-0 bottom-full max-h-40 min-w-32 overflow-auto border border-borderColor bg-bgColor p-2'>
          {sheet.points.map(({ id, name, rule }) => (
            <li key={id}><Button type='button' size='xs' variant='underline' className='normal-case!'
              onClick={() => onSelectPoint(id)}>
              {name} · {rule.type === 'offset' ? rule.distance : rule.type === 'edge' ? rule.edge : 'placed point'}
            </Button></li>
          ))}
        </ol>
      </details>
    </form>
  );
}

function DraftRuleForm({ sheet, point, type, defaultKind, defaultDirection, onCancel, onOffset, onConnect }: {
  sheet: DraftSheet;
  point: DraftSheet['points'][number];
  type: 'offset' | 'connect';
  defaultKind: DraftLineKind;
  defaultDirection?: DraftDirection;
  onCancel: () => void;
  onOffset: (direction: DraftDirection, toward: string | undefined, distance: string, kind: DraftLineKind) => void;
  onConnect: (target: string, kind: 'pattern' | 'guideline') => void;
}) {
  const [direction, setDirection] = useState<DraftDirection>(defaultDirection ?? 'down');
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<DraftLineKind>(type === 'connect' && defaultKind === 'point' ? 'pattern' : defaultKind);
  const withTarget = type === 'connect' || direction === 'toward' || direction === 'square';
  return (
    <form aria-label={type === 'offset' ? 'Point from here' : 'Connect draft points'}
      className='absolute right-2 bottom-44 z-20 md:bottom-12 grid w-80 max-w-[calc(100%-var(--spacing)*4)] gap-2 border border-borderColor bg-bgColor p-2 text-micro'
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (withTarget && !target) return;
        if (type === 'offset') onOffset(direction, withTarget ? target : undefined,
          String(new FormData(event.currentTarget).get('distance')).trim(), kind);
        else if (kind !== 'point') onConnect(target, kind);
      }}>
      <Text component='span' size='micro' className='font-bold'>{type === 'offset' ? 'Point from' : 'Line from'} {point.name}</Text>
      {type === 'offset' && (<>
        <Select name='draft-direction' placeholder='Direction' value={direction}
          items={draftDirections.map((value) => ({ value, label: {
            up: 'Up', down: 'Down', left: 'Left', right: 'Right', toward: 'Toward a point', square: 'Square to a line',
          }[value] }))}
          onValueChange={(value) => setDirection(value as DraftDirection)} />
        <label>Distance (cm)
          <Input name='distance' defaultValue='5' required autoFocus maxLength={120} />
        </label>
        {Object.keys(sheet.measurements).length > 0 &&
          <details><summary>Measurements</summary>
            <p className='max-h-20 overflow-auto break-words'>{Object.keys(sheet.measurements).sort().join(', ')}</p>
          </details>}
      </>)}
      {withTarget && (
        <Select name='draft-target' value={target} placeholder='Target point'
          items={sheet.points.filter(({ id }) => id !== point.id).map(({ id, name }) => ({ value: id, label: name }))}
          onValueChange={setTarget} />
      )}
      <div role='group' aria-label='Draw as' className='flex flex-wrap gap-1'>
        {draftLineKinds.filter((value) => type !== 'connect' || value !== 'point').map((value) => (
          <Button key={value} type='button' size='xs' aria-pressed={kind === value}
            variant={kind === value ? 'main' : 'secondary'} onClick={() => setKind(value)}>{lineLabels[value]}</Button>
        ))}
      </div>
      <div className='flex gap-2'>
        <Button type='submit' size='xs' variant='main' disabled={withTarget && !target}>Apply</Button>
        <Button type='button' size='xs' variant='underline' onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
