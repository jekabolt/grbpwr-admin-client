import * as DialogPrimitives from '@radix-ui/react-dialog';
import { cn } from 'lib/utility';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from './button';
import { Close } from './close';
import Input from './input';
import Text from './text';

/**
 * The one modal shell in the app. Reference grammar:
 *   panel  white, 1px INK border (not borderColor), --shadow-modal
 *   head   pageBg strip, 10px bold uppercase title, ✕ pushed right
 *   body   p-2.5, scrolls, capped at 90dvh
 *   foot   ruled top, right-aligned actions
 *
 * Also the shell for MaterialModal / SizePickerModal / the media library — those pass
 * `width` instead of inventing their own lg:w-[…]. Callers that still declare a width on
 * their own children (StyleEconomicsModal, vat-rates-modal, material-prices-modal) keep
 * working: `md` is a MINIMUM, so the panel grows to whatever the children ask for.
 */
export type ModalWidth = 'sm' | 'md' | 'lg';

// The sheet switches from bottom dock to centred panel at lg.
const SHEET_WIDTH: Record<ModalWidth, string> = {
  sm: 'lg:w-[340px]',
  md: 'lg:min-w-[420px] lg:max-w-xl',
  lg: 'lg:w-full lg:max-w-6xl',
};

// Keep 10px on both sides, including when a previously chosen width no longer fits.
// The default form can grow with its contents up to the original max-w-xl.
const WIDTH: Record<ModalWidth, string> = {
  sm: 'w-[340px]',
  md: 'w-fit min-w-[min(420px,100%_-_20px)] max-w-[min(36rem,100%_-_20px)]',
  lg: 'w-6xl',
};

function WidthControl({
  id,
  lowercase,
  onChange,
}: {
  id: string;
  lowercase?: boolean;
  onChange: (width?: number) => void;
}) {
  const track = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ current: 340, max: 340 });

  useLayoutEffect(() => {
    const node = track.current?.closest<HTMLElement>('[role="dialog"]');
    if (!node) return;
    const measure = () =>
      setSize({ current: node.offsetWidth, max: document.documentElement.clientWidth - 20 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);

  // A fixed, centred track stays under the pointer while both panel edges move.
  return (
    <div id={id} className='hidden shrink-0 justify-center border-b border-borderColor md:flex'>
      <div className='flex w-[300px] items-center gap-2 py-1'>
        <Input
          ref={track}
          type='range'
          autoFocus
          aria-label='dialog width'
          aria-valuetext={size.current + ' px'}
          min={340}
          max={size.max}
          value={size.current}
          onChange={(event) => {
            const current = event.currentTarget.valueAsNumber;
            setSize({ ...size, current });
            onChange(current);
          }}
          className='min-w-0 flex-1 focus-visible:bg-pageBg'
        />
        <Text component='span' size='micro' className='w-12 text-right'>
          {size.current} px
        </Text>
        <Button
          variant='secondary'
          size='sm'
          className={cn('focus-visible:border-textColor', lowercase && 'lowercase')}
          onClick={() => onChange()}
        >
          reset
        </Button>
      </div>
    </div>
  );
}

interface Props {
  open: boolean;
  children: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCancel?: () => void;
  title?: string;
  description?: string;
  confirmLoading?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  width?: ModalWidth;
  /** Hide the footer entirely — for shells that render their own actions. */
  hideActions?: boolean;
  /**
   * Подпись у САМИХ КНОПОК, слева в подвале, коротко: сочетание клавиш, которое делает то
   * же, что кнопка рядом, или причина, по которой главная кнопка выключена. В теле формы такая
   * подпись уезжает со скроллом и теряется среди полей, а подвал не скроллится и всегда виден.
   */
  footerHint?: React.ReactNode;
  /** Extra footer actions, rendered between cancel and the primary confirm action. */
  footerActions?: React.ReactNode;
  /**
   * Cascade guard. When set, the confirm button stays disabled until the user types
   * this string exactly. Use for anything that destroys data it cannot recover.
   */
  typeToConfirm?: string;
  // Form-style dialogs set this false and close themselves in the mutation's onSuccess —
  // the default auto-close would dismiss (and wipe) the form on a validation/backend error.
  closeOnConfirm?: boolean;
  /**
   * Куда уходит фокус на закрытии. ОПЦИОНАЛЬНЫЙ, и не задавать его — штатно: без него шелл ведёт
   * себя ровно так, как вёл до появления пропа.
   *
   * Дефолт Radix на закрытии — `event.preventDefault(); triggerRef.current?.focus()`. При открытии без триггера модалка управляется только состоянием.
   * Значит `triggerRef` пуст, восстановление фокуса подавлено и ничем не заменено — кнопка, на
   * которой стоял фокус, уезжает вместе с диалогом, и браузер отдаёт фокус `<body>`.
   *
   * Обычной странице это ничего не стоит. Экрану, у которого роутер клавиш висит React-обработчиком
   * `onKeyDown` на СВОЁМ `Dialog.Content` (фулскрин сборки), это смерть всей клавиатуры до первого
   * клика внутрь: React-события до обработчика не доходят вовсе. Такие вызыватели передают сюда
   * свой возврат фокуса; для всех остальных дефолт Radix остаётся дефолтом Radix.
   */
  onCloseAutoFocus?: (event: Event) => void;
  /**
   * Where the focus lands when the dialog opens. OPTIONAL — without it Radix focuses the first
   * control (✕ in a titled shell). A caller that puts one control forward calls
   * `event.preventDefault()` and focuses it itself. This runs inside the dialog's own focus scope,
   * once the scope of a dialog it is nested in has stepped back — which a React `autoFocus` or a
   * timer cannot promise: at commit the outer scope still traps the focus and pulls it back.
   */
  onOpenAutoFocus?: (event: Event) => void;
  /** Keep a draft open on accidental outside taps. Escape and explicit close still work. */
  preventOutsideDismiss?: boolean;
  /** A nested step can consume Escape before the whole dialog dismisses. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Identify a feature dialog across portals, including its header and footer. */
  contentData?: Record<`data-${string}`, string>;
  bodyRef?: React.Ref<HTMLDivElement>;
  trigger?: React.ReactNode;
  triggerRef?: React.Ref<HTMLButtonElement>;
  /** The cancel button disabled — for a dialog whose cancel is a second answer, not a way out. */
  cancelDisabled?: boolean;
  /** Optional focus target for a guarded dialog whose safest answer must receive initial focus. */
  cancelRef?: React.Ref<HTMLButtonElement>;
  /**
   * Rendered in the head strip right after the title (needs `title`). The place for the modal's
   * warnings: a `HeaderWarnings` with doors, never a paragraph in the body.
   */
  headerActions?: React.ReactNode;
  /** Drop the footer's cancel button: the head's ✕ is the one way out. */
  hideCancel?: boolean;
  /**
   * Полноэкранная оболочка для телефонной страницы. Без этого флага разметка и метрики
   * обычной модалки остаются прежними.
   */
  fullScreen?: boolean;
  /** Полноэкранный экран рисует собственные шапку и подвал внутри тела. */
  hideHeader?: boolean;
  /** Give a document the space between the fixed bars and keep its filename on one line. */
  preview?: boolean;
  /**
   * Pinned between the scrolling body and the footer: never scrolls away. The caller decides when
   * it shows (e.g. phone only); nothing is drawn when it is absent.
   */
  dock?: React.ReactNode;
  /**
   * The quiet shell: the title and both footer buttons as written (lowercase), buttons at body
   * size. Absent — the shell renders exactly as before.
   */
  lowercase?: boolean;
  /**
   * On the phone (below `lg`) the panel docks to the bottom edge as a full-width sheet, footer
   * actions split the row at the bottom. From `lg` up it is the centred panel as usual.
   */
  sheet?: boolean;
  /** Keep a sheet's header stationary when switching between forms of different heights. */
  anchorSheetTop?: boolean;
}

export function ConfirmationModal({
  open,
  children,
  onOpenChange,
  onConfirm,
  onCancel,
  title,
  description,
  confirmLoading,
  confirmLabel = 'confirm',
  cancelLabel = 'cancel',
  confirmDisabled,
  width = 'md',
  hideActions,
  footerHint,
  footerActions,
  typeToConfirm,
  closeOnConfirm = true,
  onCloseAutoFocus,
  onOpenAutoFocus,
  preventOutsideDismiss,
  onEscapeKeyDown,
  contentData,
  bodyRef,
  trigger,
  triggerRef,
  cancelDisabled,
  cancelRef,
  headerActions,
  hideCancel,
  fullScreen,
  hideHeader,
  preview,
  dock,
  lowercase,
  sheet,
  anchorSheetTop,
}: Props) {
  const [typed, setTyped] = useState('');
  const close = useRef<HTMLButtonElement>(null);
  const widthId = useId();
  const [manualWidth, setManualWidth] = useState<number>();
  const [editingWidth, setEditingWidth] = useState(false);
  const ordinary = !fullScreen && !sheet;
  const hasHeader = title && !hideHeader;

  useEffect(() => {
    if (!open || !ordinary) {
      setEditingWidth(false);
      setManualWidth(undefined);
    }
  }, [open, ordinary]);

  const widthButton = ordinary && (
    <Button
      variant='secondary'
      size='sm'
      aria-expanded={editingWidth}
      aria-controls={editingWidth ? widthId : undefined}
      className={cn(
        'ml-auto hidden shrink-0 focus-visible:border-textColor md:block',
        lowercase && 'lowercase',
      )}
      onClick={() => setEditingWidth(!editingWidth)}
    >
      width
    </Button>
  );

  const widthControl = ordinary && editingWidth && (
    <WidthControl id={widthId} lowercase={lowercase} onChange={setManualWidth} />
  );

  // Never carry a satisfied guard across openings — reopening must re-arm it.
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);

  // Let the shared button minimum set the height in both sheets and dialogs.
  const quietButton = lowercase ? 'px-4 py-1 md:py-[7px]' : undefined;

  const guardUnmet = !!typeToConfirm && typed !== typeToConfirm;

  const handleCancel = () => {
    onOpenChange(false);
    onCancel?.();
  };

  const handleConfirm = () => {
    if (guardUnmet || confirmDisabled || confirmLoading) return;
    onConfirm();
    if (closeOnConfirm) onOpenChange(false);
  };

  return (
    <DialogPrimitives.Root open={open} onOpenChange={onOpenChange}>
      {trigger && (
        <DialogPrimitives.Trigger asChild ref={triggerRef}>
          {trigger}
        </DialogPrimitives.Trigger>
      )}
      {/* #32: explicit container=document.body (Radix's own default, but pinned so it can never be
          swapped by an ancestor Portal.Provider later) — keeps this outside the layout nav's DOM
          subtree entirely, as a `fixed` sibling of #root rather than nested inside it. */}
      <DialogPrimitives.Portal container={document.body}>
        <DialogPrimitives.Overlay className='fixed inset-0 z-[var(--z-modal)] h-screen bg-overlay' />
        {/* z-[var(--z-modal)] = 50 (not a bare z-20/z-50) so the overlay/content always clear other
            fixed page chrome — notably ui/layout.tsx's top nav bar, itself `fixed` at
            z-[var(--z-nav)] = 45. max-h-[90dvh] keeps a tall form scrollable and its buttons
            reachable on a short viewport. */}
        <DialogPrimitives.Content
          {...contentData}
          onOpenAutoFocus={(event) => {
            onOpenAutoFocus?.(event);
            // Keep the new width command out of the initial focus path.
            if (!event.defaultPrevented && ordinary && !headerActions && close.current) {
              event.preventDefault();
              close.current.focus();
            }
          }}
          style={ordinary && manualWidth !== undefined ? { width: manualWidth } : undefined}
          onEscapeKeyDown={onEscapeKeyDown}
          onInteractOutside={preventOutsideDismiss ? (event) => event.preventDefault() : undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className={
            fullScreen
              ? 'fixed inset-0 z-[var(--z-modal)] flex max-h-none w-full flex-col overflow-hidden bg-bgColor text-textColor'
              : sheet
                ? `fixed inset-x-0 bottom-0 z-[var(--z-modal)] flex max-h-[90dvh] w-auto flex-col border-t border-textColor bg-bgColor text-textColor shadow-[var(--shadow-modal)] lg:inset-x-auto lg:bottom-auto lg:left-1/2 lg:-translate-x-1/2 lg:border ${anchorSheetTop ? 'lg:top-[5dvh]' : 'lg:top-1/2 lg:-translate-y-1/2'} ${SHEET_WIDTH[width]}`
                : cn(
                    'fixed inset-x-0 top-1/2 z-[var(--z-modal)] mx-auto flex max-h-[90dvh] max-w-[calc(100%_-_20px)] -translate-y-1/2 flex-col border border-textColor bg-bgColor text-textColor shadow-[var(--shadow-modal)]',
                    manualWidth === undefined && WIDTH[width],
                    preview && 'h-[90dvh]',
                  )
          }
        >
          <DialogPrimitives.Description className='sr-only'>
            {description || 'Confirmation'}
          </DialogPrimitives.Description>
          {hasHeader ? (
            <div
              className={cn(
                'flex shrink-0 items-center gap-2 border-b border-borderColor bg-pageBg px-2.5 py-1.5',
                preview && 'ui-command-strip',
                preview && fullScreen && 'pt-[max(0.375rem,env(safe-area-inset-top))]',
              )}
            >
              <DialogPrimitives.Title asChild>
                <Text
                  size='micro'
                  variant={lowercase || preview ? undefined : 'uppercase'}
                  tracking='group'
                  component='span'
                  title={preview ? title : undefined}
                  className={
                    preview
                      ? 'min-w-0 flex-1 truncate font-bold'
                      : 'max-h-[20dvh] min-w-0 overflow-y-auto font-bold [overflow-wrap:anywhere]'
                  }
                >
                  {title}
                </Text>
              </DialogPrimitives.Title>
              {headerActions && (
                <div className='flex min-w-0 flex-wrap items-center gap-1.5'>{headerActions}</div>
              )}
              {widthButton}
              <DialogPrimitives.Close asChild ref={close}>
                <Close className={ordinary ? 'max-md:ml-auto' : 'ml-auto'} />
              </DialogPrimitives.Close>
            </div>
          ) : (
            <DialogPrimitives.Title className='sr-only'>
              {title || 'Confirmation'}
            </DialogPrimitives.Title>
          )}

          {hasHeader && widthControl}

          {(children != null || typeToConfirm) && (
            <div
              ref={bodyRef}
              data-modal-body={fullScreen ? undefined : ''}
              className={
                fullScreen && hideHeader
                  ? 'min-h-0 flex-1 overflow-hidden'
                  : cn(
                      'min-h-0 flex-1 overflow-y-auto overscroll-contain',
                      !preview && 'p-2.5',
                      ordinary && '[overflow-wrap:anywhere]',
                    )
              }
            >
              {children}
              {typeToConfirm && (
                <div className='mt-2.5'>
                  <Input
                    name='confirm-guard'
                    value={typed}
                    placeholder={`type ${typeToConfirm}`}
                    aria-label={`type ${typeToConfirm}`}
                    title={`type ${typeToConfirm}`}
                    autoComplete='off'
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTyped(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {!hasHeader && ordinary && (
            <>
              <div className='hidden px-2.5 py-1.5 md:flex'>{widthButton}</div>
              {widthControl}
            </>
          )}

          {dock}

          {/* ПОДВАЛ ЖИВЁТ И БЕЗ КНОПОК, ЕСЛИ ЕМУ ЕСТЬ ЧТО СКАЗАТЬ.
              Диалог, который НИЧЕГО не решает, а только показывает (инвентарь прогона, просмотр
              файла), кнопок в подвале иметь не должен: у него уже есть ✕ в шапке, и «close»
              рядом с «close» — это два органа с одним смыслом. Но `hideActions` до сих пор уносил
              вместе с кнопками и `footerHint`, то есть строку вроде «здесь ничего не правится,
              каждый факт правится у своего поля» — а она у такого диалога и есть единственное
              содержание подвала. Дополнительные `footerActions` тоже рисуют подвал. */}
          {(!hideActions || footerHint || footerActions) && (
            <div
              className={cn(
                'flex shrink-0 flex-wrap items-stretch justify-end gap-1 border-t border-borderColor px-2.5 py-1.5 max-md:[&>:is(button,a)]:flex-1 md:items-center md:gap-2 [&>:is(button,a)]:min-h-8 [&>:is(button,a)]:max-w-full [&>:is(button,a)]:[overflow-wrap:anywhere] [@media(pointer:coarse)]:[&>:is(button,a)]:min-h-11 [@media(pointer:coarse)]:[&>:is(button,a)]:min-w-11',
                fullScreen && 'max-lg:pb-[max(0.625rem,env(safe-area-inset-bottom))]',
                sheet && 'max-lg:p-2.5 max-lg:[&>button]:flex-1',
              )}
            >
              {footerHint && (
                <Text
                  size='micro'
                  variant='label'
                  component='span'
                  className='mr-auto max-h-[20dvh] max-md:basis-full min-w-0 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]'
                >
                  {footerHint}
                </Text>
              )}
              {!hideActions && !hideCancel && (
                <Button
                  ref={cancelRef}
                  type='button'
                  onClick={handleCancel}
                  variant='secondary'
                  size={lowercase ? 'default' : 'sm'}
                  className={cn(quietButton, lowercase && 'enabled:!border-textColor')}
                  disabled={cancelDisabled}
                >
                  {cancelLabel}
                </Button>
              )}
              {footerActions}
              {!hideActions && (
                <Button
                  type='button'
                  onClick={handleConfirm}
                  variant='main'
                  size={lowercase ? 'default' : 'sm'}
                  className={quietButton}
                  disabled={confirmDisabled || guardUnmet}
                  loading={confirmLoading}
                >
                  {confirmLabel}
                </Button>
              )}
            </div>
          )}
        </DialogPrimitives.Content>
      </DialogPrimitives.Portal>
    </DialogPrimitives.Root>
  );
}
