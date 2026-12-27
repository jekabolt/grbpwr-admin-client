import { useEffect, useState } from 'react';
import { Button, ChevronLeftIcon, ChevronRightIcon } from 'ui';

/** The measurement table can have a frozen column. Leave it and some context on each page. */
export function HorizontalPaging({
  viewport,
  label,
  frozenColumn = false,
}: {
  viewport: HTMLDivElement | null;
  label: string;
  frozenColumn?: boolean;
}) {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    if (!viewport) return;
    const measure = () => {
      const remaining = viewport.scrollWidth - viewport.clientWidth;
      const left = remaining > 2 && viewport.scrollLeft > 1;
      const right = remaining > 2 && viewport.scrollLeft < remaining - 1;
      setEdges((old) => (old.left === left && old.right === right ? old : { left, right }));
    };
    const observer = new ResizeObserver(measure);
    const observeChildren = () => {
      observer.disconnect();
      observer.observe(viewport);
      for (const child of Array.from(viewport.children)) observer.observe(child);
      measure();
    };
    const changes = new MutationObserver(observeChildren);
    changes.observe(viewport, { childList: true });
    viewport.addEventListener('scroll', measure, { passive: true });
    observeChildren();
    return () => {
      observer.disconnect();
      changes.disconnect();
      viewport.removeEventListener('scroll', measure);
    };
  }, [viewport]);

  if (!viewport || !(edges.left || edges.right)) return null;

  function page(direction: -1 | 1) {
    if (!viewport) return;
    const frozen = frozenColumn
      ? viewport.querySelector('table')?.rows[0]?.cells[0]?.offsetWidth
      : 0;
    viewport.scrollLeft += direction * Math.max(48, viewport.clientWidth - (frozen ?? 0) - 16);
  }

  return (
    <div
      role='group'
      aria-label={label}
      className='flex items-center justify-end gap-1 print:hidden'
    >
      <Button
        variant='secondary'
        size='sm'
        aria-label={`Previous ${label}`}
        disabled={!edges.left}
        onClick={() => page(-1)}
      >
        <ChevronLeftIcon aria-hidden />
      </Button>
      <Button
        variant='secondary'
        size='sm'
        aria-label={`Show more ${label}`}
        disabled={!edges.right}
        onClick={() => page(1)}
      >
        <ChevronRightIcon aria-hidden />
      </Button>
    </div>
  );
}
