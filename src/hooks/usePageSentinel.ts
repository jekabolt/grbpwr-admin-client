import { useEffect, useState } from 'react';

type PageQuery = {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isError: boolean;
  fetchNextPage: (options: { cancelRefetch: false }) => Promise<unknown>;
};

/** Pause automatic pagination on failure until the user retries the failed page. */
export function usePageSentinel(
  { hasNextPage, isFetchingNextPage, isError, fetchNextPage }: PageQuery,
  loaded: number,
  root: HTMLElement | null = null,
  rootMargin = '600px 0px',
) {
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  // A fast response can finish between two renders. Reobserve on page growth
  // even if React never committed an intermediate fetching state.
  useEffect(() => {
    if (!end || !hasNextPage || isError || isFetchingNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage({ cancelRefetch: false });
        }
      },
      { root, rootMargin },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [end, loaded, root, rootMargin, isError, hasNextPage, isFetchingNextPage, fetchNextPage]);
  return setEnd;
}
