import { Button } from 'ui';
import type { AssemblyInspection } from './assembly-inspection';

export function AssemblyInspectionPanel({
  target,
  targets,
  observedOrder,
  solo,
  onTarget,
  onSolo,
  onClose,
  outside,
  onFacing,
}: {
  target: AssemblyInspection;
  targets: readonly AssemblyInspection[];
  observedOrder?: readonly string[];
  solo?: string;
  onTarget: (id: string) => void;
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
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
