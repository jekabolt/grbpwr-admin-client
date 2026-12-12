import { Button } from 'ui';
import type { AssemblyInspection } from './assembly-inspection';

const mm = (value: number) => Number(value.toFixed(1)).toString();
function span([low, high]: readonly [number, number]) {
  return Math.round(low * 10) === Math.round(high * 10) ? mm(high) : mm(low) + '–' + mm(high);
}

export function AssemblyInspectionPanel({
  target,
  targets,
  widths,
  observedOrder,
  showAllowance,
  solo,
  onTarget,
  onAllowance,
  onSolo,
  onClose,
  outside,
  onFacing,
}: {
  target: AssemblyInspection;
  targets: readonly AssemblyInspection[];
  widths: ReadonlyMap<string, [number, number]>;
  observedOrder?: readonly string[];
  showAllowance: boolean;
  solo?: string;
  onTarget: (id: string) => void;
  onAllowance: (show: boolean) => void;
  onSolo: (id: string | undefined) => void;
  onClose: () => void;
  outside: boolean;
  onFacing: (outside: boolean) => void;
}) {
  const order = observedOrder ?? target.declaredOutsideFirst ?? [];
  const layers = target.layers.slice().sort((a, b) => {
    const rank = (id: string) => {
      const index = order.indexOf(id);
      return index < 0 ? order.length : index;
    };
    return rank(a.pieceId) - rank(b.pieceId);
  });
  return (
    <section
      aria-label='Assembly inside view'
      className='grid w-full gap-2 border-b border-borderColor bg-bgColor p-2 text-micro [&_button]:min-h-7'
    >
      <div className='flex items-center justify-between gap-2'>
        <span className='font-bold'>Inside view</span>
        <Button type='button' size='xs' variant='underline' onClick={onClose}>
          Show garment
        </Button>
      </div>
      <label className='flex items-center gap-2'>
        Assembly
        <select
          className='min-h-7 min-w-0 flex-1 border border-borderColor bg-bgColor px-1'
          value={target.id}
          onChange={(event) => onTarget(event.target.value)}
        >
          {targets.map(({ id, label }) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div role='group' aria-label='View direction' className='flex gap-1'>
        <Button
          type='button'
          size='xs'
          variant={outside ? 'secondary' : 'main'}
          aria-pressed={!outside}
          onClick={() => onFacing(false)}
        >
          Inside
        </Button>
        <Button
          type='button'
          size='xs'
          variant={outside ? 'main' : 'secondary'}
          aria-pressed={outside}
          onClick={() => onFacing(true)}
        >
          Outside
        </Button>
      </div>
      <div className='grid gap-1 border-t border-borderColor pt-1'>
        {order.length > 1 && (
          <span>
            {observedOrder
              ? outside || solo
                ? 'Outside to inside'
                : 'Outside to inside at the marker'
              : 'Construction order outside to inside'}
          </span>
        )}
        <ul className='grid gap-0.5' aria-label='Assembly layers'>
          {layers.map(({ pieceId, label, color }) => {
            const index = order.indexOf(pieceId);
            const width = widths.get(pieceId);
            return (
              <li key={pieceId} className='flex items-center gap-1.5'>
                <span
                  aria-hidden='true'
                  className='size-2.5 shrink-0 border border-borderColor'
                  style={{ backgroundColor: '#' + color.toString(16).padStart(6, '0') }}
                />
                <button
                  type='button'
                  className='min-w-0 flex-1 text-left aria-pressed:underline'
                  aria-label={(solo === pieceId ? 'Show all layers, ' : 'Show only ') + label}
                  aria-pressed={solo === pieceId}
                  onClick={() => onSolo(solo === pieceId ? undefined : pieceId)}
                >
                  {index >= 0 ? index + 1 + '. ' : ''}
                  {label}
                </button>
                {showAllowance && width && (
                  <span className='shrink-0 tabular-nums'>{span(width)} mm</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <label className='flex min-h-7 items-center gap-2'>
        <input
          type='checkbox'
          checked={showAllowance}
          onChange={(event) => onAllowance(event.target.checked)}
        />
        Seam allowance
      </label>
      {showAllowance &&
        (widths.size ? (
          <div className='flex flex-wrap gap-x-3 gap-y-1'>
            <span className='flex items-center gap-1'>
              <i className='h-0.5 w-3 bg-[#373832]' />{' '}
              {target.id === 'placket' ? 'Fold line' : 'Stitch line'}
            </span>
            <span className='flex items-center gap-1'>
              <i className='h-0.5 w-3 bg-[#ffc371]' /> Cut edge
            </span>
          </div>
        ) : (
          <span>Allowance measurements require a mapped cut and stitch line.</span>
        ))}
    </section>
  );
}
