import type { ViewProps } from './frame';
import { normaliseLink } from '../model/objects';

// FigJam's bookmark card: site and address on a white card. Title, description and preview
// image need the page itself, which a browser may not read across origins — that waits for a
// backend unfurl. The address lives in `text`, so find, copy and export see it.
export const linkDefaults = () => ({ width: 320, height: 88 });
export function LinkView({ item, selected }: ViewProps) {
  const href = normaliseLink(item.text);
  const site = href ? new URL(href).hostname.replace(/^www\./, '') : item.text;
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label='link'>
      <foreignObject width={item.width} height={item.height} pointerEvents='none'>
        <div className='flex h-full flex-col justify-center gap-1 overflow-hidden rounded-(--fj-radius-small) border border-(--fj-line) bg-(--fj-surface) px-3 shadow-(--fj-elevation-200)'>
          <span className='truncate font-bold text-(--fj-ink)'>{site}</span>
          {href ? (
            <a
              href={href}
              target='_blank'
              rel='noopener noreferrer'
              className='pointer-events-auto truncate text-small text-(--fj-ink-muted) underline'
              // Opening the page must not also start a drag of the card.
              onPointerDown={(e) => e.stopPropagation()}
            >
              {href}
            </a>
          ) : (
            <span className='text-small text-(--fj-ink-muted)'>Not a web address</span>
          )}
        </div>
      </foreignObject>
      {selected && (
        <rect
          width={item.width}
          height={item.height}
          fill='none'
          className='stroke-(--fj-select)'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
    </g>
  );
}
