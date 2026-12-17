import type { KeyboardEvent, PointerEvent } from 'react';
import { hasSheetSelectionModifier, ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtPoint } from './fixture';
import type { allowanceLayout } from './seam-allowance';
import type { AllowancePick, AllowanceScope } from './seam-allowance-panel';

export function AllowanceCanvasTargets({ layout, outline, preview, scope, pick, unit, disabled, onPick }: {
  layout: ReturnType<typeof allowanceLayout>;
  outline: readonly ShirtPoint[];
  preview: boolean;
  scope: AllowanceScope;
  pick?: AllowancePick;
  unit: number;
  disabled: boolean;
  onPick: (pick: AllowancePick) => void;
}) {
  const pointer = (event: PointerEvent<SVGGElement>, target: AllowancePick) => {
    if (disabled || event.button !== 0 || hasSheetSelectionModifier(event)) return;
    event.preventDefault();
    event.stopPropagation();
    onPick(target);
  };
  const key = (event: KeyboardEvent<SVGGElement>, target: AllowancePick) => {
    if (disabled || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    event.stopPropagation();
    onPick(target);
  };
  return (
    <g data-allowance-preview={preview ? 'draft' : 'saved'} fill='none'>
      <polygon data-allowance-cut='' points={ptsAttr(outline)}
        stroke='var(--color-textColor)' strokeWidth={1.35} vectorEffect='non-scaling-stroke' pointerEvents='none' />
      <polygon data-allowance-stitch='' points={ptsAttr(layout.points)}
        stroke='var(--color-labelColor)' strokeWidth={1.25} strokeDasharray='4 3'
        vectorEffect='non-scaling-stroke' pointerEvents='none' />
      {scope === 'edge' && layout.edges.filter(({ onFold }) => !onFold).map((edge) => {
        const target = { kind: 'edge', key: edge.index } as const;
        const selected = pick?.kind === target.kind && pick.key === target.key;
        const label = edge.closed ? 'Perimeter' : 'Edge ' + (edge.index + 1);
        const points = ptsAttr(edge.points);
        const start = edge.points[0];
        return (
          <g key={edge.index} role='button' aria-label={label} aria-pressed={selected}
            tabIndex={disabled ? -1 : 0} data-allowance-edge={edge.index}
            data-allowance-edge-selected={selected ? '' : undefined}
            className='group cursor-crosshair outline-none'
            onPointerDown={(event) => pointer(event, target)} onKeyDown={(event) => key(event, target)}>
            <title>{label}</title>
            <polyline points={points} stroke='transparent' strokeWidth={16}
              vectorEffect='non-scaling-stroke' pointerEvents={disabled ? 'none' : 'stroke'} />
            <polyline points={points} stroke='var(--color-highlightColor)' strokeWidth={selected ? 3.8 : 2}
              strokeDasharray={selected ? undefined : '5 3'}
              className='group-hover:stroke-[3.5] group-focus-visible:stroke-[4]'
              vectorEffect='non-scaling-stroke' pointerEvents='none' />
            {start && !edge.closed && <circle cx={start.x} cy={-start.y} r={2.2 * unit}
              fill='var(--color-bgColor)' stroke='var(--color-highlightColor)' strokeWidth={1.2}
              vectorEffect='non-scaling-stroke' pointerEvents='none' />}
          </g>
        );
      })}
      {scope === 'corner' && layout.corners.filter(({ editable }) => editable).map(({ at, point }, index) => {
        const target = { kind: 'corner', key: at } as const;
        const selected = pick?.kind === target.kind && pick.key === target.key;
        const label = 'Corner ' + (index + 1);
        return (
          <g key={at} role='button' aria-label={label} aria-pressed={selected}
            tabIndex={disabled ? -1 : 0} data-allowance-corner={at}
            data-allowance-corner-selected={selected ? '' : undefined}
            className='group cursor-crosshair outline-none'
            onPointerDown={(event) => pointer(event, target)} onKeyDown={(event) => key(event, target)}>
            <title>{label}</title>
            <circle cx={point.x} cy={-point.y} r={10 * unit} fill='transparent'
              pointerEvents={disabled ? 'none' : 'all'} />
            <circle cx={point.x} cy={-point.y} r={(selected ? 5.2 : 4.4) * unit}
              stroke='var(--color-highlightColor)' strokeWidth={selected ? 2.5 : 1.8}
              fill={selected ? 'var(--color-highlightColor)' : 'var(--color-bgColor)'}
              className='group-hover:stroke-[3] group-focus-visible:stroke-[4]'
              vectorEffect='non-scaling-stroke' pointerEvents='none' />
          </g>
        );
      })}
    </g>
  );
}
