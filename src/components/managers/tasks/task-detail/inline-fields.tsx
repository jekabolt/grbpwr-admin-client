import { wsLocal } from 'lib/workspace/storage';
import { format } from 'date-fns';
import { cn } from 'lib/utility';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DatePicker, Glyph, Text, Textarea } from 'ui';
import { DescriptionEditor } from '../components/description-editor';
import type { TaskMedia } from '../api/types';

/**
 * КОНТРОЛЫ ИНЛАЙН-ПРАВКИ СТРАНИЦЫ ЗАДАЧИ. Живут отдельным файлом только чтобы страница не
 * разбухла — своих правил у них нет, записывают все через `useInlineTaskPatch`.
 *
 * ОБЩЕЕ ПРАВИЛО ЖЕСТА, одно на все поля: сохраняет ЯВНОЕ действие (Enter, кнопка «save»),
 * отменяет Esc, а УХОД ФОКУСА не делает НИ ТОГО НИ ДРУГОГО. Сохранение по blur записывало бы
 * карточку от случайного клика мимо, а сброс по blur — терял бы набранное от того же клика; и
 * то и другое здесь дороже лишнего нажатия, потому что каждая запись — полная замена
 * содержимого карточки.
 *
 * Enter и Escape сравниваются по `e.key` СОЗНАТЕЛЬНО: они не буквы и на любой раскладке
 * приезжают одними и теми же именами. Правило «матчить по `e.code`» касается буквенных
 * ярлыков — у них на кириллице `e.key` перестаёт совпадать с латинской буквой.
 */

/** Подпись поля в рейке — тот же микро-капс, что у соседних фактов. */
export function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text size='micro' variant='label' tracking='label' component='span' className='uppercase'>
      {children}
    </Text>
  );
}

/** Обёртка «подпись сверху, контрол снизу» — тем же узором, что доска и колонка в рейке. */
export function InlineField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className='flex flex-col gap-1'>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </label>
  );
}

/**
 * ЗАГОЛОВОК: щелчок по нему превращает его в поле. Пустой заголовок не сохраняется — карточка
 * без имени неотличима в списке от любой другой такой же.
 */
export function InlineTitle({
  value,
  canWrite,
  saving,
  onSave,
}: {
  value: string;
  canWrite: boolean;
  saving: boolean;
  /**
   * `seen` — заголовок, каким человек его видел, НАЧИНАЯ править. Второй аргумент, а не
   * подразумеваемый: значение, взятое на момент сохранения, конфликт по этому же полю
   * пропускает (см. довод у `baseRef` ниже).
   *
   * Возвращает `true`, если запись прошла: только тогда поле закрывается.
   */
  onSave: (next: string, seen: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /**
   * ЧТО ЧЕЛОВЕК ВИДЕЛ, ОТКРЫВАЯ ПОЛЕ. Не то же самое, что `value` на момент нажатия «save»:
   * `value` живой, и `refetchOnWindowFocus` намеренно делает его освежение частым. Пока
   * открыт этот input, чужое переименование доезжает в кэш НЕЗАМЕТНО — на экране стоит моя
   * правка, а не серверный заголовок. Сверять с живым значением означало бы сверять чужую
   * правку саму с собой: конфликт не находится, и запись молча затирает её.
   */
  const baseRef = useRef(value);

  // Заново засеивается ТОЛЬКО при открытии: иначе фоновое перечитывание карточки затирало бы
  // набранное прямо под руками — ровно тот дефект, из-за которого правку когда-то унесли в модалку.
  useEffect(() => {
    if (editing) {
      setDraft(value);
      baseRef.current = value;
      // Фокус — в эффекте, а не autoFocus: поле появляется в уже смонтированном дереве.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  if (!editing) {
    return canWrite ? (
      <Button
        type='button'
        variant='default'
        onClick={() => setEditing(true)}
        aria-label='edit title'
        className='min-h-11 w-fit max-w-full text-left text-lg [overflow-wrap:anywhere] font-bold leading-tight underline decoration-transparent underline-offset-4 outline-none hover:decoration-borderColor sm:[@media(pointer:fine)]:min-h-0 sm:text-statBig'
      >
        {value}
      </Button>
    ) : (
      <h1 className='text-lg font-bold leading-tight [overflow-wrap:anywhere] sm:text-statBig'>
        {value}
      </h1>
    );
  }

  const commit = async () => {
    const next = draft.trim();
    if (!next || next === value) {
      setEditing(false);
      return;
    }
    // Отказ (чужая правка того же заголовка) ОСТАВЛЯЕТ поле открытым с набранным: закрыть его
    // значило бы наказать человека за чужую гонку потерей своего текста.
    if (await onSave(next, baseRef.current)) setEditing(false);
  };

  // ✓ × ВНУТРИ ПОЛЯ (макет Eh8Yy9ePxWcWArHYu8UdvW, вариант 2, владелец 17.12): правка занимает
  // ровно место заголовка — без строк под save/cancel, страница под ним не едет. Длинное название
  // переносится, как в чтении. Уход фокуса по-прежнему ничего не делает (правило выше).
  return (
    <div className='flex items-start gap-1 border border-textColor bg-bgColor py-1 pl-2 pr-1'>
      <Textarea
        ref={inputRef}
        name='inline-title'
        aria-label='task title'
        rows={1}
        spareLines={0}
        className='min-h-0 min-w-0 flex-1 border-0 bg-transparent px-0 py-1 text-lg [@media(pointer:coarse)]:min-h-11 font-bold leading-tight sm:text-statBig'
        value={draft}
        disabled={saving}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
          setDraft(e.target.value.replace(/\s*\n\s*/g, ' '))
        }
        onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            setEditing(false);
          }
        }}
      />
      {/* Тонкие значки Glyph, как в баре редактора (владелец 18.12: «не наш стиль значков»).
          Высота кнопки = первая строка поля (тот же кегль, 1lh + py-1 поля), поэтому значок стоит
          на линии текста; до 44px на телефоне цель добирает невидимый ::after. */}
      {(
        [
          ['save title', 'check', commit, !draft.trim()],
          ['cancel', 'close', () => setEditing(false), false],
        ] as const
      ).map(([label, glyph, onClick, off]) => (
        <Button
          key={glyph}
          type='button'
          variant='default'
          aria-label={label}
          data-inline-save={glyph === 'check' ? 'title' : undefined}
          loading={glyph === 'check' && saving}
          disabled={off}
          onClick={onClick}
          className="relative flex h-[calc(1lh+0.5rem)] w-8 shrink-0 items-center justify-center text-lg leading-tight after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] sm:text-statBig [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:after:inset-0"
        >
          <Glyph name={glyph} />
        </Button>
      ))}
    </div>
  );
}

/**
 * ЧЕРНОВИК ОПИСАНИЯ ПЕРЕЖИВАЕТ ПЕРЕЗАГРУЗКУ. Запрос, начатый при закрытии вкладки, браузер
 * вправе оборвать, поэтому каждый набранный символ сначала ложится в `localStorage`, а уходит
 * оттуда только после записи на сервер. При следующем открытии задачи черновик возвращается в
 * редактор, если описание на сервере всё ещё то, от которого он начинался.
 */
const DRAFT_KEY = (taskId: number) => `task-description-draft:${taskId}`;

export type DescriptionBackup = { draft: string; base: string };

export function readDescriptionBackup(taskId: number): DescriptionBackup | null {
  try {
    const raw = wsLocal.getItem(DRAFT_KEY(taskId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<DescriptionBackup>;
    return typeof v.draft === 'string' && typeof v.base === 'string'
      ? { draft: v.draft, base: v.base }
      : null;
  } catch {
    return null;
  }
}

export function clearDescriptionBackup(taskId: number) {
  try {
    wsLocal.removeItem(DRAFT_KEY(taskId));
  } catch {
    /* storage off — nothing to clear */
  }
}

function writeDescriptionBackup(taskId: number, backup: DescriptionBackup) {
  try {
    wsLocal.setItem(DRAFT_KEY(taskId), JSON.stringify(backup));
  } catch {
    /* storage full or off — the debounce save still runs */
  }
}

/**
 * СЕРВЕР ХРАНИТ ОПИСАНИЕ ОБРЕЗАННЫМ (`strings.TrimSpace` в бэкенде). Поэтому «то же ли это»
 * спрашивается по обрезанной форме, и «увиденным» после записи становится обрезанный текст:
 * иначе после первой записи с пробелом или переносом на краю каждая следующая проваливала бы
 * конфликт-проверку — увиденное «текст » против серверного «текст».
 */
const same = (a: string, b: string) => a.trim() === b.trim();

/** Пауза в наборе, после которой описание пишется само. */
const AUTOSAVE_MS = 1000;

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';
export const SAVE_WORD: Record<SaveState, string> = {
  idle: '',
  saving: 'saving…',
  saved: 'saved',
  failed: 'not saved',
};

/**
 * ОПИСАНИЕ: тот же `DescriptionEditor`, что в модалке правки, — иначе «правка описания» значила
 * бы разное в двух местах одного экрана.
 *
 * СОХРАНЯЕТСЯ САМО (задача доски «автосейв дескрипшна»): через секунду тишины, при закрытии
 * редактора, при уходе со страницы и при скрытии вкладки. Кнопок нет (владелец 16.12: «не должно
 * быть done… когда кликаешь в другую зону оно просто выходит из эдит мода»): клик вне редактора,
 * Esc или ⌘Enter дописывают хвост и закрывают. Клик в окне, выпадашке или меню, открытых из
 * редактора (они в портале, вне его коробки), наружным не считается.
 *
 * Конфликт-проверка прежняя: каждая запись несёт «увиденное» (`baseRef`), и после удачной записи
 * увиденным становится записанное. Поле во время записи НЕ замораживается — иначе каждая пауза
 * в наборе выбивала бы фокус.
 */
const PORTAL_UI =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
const OPEN_MODAL = '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

export function InlineDescription({
  taskId,
  value,
  initialDraft,
  onSave,
  isBusy,
  onClose,
  onStateChange,
  autoFocus = true,
}: {
  taskId: number;
  value: string;
  /** `false` — поле стоит пустым по умолчанию (описания нет) и ждёт, пока в него ткнут. */
  autoFocus?: boolean;
  /** Черновик, поднятый из `localStorage` после перезагрузки. */
  initialDraft?: string;
  /** `seen` — описание, от которого шла правка. `true` — записано. */
  onSave: (taskId: number, next: string, seen: string) => Promise<boolean>;
  /** Летит ли сейчас любая инлайн-запись карточки (засов один на всю карточку). */
  isBusy: () => boolean;
  onClose: () => void;
  /** Слово записи (`saved` / `saving…` / `not saved`) стоит в шапке блока, справа (владелец 18.12). */
  onStateChange?: (state: SaveState) => void;
}) {
  /**
   * ЧЕРНОВИК ЗАСЕИВАЕТСЯ ОДИН РАЗ — при открытии редактора — и НЕ пересаживается на новое
   * серверное значение: фоновое перечитывание не должно выдёргивать текст из-под рук.
   */
  const [draft, setDraft] = useState(initialDraft ?? value);
  const draftRef = useRef(initialDraft ?? value);
  const baseRef = useRef(value);
  const [state, setState] = useState<SaveState>('idle');
  const onStateRef = useRef(onStateChange);
  onStateRef.current = onStateChange;
  useEffect(() => onStateRef.current?.(state), [state]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflightRef = useRef<Promise<boolean> | null>(null);
  const onSaveRef = useRef(onSave);
  const isBusyRef = useRef(isBusy);
  useEffect(() => {
    onSaveRef.current = onSave;
    isBusyRef.current = isBusy;
  });

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timerRef.current);
    // Одна запись за раз: следующая ждёт свою предыдущую и пишет то, что набрано к её концу.
    for (let i = 0; inflightRef.current || isBusyRef.current(); i++) {
      if (inflightRef.current) await inflightRef.current;
      else if (i < 50) await new Promise((r) => setTimeout(r, 200));
      else break;
    }
    const next = draftRef.current;
    const seen = baseRef.current;
    if (same(next, seen)) {
      clearDescriptionBackup(taskId);
      return true;
    }
    setState('saving');
    const run = onSaveRef.current(taskId, next, seen).then((ok) => {
      if (ok) {
        baseRef.current = next.trim();
        if (same(draftRef.current, next)) clearDescriptionBackup(taskId);
      }
      setState(ok ? (same(draftRef.current, next) ? 'saved' : 'saving') : 'failed');
      return ok;
    });
    inflightRef.current = run;
    const ok = await run;
    inflightRef.current = null;
    // Набрали, пока летела запись, — дописать.
    if (ok && !same(draftRef.current, baseRef.current)) return flush();
    return ok;
  }, [taskId]);

  const change = (next: string) => {
    setDraft(next);
    draftRef.current = next;
    writeDescriptionBackup(taskId, { draft: next, base: baseRef.current });
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  };

  // Восстановленный черновик пишется сразу, не дожидаясь первой клавиши.
  useEffect(() => {
    if (initialDraft !== undefined && !same(initialDraft, value)) {
      timerRef.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Уход со страницы, скрытие вкладки, закрытие редактора — дописать хвост.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      if (!same(draftRef.current, baseRef.current)) void flush();
      else clearTimeout(timerRef.current);
    };
  }, [flush]);

  const boxRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const close = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const ok = await flush();
    closingRef.current = false;
    if (!ok) return;
    // Пустое описание остаётся полем и после закрытия — фокус уходит, бар прячется.
    const active = document.activeElement;
    if (active instanceof HTMLElement && boxRef.current?.contains(active)) active.blur();
    onClose();
  }, [flush, onClose]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || !target.isConnected || boxRef.current?.contains(target)) return;
      // Окна, выпадашки и меню живут в портале: клик в них (и по их подложке) — ещё правка.
      if (target.closest(PORTAL_UI) || document.querySelector(OPEN_MODAL)) return;
      void close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [close]);

  return (
    <div ref={boxRef}>
      <DescriptionEditor
        ariaLabel='task description'
        autoFocus={autoFocus}
        value={draft}
        onChange={change}
        onKeyDown={(e: KeyboardEvent) => {
          // Голый Enter — новая строка: поле многострочное. ⌘Enter и Esc — выйти из правки.
          if ((e.key === 'Enter' && (e.metaKey || e.ctrlKey)) || e.key === 'Escape') {
            e.preventDefault();
            void close();
          }
        }}
      />
    </div>
  );
}

/** Дата в рейке: тот же `DatePicker`, что в модалке; выбор пишет сразу. */
export function InlineDate({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string | undefined;
  disabled?: boolean;
  onChange: (next: string | undefined) => void;
}) {
  return (
    <InlineField label={label}>
      <div className='[&_button]:min-h-11 sm:[&_button]:min-h-0'>
        <DatePicker
          value={value ? new Date(value) : undefined}
          disabled={disabled}
          onChange={(d) => onChange(d ? d.toISOString() : undefined)}
        />
      </div>
    </InlineField>
  );
}

/**
 * ДАТА В РЯДУ ПОД ЗАГОЛОВКОМ (detail v2): «due · дата», просрочка — красной рамкой И словом
 * `overdue` (цвет не несёт состояние в одиночку). Тот же `DatePicker`; выбор пишет сразу.
 * Без права записи — та же рамка с текстом, без контрола.
 */
export function DueField({
  label,
  value,
  overdue,
  canWrite,
  disabled,
  onChange,
}: {
  label: string;
  value: string | undefined;
  overdue?: boolean;
  canWrite: boolean;
  disabled?: boolean;
  onChange: (next: string | undefined) => void;
}) {
  // ОДНА СТРОКА ОДНОГО РАЗМЕРА: подпись, дата, ×/▾ — всё 11px капсом, как соседние чипы. Просрочка
  // меняет саму подпись `due` → `overdue` (слово несёт состояние без цвета) и красит всю рамку.
  return (
    <div
      className={cn(
        'flex min-h-11 items-center gap-2 border border-borderColor bg-bgColor px-2.5 text-control uppercase leading-none tracking-label sm:[@media(pointer:fine)]:min-h-8',
        overdue && 'border-error text-error',
      )}
    >
      <Text
        size='control'
        component='span'
        className={cn('shrink-0 uppercase tracking-label', !overdue && 'text-labelColor')}
      >
        {overdue ? 'overdue' : label}
      </Text>
      {canWrite ? (
        <div className='min-w-0 [&>button]:min-h-11 sm:[&>button]:min-h-0'>
          <DatePicker
            compact
            value={value ? new Date(value) : undefined}
            disabled={disabled}
            placeholder='none'
            onChange={(d) => onChange(d ? d.toISOString() : undefined)}
          />
        </div>
      ) : (
        <Text
          size='control'
          component='span'
          className={cn('uppercase', !value && 'text-labelColor')}
        >
          {value ? format(new Date(value), 'd MMM yyyy') : 'none'}
        </Text>
      )}
    </div>
  );
}

/**
 * Дата строкой списка полей: только сам `DatePicker`, без подписи — подпись держит строка.
 */
export function RowDate({
  value,
  disabled,
  onChange,
}: {
  value: string | undefined;
  disabled?: boolean;
  onChange: (next: string | undefined) => void;
}) {
  return (
    <div className='w-full [&>button]:min-h-11 [&>button]:border-b-0 [&>button]:py-0 sm:[&>button]:min-h-8'>
      <DatePicker
        value={value ? new Date(value) : undefined}
        disabled={disabled}
        placeholder='none'
        onChange={(d) => onChange(d ? d.toISOString() : undefined)}
      />
    </div>
  );
}
