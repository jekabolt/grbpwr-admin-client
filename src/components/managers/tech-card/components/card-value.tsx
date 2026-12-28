import { useLayoutEffect, useRef, useState } from 'react';
import { FoldCaret } from 'ui';

// Keep read-only identifiers on one line. Only clipped values need a disclosure.
// A native summary also works inside the disabled fieldset of a released card.
export function CardValue({ value, label }: { value: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth && text.current && !el.querySelector('details[open]')) {
        setClipped(text.current.scrollWidth > el.clientWidth);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  const preview = (
    <span ref={text} className='block truncate normal-case'>
      {value}
    </span>
  );
  return (
    <div ref={box} className='min-w-0' data-card-value={label}>
      {clipped ? (
        <details className='group'>
          <summary className='flex list-none items-center' title={value}>
            <span className='sr-only group-open:not-sr-only group-open:uppercase'>{label} </span>
            <span className='min-w-0 group-open:hidden'>{preview}</span>
            <FoldCaret open='details' />
          </summary>
          <div className='select-text whitespace-pre-wrap normal-case [overflow-wrap:anywhere]'>
            {value}
          </div>
        </details>
      ) : (
        preview
      )}
    </div>
  );
}
