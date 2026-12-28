import { Button, InfoCircledIcon } from 'ui';
import type { ReactNode } from 'react';
import { useCadKeyboardHints } from './use-cad-keyboard-hints';

type ToolOption<T extends string> = { value: T; label: string; keycap: string; icon: ReactNode };

function ToolShortcut({ compact, children }: { compact?: boolean; children: string }) {
  return (
    <kbd
      aria-hidden
      className={
        compact
          ? 'text-micro text-labelColor'
          : 'grid size-5 shrink-0 place-items-center justify-self-end border border-hairline text-micro text-labelColor'
      }
    >
      {children}
    </kbd>
  );
}

/** Let each help control take its actual hit area before placing the shortcut. */
export function ToolHelp({
  label,
  expanded,
  onToggle,
  shortcut,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
  shortcut?: string;
}) {
  const keyboardHints = useCadKeyboardHints();
  return (
    <div className='ml-auto flex shrink-0 items-center gap-1'>
      <Button
        type='button'
        size='xs'
        variant='default'
        aria-label={`Help for ${label}`}
        aria-expanded={expanded}
        className='grid! size-8 place-items-center p-0'
        onClick={onToggle}
      >
        <InfoCircledIcon width={15} height={15} aria-hidden />
      </Button>
      {keyboardHints && shortcut && <ToolShortcut>{shortcut}</ToolShortcut>}
    </div>
  );
}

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
  const keyboardHints = useCadKeyboardHints();
  return (
    <div
      role='group'
      aria-label={label}
      className={columns === 2 ? 'grid grid-cols-2 gap-1' : 'grid gap-0.5'}
      data-tool-picker-columns={columns}
    >
      {options.map((option) => (
        <Button
          variant='surface'
          key={option.value}
          data-finish-tool-option=''
          aria-pressed={option.value === value}
          aria-keyshortcuts={option.keycap}
          onClick={() => onChange(option.value)}
          className={
            'grid min-h-8 w-full items-center bg-bgColor px-2 ' +
            (keyboardHints
              ? 'grid-cols-[auto_minmax(0,1fr)_auto] '
              : 'grid-cols-[auto_minmax(0,1fr)] ') +
            'text-left text-control hover:bg-pageBg aria-pressed:bg-pageBg aria-pressed:text-highlightColor ' +
            (columns === 2 ? 'gap-1.5' : 'gap-2')
          }
        >
          {option.icon}
          <span>{option.label}</span>
          {keyboardHints && <ToolShortcut compact={columns === 2}>{option.keycap}</ToolShortcut>}
        </Button>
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
    <Button
      variant='surface'
      onClick={onClick}
      className='flex min-h-8 w-full items-center border-t border-hairline bg-bgColor px-2
        text-left text-micro underline underline-offset-2 hover:bg-pageBg
        '
    >
      {children}
    </Button>
  );
}
