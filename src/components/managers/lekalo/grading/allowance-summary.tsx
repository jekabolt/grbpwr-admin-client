import { useState } from 'react';
import { polylineLength } from 'lib/pattern-import/write/geom';
import { Button } from 'ui';
import type { AllowanceMarkTrace } from './marks';
import type { GradeEditPreview } from './operations';

type Change = NonNullable<GradeEditPreview['allowancePreview']>;
const length = (points: NonNullable<Change['after']>) =>
  polylineLength(points, true).toFixed(2) + ' mm';

export function AllowanceSummary({
  change,
  sizeLabel,
  showBefore,
  toggle,
  inspect,
}: {
  change: Change;
  sizeLabel: string;
  showBefore: boolean;
  toggle: () => void;
  inspect: (mark?: AllowanceMarkTrace) => void;
}) {
  const { before, after, line, matched, kept, inset } = change;
  const [selected, setSelected] = useState<AllowanceMarkTrace>();
  const drills = change.shifted.filter((m) => m.kind === 'drills');
  const lines = change.shifted.filter((m) => m.kind === 'internal');
  const notches = change.shifted.filter((m) => m.kind === 'notches');
  const fixedDrills = change.drills - drills.length;
  const fixedLines = change.internal - lines.length;
  function showMarks(marks: Change['shifted'], label: string) {
    if (!marks.length) return null;
    const index = selected ? marks.indexOf(selected) : -1;
    return (
      <Button
        type='button'
        variant='surface'
        className={
          'min-h-11 px-1 hover:bg-pageBg hover:text-highlightColor ' +
          (index >= 0 ? 'text-highlightColor' : '')
        }
        aria-pressed={index >= 0}
        aria-label={
          marks[0].kind === 'notches'
            ? 'Locate moved notch'
            : marks[0].kind === 'drills'
              ? 'Locate moved drill'
              : 'Locate moved internal line'
        }
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') inspect(marks[Math.max(0, index)]);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') inspect(selected);
        }}
        onClick={() => {
          const next = marks[index + 1];
          setSelected(next);
          inspect(next);
        }}
      >
        {index >= 0 && marks.length > 1 ? index + 1 + '/' + marks.length : marks.length} {label}
      </Button>
    );
  }
  return (
    <span
      data-grade-allowance-note=''
      className='flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-small'
    >
      <span className='grid gap-1'>
        <strong>
          {sizeLabel} ·{' '}
          {line === 'cut' ? 'Cut' : line === 'sewing' ? 'Stitching' : 'Keep both contours'}
        </strong>
        {line === 'sewing' && inset !== undefined && (
          <span className='text-labelColor'>{inset} mm inside cut</span>
        )}
      </span>
      {before && (
        <Button
          type='button'
          variant='surface'
          aria-label='Show previous contour'
          aria-pressed={showBefore}
          className='grid min-h-11 content-center gap-1 px-1 text-left hover:bg-pageBg'
          onClick={toggle}
        >
          <span className='flex items-center gap-2 text-labelColor'>
            <span
              className={
                'w-5 border-t border-dashed border-textColor ' + (showBefore ? '' : 'invisible')
              }
            />
            Before
          </span>
          <span>{length(before)}</span>
        </Button>
      )}
      {after && (
        <span className='grid gap-1'>
          <span className='flex items-center gap-2 text-labelColor'>
            <span className='w-5 border-t-2 border-highlightColor' />
            {before ? 'After' : 'New'}
          </span>
          <strong className='text-highlightColor'>{length(after)}</strong>
        </span>
      )}
      {matched > 0 && (
        <span>
          {matched} {matched === 1 ? 'point matched' : 'points matched'}
        </span>
      )}
      {kept > 0 && (
        <span>
          {kept} {kept === 1 ? 'notch kept' : 'notches kept'}
        </span>
      )}
      {fixedDrills > 0 && (
        <span>
          {fixedDrills} {fixedDrills === 1 ? 'drill kept' : 'drills kept'}
        </span>
      )}
      {fixedLines > 0 && (
        <span>
          {fixedLines} {fixedLines === 1 ? 'internal line kept' : 'internal lines kept'}
        </span>
      )}
      {showMarks(drills, drills.length === 1 ? 'drill moved' : 'drills moved')}
      {showMarks(lines, lines.length === 1 ? 'internal line moved' : 'internal lines moved')}
      {showMarks(notches, notches.length === 1 ? 'notch moved' : 'notches moved')}
    </span>
  );
}
