import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Button, GenericPopover } from 'ui';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import {
  monsterStamp,
  shuffleStickers,
  type MonsterStamp,
  type StampChoice,
  type StampLooks,
} from '../model/stamps';
import { MonsterStampArt, StickerOutline } from '../objects/monster-stamp';
import type { DockDrag } from './dock-tools';
import { animateShuffle, hoverSticker } from './sticker-motion';
import './sticker-picker.css';

const compact = [
  ['laugh', 'love', 'wink'],
  ['surprise', 'skeptical', 'sad', 'angry'],
  ['thumbs-up', 'thumbs-down', 'shuffle', 'ok', 'please'],
  ['seen', 'fire', 'question', 'dizzy'],
  ['plus-one', 'star', 'dot'],
];
const wide = [
  ['laugh', 'love', 'wink', 'surprise', 'skeptical', 'sad'],
  ['thumbs-up', 'thumbs-down', 'seen', 'shuffle', 'fire', 'ok', 'please'],
  ['angry', 'dizzy', 'question', 'plus-one', 'star', 'dot'],
];
const label = (stamp: MonsterStamp) => ('label' in stamp ? stamp.label : stamp.id + ' monster');

type Props = {
  open: boolean;
  active: boolean;
  disabled: boolean;
  choice: StampChoice;
  drag?: DockDrag;
  setOpen: (open: boolean) => void;
  activate: () => void;
  change: (choice: StampChoice) => void;
};

export function StickerPicker({
  open,
  active,
  disabled,
  choice,
  drag,
  setOpen,
  activate,
  change,
}: Props) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [looks, setLooks] = useState<StampLooks>({});
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <GenericPopover
      anchorToToolbar={phone}
      open={open}
      onOpenChange={(v) => {
        if (v) activate();
        setOpen(v);
      }}
      noTail
      className='sticker-popover'
      triggerTooltip='Stickers (E)'
      triggerProps={{ asChild: true }}
      triggerRef={trigger}
      contentProps={{
        side: 'top',
        align: 'center',
        sideOffset: 12,
        'aria-label': 'Stickers',
        onOpenAutoFocus: (e) => {
          const selected = (e.target as HTMLElement).querySelector<HTMLElement>(
            '[data-sticker][aria-pressed=true]',
          );
          if (selected) {
            e.preventDefault();
            selected.focus({ preventScroll: true });
          }
        },
      }}
      openElement={
        <Button
          aria-label='Stickers'
          aria-pressed={active}
          disabled={disabled}
          {...drag?.({ stamp: choice })}
          variant='surface'
          size={null}
          className='dock-sticker flex touch-none items-center justify-center'
        >
          <MonsterStampArt stamp={monsterStamp(choice.id)!} size={48} look={choice.look} />
        </Button>
      }
    >
      <StickerMenu
        selected={choice.id}
        drag={drag}
        looks={looks}
        pick={(next) => {
          change(next);
          activate();
          setOpen(false);
        }}
        shuffle={() => {
          const next = shuffleStickers(looks);
          setLooks(next);
          change({ id: choice.id, look: next[choice.id] });
        }}
        trigger={trigger}
      />
    </GenericPopover>
  );
}

type Preview = { id: string; x: number; y: number };
type Touch = {
  pointer: number;
  x: number;
  y: number;
  timer: number;
  browsing: boolean;
  current: string;
  over?: string;
  since: number;
};
type Press = PointerEvent<HTMLButtonElement>;

function StickerMenu({
  selected,
  looks,
  drag,
  pick,
  shuffle,
  trigger,
}: {
  selected: string;
  looks: StampLooks;
  drag?: DockDrag;
  pick: (stamp: StampChoice) => void;
  shuffle: () => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
}) {
  const small = useMediaQuery('(max-width:469px) and (min-height:460px)');
  const rows = small ? compact : wide;
  const columns = small ? 5 : 7;
  const height = 1 + (rows.length - 1) * Math.sqrt(0.75);
  const menu = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const touch = useRef<Touch | null>(null);
  const edge = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const filter = 'url(#' + edge + ')';
  const [previous, setPrevious] = useState<StampLooks | null>(null);
  const animation = useRef<ReturnType<typeof animateShuffle> | null>(null);
  const queued = useRef(false);
  const choice = (id: string) => ({ id, look: looks[id] });

  function deal() {
    if (touch.current) return;
    if (animation.current) {
      queued.current = true;
      animation.current.speedUp();
      return;
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setPrevious(looks);
    shuffle();
  }
  useLayoutEffect(() => {
    if (!previous || !menu.current) return;
    const effect = animateShuffle(menu.current, trigger.current, () => {
      animation.current = null;
      setPrevious(null);
    });
    animation.current = effect;
    return () => {
      effect.cancel();
      animation.current = null;
    };
  }, [previous, trigger]);
  useEffect(() => {
    if (!previous && queued.current) {
      queued.current = false;
      deal();
    }
  });

  function clear() {
    if (touch.current) clearTimeout(touch.current.timer);
    touch.current = null;
    setPreview(null);
  }
  useEffect(() => {
    window.addEventListener('blur', clear);
    window.addEventListener('resize', clear);
    return () => {
      window.removeEventListener('blur', clear);
      window.removeEventListener('resize', clear);
      if (touch.current) clearTimeout(touch.current.timer);
    };
  }, []);

  function peek(id: string, x: number) {
    const box = menu.current!.getBoundingClientRect();
    const aside = box.top < 118 && box.left > 108;
    setPreview({
      id,
      x: aside ? box.left / 2 : Math.min(innerWidth - 54, Math.max(54, x)),
      y: aside ? box.top + box.height / 2 + 55 : Math.max(114, box.top - 10),
    });
  }
  function pressed(e: Press, id: string) {
    if (!e.isPrimary || e.button !== 0 || previous) return;
    const handlers = drag?.({ stamp: choice(id) });
    handlers?.onPointerDown(e);
    if (e.pointerType === 'mouse') return;
    const { clientX: x, clientY: y, pointerId: pointer } = e;
    e.currentTarget.setPointerCapture(pointer);
    const timer = window.setTimeout(() => {
      if (touch.current?.pointer !== pointer) return;
      touch.current.browsing = true;
      peek(id, x);
    }, 170);
    touch.current = {
      x,
      y,
      pointer,
      timer,
      browsing: false,
      current: id,
      over: id,
      since: e.timeStamp,
    };
  }
  function underPointer(e: Press) {
    const hit = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('[data-sticker]');
    return hit && menu.current?.contains(hit) ? hit.dataset.sticker : undefined;
  }
  function tile(id: string, style: CSSProperties) {
    const stamp = monsterStamp(id)!;
    const value = choice(id);
    const handlers = drag?.({ stamp: value });
    const highlighted = (preview?.id ?? selected) === id;
    return (
      <Button
        key={id}
        role='menuitem'
        data-sticker={id}
        aria-label={label(stamp)}
        aria-pressed={id === selected}
        data-highlight={highlighted}
        style={style}
        variant='surface'
        size={null}
        {...handlers}
        onPointerDown={(e: Press) => pressed(e, id)}
        onPointerEnter={(e: Press) => {
          if (!previous && !e.buttons && e.pointerType === 'mouse')
            hoverSticker(e.currentTarget, id);
        }}
        onPointerMove={(e: Press) => {
          const press = touch.current;
          if (press?.pointer === e.pointerId) {
            if (press.browsing) {
              const over = underPointer(e);
              // Passing through another reaction on the way out should not
              // replace the sticker being dragged. Tapping still picks instantly.
              if (over !== press.over) {
                const now = e.timeStamp;
                if (press.over && now - press.since >= 90) press.current = press.over;
                press.over = over;
                press.since = now;
              }
              if (over) {
                peek(over, e.clientX);
                return;
              }
              setPreview(null);
              const box = menu.current!.getBoundingClientRect();
              if (
                e.clientX >= box.left &&
                e.clientX <= box.right &&
                e.clientY >= box.top &&
                e.clientY <= box.bottom
              )
                return;
              press.browsing = false;
            } else if (Math.hypot(press.x - e.clientX, press.y - e.clientY) >= 6) clear();
          }
          handlers?.onPointerMove(
            e,
            press && press.current !== id ? choice(press.current) : undefined,
          );
        }}
        onPointerUp={(e: Press) => {
          if (touch.current?.browsing && touch.current.pointer === e.pointerId) {
            const over = underPointer(e);
            handlers?.onPointerCancel();
            if (over) pick(choice(over));
          } else handlers?.onPointerUp(e);
          clear();
        }}
        onLostPointerCapture={() => {
          clear();
          handlers?.onLostPointerCapture();
        }}
        onPointerCancel={() => {
          clear();
          handlers?.onPointerCancel();
        }}
        onClick={() => {
          if (!previous) pick(value);
        }}
        onContextMenu={(e: React.MouseEvent) => e.preventDefault()}
      >
        <MonsterStampArt stamp={stamp} look={value.look} size={52} />
        {previous && (
          <span className='sticker-former' aria-hidden>
            <MonsterStampArt stamp={stamp} look={previous[id]} size={52} />
          </span>
        )}
      </Button>
    );
  }
  const previewStamp = monsterStamp(preview?.id);
  return (
    <div
      ref={menu}
      className='sticker-grid'
      role='menu'
      aria-label='Stickers'
      data-shuffling={!!previous}
      style={
        {
          '--columns': columns,
          '--rows': height,
          '--max-step': small ? '67px' : '72px',
          '--edge': filter,
          '--selected-edge': 'url(#' + edge + '-active)',
        } as CSSProperties
      }
    >
      <svg width='0' height='0' aria-hidden className='absolute'>
        <defs>
          <StickerOutline id={edge} />
          <StickerOutline id={edge + '-active'} selected />
        </defs>
      </svg>
      {rows.map((row, i) =>
        row.map((id, j) => {
          const style = {
            left: ((j + 0.5) / columns + (columns - row.length) / (2 * columns)) * 100 + '%',
            top: ((0.5 + i * Math.sqrt(0.75)) / height) * 100 + '%',
          };
          return id === 'shuffle' ? (
            <Button
              key={id}
              className='sticker-shuffle'
              variant='surface'
              size={null}
              style={style}
              aria-label='Shuffle stickers'
              title='Shuffle shapes and colors'
              onClick={deal}
            >
              <svg
                viewBox='0 0 24 24'
                aria-hidden
                fill='none'
                stroke='currentColor'
                strokeWidth='2.2'
                strokeLinecap='round'
                strokeLinejoin='round'
              >
                <path d='M2 6H5C10 6 13 18 18 18H22M18 14L22 18L18 22M2 18H5Q7 18 9 15M14.5 8Q16 6 18 6H22M18 2L22 6L18 10' />
              </svg>
            </Button>
          ) : (
            tile(id, style)
          );
        }),
      )}
      {preview &&
        previewStamp &&
        createPortal(
          <div
            className='sticker-zoom'
            aria-hidden
            style={{ left: preview.x, top: preview.y, '--edge': filter } as CSSProperties}
          >
            <MonsterStampArt stamp={previewStamp} size={84} look={looks[preview.id]} />
            <span>{'label' in previewStamp ? previewStamp.label : preview.id}</span>
          </div>,
          document.body,
        )}
    </div>
  );
}
