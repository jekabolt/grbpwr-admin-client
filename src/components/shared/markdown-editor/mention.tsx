import * as Popover from '@radix-ui/react-popover';
import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { cn } from 'lib/utility';
import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { Avatar, PopoverContent } from 'ui';

/**
 * @-УПОМИНАНИЕ (K, владелец 16.12, макет вариант 2).
 *
 * В тексте упоминание — простой `@handle` (handle = логин человека, ключ ListAdmins). Узла нет:
 * markdown остаётся читаемым текстом, `md-convert.ts` его не знает, сервер находит `@handle` в
 * сохранённом тексте сам и пишет «тебя отметили». Редактор только:
 *   — подсвечивает `@handle` знакомых людей декорацией (свой — жёлтым);
 *   — по «@» показывает список людей, фильтр по набранному, ↑/↓ и Enter/Tab — как в телеграме.
 *
 * Клавиши ловит хост (`mentionKeyDown` первым в `handleKeyDown`): там Enter комментария
 * отправляет реплику, и плагин со своим keymap опоздал бы.
 */

export interface MentionPerson {
  handle: string;
  label: string;
  role: string;
  avatarUrl: string;
}

export interface MentionSource {
  people: () => MentionPerson[];
  me: () => string;
  onUi: (ui: MentionUi | null) => void;
}

export interface MentionUi {
  items: MentionPerson[];
  index: number;
  query: string;
  left: number;
  top: number;
  height?: number;
  pick: (i: number) => void;
  dismiss: () => void;
}

interface PState {
  from: number;
  to: number;
  query: string;
  index: number;
  active: boolean;
  dismissedFrom: number | null;
}

type Meta = { index?: number; dismiss?: boolean; refresh?: boolean };

export const mentionKey = new PluginKey<PState>('mdMention');

const TRIGGER = /(?:^|[^\p{L}\p{N}_.@/\\])@([\p{L}\p{N}_.-]{0,32})$/u;
export const HANDLE = /(^|[^\p{L}\p{N}_.@/\\])@([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu;
const MAX_ITEMS = 6;

function trigger(state: EditorState): { from: number; to: number; query: string } | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const $from = selection.$from;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const off = $from.parentOffset;
  const before = $from.parent.textBetween(Math.max(0, off - 48), off, undefined, '￼');
  return mentionAt(before, $from.pos);
}

export function mentionAt(before: string, to: number) {
  const m = TRIGGER.exec(before);
  return m ? { from: to - m[1].length - 1, to, query: m[1] } : null;
}

export function filterPeople(people: MentionPerson[], query: string, me: string) {
  const q = query.toLowerCase();
  const hits = people.filter(
    (p) =>
      p.handle.toLowerCase() !== me.toLowerCase() &&
      (!q || p.handle.toLowerCase().includes(q) || p.label.toLowerCase().includes(q)),
  );
  const starts = (p: MentionPerson) =>
    p.handle.toLowerCase().startsWith(q) || p.label.toLowerCase().startsWith(q) ? 0 : 1;
  return hits.sort((a, b) => starts(a) - starts(b)).slice(0, MAX_ITEMS);
}

/** Последний показанный список каждого редактора — им же отвечают клавиши. */
const shown = new WeakMap<EditorView, MentionPerson[]>();

function pick(view: EditorView, person: MentionPerson) {
  const st = mentionKey.getState(view.state);
  if (!st?.active) return;
  view.dispatch(view.state.tr.insertText(`@${person.handle} `, st.from, st.to));
  view.focus();
}

/** Клавиши списка. `true` — клавиша съедена, хосту её не отдавать. */
export function mentionKeyDown(view: EditorView, event: KeyboardEvent): boolean {
  const st = mentionKey.getState(view.state);
  const items = shown.get(view) ?? [];
  if (!st?.active || !items.length || event.isComposing) return false;
  const meta = (m: Meta) => view.dispatch(view.state.tr.setMeta(mentionKey, m));
  const current = Math.min(st.index, items.length - 1);
  switch (event.key) {
    case 'ArrowDown':
      meta({ index: Math.min(current + 1, items.length - 1) });
      break;
    case 'ArrowUp':
      meta({ index: Math.max(current - 1, 0) });
      break;
    case 'Enter':
    case 'Tab':
      pick(view, items[current]);
      break;
    case 'Escape':
      meta({ dismiss: true });
      break;
    default:
      return false;
  }
  event.preventDefault();
  return true;
}

function decorate(doc: EditorState['doc'], known: Set<string>, me: string) {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text?.includes('@')) return;
    for (const m of node.text.matchAll(HANDLE)) {
      const handle = m[2].replace(/[.-]+$/, '').toLowerCase();
      if (!known.has(handle)) continue;
      const start = pos + (m.index ?? 0) + m[1].length;
      decos.push(
        Decoration.inline(start, start + handle.length + 1, {
          class: cn('font-bold', handle === me ? 'bg-changed' : 'bg-hairline'),
        }),
      );
    }
  });
  return DecorationSet.create(doc, decos);
}

export function createMention(src: MentionSource) {
  return Extension.create({
    name: 'mdMention',
    addProseMirrorPlugins() {
      let lastUi = '';
      let cache: { doc: unknown; key: string; set: DecorationSet } | null = null;
      return [
        new Plugin<PState>({
          key: mentionKey,
          state: {
            init: () => ({
              from: 0,
              to: 0,
              query: '',
              index: 0,
              active: false,
              dismissedFrom: null,
            }),
            apply(tr, prev, _old, next) {
              const meta = (tr.getMeta(mentionKey) ?? {}) as Meta;
              const t = trigger(next);
              if (!t) return { ...prev, active: false, dismissedFrom: null, index: 0 };
              const dismissedFrom = meta.dismiss
                ? t.from
                : prev.dismissedFrom === t.from
                  ? t.from
                  : null;
              const same = prev.active && prev.from === t.from && prev.query === t.query;
              return {
                ...t,
                index: same ? meta.index ?? prev.index : 0,
                active: dismissedFrom === null,
                dismissedFrom,
              };
            },
          },
          props: {
            decorations(state) {
              const people = src.people();
              const me = src.me().toLowerCase();
              const key = `${me}|${people.map((p) => p.handle).join(',')}`;
              if (cache && cache.doc === state.doc && cache.key === key) return cache.set;
              const known = new Set(people.map((p) => p.handle.toLowerCase()));
              if (me) known.add(me);
              cache = { doc: state.doc, key, set: decorate(state.doc, known, me) };
              return cache.set;
            },
          },
          view: () => ({
            update(view) {
              const st = mentionKey.getState(view.state);
              const items =
                st?.active && view.hasFocus() ? filterPeople(src.people(), st.query, src.me()) : [];
              shown.set(view, items);
              if (!st || !items.length) {
                if (lastUi) src.onUi(null);
                lastUi = '';
                return;
              }
              const index = Math.min(st.index, items.length - 1);
              const at = view.coordsAtPos(st.from);
              const sig = `${st.from}|${st.query}|${index}|${items.map((p) => p.handle).join(',')}|${at.left}|${at.top}|${at.bottom}`;
              if (sig === lastUi) return;
              lastUi = sig;
              src.onUi({
                items,
                index,
                query: st.query,
                left: at.left,
                top: at.top,
                height: at.bottom - at.top,
                pick: (i) => pick(view, items[i]),
                dismiss: () => view.dispatch(view.state.tr.setMeta(mentionKey, { dismiss: true })),
              });
            },
            destroy() {
              src.onUi(null);
            },
          }),
        }),
      ];
    },
  });
}

/** Перерисовать подсветку, когда список людей пришёл после текста. */
export function refreshMentions(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(mentionKey, { refresh: true } satisfies Meta));
}

function Bold({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <b>{text.slice(i, i + query.length)}</b>
      {text.slice(i + query.length)}
    </>
  );
}

/** Список над кареткой: строка — аватар, имя (набранное жирным), роль справа. */
export function MentionPopup({
  ui,
  caret,
}: {
  ui: MentionUi | null;
  caret?: RefObject<HTMLElement | null>;
}) {
  const { left, top, height } = ui ?? {};
  const anchor = useMemo(
    () => ({
      // The canvas can pan after input or on rotation without another keystroke.
      // Include line height so a popup flipped below never covers the typed line.
      getBoundingClientRect: () => {
        const cursor = caret?.current;
        if (cursor && !cursor.hidden) return cursor.getBoundingClientRect();
        return DOMRect.fromRect({ x: left, y: top, height });
      },
    }),
    [caret, left, top, height],
  );
  const selected = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [ui?.index, ui?.query]);
  if (!ui) return null;
  return (
    <Popover.Root open>
      <Popover.Anchor virtualRef={{ current: anchor }} />
      <PopoverContent
        noTail
        updatePositionStrategy={caret ? 'always' : 'optimized'}
        {...({
          side: 'top',
          sideOffset: 4,
          onOpenAutoFocus: (e: Event) => e.preventDefault(),
          onCloseAutoFocus: (e: Event) => e.preventDefault(),
          // Esc ловит слой Radix на документе раньше редактора (и гасит событие для него):
          // закрываем список здесь, а режим правки описания остаётся открытым.
          onEscapeKeyDown: (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();
            ui.dismiss();
          },
          // клики по самому списку не уводят фокус из редактора
          onMouseDown: (e: MouseEvent) => e.preventDefault(),
        } as object)}
      >
        <ul role='listbox' aria-label='people' className='flex flex-col py-0.5'>
          {ui.items.map((p, i) => (
            <li
              key={p.handle}
              ref={i === ui.index ? selected : undefined}
              role='option'
              aria-selected={i === ui.index}
              onClick={() => ui.pick(i)}
              className={cn(
                'ui-hit ui-menu-row flex min-h-8 cursor-pointer items-center gap-2 px-2 py-1 text-micro',
                i === ui.index ? 'bg-textColor text-bgColor' : 'hover:bg-hairline',
              )}
            >
              <Avatar name={p.label} identity={p.handle} src={p.avatarUrl} size={18} />
              <span className='min-w-0 flex-1 truncate'>
                <Bold text={p.label} query={ui.query} />
              </span>
              {p.role && (
                <span
                  className={cn(
                    'max-w-[40%] shrink-0 truncate text-nano',
                    i === ui.index ? 'text-bgColor' : 'text-labelColor',
                  )}
                >
                  {p.role}
                </span>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover.Root>
  );
}
