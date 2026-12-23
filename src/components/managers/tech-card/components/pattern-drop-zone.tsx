import type { DragEventHandler, ReactNode } from 'react';
import { Button, PLACEHOLDER_SURFACE, placeholderClass } from 'ui';
import { cn } from 'lib/utility';

export function PatternDropZone({
  interactive,
  active,
  disabled,
  className,
  children,
  onClick,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  interactive: boolean;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  onDragOver?: DragEventHandler<HTMLElement>;
  onDragLeave?: DragEventHandler<HTMLElement>;
  onDrop?: DragEventHandler<HTMLElement>;
}) {
  const classes = cn(
    placeholderClass({ dashed: true }),
    'w-full flex-col gap-1 bg-bgColor px-2 text-center',
    active
      ? 'border-solid border-textColor bg-textColor text-bgColor'
      : !disabled && 'hover:border-textColor hover:text-textColor',
    className,
  );
  const events = {
    onDragOver,
    onDragLeave,
    onDrop,
    style: active ? undefined : PLACEHOLDER_SURFACE,
  };
  const content = active ? (
    children
  ) : (
    <span className={cn(placeholderClass({ part: 'plate' }), 'flex flex-col items-center gap-1')}>
      {children}
    </span>
  );

  return interactive ? (
    <Button
      type='button'
      variant={null}
      className={classes}
      disabled={disabled}
      onClick={onClick}
      {...events}
    >
      {content}
    </Button>
  ) : (
    <div className={classes} {...events}>
      {content}
    </div>
  );
}
