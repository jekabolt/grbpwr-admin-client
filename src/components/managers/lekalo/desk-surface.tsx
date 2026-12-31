import { createContext, useContext, type ReactNode, type MutableRefObject } from 'react';
import { ArrowRightIcon, ResetIcon, EnterFullScreenIcon } from 'ui';
import { Command } from './contour-controls';
import type { ShirtPoint } from './fixture';

export type View = { x: number; y: number; zoom: number };
export const Surface = createContext<{
  layer: SVGGElement;
  contact: MutableRefObject<PointerEvent | undefined>;
  deferGrab: (start: PointerEvent, grab: (contact?: PointerEvent) => void) => void;
  center: View;
  w: number;
  h: number;
  base: number;
  resize: () => void;
  setView: (next?: View) => void;
  pan: (from: ShirtPoint, to: ShirtPoint, factor: number) => void;
  cancel: MutableRefObject<(() => void) | undefined>;
  inspect: (cut?: readonly ShirtPoint[]) => void;
} | null>(null);
export function useSurface() {
  const view = useContext(Surface);
  if (!view) throw Error('A drawing layer requires a pattern sheet.');
  return view;
}

// The hit area can change from a path to its editor during pointerdown.
// Transfer the real contact, including its original position, before the next move.
export function claimContact(
  surface: React.ContextType<typeof Surface>,
  group: SVGGElement | null,
) {
  const event = surface?.contact.current;
  if (!surface || !event || !group) return;
  surface.contact.current = undefined;
  try {
    group.setPointerCapture(event.pointerId);
  } catch {
    return;
  }
  if (!group.hasPointerCapture(event.pointerId)) return;
  return { client: { x: event.clientX, y: event.clientY }, event };
}

export const DeskState = createContext<{
  snapping: boolean;
  snap: (on: boolean) => void;
  points: boolean;
  setPoints: (on: boolean) => void;
  size: string;
  draft: () => void;
  sizes?: () => void;
  apply: () => void;
  applyLabel: string;
  review?: string;
  count: number;
  hasChanges: boolean;
  attention: boolean;
  measuring: boolean;
} | null>(null);

export function DeskHeader({
  piece,
  leave,
  undo,
  redo,
  canApply,
  busy,
  lines,
  apply,
  children,
}: {
  piece: ReactNode;
  leave?: () => void;
  undo?: () => void;
  redo?: () => void;
  canApply: boolean;
  busy?: boolean;
  lines?: boolean;
  apply?: () => void;
  children?: ReactNode;
}) {
  const desk = useContext(DeskState)!;
  if (desk.review)
    return (
      <header data-pattern-header='' data-review-header=''>
        <span>{desk.review}</span>
        <span className='ml-auto text-labelColor'>On this device</span>
      </header>
    );
  return (
    <header data-pattern-header=''>
      <Command label='Back to pattern' disabled={!leave} onClick={() => leave?.()}>
        <ArrowRightIcon className='rotate-180' />
        <span className='hidden sm:inline normal-case'>Pattern</span>
      </Command>
      <div data-piece-picker=''>{piece}</div>
      {desk.sizes ? (
        <Command label='Compare sizes' disabled={busy} onClick={desk.sizes}>
          <span className='normal-case'>{desk.size}</span>
        </Command>
      ) : (
        <span className='px-1'>{desk.size}</span>
      )}
      <div className='ml-auto' />
      {children}
      <Command label='Undo' disabled={!undo} onClick={() => undo?.()}>
        <ResetIcon />
      </Command>
      <Command label='Redo' disabled={!redo} onClick={() => redo?.()}>
        <ResetIcon className='-scale-x-100' />
      </Command>
      <Command
        label={lines ? 'Review draft' : 'Draft changes'}
        pressed={desk.attention}
        disabled={busy}
        onClick={desk.draft}
      >
        <span className='normal-case'>Draft{desk.attention ? ' !' : ''}</span>
        {!!desk.count && <span className='hidden sm:inline'>{desk.count}</span>}
      </Command>
      <Command
        main
        disabled={!canApply}
        label={lines && desk.applyLabel === 'Apply all' ? 'Apply' : desk.applyLabel}
        onClick={apply ?? desk.apply}
      >
        <span className='normal-case'>
          {desk.applyLabel === 'Apply all' ? 'Apply' : desk.applyLabel}
        </span>
      </Command>
    </header>
  );
}

export function DeskNavigation({
  multi,
  flip,
}: {
  multi?: { enabled: boolean; count: number; toggle: () => void };
  flip?: () => void;
}) {
  const desk = useContext(DeskState)!;
  const surface = useContext(Surface);
  if (!surface) return null;
  const { center, setView } = surface;
  const scale = (k: number) =>
    setView({ ...center, zoom: Math.max(0.5, Math.min(150, center.zoom * k)) });
  return (
    <div data-pattern-navigation=''>
      <div className='flex'>
        <Command pressed={desk.snapping} label='Snap' onClick={() => desk.snap(!desk.snapping)}>
          <svg
            width='16'
            height='16'
            viewBox='0 0 16 16'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.3'
            aria-hidden='true'
          >
            <path d='M2 2h3v7a3 3 0 0 0 6 0V2h3v7A6 6 0 0 1 2 9zM2 5h3m6 0h3' />
          </svg>
          <span className='normal-case'>{desk.snapping ? 'Snap' : 'Snap off'}</span>
        </Command>
        {multi && (
          <Command label='Multi' pressed={multi.enabled} onClick={multi.toggle}>
            <span className='normal-case'>
              Multi{multi.enabled && multi.count ? ' ' + multi.count : ''}
            </span>
          </Command>
        )}
        {flip && (
          <Command label='Switch toolbar side' onClick={flip}>
            ⇄
          </Command>
        )}
      </div>
      <div className='flex'>
        <Command label='Zoom out' onClick={() => scale(1 / 1.25)}>
          −
        </Command>
        <Command label='Fit piece' onClick={() => setView()}>
          <EnterFullScreenIcon />
          {Math.round(center.zoom * 100)}%
        </Command>
        <Command label='Zoom in' onClick={() => scale(1.25)}>
          +
        </Command>
      </div>
    </div>
  );
}
