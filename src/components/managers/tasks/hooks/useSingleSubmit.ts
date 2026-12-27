import { useRef } from 'react';

/** Mutation state only reaches the handler on the next render. Guard that gap too. */
export function useSingleSubmit<Args extends unknown[]>(submit: (...args: Args) => Promise<void>) {
  const running = useRef(false);
  return async (...args: Args) => {
    if (running.current) return;
    running.current = true;
    try {
      await submit(...args);
    } finally {
      running.current = false;
    }
  };
}

/** A slow response must not erase the next comment, checklist entry or search. */
export function clearSubmittedDraft(submitted: string) {
  return (current: string) => (current === submitted ? '' : current);
}
