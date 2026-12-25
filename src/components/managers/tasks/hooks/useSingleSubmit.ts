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
