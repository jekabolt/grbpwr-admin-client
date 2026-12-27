import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { matchesPerson, personTag, usePeopleDirectory } from 'components/people/directory';
import { PersonAvatar } from 'components/people/person';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Arrow, Button, Glyph, Input, Text } from 'ui';
import { AvatarStack } from './avatar-stack';

/**
 * ПИКЕР НЕСКОЛЬКИХ ИСПОЛНИТЕЛЕЙ.
 *
 * ── ПОЧЕМУ НЕ `SelectComponent` (Radix Select) ──────────────────────────────────────────────
 *
 * Radix Select держит рядом со своим триггером СКРЫТЫЙ нативный `<select>` и синхронизирует его
 * значением. Значение, которого нет среди пунктов, этот скрытый узел стирает — и наружу уезжает
 * фантомная пустота (замерено в этом репозитории на пикере шва). Множественный выбор в такой
 * модели невыразим в принципе: «значение» здесь — список, а у нативного select одиночного режима
 * его нет. Поэтому список собран на обычных кнопках, как `ui/components/combobox`, у которого
 * скрытого узла нет вовсе.
 *
 * ── ПОЧЕМУ НЕ ДВА `useFieldArray` ───────────────────────────────────────────────────────────
 *
 * Мутаторы field array НЕ ВЕЩАЮТ друг другу: два `useFieldArray` на одно имя расходятся молча.
 * Список исполнителей — ровно та ловушка, поэтому здесь нет field array вообще: значение
 * приходит пропом, уходит колбэком, а форма держит его одним `Controller`.
 *
 * ── ПОЧЕМУ ЗАПИСЬ ОДНА НА ЖЕСТ ──────────────────────────────────────────────────────────────
 *
 * Выбор двоих — это ДВА щелчка, а `UpdateTask` заменяет содержимое карточки ЦЕЛИКОМ. Писать на
 * каждый щелчок значило бы отправить две полные замены подряд: вторая делает своё свежее чтение
 * до того, как долетела первая, и молча уносит на сервер устаревшего соседа (тот же класс, что
 * закрыт глушением контрола на время полёта). Поэтому пикер держит ЧЕРНОВИК, пока открыт, и
 * отдаёт его ОДИН раз — на закрытии.
 *
 * `seen` во втором аргументе — список, каким человек его видел, ОТКРЫВАЯ пикер. Тот же довод,
 * что у `InlineTitle`: значение на момент закрытия могло уже приехать чужим по
 * `refetchOnWindowFocus`, и сверять чужую правку саму с собой значит не находить конфликта.
 *
 * ── КЛАВИШИ ─────────────────────────────────────────────────────────────────────────────────
 *
 * Только стрелки, Enter и Escape. Ни одного сравнения с БУКВОЙ: на кириллической раскладке
 * `e.key` перестаёт совпадать с латинской буквой, и такой ярлык был бы мёртв ровно у тех, кто
 * этой админкой пользуется.
 */

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function AssigneesPicker({
  value,
  onChange,
  disabled,
  label = 'assignees',
}: {
  value: string[];
  /**
   * `next` — новый список, `seen` — тот, что был на экране в момент ОТКРЫТИЯ пикера.
   * Зовётся ОДИН раз на жест (на закрытии) и только если состав изменился.
   */
  onChange: (next: string[], seen: string[]) => void;
  /**
   * НЕ КОСМЕТИКА, А ЗАЩИТА ОТ НАЛОЖЕНИЯ ЗАПИСЕЙ — тот же довод, что у одиночного
   * `AssigneeSelect`: пока летит одна инлайн-запись, вторая сделала бы своё свежее чтение до
   * того, как долетела первая. Пропом, а НЕ `<fieldset disabled>`: тот глушит только клик и
   * фокус, а `pointerdown` и наведение сквозь него живут.
   */
  disabled?: boolean;
  /** Доступное имя триггера. Различимое, потому что пикеров на экране может быть два. */
  label?: string;
}) {
  const { data, isError } = useAdmins();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string[]>(value);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** Что человек видел, ОТКРЫВАЯ пикер. Довод — в шапке файла. */
  const seenRef = useRef<string[]>(value);
  /** Черновик на момент закрытия — читается из обработчика, который живёт дольше рендера. */
  const draftRef = useRef<string[]>(value);
  draftRef.current = draft;

  // ЧЕРНОВИК ПЕРЕСАЖИВАЕТСЯ НА СЕРВЕРНОЕ ЗНАЧЕНИЕ ТОЛЬКО ПОКА ПИКЕР ЗАКРЫТ. Открытый пикер —
  // это начатая правка, и фоновое перечитывание карточки не имеет права выдёргивать её из-под
  // рук (тот же дефект, из-за которого у редактора описания убрали `key`).
  useEffect(() => {
    if (!open) setDraft(value);
  }, [open, value]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActive(-1);
    const next = draftRef.current;
    const seen = seenRef.current;
    // Ничего не изменилось — записи нет вовсе. Иначе каждое открытие-и-закрытие пикера было бы
    // полной заменой содержимого карточки.
    if (!sameList(next, seen)) onChange(next, seen);
  }, [onChange]);

  // Клик мимо закрывает — и, значит, СОХРАНЯЕТ. Слушатель висит только пока открыто.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  useLayoutEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const admins = (data?.admins ?? []).filter(
    (a): a is typeof a & { username: string } => !!a.username,
  );
  const known = new Set(admins.map((a) => a.username));
  const { who } = usePeopleDirectory();
  /**
   * УЖЕ НАЗНАЧЕННЫЙ, НО ОТСУТСТВУЮЩИЙ В СПИСКЕ, ОСТАЁТСЯ СВОЕЙ СТРОКОЙ. `ListAdmins` исключает
   * отключённые аккаунты — человек, на котором стоит задача, исчез бы из пикера в день, когда
   * его учётку выключили, и первое же сохранение молча сняло бы его с работы.
   */
  const names = [...admins.map((a) => a.username), ...draft.filter((n) => !known.has(n))];
  const q = query.trim().toLowerCase();
  const shown = q ? names.filter((name) => matchesPerson(who(name), q)) : names;

  const toggle = (name: string) => {
    setDraft((cur) => (cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next =
        active < 0
          ? step === 1
            ? 0
            : shown.length - 1
          : (active + step + shown.length) % shown.length;
      setActive(next);
      listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Без подсветки Enter молчит: человек ещё не назвал строку, и толковать «ничего» как
      // «первого из списка» — способ назначить не того одним рефлекторным нажатием.
      const pick = active >= 0 ? shown[active] : undefined;
      if (pick) toggle(pick);
    }
  };

  const summary = draft.map((n) => personTag(who(n))).join(', ');

  return (
    <div
      ref={rootRef}
      className='relative'
      data-assignees-picker
      // Esc закрывает, где бы ни стоял фокус: после щелчка по строке он на кнопке, не в поиске.
      onKeyDown={(e) => {
        if (open && e.key === 'Escape' && e.target !== inputRef.current) {
          e.preventDefault();
          close();
        }
      }}
    >
      <Button
        type='button'
        variant='default'
        aria-haspopup='listbox'
        aria-expanded={open}
        aria-label={label}
        data-assignees-trigger
        disabled={disabled}
        onClick={() => {
          if (open) {
            close();
            return;
          }
          // «Увиденное» фиксируется В МОМЕНТ ОТКРЫТИЯ, а не при закрытии.
          seenRef.current = value;
          setDraft(value);
          setOpen(true);
        }}
        className={cn(
          // Та же коробка, что у Input, Select и Combobox: пикер не имеет права выглядеть иначе,
          // чем соседние контролы той же рейки.
          'flex min-h-11 w-full items-center justify-between gap-2 border border-borderColor bg-bgColor px-2 py-1 text-left text-textBaseSize transition-colors focus:border-textColor focus:outline-none sm:[@media(pointer:fine)]:min-h-8',
          disabled && 'opacity-60',
        )}
      >
        <span className='flex min-w-0 flex-1 items-center gap-1.5'>
          <AvatarStack names={draft} size={20} />
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              summary && 'normal-case',
              !summary && 'text-borderColor',
            )}
          >
            {summary || 'unassigned'}
          </span>
        </span>
        <span className={cn('shrink-0 text-textColor', open ? 'rotate-0' : 'rotate-180')}>
          <Arrow />
        </span>
      </Button>

      {open && (
        <div
          data-assignees-popup
          className='absolute left-0 right-0 top-full z-[var(--z-popover)] mt-px border border-borderColor bg-bgColor'
        >
          <Input
            ref={inputRef}
            type='text'
            value={query}
            aria-label='search people'
            data-assignees-search
            placeholder={isError ? 'people list failed to load' : 'type to search'}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setQuery(e.target.value);
              setActive(e.target.value.trim() ? 0 : -1);
            }}
            onKeyDown={onKeyDown}
            className='h-11 border-0 border-b px-3 py-1 focus:outline-none sm:[@media(pointer:fine)]:h-8'
          />
          <div
            ref={listRef}
            className='max-h-60 overflow-auto overscroll-contain py-1'
            role='listbox'
            aria-multiselectable
          >
            {shown.length === 0 && (
              // ПРОМАХ НАЗЫВАЕТ ЗАПРОС. Пустота читается как «список не загрузился», и человек
              // закрывает пикер вместо того, чтобы стереть одну букву.
              <div className='px-2 py-1 [overflow-wrap:anywhere]'>
                <Text size='micro' variant='label' component='span'>
                  {query ? `nothing matches “${query}”` : 'nobody to pick'}
                </Text>
              </div>
            )}
            {shown.map((name, i) => {
              const on = draft.includes(name);
              return (
                <Button
                  key={name}
                  type='button'
                  variant='default'
                  role='option'
                  aria-selected={on}
                  data-assignee-option={name}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => {
                    toggle(name);
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2.5 px-3 py-1 text-left leading-tight hover:bg-pageBg sm:[@media(pointer:fine)]:min-h-8',
                    i === active && 'bg-pageBg',
                  )}
                >
                  {/* Тот же квадрат с тонкой ✓, что у чеклиста; место занято и пустым — строки не
                      прыгают. Выбор пишется при закрытии: клик мимо или Esc, без своей «done»
                      (владелец 18.12). */}
                  <span
                    aria-hidden
                    className='flex size-4 shrink-0 items-center justify-center border border-textColor'
                  >
                    {on && <Glyph name='check' className='size-3.5' />}
                  </span>
                  <PersonAvatar handle={name} size={24} />
                  <Text component='span' className='min-w-0 normal-case [overflow-wrap:anywhere]'>
                    {personTag(who(name))}
                  </Text>
                </Button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
