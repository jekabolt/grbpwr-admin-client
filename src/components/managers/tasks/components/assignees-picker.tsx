import { LoadError } from 'components/shared/load-error';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { matchesPerson, personTag, usePeopleDirectory } from 'components/people/directory';
import { PersonAvatar } from 'components/people/person';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Arrow,
  Button,
  GenericPopover,
  Glyph,
  Input,
  Loader,
  Text,
  useListboxNavigation,
} from 'ui';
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
  const { data, isError, isLoading, refetch } = useAdmins();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string[]>(value);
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

  const admins = (data?.admins ?? []).filter(
    (a): a is typeof a & { username: string } => !!a.username,
  );
  const { who } = usePeopleDirectory();
  // Keep the original assignees visible until close. An account missing from
  // ListAdmins can be restored in this edit, but not assigned to a new task.
  const names = [
    ...new Set([...admins.map((a) => a.username), ...(open ? seenRef.current : value), ...draft]),
  ];
  const q = query.trim().toLowerCase();
  const shown = q ? names.filter((name) => matchesPerson(who(name), q)) : names;

  const navigation = useListboxNavigation(query, shown.length);
  const { active, setActive } = navigation;

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActive(-1);
    const next = draftRef.current;
    const seen = seenRef.current;
    // Ничего не изменилось — записи нет вовсе. Иначе каждое открытие-и-закрытие пикера было бы
    // полной заменой содержимого карточки.
    if (!sameList(next, seen)) onChange(next, seen);
  }, [onChange, setActive]);

  const toggle = (name: string) => {
    const original = seenRef.current;
    setDraft((cur) => {
      if (cur.includes(name)) return cur.filter((n) => n !== name);
      if (!original.includes(name)) return [...cur, name];
      // The first assignee is also the primary one. Undoing a toggle keeps
      // their position and must not write an otherwise unchanged task.
      return [
        ...original.filter((n) => n === name || cur.includes(n)),
        ...cur.filter((n) => !original.includes(n)),
      ];
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      navigation.move(e.key);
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
    <div data-assignees-picker>
      <GenericPopover
        noTail
        open={open}
        onOpenChange={(next) => {
          if (!next) return close();
          seenRef.current = value;
          setDraft(value);
          setOpen(true);
        }}
        triggerProps={{ asChild: true }}
        contentProps={{
          onOpenAutoFocus: (e) => {
            e.preventDefault();
            inputRef.current?.focus({ preventScroll: true });
          },
          onPointerMove: navigation.onPointerMove,
        }}
        className='w-72 max-w-[calc(100vw-1rem)] [&_[data-popover-scroll]]:max-h-[var(--radix-popper-available-height)] [&_[data-popover-scroll]]:p-0 [&_[data-popover-scroll]]:scroll-pt-11'
        openElement={
          <Button
            type='button'
            variant='default'
            aria-haspopup='listbox'
            aria-expanded={open}
            aria-label={label}
            data-assignees-trigger
            disabled={disabled}
            className={cn(
              // Та же коробка, что у Input, Select и Combobox: пикер не имеет права выглядеть иначе,
              // чем соседние контролы той же рейки.
              'ui-menu-row flex min-h-11 w-full items-center justify-between gap-2 border border-borderColor bg-bgColor px-2 py-1 text-left text-textBaseSize transition-colors focus:border-textColor focus:outline-none sm:[@media(pointer:fine)]:min-h-8',
              disabled && 'opacity-60',
            )}
          >
            <span className='flex min-w-0 flex-1 items-center gap-1.5'>
              <AvatarStack names={draft} size={20} />
              <span
                className={cn(
                  'min-w-0 flex-1 truncate',
                  summary && 'normal-case',
                  !summary && 'text-labelColor',
                )}
              >
                {summary || 'unassigned'}
              </span>
            </span>
            <span className={cn('shrink-0 text-textColor', open ? 'rotate-0' : 'rotate-180')}>
              <Arrow />
            </span>
          </Button>
        }
      >
        <div data-assignees-popup>
          <Input
            ref={inputRef}
            type='text'
            value={query}
            aria-label='search people'
            data-assignees-search
            {...navigation.inputProps}
            placeholder='search people'
            inputMode='search'
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setQuery(e.target.value);
              navigation.search(e.target.value);
            }}
            onKeyDown={onKeyDown}
            className='sticky top-0 z-[1] border-0 border-b px-3 py-1 focus:outline-none'
          />
          {isLoading && <Loader label='loading people' />}
          {isError && <LoadError subject='people' retry={refetch} />}
          <div {...navigation.listProps} className='py-1' role='listbox' aria-multiselectable>
            {!isLoading && !isError && shown.length === 0 && (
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
                  {...navigation.optionProps(i)}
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
      </GenericPopover>
    </div>
  );
}
