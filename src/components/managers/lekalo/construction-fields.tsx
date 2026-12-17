import { Button } from 'ui';

const actions = [
  ['line', 'Internal line'],
  ['polygon', 'Closed internal line'],
  ['grainline', 'Grainline'],
  ['notch', 'Notch'],
  ['drill', 'Drill hole'],
  ['topstitch', 'Topstitch'],
  ['sewing', 'Sewing contour'],
] as const;
type ConstructionMode = (typeof actions)[number][0];

export function ShirtConstructionFields({
  canSetContours, onDraw,
}: {
  canSetContours: boolean;
  onDraw: (mode: ConstructionMode) => void;
}) {
  return (
    <details className='border-t border-hairline pt-2'>
      <summary className='cursor-pointer text-micro'>Construction</summary>
      <div className='grid grid-cols-2 gap-1 pt-2' aria-label='Draw on pattern' role='group'>
        {actions.filter(([mode]) => mode !== 'sewing' || canSetContours).map(([mode, label]) => (
          <Button key={mode} type='button' size='xs' variant='secondary'
            className='min-h-7 justify-start! normal-case!' onClick={() => onDraw(mode)}>
            {label}
          </Button>
        ))}
      </div>
    </details>
  );
}
