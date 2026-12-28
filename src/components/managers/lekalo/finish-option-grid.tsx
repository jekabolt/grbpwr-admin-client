import { Input } from 'ui';
import type { ReactNode } from 'react';

export function FinishOptionGrid<Kind extends string>({
  name,
  columns = 3,
  options,
  value,
  onChange,
}: {
  name: string;
  columns?: 2 | 3;
  options: readonly {
    kind: Kind;
    name: string;
    label: string;
    diagram: ReactNode;
  }[];
  value: Kind;
  onChange: (kind: Kind) => void;
}) {
  return (
    <div
      data-finish-options=''
      className={
        'grid gap-px border border-hairline bg-hairline ' +
        (columns === 2 ? 'grid-cols-2' : 'grid-cols-3')
      }
    >
      {options.map(({ kind, name: optionName, label, diagram }) => {
        const selected = value === kind;
        return (
          <label key={kind} className='flex min-w-0 cursor-pointer'>
            <Input
              type='radio'
              name={name}
              value={kind}
              aria-label={label}
              aria-description={optionName === label ? undefined : optionName}
              checked={selected}
              onChange={() => onChange(kind)}
              className='peer sr-only'
            />
            <span
              className={
                'relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center px-1 pb-1.5 pt-1 ' +
                'text-center text-micro ' +
                (selected
                  ? 'bg-pageBg text-highlightColor'
                  : 'bg-bgColor text-textColor hover:bg-pageBg')
              }
            >
              {selected && (
                <svg
                  viewBox='0 0 12 12'
                  width={12}
                  height={12}
                  aria-hidden
                  className='absolute right-1 top-1'
                  fill='none'
                  stroke='currentColor'
                  strokeWidth={1.5}
                >
                  <path d='m2 6 2.5 2.5L10 3' />
                </svg>
              )}
              {diagram}
              <span className={selected ? 'font-bold' : undefined}>{label}</span>
            </span>
          </label>
        );
      })}
      {options.length % columns !== 0 && (
        <span
          aria-hidden
          className={
            columns - (options.length % columns) === 2 ? 'col-span-2 bg-bgColor' : 'bg-bgColor'
          }
        />
      )}
    </div>
  );
}
