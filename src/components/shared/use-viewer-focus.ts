import { useRef } from 'react';

/** Controlled viewers have no Radix trigger. Each layer remembers its own opener. */
export function useViewerFocus(onCloseAutoFocus?: (event: Event) => void) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus() {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus(event: Event) {
      const target = opener.current;
      opener.current = null;
      onCloseAutoFocus?.(event);
      // A caller can hand focus to a different file or navigate away while closing.
      if (
        event.defaultPrevented ||
        !target?.isConnected ||
        target.matches(':disabled') ||
        document.activeElement !== document.body
      )
        return;
      event.preventDefault();
      target.focus({ preventScroll: true });
    },
  };
}
