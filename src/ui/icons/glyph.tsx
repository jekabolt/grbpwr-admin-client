import type { SVGProps } from 'react';
import { cn } from 'lib/utility';
import { LINE } from './line';

/**
 * The placeholder glyphs of empty slots, on the 24 grid in the «GRBPWR line» style (see `./line`).
 * `photo` — an image goes here; `model` — a 3D model box; `pen` — draw / sketch here;
 * `sparkle` — generate here. Default size 20; a `className` with a size class overrides it.
 * Editor bar (owner 17.12, mockup 3qswFD3i87NV9vuQBgD3CH): `folder` — library, `table`, `mic`,
 * `more`, `heading`, `quote`, `code`. Inline title edit (owner 18.12): `check` — save, `close` — cancel.
 * Blocked task (owner 18.12, mockup CwfwsBQ98E5B7c8xRUh31T «blocked card» C): `lock`.
 * Add slot of a task page block (owner 18.12, mockup U9ZCgHZ3AiGPWu2Ke4GQK4 «slot»): `search`.
 */
export type GlyphName =
  | 'photo'
  | 'model'
  | 'pen'
  | 'sparkle'
  | 'folder'
  | 'table'
  | 'mic'
  | 'more'
  | 'heading'
  | 'quote'
  | 'code'
  | 'check'
  | 'close'
  | 'plus'
  | 'lock'
  | 'mind-map'
  | 'link'
  | 'undo'
  | 'redo'
  | 'search';

const HISTORY_ARROW = 'M8.5 4 3.5 9l5 5M4 9h13.5l3 3v4l-3 3H8';

const DRAWINGS: Record<GlyphName, JSX.Element> = {
  undo: <path {...LINE} d={HISTORY_ARROW} />,
  redo: <path {...LINE} d={HISTORY_ARROW} transform='translate(24 0) scale(-1 1)' />,
  'mind-map': <path {...LINE} d='M3 12h6l6-6h6M9 12l6 6h6' />,
  link: (
    <path
      {...LINE}
      d='M9.5 14.5l5-5M10.5 7l2-2a4.25 4.25 0 0 1 6 6l-2 2M13.5 17l-2 2a4.25 4.25 0 0 1-6-6l2-2'
    />
  ),
  photo: (
    <>
      <rect {...LINE} x='2.5' y='4.5' width='19' height='15' />
      <circle {...LINE} cx='8' cy='9.5' r='1.5' />
      <path {...LINE} d='M2.5 16.5 8.5 11l4.5 4 3-2.5 5.5 4.5' />
    </>
  ),
  model: (
    <>
      <path {...LINE} d='M12 2.75 20.5 7v10L12 21.25 3.5 17V7z' />
      <path {...LINE} d='M3.5 7 12 11.25 20.5 7' />
      <path {...LINE} d='M12 11.25v10' />
    </>
  ),
  pen: (
    <>
      <path {...LINE} d='M4.5 19.5 6 14.5 16.5 4l3.5 3.5L9.5 18z' />
      <path {...LINE} d='M14.5 6l3.5 3.5' />
      <path {...LINE} d='M6 14.5l3.5 3.5' />
    </>
  ),
  sparkle: <path {...LINE} d='M12 3c0 5 4 9 9 9-5 0-9 4-9 9 0-5-4-9-9-9 5 0 9-4 9-9Z' />,
  folder: (
    <>
      <path {...LINE} d='M3 6.5h6l2 2h10v10H3z' />
      <path {...LINE} d='M3 10.5h18' />
    </>
  ),
  table: (
    <>
      <rect {...LINE} x='3.5' y='5' width='17' height='14' />
      <path {...LINE} d='M3.5 10h17M3.5 14.5h17M10 5v14' />
    </>
  ),
  mic: (
    <>
      <rect {...LINE} x='9' y='3' width='6' height='11' rx='3' />
      <path {...LINE} d='M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6' />
    </>
  ),
  more: (
    <>
      <circle cx='5.5' cy='12' r='1' fill='currentColor' />
      <circle cx='12' cy='12' r='1' fill='currentColor' />
      <circle cx='18.5' cy='12' r='1' fill='currentColor' />
    </>
  ),
  heading: <path {...LINE} d='M6 5v14M18 5v14M6 12h12' />,
  quote: <path {...LINE} d='M5 5v14M9.5 8h9.5M9.5 12h9.5M9.5 16h6' />,
  code: <path {...LINE} d='M9 7l-5 5 5 5M15 7l5 5-5 5' />,
  check: <path {...LINE} d='M4.5 12.5l5 5 10-11' />,
  close: <path {...LINE} d='M6 6l12 12M18 6 6 18' />,
  plus: <path {...LINE} d='M12 5v14M5 12h14' />,
  search: <path {...LINE} d='M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM15 15l5 5' />,
  lock: (
    <>
      <path {...LINE} d='M8 11V8a4 4 0 0 1 8 0v3' />
      <rect {...LINE} x='5.5' y='11' width='13' height='9' rx='1' />
    </>
  ),
};

export function Glyph({
  name,
  className,
  ...props
}: { name: GlyphName } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden
      focusable='false'
      width={20}
      height={20}
      viewBox='0 0 24 24'
      data-glyph={name}
      className={cn('shrink-0', className)}
      {...props}
    >
      {DRAWINGS[name]}
    </svg>
  );
}
