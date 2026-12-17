import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { useFilesWritable } from 'lib/stores/files-mode';
import { useSnackBarStore } from 'lib/stores/store';
// Адрес заметки НЕ собирается здесь: он живёт в `constants/routes` рядом с самим шаблоном
// маршрута. Второй сборщик того же адреса разошёлся бы с первым молча — маршрут остался бы
// рабочим, а ссылка «сохранить как отдельную заметку» вела бы в никуда.
import { notePath, ROUTES, SECTION } from 'constants/routes';
import {
  Button,
  CalloutBox,
  ConfirmationModal,
  Pill,
  Section,
  Text,
  Toolbar,
  ToolbarSpacer,
} from 'ui';
import { filesService } from '../api/filesService';
import { byteLength, NOTE_MAX_BYTES, notesService } from '../api/notesService';
import { failureText, isForbidden, isUnknownRoute } from '../api/rpc-error';
import { FailureText } from '../components/failure-text';
import { NoAccessState } from '../components/gallery-states';
import { filesKeys, invalidateFileViews, useLibraryFile } from '../hooks/useFiles';
import { formatBytes, formatWhenShort, stemOf } from '../utils/format';
import { MarkdownView } from './markdown-view';
import { NoteBlocksView } from './note-blocks-view';
import { NoteDiff } from './note-diff';
import { NoteEditor, type NoteCaret, type NoteEditorHandle } from './note-editor';
import { textOffsetAt } from './text-offset';
import { readNoteDraft, useNoteDraft } from './use-note-draft';
import { usePeopleDirectory } from 'components/people/directory';
import { WordDiffText, wordDiff } from 'components/shared/word-diff';

/**
 * ЭКРАН ЗАМЕТКИ (вариант md=v3 макета).
 *
 * Открывается ЧТЕНИЕМ во всю ширину вьюпорта, а не редактором в колонке: заметку в девяти
 * случаях из десяти открывают почитать. Правка включается по ⌘E, а выключается Esc или кликом
 * мимо (владелец 17.12); ⌘E в тексте — код строкой.
 *
 * ── ТРИ ВЕЩИ, РАДИ КОТОРЫХ ЭКРАН УСТРОЕН ИМЕННО ТАК ─────────────────────────────────────────
 *
 * 1. МОЛЧАЛИВОЙ ПЕРЕЗАПИСИ НЕ БЫВАЕТ. Сохранение едет с отпечатком той версии, ОТ КОТОРОЙ
 *    произошёл буфер. Разошёлся отпечаток — сервер отвечает конфликтом ДАННЫМИ (вместе с чужим
 *    текстом целиком), и человек получает выбор из трёх исходов, а не отказ.
 * 2. ЧУЖОЙ ОТПЕЧАТОК НЕ ПОДБИРАЕТСЯ АВТОМАТИЧЕСКИ. После конфликта база сравнения остаётся
 *    прежней: если бы клиент принял `current_sha256` за новую базу, следующее нажатие «save»
 *    прошло бы сравнение и стёрло чужую версию — то есть ровно то, от чего вся конструкция и
 *    защищает, но на один шаг позже. Записать поверх можно только явно, кнопкой с подтверждением.
 * 3. ЧТЕНИЕ ПОКАЗЫВАЕТ БУФЕР, А НЕ СОХРАНЁННЫЙ ТЕКСТ. Выход из правки не должен выглядеть как
 *    «мой текст пропал»: в чтении остаётся то, что набрано, и pill «not saved» вместе с
 *    кнопкой сохранения никуда не деваются.
 */

/** Ключ содержимого. Под общим префиксом `files`, чтобы разбор кэша раздела доставал и его. */
function noteContentKey(id: number) {
  return [...filesKeys.all, 'note-content', id] as const;
}

interface ConflictState {
  content: string;
  by: string;
  at: string;
}

/** Мак отличается тем, что в его текстовых полях живут emacs-привязки: ctrl+e там — «в конец
 * строки», ctrl+a — «в начало». Проверка платформы нужна ровно для того, чтобы не отнимать их. */
/** Окна, меню и выпадашки живут в портале: клик и Esc в них — ещё правка. */
const PORTAL_UI =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
const OPEN_MODAL = '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);

/**
 * Живое текстовое поле — то, у которого своя работа с клавишами.
 *
 * `input` НЕ РАВЕН «полю ввода текста»: флажок, радиокнопка, ползунок и выбор файла — это тоже
 * `input`, и своего «выделить всё» у них нет. Считая их полями, экран отдавал бы им ⌘A, то есть
 * возвращал бы выделение всей страницы при фокусе на флажке.
 */
const NON_TEXT_INPUT = new Set([
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
  'button',
  'submit',
  'reset',
  'image',
]);

function isTextField(node: EventTarget | null): boolean {
  const el = node as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  if (tag === 'input')
    return !NON_TEXT_INPUT.has(((el as HTMLInputElement).type || 'text').toLowerCase());
  return el.isContentEditable === true;
}

export function NotePage() {
  const { who } = usePeopleDirectory();
  const { id: rawId } = useParams<{ id: string }>();
  const id = Number(rawId);
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const { canRead, canWrite, resolved } = usePermissions();

  const mayRead = !resolved || canRead(SECTION.files);
  const writable = useFilesWritable(canWrite(SECTION.files));

  const fileQuery = useLibraryFile(Number.isFinite(id) && id > 0 ? id : undefined);
  const file = fileQuery.data?.file;

  const contentQuery = useQuery({
    queryKey: noteContentKey(id),
    queryFn: () => notesService.getContent(id),
    enabled: Number.isFinite(id) && id > 0 && mayRead,
    // Текст заметки — не presigned-ссылка, протухать ему нечем; перечитывать его на каждом
    // возврате на вкладку значило бы гонять сотни килобайт ради текста, который меняется руками.
    staleTime: 5 * 60 * 1000,
  });

  /* ── буфер ────────────────────────────────────────────────────────────────────────────── */

  const [value, setValue] = useState('');
  const [name, setName] = useState('');
  /** Текст, лежащий на сервере: по нему считается «не сохранено». */
  const [serverContent, setServerContent] = useState('');
  /** Отпечаток версии, от которой произошёл буфер, — база сравнения при записи. */
  const [base, setBase] = useState('');
  const [editing, setEditing] = useState(false);
  /**
   * ТЕЛЕФОН: правка — по блокам (`note-blocks-view.tsx`), сырое поле — по «•••» → edit as text.
   * Флаг живёт до выхода из правки: следующий «edit» снова открывает блоки.
   */
  const phone = useMediaQuery(PHONE_QUERY);
  const [asText, setAsText] = useState(false);
  /** Перенос строк — один переключатель на поле заметки и на лист блока. */
  const [wrapLines, setWrapLines] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  /** Спрос перед тем, как черновик заменит уже набранное. См. `restoreDraft`. */
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [savingSeparate, setSavingSeparate] = useState(false);
  const editorRef = useRef<NoteEditorHandle | null>(null);
  /** Где стояла каретка на выходе из правки: Esc и обратный ⌘E обязаны вернуть туда же, а не
   * в начало заметки. Живёт здесь, а не в редакторе: редактор на это время размонтирован. */
  const caretRef = useRef<NoteCaret | null>(null);

  const draft = useNoteDraft(Number.isFinite(id) && id > 0 ? id : undefined);
  const [draftOffer, setDraftOffer] = useState<{
    content: string;
    base: string;
    at: number;
  } | null>(null);

  /** Буфер разошёлся с тем, что лежит на сервере. Стоит ВЫШЕ засева намеренно: засев про него
   * спрашивает, и порядок объявления здесь — часть смысла, а не оформление. */
  const contentDirty = value !== serverContent;

  /**
   * Засев буфера прочитанным текстом.
   *
   * ПЕРВЫЙ РАЗ — полный: текст, отпечаток, сброс правки и конфликта, разбор черновика.
   *
   * ДАЛЬШЕ — ТОЛЬКО ПО ЧИСТОМУ БУФЕРУ. Набранное фоновое перечитывание переписывать не имеет
   * права, и раньше здесь стоял глухой запрет на второй засев вообще. Цена оказалась выше:
   * кнопка «re-read» в баннере отказа гасила баннер, но текст на экране навсегда оставался
   * прошлой версией, а `base` — прошлым отпечатком, и следующее сохранение уезжало в конфликт
   * на ровном месте. Поэтому запрет сужен до трёх случаев, где переписывать действительно
   * нечего: буфер разошёлся с сервером, на экране конфликт, на экране предложение черновика.
   */
  const seededRef = useRef<number | null>(null);
  const offerPendingRef = useRef(false);
  useEffect(() => {
    const loaded = contentQuery.data;
    if (!loaded || !Number.isFinite(id)) return;
    const text = loaded.content ?? '';
    const fresh = loaded.sha256 ?? '';

    if (seededRef.current === id) {
      if (contentDirty || conflict || draftOffer) return;
      if (text === serverContent && fresh === base) return;
      // Чистый буфер равен серверному тексту, поэтому потерять здесь нечего: меняется ровно
      // то же, что увидел бы читатель, и вместе с текстом обновляется база сравнения.
      setValue(text);
      setServerContent(text);
      setBase(fresh);
      return;
    }

    seededRef.current = id;
    caretRef.current = null;
    setAsText(false);
    setValue(text);
    setServerContent(text);
    setBase(fresh);
    setEditing(false);
    setConflict(null);
    setShowDiff(false);

    // ЧЕРНОВИК НЕ ПОДСТАВЛЯЕТСЯ МОЛЧА. Он может быть старше того, что за это время сохранил
    // кто-то другой, и тихая подстановка превратила бы «я вернулся на вкладку» в откат чужой
    // работы. Совпал с сервером — восстанавливать нечего, ключ просто убирается.
    //
    // Читается ЗДЕСЬ И СИНХРОННО, а не из состояния хука: при переходе между двумя заметками
    // без размонтирования состояние долетело бы только следующим рендером, и этот эффект принял
    // бы чужой (пустой) снимок за «черновика нет» — а следующий эффект стёр бы ключ новой
    // заметки, ни разу его не показав.
    const offer = readNoteDraft(id);
    if (offer && offer.content !== text) {
      // Правка «сразу» в этом же проходе ещё видит старое `draftOffer` (null) — флаг держит её.
      offerPendingRef.current = true;
      setDraftOffer(offer);
    } else {
      // Предложение от ПРОШЛОЙ заметки обязано уйти вместе с ней: без этого баннер про
      // «несохранённый черновик» переезжал бы на соседнюю заметку и предлагал бы влить в неё
      // чужой текст.
      setDraftOffer(null);
      if (offer) draft.clear();
    }
  }, [base, conflict, contentDirty, contentQuery.data, draft, draftOffer, id, serverContent]);

  /** СРАЗУ В ПРАВКЕ (владелец 17.12): на страницу заметки приходят править — «open» из
   * модалки просмотра, читают там же, в модалке. Один раз на заметку, после засева текста. */
  const autoEditRef = useRef<number | null>(null);
  useEffect(() => {
    if (draftOffer) return;
    if (offerPendingRef.current) {
      offerPendingRef.current = false;
      return;
    }
    if (!writable || seededRef.current !== id || autoEditRef.current === id) return;
    autoEditRef.current = id;
    setEditing(true);
  }, [contentQuery.data, draftOffer, id, writable]);

  /**
   * Имя правится в режиме правки и уезжает обычным UpdateLibraryFile.
   *
   * ЧУЖОЕ ПЕРЕИМЕНОВАНИЕ ПОДХВАТЫВАЕТСЯ, ПОКА СВОЁ ИМЯ НЕ ТРОГАЛИ. Пока засев был однократным,
   * переименование коллеги превращалось в дефект на ровном месте: карточка перечитывалась,
   * `file.fileName` становился новым, поле оставалось старым — и от этого САМА зажигалась
   * плашка «not saved», а следующее сохранение молча возвращало старое имя. Нового человек
   * не видел вообще.
   *
   * Если своё имя УЖЕ правили, серверное не подставляется (это стёрло бы набранное), но и
   * молчать нельзя — расхождение показывается баннером `renamedElsewhere`.
   */
  const nameSeededRef = useRef<number | null>(null);
  /** Имя, которое сервер показывал в прошлый раз: по нему видно, трогали ли поле руками. */
  const serverNameRef = useRef('');
  const [renamedElsewhere, setRenamedElsewhere] = useState('');
  useEffect(() => {
    if (!file?.id) return;
    const server = file.fileName ?? '';
    if (nameSeededRef.current !== file.id) {
      nameSeededRef.current = file.id;
      serverNameRef.current = server;
      setRenamedElsewhere('');
      setName(server);
      return;
    }
    if (server === serverNameRef.current) return;
    const untouched = name === serverNameRef.current;
    serverNameRef.current = server;
    if (untouched) setName(server);
    // Серверное имя сравнялось с полем — значит это ПРИЕХАЛО НАШЕ ЖЕ сохранение, а не чужая
    // правка. Без этой ветки баннер зажигался бы после собственного переименования и говорил
    // про коллегу, которого не было.
    else setRenamedElsewhere(server === name.trim() ? '' : server);
  }, [file, name]);

  const nameDirty = !!file && name.trim() !== (file.fileName ?? '') && !!name.trim();
  const dirty = contentDirty || nameDirty;

  const bytes = useMemo(() => byteLength(value), [value]);
  const tooBig = bytes > NOTE_MAX_BYTES;

  // Черновик пишется по мере набора и снимается, как только буфер сравнялся с сервером.
  //
  // ПОКА ПРЕДЛОЖЕНИЕ ВОССТАНОВИТЬ НЕ ЗАКРЫТО — НЕ СНИМАЕТСЯ. Сразу после открытия буфер равен
  // серверному тексту, то есть «не грязный», и без этой оговорки экран стирал бы черновик в тот
  // же миг, когда предлагает его восстановить: ответить на предложение человек ещё не успел, а
  // перезагрузка вкладки уже не нашла бы ничего.
  useEffect(() => {
    if (!Number.isFinite(id) || seededRef.current !== id) return;
    if (contentDirty) draft.write(value, base);
    else if (!draftOffer) draft.clear();
  }, [base, contentDirty, draft, draftOffer, id, value]);

  /* ── сохранение ───────────────────────────────────────────────────────────────────────── */

  const save = useCallback(
    /** `true` — записано всё, что было грязным; `false` — отказ, конфликт или ошибка. По нему
     * «save» в окне выхода из правки решает, уходить ли из правки. */
    async (force: boolean): Promise<boolean> => {
      if (!file?.id || saving) return false;
      // Право проверяется ЗДЕСЬ, а не только на кнопках. Баннер конфликта живёт и в чтении, и
      // переживает Esc: без этой строки «всё равно записать поверх» оставался бы нажимаемым
      // после того, как раздел переключили в режим чтения, — обход заморозки писателей.
      if (!writable) return false;
      if (tooBig) {
        showMessage(
          `the note weighs ${formatBytes(bytes)} against a limit of ${formatBytes(NOTE_MAX_BYTES)} — the server won't take one like that`,
          'error',
        );
        return false;
      }
      setSaving(true);
      try {
        if (contentDirty || force) {
          const res = await notesService.saveContent({
            fileId: file.id,
            content: value,
            baseSha256: base,
            force,
          });
          if (res.conflict) {
            // НИЧЕГО НЕ ЗАПИСАНО. Чужой текст приезжает целиком — второго запроса не нужно, и
            // база сравнения СОЗНАТЕЛЬНО остаётся прежней (см. шапку файла, пункт 2).
            setConflict({
              content: res.currentContent ?? '',
              by: res.lastEditedBy ?? '',
              at: res.lastEditedAt ?? '',
            });
            return false;
          }
          setServerContent(value);
          setBase(res.currentSha256 ?? '');
          setConflict(null);
          setShowDiff(false);
          draft.clear();
          setSavedLabel(
            new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          );
          qc.setQueryData(noteContentKey(file.id), {
            ...(contentQuery.data ?? {}),
            content: value,
            sha256: res.currentSha256,
          });
        }
        if (nameDirty) {
          // Темы уезжают СВЕЖИЕ, а не пустые и не из кэша: UpdateLibraryFile заменяет набор
          // целиком, пустой список снял бы с заметки все ярлыки заодно с переименованием, а
          // кэш файла живёт 30 минут — за это время коллега успевает повесить свой ярлык, и
          // переименование сняло бы его молча, без всякого экрана конфликта. Поэтому файл
          // перечитывается вплотную к записи.
          const fresh = await fileQuery.refetch();
          const topics = fresh.data?.file?.topics ?? file.topics ?? [];
          await filesService.updateFile({
            id: file.id,
            fileName: name.trim(),
            topicIds: topics.map((t) => t.id ?? 0).filter(Boolean),
            newTopics: [],
          });
        }
        // ОДНОЙ ФУНКЦИЕЙ НА ВЕСЬ РАЗДЕЛ, а не двумя ключами поимённо. Поимённый список
        // накрывал карточку файла и сетку — и проходил мимо витрины открытого
        // (`['files','shared',…]`, staleTime 30 минут: до получаса со старым именем на экране,
        // который существует, чтобы показывать правду о выложенном наружу) и мимо всего дерева
        // задач, откуда рисуется плитка этой же заметки во вложениях карточки. `invalidateFileViews`
        // знает про оба корня и уже используется тремя другими мутациями раздела.
        invalidateFileViews(qc);
        return true;
      } catch (e) {
        showMessage(failureText(e, "couldn't save the note"), 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [
      base,
      bytes,
      contentDirty,
      contentQuery.data,
      draft,
      file,
      fileQuery,
      name,
      nameDirty,
      qc,
      saving,
      showMessage,
      tooBig,
      value,
      writable,
    ],
  );

  /** «save as a separate note»: ваш буфер уезжает НОВЫМ файлом, чужая версия остаётся
   * на месте. Единственный исход конфликта, в котором не теряет никто. */
  const saveSeparately = useCallback(async () => {
    if (!file?.id || savingSeparate || !writable) return;
    if (tooBig) {
      // Тот же потолок, что и у обычной записи: исход «где не теряет никто» не должен быть
      // единственным, который выясняет свой отказ дольше всех — уже отправив 512 КиБ.
      showMessage(
        `the note weighs ${formatBytes(bytes)} against a limit of ${formatBytes(NOTE_MAX_BYTES)} — the server won't take one like that`,
        'error',
      );
      return;
    }
    setSavingSeparate(true);
    try {
      const copyName = `${stemOf(name || file.fileName || 'note')} — my version`.slice(0, 240);
      const res = await notesService.createNote({
        fileName: copyName,
        topicIds: (file.topics ?? []).map((t) => t.id ?? 0).filter(Boolean),
        newTopics: [],
        content: value,
      });
      draft.clear();
      // Новая заметка — это новый файл библиотеки: он обязан появиться и на витрине, и во
      // вложениях, а не только в сетке. Тот же довод, что у обычного сохранения.
      invalidateFileViews(qc);
      const newId = res.file?.id;
      showMessage('your version is saved as a separate note', 'success');
      if (newId) navigate(notePath(newId));
    } catch (e) {
      showMessage(failureText(e, "couldn't create a separate note"), 'error');
    } finally {
      setSavingSeparate(false);
    }
  }, [
    bytes,
    draft,
    file,
    name,
    navigate,
    qc,
    savingSeparate,
    showMessage,
    tooBig,
    value,
    writable,
  ]);

  /* ── горячие клавиши ──────────────────────────────────────────────────────────────────── */

  // `!!file?.id` — не украшение: запись идёт ПО НОМЕРУ ФАЙЛА, и без прочитанной карточки
  // `save` выходит первой же строкой. Пока этого условия не было, кнопка «save» оставалась
  // активной и на нажатие не делала ничего и молча — замерено: ноль запросов, ноль сообщений.
  const canSave = dirty && !tooBig && writable && !!file?.id;

  /** Выход из правки. Снимает каретку ДО размонтирования редактора — иначе снимать её будет не с
   * чего, и возврат по ⌘E ставил бы её в начало заметки. */
  const exitEdit = useCallback(() => {
    caretRef.current = editorRef.current?.caret() ?? caretRef.current;
    setEditing(false);
    setAsText(false);
  }, []);

  /**
   * ВЫХОД С НЕСОХРАНЁННЫМ СПРАШИВАЕТ: save / discard / cancel. Сохранение ручное (решение
   * владельца 2026-10-19), и раньше выход молча оставлял набранное висеть «not saved» в чтении —
   * на телефоне «done» читается как «готово, записано», а не записано ничего. Без правок —
   * выходим сразу. Так теперь только телефонный «done»; Esc, клик мимо и ⌘E выходят сразу
   * (владелец 17.12): буфер и черновик остаются, метка «not saved» — до ⌘S.
   */
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveEdit = useCallback(() => {
    if (dirty) setConfirmLeave(true);
    else exitEdit();
  }, [dirty, exitEdit]);

  const saveAndLeave = useCallback(async () => {
    const ok = await save(false);
    setConfirmLeave(false);
    // Конфликт или ошибка — остаёмся в правке: баннер конфликта стоит над полем.
    if (ok) exitEdit();
  }, [exitEdit, save]);

  /** НАЗАД — В МОДАЛКУ ПРОСМОТРА (владелец 17.12): туда, откуда открыли (`state.back` ставит
   * «open» модалки), иначе — модалка этого файла поверх библиотеки. Несохранённое не теряется:
   * черновик дописывается при уходе со страницы. */
  const goBack = useCallback(() => {
    const back = (location.state as { back?: unknown } | null)?.back;
    navigate(typeof back === 'string' && back ? back : `${ROUTES.files}/${id}`, {
      replace: true,
    });
  }, [id, location.state, navigate]);

  /** SAVE СОХРАНЯЕТ И ВОЗВРАЩАЕТ ТУДА ЖЕ. */
  const saveAndReturn = useCallback(async () => {
    if (await save(false)) goBack();
  }, [goBack, save]);

  /** «discard»: буфер и имя — к тому, что лежит на сервере, и выход. Черновик снимет эффект
   * черновика сам: буфер сравнялся с сервером. */
  const discardAndLeave = useCallback(() => {
    setValue(serverContent);
    setName(file?.fileName ?? '');
    if (conflict) {
      // Спорить больше не о чем: своего текста нет, а чужой — перечитать.
      setConflict(null);
      setShowDiff(false);
      void contentQuery.refetch();
    }
    setConfirmLeave(false);
    exitEdit();
  }, [conflict, contentQuery, exitEdit, file, serverContent]);

  /**
   * Подставить черновик в поле.
   *
   * ПО ЧИСТОМУ БУФЕРУ — СРАЗУ, ПО НАБРАННОМУ — ТОЛЬКО С ПОДТВЕРЖДЕНИЕМ. Кнопка работала молча и
   * тогда, когда человек, не ответив баннеру, уже начал печатать: набранное подменялось
   * вчерашним черновиком без следа. Вернуть его было нечем — ⌘Z буфер react не отменяет, а в
   * localStorage к тому времени лежал уже новый текст (черновик пишется по мере набора).
   */
  const restoreDraft = useCallback(() => {
    if (!draftOffer) return;
    setValue(draftOffer.content);
    // База берётся ИЗ ЧЕРНОВИКА, а не с сервера: черновик произошёл от той версии, и подставить
    // свежий отпечаток значило бы пройти сравнение под чужой правкой.
    setBase(draftOffer.base);
    setDraftOffer(null);
    setConfirmRestore(false);
    setEditing(true);
  }, [draftOffer]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // ── ⌘A ВЫДЕЛЯЕТ ДОКУМЕНТ, А НЕ СТРАНИЦУ ─────────────────────────────────────────────
      //
      // Просьба владельца: «когда нажимаешь cmd + a в md файле, чтобы выделялся только текст
      // маркдауна, а не весь сайт». Браузерное «выделить всё» вне поля берёт документ целиком —
      // меню, шапку, кнопки, — и скопированное приходится чистить руками.
      //
      // В ПОЛЕ ВВОДА — РОДНОЕ ПОВЕДЕНИЕ: в поле правки ⌘A и так выделяет ровно текст разметки, а
      // в поле имени — имя. В ДИАЛОГЕ — тоже родное: его содержимое не документ заметки.
      // Вне поля выделяется ТО, ЧТО ЧИТАЮТ: в чтении — отрисованный документ, в правке —
      // панель показа рядом с полем. Поле правки при этом НЕ получает фокус и не выделяется:
      // выделенный целиком текст в поле стирается первой же случайной клавишей, а человек,
      // щёлкнувший мимо поля, не ждёт, что следующая буква заменит всю заметку.
      //
      // Модификатор — по системе: на маке ⌘ (Ctrl+A там ничего не выделяет), на прочих Ctrl.
      // `code` рядом с `key` — та же русская раскладка, что у ⌘S: физическая A приходит «ф».
      if (
        (IS_MAC ? e.metaKey : e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.code === 'KeyA' || e.key.toLowerCase() === 'a')
      ) {
        if (isTextField(e.target)) return;
        /**
         * СЛОЙ ПОВЕРХ СТРАНИЦЫ ВЫДЕЛЯЕТ СЕБЯ, А НЕ ЗАМЕТКУ ПОД НИМ И НЕ ВЕСЬ САЙТ.
         *
         * Диалог, меню и выпадающий список — такие же отдельные слои, и «выделить всё» при
         * фокусе на их кнопке относится к ним. Отдать жест браузеру здесь нельзя: он выделит
         * документ целиком, вместе с меню сайта, — ровно то, на что жаловался владелец.
         */
        const layer = (e.target as HTMLElement | null)?.closest?.(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"]',
        );
        e.preventDefault();
        const doc = layer ?? document.querySelector('[data-note-document]');
        // ПУСТАЯ ЗАМЕТКА — ВЫДЕЛЯТЬ НЕЧЕГО, и это не повод отдавать жест браузеру: он выделил бы
        // ровно то, на что жаловался владелец, — меню, шапку и кнопки.
        if (!doc) {
          window.getSelection()?.removeAllRanges();
          return;
        }
        const range = document.createRange();
        range.selectNodeContents(doc);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }

      // ⌘A СТОИТ ВЫШЕ ЭТОГО ВЫХОДА СОЗНАТЕЛЬНО. Выход глушит ⌘S и ⌘E, пока открыто
      // подтверждение, — и это верно: записывать и выходить из правки в этот момент нечего.
      // Но «выделить всё» при открытом подтверждении остаётся законным жестом, и отданное
      // браузеру оно снова выделяло бы всю страницу — ровно ту жалобу, ради которой всё это.
      if (confirmOverwrite || confirmRestore || confirmLeave) return;
      const mod = e.metaKey || e.ctrlKey;

      // `code`, а не только `key`: на русской раскладке физическая S приходит как «ы», а E как
      // «у». По одному `key` ⌘S проваливался бы мимо — и открывался бы НАТИВНЫЙ диалог
      // сохранения страницы браузером, то есть ровно то, что здесь и перехватывается.
      if (mod && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
        e.preventDefault();
        if (!canSave || saving) return;
        void saveAndReturn();
        return;
      }
      if (mod && (e.code === 'KeyE' || e.key.toLowerCase() === 'e')) {
        // CTRL+E ВНУТРИ ПОЛЯ НА МАКЕ — ЧУЖАЯ КЛАВИША. Там это штатное «в конец строки» (emacs-
        // привязки живут во всех текстовых полях системы), и перехват выбрасывал человека из
        // правки посреди набора. ⌘E остаётся везде; на прочих системах Ctrl+E остаётся тоже —
        // там он ничего не значит.
        if (IS_MAC && e.ctrlKey && !e.metaKey && isTextField(e.target)) return;
        // В тексте ⌘E — код строкой (клавиша Tiptap): редактор забрал её себе.
        if (e.defaultPrevented) return;
        if (!writable) return;
        e.preventDefault();
        if (editing) exitEdit();
        else setEditing(true);
        return;
      }
      // ── ESC ВЫХОДИТ ИЗ ПРАВКИ, КАК В ОПИСАНИИ ЗАДАЧИ (владелец 17.12) ────────────────────
      //
      // Несохранённое остаётся в буфере и черновике, метка «not saved» — до ⌘S. Прежняя жалоба
      // («esc из модалки выкидывает из правки») закрыта гейтом: Esc из диалога, меню, выпадашки,
      // окна ссылки или упоминаний (их забирает редактор — `defaultPrevented`) — их, не наш.
      if (e.key === 'Escape' && editing && !e.defaultPrevented) {
        const from = e.target as HTMLElement | null;
        if (from?.closest?.(PORTAL_UI) || document.querySelector(OPEN_MODAL)) return;
        exitEdit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canSave,
    confirmLeave,
    confirmOverwrite,
    confirmRestore,
    editing,
    exitEdit,
    leaveEdit,
    save,
    saveAndReturn,
    saving,
    writable,
  ]);

  /** Клик мимо правки — выход, как в описании задачи. Телефонный слой блоков — свой экран. */
  const editBoxRef = useRef<HTMLDivElement>(null);
  const blocksLayer = editing && phone && !asText;
  useEffect(() => {
    if (!editing || blocksLayer) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || !target.isConnected || editBoxRef.current?.contains(target)) return;
      if (target.closest(PORTAL_UI) || document.querySelector(OPEN_MODAL)) return;
      exitEdit();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [blocksLayer, editing, exitEdit]);

  /** Знак текста под двойным щелчком (здесь или в модалке просмотра, `state.caretText`):
   * правка открывается с кареткой там, куда щёлкнули. Один раз. */
  const clickTextRef = useRef<number | null>(
    (() => {
      const at = (location.state as { caretText?: unknown } | null)?.caretText;
      return typeof at === 'number' ? at : null;
    })(),
  );
  useEffect(() => {
    if (!editing) return;
    const at = clickTextRef.current;
    clickTextRef.current = null;
    // По прямой ссылке редактор ещё не создан, когда правка уже включена: фокус повторяется по
    // кадрам, пока каретка не встанет в текст (иначе «сразу правка» без каретки).
    let frame = 0;
    let tries = 0;
    const place = () => {
      if (at !== null) editorRef.current?.focusAtText(at);
      else editorRef.current?.focus(caretRef.current);
      const inText = (document.activeElement as HTMLElement | null)?.isContentEditable;
      if (!inText && ++tries < 60) frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [editing]);

  // Из блоков в сырое поле — фокус в поле: человек пришёл туда писать.
  useEffect(() => {
    if (asText) editorRef.current?.focus();
  }, [asText]);

  /* ── отказы ───────────────────────────────────────────────────────────────────────────── */

  /** Кто сохранял заметку после черновика — по журналу сохранений, старые первыми. Пока журнал
   * пуст (сохраняли до него) — последний сохранивший, если он сохранял позже черновика. */
  const savesQuery = useQuery({
    queryKey: ['files', 'note-saves', id, draftOffer?.at ?? 0],
    queryFn: () => notesService.listSaves(id, draftOffer?.at ?? 0),
    enabled: !!draftOffer && Number.isFinite(id) && id > 0,
    staleTime: 0,
  });
  const savesAfterDraft = useMemo(() => {
    if (!draftOffer) return [];
    const logged = (savesQuery.data?.saves ?? [])
      .filter((v) => v.author && v.savedAt)
      .map((v) => ({ author: v.author ?? '', at: v.savedAt ?? '' }))
      .reverse();
    if (logged.length) return logged;
    const at = file?.contentUpdatedAt;
    const by = file?.contentUpdatedBy;
    if (!at || !by || new Date(at).getTime() <= draftOffer.at) return [];
    return [{ author: by, at }];
  }, [draftOffer, file?.contentUpdatedAt, file?.contentUpdatedBy, savesQuery.data]);
  const draftDiff = useMemo(
    () => (draftOffer ? wordDiff(serverContent, draftOffer.content) : []),
    [draftOffer, serverContent],
  );

  if (!mayRead) return <NoAccessState />;

  if (!Number.isFinite(id) || id <= 0) {
    return (
      <PageShell>
        <CalloutBox tone='error' className='bg-bgColor'>
          <Text size='micro'>there is no such note address — a file number must stand in it</Text>
        </CalloutBox>
      </PageShell>
    );
  }

  if (contentQuery.isLoading || fileQuery.isLoading) {
    return (
      <PageShell>
        <Toolbar>
          <Text size='micro' variant='label'>
            opening the note…
          </Text>
        </Toolbar>
      </PageShell>
    );
  }

  // ЭКРАН ОТКАЗА — ТОЛЬКО ДО ЗАСЕВА. После того как текст один раз приехал, провалившееся
  // фоновое перечитывание (а его запускает даже собственная инвалидация после «save as a
  // separate note») в react-query ставит статус `error` при живых данных — и человек
  // вместо своего редактора с набранным текстом увидел бы «this note doesn't exist». Текст остался бы
  // в черновике, но с экрана исчез бы, а очевидного пути назад нет.
  if (contentQuery.isError && seededRef.current !== id) {
    const e = contentQuery.error;
    return (
      <PageShell>
        <CalloutBox tone='error' className='bg-bgColor'>
          <div className='space-y-1.5'>
            <Text size='micro'>
              {isForbidden(e) ? (
                'this note is not shown to you — the files:read right or access to the file itself is needed'
              ) : isUnknownRoute(e) ? (
                // 404 значит и «файла нет», и «шлюз такого не знает»: на стенде без выката
                // Ф8 это второе. Различить их клиент не может и не притворяется.
                "this note doesn't exist: either the file is deleted, or the backend with notes is not rolled out to this deployment yet"
              ) : (
                <FailureText e={e} fallback="the note didn't open" />
              )}
            </Text>
            <div className='flex gap-1.5'>
              <Button size='sm' variant='secondary' onClick={() => contentQuery.refetch()}>
                retry
              </Button>
              <Button asChild size='sm' variant='secondary'>
                <Link to={`${ROUTES.files}/${id}`}>open the file card</Link>
              </Button>
            </div>
          </div>
        </CalloutBox>
      </PageShell>
    );
  }

  /* ── шапка чтения ─────────────────────────────────────────────────────────────────────── */

  const editedBy = file?.contentUpdatedBy ? who(file.contentUpdatedBy).label : '';
  const editedAt = formatWhenShort(file?.contentUpdatedAt ?? undefined);
  const meta = editedBy
    ? `edited by ${editedBy}${editedAt ? ` · ${editedAt}` : ''}`
    : // Заметка, ни разу не правленная редактором (её залили файлом), честно показывает того,
      // кто её принёс: пустое «edited by » выглядело бы как потерянные данные.
      `uploaded by ${file?.uploadedBy ? who(file.uploadedBy).label : '—'}${
        formatWhenShort(file?.createdAt ?? undefined)
          ? ` · ${formatWhenShort(file?.createdAt ?? undefined)}`
          : ''
      }`;
  const mobileMetaWhen = editedBy ? editedAt : formatWhenShort(file?.createdAt ?? undefined);
  const mobileMeta = `${editedBy || (file?.uploadedBy ? who(file.uploadedBy).label : '') || '—'}${
    mobileMetaWhen ? ` · ${mobileMetaWhen}` : ''
  }`;

  const sizeHint = tooBig
    ? `the note weighs ${formatBytes(bytes)} against a limit of ${formatBytes(NOTE_MAX_BYTES)} — saving will refuse.`
    : bytes > NOTE_MAX_BYTES * 0.9
      ? `${formatBytes(NOTE_MAX_BYTES - bytes)} left until the note limit.`
      : undefined;

  const banners = (
    <>
      {draft.blocked && (
        <CalloutBox tone='note' className='bg-bgColor'>
          <Text size='micro'>
            the browser won't let the draft be saved (a private window or full storage) — until
            “save” is pressed the text lives only in this tab
          </Text>
        </CalloutBox>
      )}

      {/* Провал ПЕРЕЧИТЫВАНИЯ уже открытой заметки: экран менять нельзя (там набранный текст),
          но и молчать нельзя — на нём последняя прочитанная версия, а не сегодняшняя. */}
      {contentQuery.isError && (
        <CalloutBox tone='note' className='bg-bgColor'>
          <div className='flex flex-wrap items-baseline gap-2'>
            <Text size='micro' component='span'>
              re-reading the note didn't work out — on the screen is the last version read, your
              text is intact. saving will still check the digests.
            </Text>
            <Button
              size='xs'
              variant='secondary'
              className='ml-auto'
              onClick={() => contentQuery.refetch()}
            >
              re-read
            </Button>
          </div>
        </CalloutBox>
      )}

      {draftOffer && (
        // ВАРИАНТ 2 МАКЕТА ЧЕРНОВИКА (владелец 17.12): одна строка — когда черновик, кто сохранял
        // после него, restore / discard; вместо текста заметки ниже стоит разница.
        <Toolbar className='flex-wrap gap-x-3 gap-y-1'>
          <Text size='micro' component='span'>
            unsaved draft
            {draftOffer.at ? ` · ${formatWhenShort(new Date(draftOffer.at).toISOString())}` : ''}
          </Text>
          {savesAfterDraft.length > 0 && (
            <Text size='micro' component='span' className='text-error'>
              saved by{' '}
              {savesAfterDraft
                .map((v) => `${who(v.author).label} · ${formatWhenShort(v.at)}`)
                .join(', ')}
            </Text>
          )}
          <ToolbarSpacer />
          {writable && (
            <Button
              size='xs'
              variant='underline'
              onClick={() => (contentDirty ? setConfirmRestore(true) : restoreDraft())}
            >
              restore
            </Button>
          )}
          <Button
            size='xs'
            variant='underline'
            onClick={() => {
              draft.clear();
              setDraftOffer(null);
            }}
          >
            discard
          </Button>
        </Toolbar>
      )}

      {conflict && (
        <CalloutBox tone='warning'>
          <div className='space-y-stack'>
            <Text size='micro' component='span'>
              <b>{conflict.by || 'someone'} saved their version while you were editing.</b> your
              text stayed here and went nowhere — nothing was written. writing over will erase their
              edits{formatWhenShort(conflict.at) ? ` from ${formatWhenShort(conflict.at)}` : ''}.
              look at what changed and decide.
            </Text>
            <div className='flex flex-wrap gap-1.5'>
              <Button size='sm' variant='secondary' onClick={() => setShowDiff((v) => !v)}>
                {showDiff ? 'hide the differences' : 'show the differences'}
              </Button>
              <Button
                size='sm'
                variant='secondary'
                disabled={savingSeparate}
                onClick={saveSeparately}
              >
                {savingSeparate ? 'creating…' : 'save as a separate note'}
              </Button>
              <Button size='sm' variant='secondary' onClick={() => setConfirmOverwrite(true)}>
                write over anyway
              </Button>
            </div>
          </div>
        </CalloutBox>
      )}

      {/* Имя поменял кто-то другой, а своё уже правили. Молчать нельзя дважды: человек не увидел
          бы нового имени вообще, а его сохранение вернуло бы старое — без всякого конфликта,
          потому что имя едет обычным UpdateLibraryFile, без сравнения отпечатков. */}
      {renamedElsewhere && renamedElsewhere !== name.trim() && (
        <CalloutBox tone='warning'>
          <div className='flex flex-wrap items-baseline gap-2'>
            <Text size='micro' component='span'>
              <b>the file was renamed while you were editing the name.</b> now it is called “
              {renamedElsewhere}”, in your field — “{name}”. saving will set yours: the name has no
              version comparison, the way the text does.
            </Text>
            <div className='ml-auto flex gap-1.5'>
              <Button
                size='xs'
                variant='secondary'
                onClick={() => {
                  setName(renamedElsewhere);
                  setRenamedElsewhere('');
                }}
              >
                take the new name
              </Button>
              <Button size='xs' variant='secondary' onClick={() => setRenamedElsewhere('')}>
                keep mine
              </Button>
            </div>
          </div>
        </CalloutBox>
      )}

      {/* Карточка файла не прочиталась. Текст при этом виден и правится — но сохранять некуда:
          запись идёт по номеру файла. Кнопка уже погашена (`canSave`), а это — объяснение. */}
      {!file && !fileQuery.isLoading && (
        <CalloutBox tone='error' className='bg-bgColor'>
          <div className='flex flex-wrap items-baseline gap-2'>
            <Text size='micro' component='span'>
              <b>the file card didn't read — saving won't work out.</b> the text is intact, it is on
              the screen and in the browser draft; saving will come back as soon as the card reads.
            </Text>
            <Button
              size='xs'
              variant='secondary'
              className='ml-auto'
              onClick={() => fileQuery.refetch()}
            >
              re-read the card
            </Button>
          </div>
        </CalloutBox>
      )}

      {conflict && showDiff && (
        <Section
          title='what diverged'
          question='— how exactly your version differs from the saved one'
        >
          <NoteDiff theirs={conflict.content} mine={value} theirsBy={conflict.by} />
        </Section>
      )}
    </>
  );

  return (
    <PageShell>
      {editing && phone && !asText ? (
        <NoteBlocksView
          name={name}
          onNameChange={setName}
          value={value}
          onChange={setValue}
          dirty={dirty}
          saving={saving}
          canSave={canSave}
          onSave={() => void saveAndReturn()}
          onLeave={leaveEdit}
          onEditAsText={() => setAsText(true)}
          wrapLines={wrapLines}
          onWrapLinesChange={setWrapLines}
          sizeHint={sizeHint}
          banners={banners}
        />
      ) : editing ? (
        // Тот же подъём, что у чтения: на телефоне правка начинается сразу под навигацией. На
        // компьютере обёртка растворяется (`contents`) — раскладка прежняя.
        <div ref={editBoxRef} className='-mt-10 flex flex-col gap-gutter md:contents'>
          <NoteEditor
            handleRef={editorRef}
            name={name}
            onNameChange={setName}
            value={value}
            onChange={setValue}
            dirty={dirty}
            saving={saving}
            savedLabel={savedLabel}
            canSave={canSave}
            onSave={() => void saveAndReturn()}
            onLeaveEdit={leaveEdit}
            onBack={goBack}
            sizeHint={sizeHint}
            banners={banners}
            wrapLines={wrapLines}
            onWrapLinesChange={setWrapLines}
          />
        </div>
      ) : (
        <div className='-mt-10 flex flex-col gap-gutter md:mt-0'>
          <Toolbar className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 md:hidden'>
            <Button size='sm' variant='underline' onClick={goBack}>
              back
            </Button>

            {/* На телефоне имя — первая точка чтения, а действия не выталкивают его за экран.
                Полное имя остаётся в `title`; видимая строка честно обрезается многоточием. */}
            <Text
              component='h1'
              size='large'
              title={name || file?.fileName || 'note'}
              className='min-w-0 truncate font-bold'
            >
              {name || file?.fileName || 'note'}
            </Text>

            <div className='col-span-2 flex min-w-0 items-center gap-2'>
              <Text
                size='micro'
                variant='label'
                component='span'
                title={mobileMeta}
                className='min-w-0 flex-1 truncate'
              >
                {mobileMeta}
              </Text>
              {dirty && <Pill tone='attention'>not saved</Pill>}
              {dirty && (
                <Button
                  size='sm'
                  variant='secondary'
                  disabled={!canSave || saving}
                  onClick={() => void saveAndReturn()}
                >
                  {saving ? 'saving…' : 'save'}
                </Button>
              )}
              {!writable && !dirty && (
                <Text size='micro' variant='label' component='span' className='shrink-0'>
                  read only
                </Text>
              )}
            </div>
          </Toolbar>

          <Toolbar className='hidden md:flex'>
            <Button size='sm' variant='underline' onClick={goBack}>
              back
            </Button>
            {/* Имя берётся из ПОЛЯ, а не из файла: переименовали, вышли по Esc — в шапке
                обязано стоять то, что сохранится, иначе pill «not saved» относился бы к
                чему-то невидимому. */}
            <Text component='h1' className='font-bold'>
              {name || file?.fileName || 'note'}
            </Text>
            <Text size='micro' variant='label' component='span'>
              {meta}
            </Text>
            <ToolbarSpacer />
            {dirty && <Pill tone='attention'>not saved</Pill>}
            {writable ? (
              <>
                {dirty && (
                  <Button
                    size='sm'
                    variant='secondary'
                    disabled={!canSave || saving}
                    onClick={() => void saveAndReturn()}
                  >
                    {saving ? 'saving…' : 'save ⌘s'}
                  </Button>
                )}
              </>
            ) : (
              <Text size='micro' variant='label' component='span'>
                read only
              </Text>
            )}
          </Toolbar>

          {banners}

          {/* ДВОЙНОЙ ЩЕЛЧОК ПО ДОКУМЕНТУ ОТКРЫВАЕТ ПРАВКУ — просьба владельца, тот же жест, что
              у описания задачи. Одинарный остаётся за чтением: по нему ходят по ссылкам,
              открывают снимки и выделяют текст.

              ТОЛЬКО ИЗ СВОЕГО DOM И НЕ ПО ЖИВОМУ ЭЛЕМЕНТУ: просмотрщик снимка рисуется порталом,
              а React ведёт всплытие по дереву компонентов — без этой проверки двойной щелчок в
              открытом просмотрщике выбрасывал бы в редактор. Ссылка, кнопка и сам снимок своё
              дело уже сделали первым щелчком.

              БЕЗ ПРАВА НА ЗАПИСЬ ЖЕСТА НЕТ: `writable` здесь тот же, что у кнопки «edit ⌘e». */}
          <div
            onDoubleClick={
              writable && !draftOffer
                ? (e) => {
                    if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target))
                      return;
                    if (e.target.closest('a, button, [role="button"], img, video, input, textarea'))
                      return;
                    clickTextRef.current = textOffsetAt(e.currentTarget, e.clientX, e.clientY);
                    // Выделение от двойного щелчка остаётся на тексте, который сейчас уйдёт.
                    window.getSelection()?.removeAllRanges();
                    setEditing(true);
                  }
                : undefined
            }
            className='min-w-0 bg-bgColor p-block md:min-h-[50vh] md:border md:border-borderColor'
          >
            {/* Граница ⌘A — только документ, без пустой подсказки и рамки (см. обработчик). */}
            {draftOffer ? (
              <WordDiffText parts={draftDiff} />
            ) : value.trim() ? (
              <div data-note-document=''>
                <MarkdownView source={value} />
              </div>
            ) : (
              <Text size='micro' variant='label'>
                the note is still empty{writable ? ' — ⌘e, and you can write' : ''}
              </Text>
            )}
          </div>
        </div>
      )}

      <ConfirmationModal
        open={confirmOverwrite}
        onOpenChange={setConfirmOverwrite}
        onConfirm={() => void save(true)}
        title='write over'
        confirmLabel='write over'
        cancelLabel="don't write"
        width='sm'
      >
        <Text>
          the version that {conflict?.by || 'a colleague'} saved will be replaced by your text, and
          there will be nowhere to restore it from. if you need both — close this window and choose
          “save as a separate note”.
        </Text>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        onConfirm={() => {}}
        // Отмена вернула бы фокус в `body`; правка продолжается — фокус обратно в поле.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          editorRef.current?.focus();
        }}
        title='not saved'
        hideActions
        width='sm'
      >
        <div className='flex justify-end gap-1.5'>
          <Button size='sm' variant='secondary' onClick={() => setConfirmLeave(false)}>
            cancel
          </Button>
          <Button size='sm' variant='secondary' onClick={discardAndLeave}>
            discard
          </Button>
          <Button
            size='sm'
            variant='main'
            disabled={!canSave || saving}
            onClick={() => void saveAndLeave()}
          >
            {saving ? 'saving…' : 'save'}
          </Button>
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmRestore}
        onOpenChange={setConfirmRestore}
        onConfirm={restoreDraft}
        title='restore the draft'
        confirmLabel='replace what is typed'
        cancelLabel='keep what is typed'
        width='sm'
      >
        <Text>
          the field already holds what the draft does not. restoring will replace what is typed
          entirely, and there will be nowhere to bring it back from: ⌘z does not reach here, and
          from the very first typed letter the browser draft already holds the new text.
        </Text>
      </ConfirmationModal>
    </PageShell>
  );
}

/**
 * Оболочка страницы. Ширину НЕ ограничивает: вариант md=v3 занят на всю ширину вьюпорта
 * сознательно, и колонка на 74 знака здесь была бы другим вариантом макета.
 *
 * Белым НЕ красит: серый холст — это и есть разделитель между блоками, и обёртка, залившая его
 * белым, стёрла бы все границы разом.
 *
 * ── ГАШЕНИЕ БРОСКА ЖИВЁТ ЗДЕСЬ ──────────────────────────────────────────────────────────────
 *
 * Экран заметки был ЕДИНСТВЕННЫМ в разделе без приёмника броска. Замерено: на `/files` бросок
 * погашен, на `/files/{id}/note` — нет, и браузер уходил по адресу брошенного файла прямо со
 * страницы с набранным, но не сохранённым текстом. Референс в заметку тянут ежедневно — это
 * обычный жест, а не редкий.
 *
 * В ОБОЛОЧКЕ, А НЕ В ГЛАВНОЙ ВЕТКЕ РЕНДЕРА: у экрана четыре ранних выхода (нет номера, читаем,
 * заметка не открылась), и приёмник, стоящий только в пятой ветке, защищал бы не все состояния
 * одного и того же адреса.
 *
 * ПРИНИМАТЬ ФАЙЛЫ ЭКРАН НЕ СТАЛ, и это выбор, а не упущение. Полоса отправки живёт на холсте и
 * на витрине, здесь её нет: принятая пачка ехала бы невидимо — ни хода, ни отмены, ни причины
 * отказа. Наследовать темы тоже не от чего (чипов холста здесь нет). Поэтому бросок гасится и
 * объясняется словами, а законный путь назван там же: файл кладут в библиотеку и вставляют в
 * заметку кнопкой «file» над полем — она вставляет НОМЕР файла, который живёт столько же,
 * сколько сама заметка, в отличие от подписанного адреса.
 *
 * Перетаскивание простого ТЕКСТА в поле остаётся браузерным: предикат `upload/drop.ts`
 * пропускает ровно этот случай, и в заметке он нужен чаще, чем где-либо ещё в разделе.
 */
function PageShell({ children }: { children: React.ReactNode }) {
  return <div className='flex flex-col gap-gutter pb-gutter'>{children}</div>;
}

export default NotePage;
