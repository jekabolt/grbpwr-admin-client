import { Button } from 'ui';
import { useState } from 'react';
import { type ShirtPoint } from './fixture';
import { curvaturePath } from './contour-cubic';

export type HandTool = 'pen' | 'bend' | 'trace' | 'notch';
export type EditTool = HandTool | 'nodes' | 'multi';
const tools = [
  ['nodes', 'Nodes', 'M4 3l15 11-7 1-4 6Z'],
  [
    'pen',
    'Pen',
    'M3 21l4-13 8-5 6 6-5 8Z M3 21l7-7 M12 6l6 6 M12 10a2 2 0 1 1-0.01 4A2 2 0 0 1 12 10',
  ],
  ['bend', 'Bend', 'M2 19Q7 6 10 6M22 19Q17 6 14 6M10 4h4v4h-4Z'],
  ['trace', 'Freehand', 'M2 17C7 8 11 1 12 5S4 22 11 18Q15 16 17 10Q16 20 22 14'],
  ['multi', 'Multi', 'M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5M8 12h8m-4-4v8'],
  ['notch', 'Notch', 'M2 14h7l3-7 3 7h7M12 17v4'],
  ['measure', 'Measure', 'M2 8h20v9H2Z M6 8v5M10 8v3M14 8v5M18 8v3'],
  ['snap', 'Snap', 'M4 4v10a8 8 0 0 0 16 0V4h-5v10a3 3 0 0 1-6 0V4ZM4 9h5m6 0h5'],
  ['comb', 'Curvature', 'M2 19Q8 8 22 15M4 16l-3-4m6 1-3-6m7 5-2-9m6 9 1-8m3 9 2-5'],
  ['flip', 'Switch toolbar side', 'M4 9h15l-4-4M20 15H5l4 4'],
] as const;
export function useRail() {
  const [right, flip] = useState(false),
    [comb, show] = useState(false),
    [snapping, snap] = useState(true);
  return { right, flip, comb, show, snapping, snap: (on: boolean) => snap(on) };
}
export type RailState = ReturnType<typeof useRail>;
export function ToolRail({
  settings,
  tool,
  select,
  busy,
  measure,
  measuring,
}: {
  settings: RailState & { snapping: boolean; snap: (on: boolean) => void };
  tool: EditTool;
  select: (tool: EditTool) => void;
  busy: boolean;
  measure: () => void;
  measuring: boolean;
}) {
  return (
    <nav
      aria-label='Contour tools'
      data-tool-rail={settings.right ? 'right' : 'left'}
      className='pointer-events-auto absolute flex flex-col border border-borderColor bg-bgColor text-small'
    >
      {tools.map(([key, label, icon]) => {
        const pressed =
          key === 'comb'
            ? settings.comb
            : key === 'snap'
              ? settings.snapping
              : key === 'measure'
                ? measuring
                : key === 'flip'
                  ? undefined
                  : !measuring && key === tool;
        const action = () => {
          if (key === 'flip') settings.flip(!settings.right);
          else if (key === 'comb') settings.show(!settings.comb);
          else if (key === 'snap') settings.snap(!settings.snapping);
          else if (key === 'measure') measure();
          else select(key);
        };
        return (
          <Button
            key={key}
            type='button'
            variant='surface'
            title={label}
            aria-label={
              key === 'notch' && (tool === 'nodes' || tool === 'multi')
                ? 'Draw notch'
                : key === 'multi'
                  ? 'Multi select'
                  : label
            }
            aria-pressed={pressed}
            data-rail-tool={key}
            data-ruler-launch={key === 'measure' ? '' : undefined}
            disabled={busy && key !== 'comb'}
            onClick={action}
            className='flex shrink-0 items-center gap-2 border-b border-borderColor px-2 text-small lowercase last:border-b-0 disabled:opacity-40'
          >
            <svg
              viewBox='0 0 24 24'
              width='20'
              height='20'
              aria-hidden='true'
              fill='none'
              stroke='currentColor'
              strokeWidth='1.7'
              strokeLinejoin='round'
              strokeLinecap='round'
            >
              <path d={icon} />
            </svg>
            {key !== 'flip' && <span>{label}</span>}
          </Button>
        );
      })}
    </nav>
  );
}
export function CurveComb({
  points,
  unit,
  closed = false,
}: {
  points: readonly ShirtPoint[];
  unit: number;
  closed?: boolean;
}) {
  return (
    <path
      data-contour-comb=''
      pointerEvents='none'
      fill='none'
      stroke='var(--color-highlightColor)'
      strokeWidth={unit}
      strokeOpacity={0.72}
      d={curvaturePath(points, unit, closed)}
    />
  );
}
