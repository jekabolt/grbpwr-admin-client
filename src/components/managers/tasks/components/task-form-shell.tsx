import * as Popover from '@radix-ui/react-popover';
import { cn } from 'lib/utility';
import { BackLink, Button, ConfirmationModal, PopoverContent, Text } from 'ui';

/**
 * ОБОЛОЧКИ ФОРМЫ ЗАДАЧИ НА ТЕЛЕФОНЕ — локальные для раздела задач, не примитивы `ui`.
 *
 * На телефоне заведение задачи — страница во весь экран (← назад, заголовок, доска; снизу одна
 * кнопка), а свойства выбираются шторкой снизу. На десктопе та же шторка — поповер у чипа.
 * Обе сделаны на тех же Radix Dialog / Popover, что и `ConfirmationModal` / `PopoverContent`.
 */

export function TaskPageShell({
  open,
  onRequestClose,
  title,
  headerRight,
  footer,
  children,
  onOpenAutoFocus,
}: {
  open: boolean;
  /** ← back, Escape: the caller decides (it may ask about an unsaved draft first). */
  onRequestClose: () => void;
  title: string;
  headerRight?: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
  onOpenAutoFocus?: (event: Event) => void;
}) {
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(o) => {
        if (!o) onRequestClose();
      }}
      onConfirm={onRequestClose}
      title={title}
      fullScreen
      hideHeader
      hideActions
      onOpenAutoFocus={onOpenAutoFocus}
    >
      <div className='flex h-full flex-col'>
        <div className='flex min-h-13 shrink-0 items-center gap-2 border-b border-borderColor pl-2 pr-2'>
          <BackLink className='min-h-11 shrink-0 px-2' onClick={onRequestClose} />

          <Text
            size='micro'
            variant='uppercase'
            tracking='group'
            component='span'
            className='min-w-0 flex-1 truncate font-bold'
          >
            {title}
          </Text>

          {headerRight}
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-4'>{children}</div>
        <div className='shrink-0 border-t border-borderColor bg-bgColor px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]'>
          {footer}
        </div>
      </div>
    </ConfirmationModal>
  );
}

/**
 * Выбор свойства: шторка снизу на телефоне, поповер у чипа на десктопе. `trigger` — один
 * элемент (чип), он получает обработчики через Radix `asChild`.
 */
export function PickerSheet({
  phone,
  open,
  onOpenChange,
  title,
  action,
  trigger,
  children,
}: {
  phone: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Sits at the right of the sheet's title line (phone only). */
  action?: React.ReactNode;
  trigger: React.ReactNode;
  children: React.ReactNode;
}) {
  if (phone) {
    return (
      <ConfirmationModal
        open={open}
        onOpenChange={onOpenChange}
        onConfirm={() => onOpenChange(false)}
        sheet
        hideActions
        title={title}
        trigger={trigger}
        headerActions={action}
      >
        <div className='pb-[env(safe-area-inset-bottom)]'>{children}</div>
      </ConfirmationModal>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <PopoverContent title={title} noTail className='w-72'>
        {children}
      </PopoverContent>
    </Popover.Root>
  );
}

/** One choice inside a `PickerSheet`: a full-width row that grows with its label. */
export function OptionRow({
  selected,
  onClick,
  children,
  className,
}: {
  selected?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Button
      type='button'
      variant='default'
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'ui-menu-row flex min-h-11 w-full items-center gap-2.5 border-b border-hairline px-4 text-left last:border-b-0 md:px-1 md:[@media(pointer:fine)]:min-h-8',
        // Выбранная строка — залита чернилами, как текущая доска в списке досок; без ✓ (владелец 18.12).
        selected && 'bg-textColor !text-bgColor [&_*]:!text-bgColor',
        className,
      )}
    >
      {children}
    </Button>
  );
}
