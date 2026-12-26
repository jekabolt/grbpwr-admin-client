import * as DialogPrimitives from '@radix-ui/react-dialog';
import { cn } from 'lib/utility';
import { useEffect, useState } from 'react';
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

const WIDTH: Record<ModalWidth, string> = {
  // Confirmations and short forms.
  sm: 'lg:w-[340px]',
  // The default: a real form. A FLOOR, not a fixed width — the panel opens at 420 for a normal
  // form, but content that declares its own wider box (a 30–34rem grid or field pair) grows to fit
  // instead of scrolling sideways inside a 420px body, which is how this shell behaved before the
  // width prop existed. Capped so a long unwrapped paragraph can't stretch it half across the
  // viewport; past the cap the body scrolls as before.
  md: 'lg:min-w-[420px] lg:max-w-xl',
  // Browsers and grids — the media library, the swatch picker, the aux-card grid.
  lg: 'lg:w-full lg:max-w-6xl',
};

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
  bodyRef,
  trigger,
  triggerRef,
  cancelDisabled,
  cancelRef,
  headerActions,
  hideCancel,
  fullScreen,
  hideHeader,
  dock,
  lowercase,
  sheet,
  anchorSheetTop,
}: Props) {
  const [typed, setTyped] = useState('');
  // Never carry a satisfied guard across openings — reopening must re-arm it.
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);

  // Quiet buttons: body size, 30px tall; in a docked sheet on the phone they grow to 40px.
  const quietButton = lowercase
    ? cn('px-4 py-[7px]', sheet && 'max-lg:py-[11px]')
    : sheet
      ? 'max-lg:py-2.5'
      : undefined;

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
            reachable on a short viewport; inset-x-2.5 already spans nearly the full width there. */}
        <DialogPrimitives.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
          onInteractOutside={preventOutsideDismiss ? (event) => event.preventDefault() : undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className={
            fullScreen
              ? 'fixed inset-0 z-[var(--z-modal)] flex max-h-none w-full flex-col overflow-hidden bg-bgColor text-textColor'
              : sheet
                ? `fixed inset-x-0 bottom-0 z-[var(--z-modal)] flex max-h-[90dvh] w-auto flex-col border-t border-textColor bg-bgColor text-textColor shadow-[var(--shadow-modal)] lg:inset-x-auto lg:bottom-auto lg:left-1/2 lg:-translate-x-1/2 lg:border ${anchorSheetTop ? 'lg:top-[5dvh]' : 'lg:top-1/2 lg:-translate-y-1/2'} ${WIDTH[width]}`
                : `fixed inset-x-2.5 top-1/2 z-[var(--z-modal)] flex max-h-[90dvh] w-auto -translate-y-1/2 flex-col border border-textColor bg-bgColor text-textColor shadow-[var(--shadow-modal)] lg:inset-x-auto lg:left-1/2 lg:-translate-x-1/2 ${WIDTH[width]}`
          }
        >
          <DialogPrimitives.Description className='sr-only'>
            {description || 'Confirmation'}
          </DialogPrimitives.Description>
          {title && !hideHeader ? (
            <div className='flex shrink-0 items-center gap-2 border-b border-borderColor bg-pageBg px-2.5 py-1.5'>
              <DialogPrimitives.Title asChild>
                <Text
                  size='micro'
                  variant={lowercase ? undefined : 'uppercase'}
                  tracking='group'
                  component='span'
                  className='max-h-[20dvh] min-w-0 overflow-y-auto font-bold [overflow-wrap:anywhere]'
                >
                  {title}
                </Text>
              </DialogPrimitives.Title>
              {headerActions && (
                <div className='flex min-w-0 flex-wrap items-center gap-1.5'>{headerActions}</div>
              )}
              <DialogPrimitives.Close asChild>
                <Close className='ml-auto' />
              </DialogPrimitives.Close>
            </div>
          ) : (
            <DialogPrimitives.Title className='sr-only'>
              {title || 'Confirmation'}
            </DialogPrimitives.Title>
          )}

          {(children != null || typeToConfirm) && (
            <div
              ref={bodyRef}
              data-modal-body={fullScreen ? undefined : ''}
              className={
                fullScreen && hideHeader
                  ? 'min-h-0 flex-1 overflow-hidden'
                  : 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5'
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
                'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-borderColor px-2.5 py-1.5 [&>:is(button,a)]:min-h-8 [&>:is(button,a)]:max-w-full [&>:is(button,a)]:[overflow-wrap:anywhere] [@media(pointer:coarse)]:[&>:is(button,a)]:min-h-11 [@media(pointer:coarse)]:[&>:is(button,a)]:min-w-11',
                fullScreen && 'max-lg:pb-[max(0.625rem,env(safe-area-inset-bottom))]',
                sheet && 'max-lg:p-2.5 max-lg:[&>button]:flex-1',
              )}
            >
              {footerHint && (
                <Text
                  size='micro'
                  variant='label'
                  component='span'
                  className='mr-auto max-h-[20dvh] min-w-0 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]'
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
