import { cn } from 'lib/utility';
/**
 * The reference's `.bar`: a bordered strip holding controls — filters, actions,
 * a search field. `sticky` tints it so it reads as chrome rather than content.
 */
export function Toolbar({
  children,
  sticky,
  layout = 'controls',
  className,
}: {
  children: React.ReactNode;
  sticky?: boolean;
  /** Page heading, or a mobile action bar that stays inline on wider screens. */
  layout?: 'controls' | 'page' | 'actions';
  className?: string;
}) {
  return (
    <div
      className={cn(
        layout === 'controls' && [
          'flex min-w-0 flex-wrap items-center gap-2 border border-borderColor px-stack py-2',
          sticky ? 'bg-pageBg' : 'bg-bgColor',
        ],
        layout === 'page' &&
          'ui-command-strip flex min-h-12 min-w-0 flex-wrap items-center justify-between gap-2 border-b border-borderColor py-2 [overflow-wrap:anywhere] [&_h1]:uppercase',
        layout === 'actions' &&
          'fixed inset-x-0 bottom-0 z-[var(--z-sticky)] flex items-stretch gap-1 border-t border-borderColor bg-bgColor px-2.5 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] max-md:[&>*]:min-w-0 max-md:[&>*]:flex-1 md:contents print:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Pushes everything after it to the right edge of a Toolbar. */
export function ToolbarSpacer() {
  return <div className='ml-auto' />;
}
