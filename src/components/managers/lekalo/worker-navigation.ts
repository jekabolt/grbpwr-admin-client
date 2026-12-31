// WebKit can reject new module requests between beforeunload and pagehide.
// Stop the in-flight pipeline before its next async stage. A cancelled
// navigation or a page restored from the back-forward cache can resume work.
export function onWorkerNavigation(interrupt: () => void, resume: () => void) {
  function leave(event: BeforeUnloadEvent) {
    // The app also dispatches a synthetic beforeunload to probe dirty forms.
    if (!event.isTrusted || event.defaultPrevented || event.returnValue) return;
    interrupt();
  }
  window.addEventListener('beforeunload', leave);
  window.addEventListener('pagehide', interrupt);
  window.addEventListener('pageshow', resume);
  window.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', resume);
  return () => {
    window.removeEventListener('beforeunload', leave);
    window.removeEventListener('pagehide', interrupt);
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('pointerdown', resume);
    window.removeEventListener('keydown', resume);
  };
}
