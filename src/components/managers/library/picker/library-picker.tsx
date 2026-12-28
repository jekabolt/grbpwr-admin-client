import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ConfirmationModal } from 'ui';
import type { LibraryItem, LibraryKind, LibraryRef, LibrarySourceKey, RefKey } from '../api/types';
import { LibraryBrowser } from '../browser/library-browser';
import type { DiskFolder } from '../upload/folder-upload';

export type LibraryPickerProps = Pick<
  ComponentProps<typeof ConfirmationModal>,
  | 'trigger'
  | 'triggerRef'
  | 'onCloseAutoFocus'
  | 'onEscapeKeyDown'
  | 'headerActions'
  | 'dock'
  | 'hideCancel'
  | 'confirmLoading'
  | 'preventOutsideDismiss'
> & {
  targetRatios?: number[];
  browserKey?: number;
  children?: ReactNode;

  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  accept: 'visual' | 'any';
  kinds?: LibraryKind[];
  sources?: LibrarySourceKey[];
  multiple: boolean;
  /** Controlled: the caller holds the draft and decides what a click means. */
  selected: LibraryRef[];
  onSelectionChange: (refs: LibraryRef[], items: LibraryItem[]) => void;
  /** With it, the footer carries cancel + this main action; without it, only `footerActions`. */
  onDone?: () => void;
  doneLabel?: string;
  doneDisabled?: boolean;
  /** Left of the footer actions, one short line (e.g. «2 selected»). */
  hint?: ReactNode;
  /** Keep grid scroll and filters while reviewing a complete attachment selection. */
  review?: ReactNode;
  closeOnConfirm?: boolean;
  /** Extra footer actions between cancel and done (notes: «as table», «as link»). */
  footerActions?: ReactNode;
  /**
   * An own upload door (labels): the browser's «+ upload», drops and paste go here instead of the
   * library queue. The browser's upload is the one door; the window adds none of its own.
   */
  onUpload?: (files: File[]) => void;
  /** ⌘V / Ctrl+V uploads the clipboard's files and selects them. */
  pasteSelects?: boolean;
  /** Work in flight: the window does not close and the footer controls wait. */
  busy?: boolean;
  /** Client-side narrowing of the listed rows (labels: printable only). */
  itemFilter?: (item: LibraryItem) => boolean;
  /** A 1–2 word problem on a tile, by ref key. */
  errors?: Partial<Record<RefKey, string>>;
  /** Tiles being worked on (dimmed, «copying»). */
  busyKeys?: RefKey[];
  /** Folders can be picked too; controlled. */
  pickFolders?: { selected: number[]; onChange: (ids: number[]) => void };
  /** «+ upload folder» and dropped folders go to the host. */
  onDiskFolders?: (folders: DiskFolder[]) => void;
};

/**
 * Shared picker for tasks, notes, labels and media. A crop can temporarily replace the grid.
 */
export function LibraryPicker({
  open,
  onOpenChange,
  title,
  accept,
  kinds,
  sources,
  multiple,
  selected,
  onSelectionChange,
  onDone,
  doneLabel = 'done',
  doneDisabled,
  hint,
  review,
  closeOnConfirm,
  footerActions,
  onUpload,
  pasteSelects,
  busy = false,
  itemFilter,
  errors,
  busyKeys,
  pickFolders,
  onDiskFolders,
  browserKey,
  targetRatios,
  children,
  ...modalProps
}: LibraryPickerProps) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const phone = useMediaQuery(PHONE_QUERY);
  const reviewing = !!review;
  const [uploadPending, setUploadPending] = useState(false);
  const gridScroll = useRef(0);
  useLayoutEffect(() => {
    if (!scrollEl) return;
    if (reviewing) {
      scrollEl.scrollTop = 0;
      return;
    }
    scrollEl.scrollTop = gridScroll.current;
    const rememberScroll = () => {
      gridScroll.current = scrollEl.scrollTop;
    };
    scrollEl.addEventListener('scroll', rememberScroll);
    return () => scrollEl.removeEventListener('scroll', rememberScroll);
  }, [scrollEl, reviewing]);

  return (
    <ConfirmationModal
      {...modalProps}
      bodyRef={setScrollEl}
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
      onEscapeKeyDown={(event) => {
        const field = event.target;
        if (
          !reviewing &&
          field instanceof HTMLInputElement &&
          field.getAttribute('aria-label') === 'search' &&
          field.value
        ) {
          event.preventDefault();
          return;
        }
        modalProps.onEscapeKeyDown?.(event);
      }}
      onConfirm={() => onDone?.()}
      closeOnConfirm={closeOnConfirm}
      title={title}
      width='lg'
      lowercase
      fullScreen={phone}
      hideActions={!onDone}
      confirmLabel={doneLabel}
      confirmDisabled={doneDisabled || busy || uploadPending}
      confirmLoading={modalProps.confirmLoading || uploadPending}
      cancelDisabled={busy}
      footerHint={hint}
      footerActions={footerActions}
    >
      {review}
      <div hidden={reviewing} inert={busy} className='min-h-[60vh]'>
        <LibraryBrowser
          key={browserKey}
          targetRatios={targetRatios}
          scrollEl={review ? null : scrollEl}
          mode='pick'
          accept={accept}
          kinds={kinds}
          sources={sources}
          multiple={multiple}
          selected={selected}
          onSelectionChange={busy ? () => undefined : onSelectionChange}
          onFilesPicked={onUpload}
          pasteSelects={pasteSelects}
          intakePaused={busy || reviewing}
          onUploadPendingChange={setUploadPending}
          itemFilter={itemFilter}
          errors={errors}
          busyKeys={busyKeys}
          pickFolders={pickFolders}
          onDiskFolders={onDiskFolders}
        />
      </div>
      {children}
    </ConfirmationModal>
  );
}
