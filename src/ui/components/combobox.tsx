import { useListboxNavigation } from '../hooks/use-listbox-navigation';
import Input, { FIELD_FRAME, FIELD_HEIGHT } from './input';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from './button';
import Text from './text';
import { Arrow } from '../icons/arrow';

// КОМБОБОКС — ВЫБОР ПОИСКОМ, А НЕ СКАНИРОВАНИЕМ СПИСКА.
//
// Селект отвечает на вопрос «какой из ЭТИХ?» и перестаёт работать, когда «этих» больше двух
// десятков: человек уже знает своё слово, а список заставляет искать его глазами. Здесь наоборот:
// печатаешь слово — остаётся то, что ему отвечает; не печатаешь — листаешь подписанные группы.
//
// ПРОМАХ ПОИСКА ≠ ПУСТОЙ СПИСОК. Пустой ответ на запрос показывается СТРОКОЙ, называющей запрос, а
// не пустотой поповера: пустота читается как «список не загрузился», и человек закрывает пикер
// вместо того, чтобы стереть одну букву.
//
// ФИЛЬТР ЖИВЁТ СНАРУЖИ, И ЭТО ГРАНИЦА ПРИМИТИВА. Что чем находится (синонимы, стадии, ранжирование)
// — знание предметной области; примитив знает только про ввод, клавиши и отрисовку. Второй, свой,
// матчер внутри разошёлся бы с настоящим молча.
//
// СТРЕЛКИ И ENTER, А НЕ БУКВЫ. Клавиатурная навигация сравнивает `e.key` только со стрелками,
// Enter и Escape — они одинаковы на любой раскладке. Сравнение с БУКВОЙ здесь было бы мёртвым на
// русской раскладке (память «кириллица убивает e.key»), поэтому его нет ни одного.

// СТРОКА НЕСЁТ ТОЛЬКО ИМЯ И ЗНАЧЕНИЕ. Ни приписки справа, ни погашенного состояния здесь нет — и
// это решение, а не пробел: обе штуки стояли в первой версии и не понадобились ни одному из двух
// вызывающих мест, то есть остались бы непроверенным кодом. Понадобятся — войдут вместе со своей
// цитатой в пробе.
// Compact text keeps the shared field height.
export const SIZE_SM = 'py-0 text-micro [&_p]:text-micro [&_p]:leading-none';

export type ComboboxOption = { value: string; label: string };

export type ComboboxGroup = { key: string; label: string; options: ComboboxOption[] };

export function Combobox({
  name,
  valueLabel,
  placeholder,
  searchPlaceholder = 'type to search',
  filter,
  onSelect,
  readOnly,
  invalid,
  footer,
  className,
  size,
}: {
  name: string;
  /** Что стоит в триггере СЕЙЧАС. Пусто — плейсхолдер. Примитив значения не хранит. */
  valueLabel?: string;
  placeholder: string;
  searchPlaceholder?: string;
  /** Домен фильтрует сам: пустой запрос обязан вернуть ВСЁ, разложенное по группам. */
  filter: (query: string) => ComboboxGroup[];
  onSelect: (value: string) => void;
  readOnly?: boolean;
  invalid?: boolean;
  /** Подпись под списком: откуда список, чего в нём нет. Рисуется всегда, когда задана. */
  footer?: React.ReactNode;
  className?: string;
  /** 'sm' — the dense panel row: compact text at the shared field height. */
  size?: 'sm';
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // ПОДСВЕТКИ ПРИ ПУСТОМ ЗАПРОСЕ НЕТ (-1), И ЭТО ЗАЩИТА, А НЕ СТИЛЬ. Первая строка открытого
  // списка — не выбор человека: он ещё ничего не сказал. Enter, выбиравший её вслепую, был бы
  // способом ПОТЕРЯТЬ: у пикера работ первой строкой стоит «— no kind —», и рефлекторный Enter
  // сразу после открытия снимал бы вид — молча, потому что у пункта с тем же именем триггер не
  // меняется. Подсветка появляется от СЛОВА (набранный запрос подсвечивает первое совпадение —
  // «моско» + Enter работает), от СТРЕЛОК и от НАВЕДЕНИЯ; без них Enter не делает ничего.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const groups = useMemo(() => (open ? filter(query) : []), [open, query, filter]);
  // Плоский список строк — по нему ходят стрелки. Шапки групп в него не входят: клавиша,
  // остановившаяся на невыбираемой строке, читается как сломанная.
  const flat = useMemo(() => groups.flatMap((g) => g.options), [groups]);

  const navigation = useListboxNavigation(query, flat.length);
  const { active, setActive } = navigation;

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActive(-1);
  }, [setActive]);

  // Клик мимо закрывает. Слушатель вешается ТОЛЬКО пока поповер открыт: постоянный слушатель на
  // документе от каждого пикера формы — это сотня обработчиков на карточке со ста шагами.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  const popRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    // ПОПОВЕР ЗАЕЗЖАЕТ В ВИД САМ, И ЭТО НЕ УКРАШЕНИЕ. Он позиционируется абсолютно ВНУТРИ потока,
    // а не порталом, — значит прокручиваемый предок (тело модалки создания шага — `overflow-y-auto`)
    // его обрезает. Без этой строки список открывался бы за нижним краем: «строки нет» и «до
    // строки не докрутили» стали бы неразличимы для человека ровно так же, как они неразличимы
    // для пробы.
    popRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  const choose = (value: string) => {
    onSelect(value);
    close();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      navigation.move(e.key);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Без подсветки Enter молчит и список ОСТАЁТСЯ открытым: человек ещё не назвал строку, и
      // закрыться значило бы истолковать «ничего» как «передумал».
      const pick = active >= 0 ? flat[active] : undefined;
      if (pick) choose(pick.value);
    }
  };

  const indices = new Map(flat.map((option, i) => [option, i]));
  const activeValue = active >= 0 ? flat[active]?.value : undefined;

  return (
    <div
      ref={rootRef}
      onPointerMove={navigation.onPointerMove}
      className={cn('relative', className)}
      data-combobox={name}
    >
      <Button
        variant='surface'
        type='button'
        aria-haspopup='listbox'
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-label={placeholder}
        ref={triggerRef}
        data-combobox-trigger={name}
        disabled={readOnly}
        onClick={() => (open ? close() : setOpen(true))}
        className={cn(
          FIELD_FRAME,
          FIELD_HEIGHT,
          'ui-menu-row flex select-none items-center justify-between gap-2 text-left',
          readOnly && 'pointer-events-none cursor-default opacity-90',
          size === 'sm' && SIZE_SM,
        )}
      >
        <span
          className={cn('min-w-0 flex-1 truncate uppercase', !valueLabel && 'text-borderColor')}
        >
          {valueLabel || placeholder}
        </span>
        <span className={cn('shrink-0 text-textColor', open ? 'rotate-0' : 'rotate-180')}>
          <Arrow />
        </span>
      </Button>

      {open && (
        <div
          ref={popRef}
          className='absolute left-0 right-0 top-full z-[var(--z-popover)] mt-px border border-borderColor bg-bgColor'
        >
          <Input
            ref={inputRef}
            type='text'
            value={query}
            data-combobox-input={name}
            aria-label={searchPlaceholder}
            {...navigation.inputProps}
            placeholder={searchPlaceholder}
            onChange={(e) => {
              setQuery(e.target.value);
              // Слово подсвечивает первое совпадение — «набрал и Enter» остаётся одним жестом.
              // Стёртый запрос гасит подсветку: пустота — не слово.
              navigation.search(e.target.value);
            }}
            onKeyDown={onKeyDown}
            inputMode='search'
            className='border-0 border-b'
          />
          <div
            {...navigation.listProps}
            className='max-h-[min(17.5rem,45dvh)] overflow-auto overscroll-contain scroll-pt-6'
            role='listbox'
          >
            {groups.length === 0 && (
              // ПРОМАХ НАЗЫВАЕТ ЗАПРОС. «Ничего не найдено» без слова, по которому не нашлось,
              // не даёт понять, что искать надо иначе, — а искать здесь будут по-русски.
              <div className='px-2 py-1' data-combobox-empty={name}>
                <Text size='micro' variant='label' component='span'>
                  {query ? `nothing matches “${query}”` : 'nothing to pick'}
                </Text>
              </div>
            )}
            {groups.map((g) => (
              <div key={g.key} data-combobox-group={g.key}>
                <div className='sticky top-0 bg-bgColor px-2 pb-px pt-1'>
                  <Text
                    size='micro'
                    variant='label'
                    tracking='label'
                    component='span'
                    className='uppercase'
                  >
                    {g.label}
                  </Text>
                </div>
                {g.options.map((o) => (
                  <Button
                    variant='surface'
                    key={o.value}
                    type='button'
                    role='option'
                    aria-selected={o.value === activeValue}
                    data-combobox-option={o.value}
                    data-combobox-active={o.value === activeValue ? 'true' : undefined}
                    {...navigation.optionProps(indices.get(o)!)}
                    onClick={() => choose(o.value)}
                    className={cn(
                      'flex min-h-8 w-full items-center justify-between gap-2 px-2 py-1 text-left leading-tight',
                      o.value === activeValue && 'bg-pageBg',
                    )}
                  >
                    <Text
                      variant='uppercase'
                      component='span'
                      className='min-w-0 whitespace-normal [overflow-wrap:anywhere]'
                    >
                      {o.label}
                    </Text>
                  </Button>
                ))}
              </div>
            ))}
          </div>
          {footer && <div className='border-t border-borderColor px-2 py-px'>{footer}</div>}
        </div>
      )}
    </div>
  );
}

export default Combobox;
