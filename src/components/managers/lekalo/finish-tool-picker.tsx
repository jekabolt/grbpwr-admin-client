import type { ReactNode } from 'react';

type ToolOption<T extends string> = { value: T; label: string; keycap: string; icon: ReactNode };

export function FinishToolPicker<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = 1,
}: {
  label: string;
  value: T;
  options: readonly ToolOption<T>[];
  onChange: (value: T) => void;
  columns?: 1 | 2;
}) {
  return (
    <div
      role='group'
      aria-label={label}
      className={columns === 2 ? 'grid grid-cols-2 gap-1' : 'grid gap-0.5'}
      data-tool-picker-columns={columns}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type='button'
          data-finish-tool-option=''
          aria-pressed={option.value === value}
          aria-keyshortcuts={option.keycap}
          onClick={() => onChange(option.value)}
          className={
            'grid min-h-8 w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center bg-bgColor px-2 ' +
            'text-left text-control hover:bg-pageBg aria-pressed:bg-pageBg aria-pressed:text-highlightColor ' +
            'focus-visible:outline focus-visible:-outline-offset-1 ' +
            (columns === 2 ? 'gap-1.5' : 'gap-2')
          }
        >
          {option.icon}
          <span>{option.label}</span>
          <kbd
            aria-hidden
            className={
              columns === 2
                ? 'text-micro text-labelColor'
                : 'grid size-5 place-items-center justify-self-end border border-hairline text-micro text-labelColor'
            }
          >
            {option.keycap}
          </kbd>
        </button>
      ))}
    </div>
  );
}

export function FinishToolHint({ children }: { children: ReactNode }) {
  return <p className='px-2 text-control leading-snug text-labelColor'>{children}</p>;
}

export function FinishToolMenuAction({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      onClick={onClick}
      className='flex min-h-8 w-full items-center border-t border-hairline bg-bgColor px-2
        text-left text-micro underline underline-offset-2 hover:bg-pageBg
        focus-visible:outline focus-visible:-outline-offset-1'
    >
      {children}
    </button>
  );
}
