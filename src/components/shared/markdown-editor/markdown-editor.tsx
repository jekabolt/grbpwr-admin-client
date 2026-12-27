import type { common_MediaFull } from 'api/proto-http/admin';
import {
  FilePicker,
  type NoteFileInsert,
} from 'components/managers/tasks/components/file-attachments';
import {
  fileEdit,
  filesEdit,
  hostLabel,
  linkLabel,
  mediaEdit,
  pastedHref,
  type MediaInsert,
} from 'components/managers/files/note/format-edits';
import { TableSizePicker } from 'components/managers/files/note/format-bar';
import { useMediaIntake } from 'components/managers/media/utils/useMediaIntake';
import { mediaFromClipboard } from 'components/managers/media/utils/usePasteFiles';
import { InlineMarkdown } from 'components/shared/markdown/doc';
import type { TableAlign } from 'components/shared/markdown/table';
import { folderLinkPath, folderRefId, InlinePlate } from 'components/shared/markdown/refs';
import { renderFolderTile } from 'components/managers/files/note/file-refs';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type Editor,
  type NodeViewProps,
} from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  selectedRect,
  TableMap,
} from '@tiptap/pm/tables';
import {
  createContext,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button, Glyph, type GlyphName, Input, Text, VoiceRecorder } from 'ui';
import { PHONE_QUERY, useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { markdownExtensions, MdFileLink, MdImage, MdToken } from './extensions';
import { useMentionSource } from './use-mention';
import { MentionPopup, mentionKeyDown, refreshMentions } from './mention';
import { docToMd, fromEditor, mdToDoc, type JSONNode } from './md-convert';
import { useVoicePreview, useVoiceAnimation } from './voice-preview';
import { useVoiceInput, voiceSupported, VoiceBar, VOICE_MAX_SECONDS } from './voice';

/**
 * ОДИН ВИЗУАЛЬНЫЙ РЕДАКТОР MARKDOWN — описание задачи, комментарий, заметка в файлах.
 *
 * Человек правит уже отформатированный текст: жирный — жирным, ссылка — словом, адрес которого
 * правится в окошке под ней, таблица — таблицей. Хранится по-прежнему markdown, и без потерь:
 * открыли, ничего не тронули — текст тот же до знака (`md-convert.ts`, проверка
 * `scripts/md-roundtrip-probe.mjs` на живых текстах).
 *
 * Клавиши: ⌘B/⌘I — жирный/курсив, ⌘K — ссылка, ⌘⇧8/⌘⇧7 — списки, Tab/⇧Tab — отступ пункта
 * (в таблице — соседняя ячейка). ⌘E и ⌘S не заняты — их держит заметка. ⌘Enter и Esc отдаются
 * хосту через `onKeyDown`.
 */

export interface MarkdownEditorHandle {
  focus: (at?: 'start' | 'end') => void;
  /** Вставить разметку на место выделения (файл, снимок, таблица, ответ AI). */
  insertMarkdown: (md: string) => void;
  editor: () => Editor | null;
}

/** Строки задачи `[[media:N]]`, `[[sheet:N]]` рисует хост — у редактора нет их данных. */
const TokenRenderContext = createContext<((line: string) => ReactNode) | null>(null);

function TokenView({ node, selected }: NodeViewProps) {
  const render = useContext(TokenRenderContext);
  const line = String(node.attrs.line ?? '');
  return (
    <NodeViewWrapper
      data-drag-handle
      className={cn('my-1', selected && 'outline outline-1 outline-textColor')}
    >
      {render ? render(line) : <InlinePlate>{line}</InlinePlate>}
    </NodeViewWrapper>
  );
}

/** Файл `[имя](/files/N)` — плиткой хоста (`renderFileTile`); без хоста — плашкой с именем. */
const FileTileRenderContext = createContext<
  ((id: number, label: string, picture?: boolean) => ReactNode) | null
>(null);

function ImageView({ node, selected }: NodeViewProps) {
  const render = useContext(FileTileRenderContext);
  const src = String(node.attrs.src ?? '');
  const alt = String(node.attrs.alt ?? '');
  // Снимок библиотеки `![имя](/files/N)` — самой картинкой, как в показе (владелец 18.12: картинка
  // по умолчанию — картинкой, «as file» — плиткой). Голый разметчик без библиотеки рисовал плашку.
  const id = Number(/^\/files\/(\d+)$/.exec(src)?.[1] ?? NaN);
  return (
    <NodeViewWrapper
      as='span'
      data-drag-handle
      className={cn('inline-block align-top', selected && 'outline outline-1 outline-textColor')}
    >
      {render && Number.isFinite(id) ? (
        render(id, alt, true)
      ) : (
        <InlineMarkdown text={`![${alt}](${src})`} />
      )}
    </NodeViewWrapper>
  );
}

function FileLinkView({ node, selected }: NodeViewProps) {
  const render = useContext(FileTileRenderContext);
  const href = String(node.attrs.href ?? '');
  const label = String(node.attrs.label ?? '');
  const id = Number(/^\/files\/(\d+)$/.exec(href)?.[1] ?? NaN);
  // Папка `[имя](/files?folder=N)` — плитка папки; хост без библиотеки — плашка с именем.
  const folderId = folderRefId(href);
  return (
    <NodeViewWrapper
      as='span'
      data-drag-handle
      className={cn('inline-block align-top', selected && 'outline outline-1 outline-textColor')}
    >
      {render && folderId !== null ? (
        renderFolderTile(folderId, label)
      ) : render && Number.isFinite(id) ? (
        render(id, label)
      ) : (
        <InlinePlate>{label || href}</InlinePlate>
      )}
    </NodeViewWrapper>
  );
}

const FileLinkWithView = MdFileLink.extend({
  addNodeView: () => ReactNodeViewRenderer(FileLinkView, { as: 'span' }),
});

const ImageWithView = MdImage.extend({
  addNodeView: () => ReactNodeViewRenderer(ImageView, { as: 'span' }),
});
const TokenWithView = MdToken.extend({
  addNodeView: () => ReactNodeViewRenderer(TokenView),
});

/** Вид текста — тот же, что у показа (`shared/markdown/doc.tsx`): правишь то, что увидишь. */
const PROSE = cn(
  '[&_.ProseMirror]:min-h-[inherit] [&_.ProseMirror]:break-words [&_.ProseMirror]:[overflow-wrap:anywhere] [&_.ProseMirror]:leading-relaxed [&_.ProseMirror]:outline-none',
  '[&_h1]:mt-2 [&_h1]:mb-1.5 [&_h1]:border-b-2 [&_h1]:border-textColor [&_h1]:pb-0.5 [&_h1]:font-bold [&_h1]:uppercase [&_h1]:tracking-section',
  '[&_h2]:mt-2.5 [&_h2]:mb-1 [&_h2]:border-b [&_h2]:border-hairline [&_h2]:pb-0.5 [&_h2]:font-bold [&_h2]:uppercase [&_h2]:tracking-group',
  '[&_h3]:mt-2 [&_h3]:font-bold',
  '[&_blockquote]:my-1.5 [&_blockquote]:border-l-2 [&_blockquote]:border-textColor [&_blockquote]:pl-2.5 [&_blockquote]:text-labelColor',
  // Отступ списка в знаках — как у показа (`listPad`): номер не выходит за рамку.
  '[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-[2ch] [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-[3ch] [&_ol:has(>li:nth-child(10))]:pl-[4ch]',
  '[&_pre]:my-1.5 [&_pre]:overflow-x-auto [&_pre]:bg-pageBg [&_pre]:px-2 [&_pre]:py-1.5 [&_code]:bg-pageBg [&_code]:px-0.5 [&_pre_code]:px-0',
  '[&_hr]:my-2 [&_hr]:border-hairline',
  '[&_a]:text-highlightColor [&_a]:underline',
  '[&_a[data-file]]:border [&_a[data-file]]:border-borderColor [&_a[data-file]]:px-1 [&_a[data-file]]:text-textColor [&_a[data-file]]:no-underline',
  '[&_.md-table]:my-1.5 [&_.md-table]:overflow-x-auto [&_table]:w-full [&_table]:border-collapse',
  '[&_th]:border-b [&_th]:border-borderColor [&_th]:px-1.5 [&_th]:py-1 [&_th]:text-left [&_th]:align-bottom [&_th]:font-normal [&_th]:text-labelColor',
  '[&_td]:border-b [&_td]:border-hairline [&_td]:px-1.5 [&_td]:py-1 [&_td]:align-top',
  '[&_th+th]:border-l [&_th+th]:border-l-hairline [&_td+td]:border-l',
  '[&_.selectedCell]:bg-pageBg',
  '[&_.md-table.ProseMirror-selectednode]:outline [&_.md-table.ProseMirror-selectednode]:outline-1 [&_.md-table.ProseMirror-selectednode]:outline-textColor',
);

/** Запас под прилипшей полосой (полоса, «⋯», окошко ссылки): каретка не уходит под неё. */
const CARET_CLEARANCE = 140;

// Formatting stays together on the left. The microphone has its own slot at the right edge.
const TOOL =
  'relative flex h-10 min-w-0 max-w-11 flex-1 items-center justify-center md:h-8 md:max-w-9';
const TOOL_ON =
  'after:absolute after:bottom-1 after:left-1/2 after:h-px after:w-3.5 after:-translate-x-1/2 after:bg-textColor';
const KEEP_FOCUS = {
  onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
  onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
};

function stripRaw(n: JSONNode): JSONNode {
  const out: JSONNode = { ...n };
  if (n.attrs && 'raw' in n.attrs) {
    const attrs = { ...n.attrs };
    delete attrs.raw;
    out.attrs = attrs;
  }
  if (n.content) out.content = n.content.map(stripRaw);
  return out;
}

const toMd = (ed: Editor) => docToMd(fromEditor(ed.getJSON() as JSONNode));

export function MarkdownEditor({
  value,
  onChange,
  ariaLabel,
  placeholder,
  autoFocus,
  disabled,
  className,
  onKeyDown,
  renderToken,
  renderFileTile,
  handleRef,
  pictures = true,
  library = false,
  attachTable,
  toolbar = 'focus',
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Класс поля (высоты, отступы). */
  className?: string;
  /** Хост ловит ⌘Enter/Esc; `preventDefault` — значит, редактору клавишу не отдавать. */
  onKeyDown?: (e: KeyboardEvent) => void;
  renderToken?: (line: string) => ReactNode;
  /** Файл библиотеки в тексте — плиткой хоста (у редактора нет данных файла). */
  renderFileTile?: (id: number, label: string, picture?: boolean) => ReactNode;
  handleRef?: RefObject<MarkdownEditorHandle | null>;
  /** ⌘V снимком — в текст через приёмку медиа. */
  pictures?: boolean;
  /** Заметка: в «⋯» ещё file (ссылка на файл библиотеки) и media (снимок из медиатеки). */
  library?: boolean;
  /** A task must attach the file before inserting its block into the description. */
  attachTable?: (fileId: number) => Promise<string | undefined>;
  /** `focus` — полоса появляется с фокусом или текстом; `always` — всегда. */
  /** `none` — без полосы: только шорткаты и markdown-ввод (комментарий, владелец 16.12). */
  toolbar?: 'focus' | 'always' | 'none';
}) {
  const { showMessage } = useSnackBarStore();
  const lastEmitted = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onKeyDownRef = useRef(onKeyDown);
  onKeyDownRef.current = onKeyDown;
  const [linkOpen, setLinkOpen] = useState(false);
  const linkOpenRef = useRef(linkOpen);
  linkOpenRef.current = linkOpen;
  const [focused, setFocused] = useState(false);
  /** Фокус в поле адреса ссылки: текст его потерял, но строка ссылки остаётся (владелец 18.12). */
  const [linkHeld, setLinkHeld] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const phone = useMediaQuery(PHONE_QUERY);
  /** На телефоне в правке полоса висит над клавиатурой, а не в поле (владелец 17.12). */
  const docked = phone && (focused || linkHeld);
  const barRef = useRef<HTMLDivElement>(null);
  /* `fixed; bottom: 0` на iOS стоит ЗА клавиатурой: она сжимает только видимый вьюпорт. Низ
   * полосы ставится по видимому (`offsetTop + height`), как у ряда в format-bar. Пишется в узел:
   * `scroll` видимого вьюпорта идёт каждый кадр. */
  useEffect(() => {
    const vv = window.visualViewport;
    const bar = barRef.current;
    if (!docked || !vv || !bar) return;
    const place = () => {
      bar.style.top = `${vv.offsetTop + vv.height}px`;
    };
    place();
    vv.addEventListener('resize', place);
    vv.addEventListener('scroll', place);
    return () => {
      vv.removeEventListener('resize', place);
      vv.removeEventListener('scroll', place);
      bar.style.top = '';
    };
  }, [docked]);
  const [picker, setPicker] = useState<NoteFileInsert | null>(null);
  const openIntakeRef = useRef<(files: File[]) => void>(() => {});
  /** Рамка текста: от неё меряется угол клетки для «⋯» таблицы. */
  const textBoxRef = useRef<HTMLDivElement>(null);
  const mention = useMentionSource();

  const extensions = useMemo(
    () =>
      markdownExtensions({
        onLink: () => {
          setLinkOpen(true);
          return true;
        },
      })
        .map((e) =>
          e.name === 'mdImage'
            ? ImageWithView
            : e.name === 'mdToken'
              ? TokenWithView
              : e.name === 'mdFileLink'
                ? FileLinkWithView
                : e,
        )
        .concat(mention.extension),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the extension reads people by ref
    [],
  );

  const preview = useVoicePreview();
  const editor = useEditor({
    extensions,
    content: mdToDoc(value),
    editable: !disabled,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      decorations: (state) => preview.draw.current(state),
      attributes: { 'aria-label': ariaLabel, 'aria-multiline': 'true', role: 'textbox' },
      // Полоса прилипает к низу экрана: каретку держим выше неё, иначе строка набора уходит под полосу.
      scrollThreshold: { top: 0, right: 0, bottom: CARET_CLEARANCE, left: 0 },
      scrollMargin: { top: 0, right: 0, bottom: CARET_CLEARANCE, left: 0 },
      handleKeyDown: (view, event) => {
        if (mentionKeyDown(view, event)) return true;
        if (event.key === 'Escape' && linkOpenRef.current) {
          setLinkOpen(false);
          return true;
        }
        onKeyDownRef.current?.(event);
        return event.defaultPrevented;
      },
      handlePaste: (view, event) => {
        const data = event.clipboardData;
        if (!data) return false;
        const plain = data.getData('text/plain');
        if (plain === '') {
          const files = pictures ? mediaFromClipboard(data, 'image') : [];
          if (!files.length) return false;
          openIntakeRef.current(files);
          return true;
        }
        const href = pastedHref(plain);
        if (!href) return false;
        const { state } = view;
        const link = state.schema.marks.link;
        if (!link || state.selection.$from.parent.type.spec.code) return false;
        const { from, to, empty } = state.selection;
        if (!empty) {
          view.dispatch(state.tr.addMark(from, to, link.create({ href })));
          return true;
        }
        // ⌘V адресом — готовая ссылка с именем сайта. Двумя шагами истории: ⌘Z после вставки
        // возвращает голый адрес, а не выбрасывает вставку целиком.
        const bare = state.tr.insertText(href, from, to);
        view.dispatch(closeHistory(bare));
        const label = linkLabel(hostLabel(href)) || href;
        const s2 = view.state;
        view.dispatch(
          s2.tr.replaceWith(
            from,
            from + href.length,
            s2.schema.text(label, [link.create({ href })]),
          ),
        );
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const md = toMd(ed);
      if (md === lastEmitted.current) return;
      lastEmitted.current = md;
      onChangeRef.current(md);
    },
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  });

  // Люди пришли после текста — перекрасить «@handle».
  useEffect(() => {
    if (editor && !editor.isDestroyed) refreshMentions(editor.view);
  }, [editor, mention.peopleKey]);

  // Текст сменили снаружи (сохранение, откат, принятый ответ AI) — перечитать.
  useEffect(() => {
    if (!editor || value === lastEmitted.current) return;
    lastEmitted.current = value;
    editor.commands.setContent(mdToDoc(value), { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  const focusedOnce = useRef(false);
  useEffect(() => {
    if (!autoFocus || !editor || disabled || focusedOnce.current) return;
    focusedOnce.current = true;
    editor.commands.focus('start', { scrollIntoView: false });
    (editor.view.dom as HTMLElement).scrollIntoView({ block: 'nearest' });
  }, [autoFocus, editor, disabled]);

  const insertMarkdown = (md: string) => {
    if (!editor) return;
    const blocks = (mdToDoc(md).content ?? []).map(stripRaw);
    const one = blocks.length === 1 && blocks[0].type === 'paragraph';
    editor
      .chain()
      .focus()
      .insertContent(one ? blocks[0].content ?? [] : blocks)
      .run();
  };

  // Диктовка — своим шагом истории: `undo` снимает ровно вставку, не набранное до неё.
  const voice = useVoiceInput(
    (md) => {
      if (!editor || editor.isDestroyed) return;
      editor.view.dispatch(closeHistory(editor.state.tr));
      const from = editor.state.selection.from;
      insertMarkdown(md);
      const { doc, selection } = editor.state;
      preview.inserted.current = { doc, from: Math.min(from, selection.to), to: selection.to };
      editor.view.dispatch(closeHistory(editor.state.tr));
    },
    () => editor?.commands.undo(),
  );
  useVoiceAnimation(editor, voice.phase, preview);
  // A later edit owns the next undo step. Retire the voice actions as soon as it happens.
  useEffect(() => {
    if (!editor || voice.phase !== 'done') return;
    const dismiss = () => voice.close();
    editor.on('update', dismiss);
    return () => {
      editor.off('update', dismiss);
    };
  }, [editor, voice.phase, voice.close]);
  const canDictate = voiceSupported() && !disabled;
  const dictating = voice.phase !== 'idle' && voice.phase !== 'done';
  useEffect(() => {
    if (dictating && !canDictate) voice.onCancel();
  }, [dictating, canDictate, voice.onCancel]);

  useImperativeHandle(handleRef, () => ({
    focus: (at) => editor?.commands.focus(at ?? null),
    insertMarkdown,
    editor: () => editor,
  }));

  /** Кнопка «table» — сразу таблица: шапка и `rows` строк пустых клеток, каретка в первой. */
  const insertTable = (rows: number, cols: number) => {
    if (!editor) return;
    const row = (type: string) => ({
      type: 'tableRow',
      content: Array.from({ length: Math.max(1, cols) }, () => ({
        type,
        attrs: { align: 'left' },
      })),
    });
    const at = editor.state.selection.from;
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'table',
        content: [
          row('tableHeader'),
          ...Array.from({ length: Math.max(1, rows) }, () => row('tableCell')),
        ],
      })
      .run();
    // Каретка — в первую клетку шапки вставленной таблицы.
    let cell = -1;
    editor.state.doc.nodesBetween(at, editor.state.doc.content.size, (n, pos) => {
      if (cell < 0 && n.type.name === 'tableHeader') cell = pos + 1;
      return cell < 0;
    });
    if (cell > 0) editor.commands.setTextSelection(cell);
  };

  const insertMedia = (media: common_MediaFull[], opts?: { grouped: boolean }) => {
    const items: MediaInsert[] = [];
    for (const m of media) {
      const id = Number(m.id);
      const url = m.media?.fullSize?.mediaUrl || m.media?.thumbnail?.mediaUrl || '';
      if (url && Number.isSafeInteger(id) && id > 0) items.push({ id, url });
    }
    if (items.length < media.length)
      showMessage(`${media.length - items.length} of ${media.length} have no address`, 'error');
    if (!items.length) return;
    // «ungrouped» в окне загрузки: каждый кадр своим абзацем, а не галереей.
    insertMarkdown(
      opts?.grouped === false
        ? items.map((m) => mediaEdit('', 0, 0, [m]).text).join('\n\n')
        : mediaEdit('', 0, 0, items).text,
    );
  };
  const intake = useMediaIntake({
    enabled: pictures,
    accept: 'image',
    purpose: 'picture in the text',
    onMedia: insertMedia,
    grouping: true,
    onFiles: (files) =>
      insertMarkdown(files.map((f) => fileEdit('', 0, 0, f, 'preview').text).join('\n\n')),
  });
  openIntakeRef.current = intake.openFiles;

  const st = useEditorState({
    editor,
    selector: ({ editor: ed }) =>
      ed
        ? {
            bold: ed.isActive('bold'),
            italic: ed.isActive('italic'),
            bullet: ed.isActive('bulletList'),
            ordered: ed.isActive('orderedList'),
            link: ed.isActive('link'),
            table: ed.isActive('table'),
            heading: ed.isActive('heading'),
            quote: ed.isActive('blockquote'),
            code: ed.isActive('codeBlock') || ed.isActive('code'),
            empty: ed.isEmpty,
          }
        : null,
  });

  if (!editor) return null;
  const chain = () => editor.chain().focus();

  const heading = () => {
    const level = [1, 2, 3].find((l) => editor.isActive('heading', { level: l }));
    if (level === 3) chain().setParagraph().run();
    else
      chain()
        .setHeading({ level: ((level ?? 0) + 1) as 1 | 2 | 3 })
        .run();
  };
  const code = () => {
    const { $from, $to, empty } = editor.state.selection;
    if (!empty && $from.sameParent($to) && !editor.isActive('codeBlock'))
      chain().toggleMark('code').run();
    else chain().toggleCodeBlock().run();
  };

  const PRIMARY: { label: string; glyph: string; cls?: string; on?: boolean; run: () => void }[] = [
    {
      label: 'bold',
      glyph: 'B',
      cls: 'font-bold',
      on: st?.bold,
      run: () => chain().toggleBold().run(),
    },
    {
      label: 'italic',
      glyph: 'I',
      cls: 'italic',
      on: st?.italic,
      run: () => chain().toggleItalic().run(),
    },
    // «link» в полосе нет (владелец 17.12): адрес становится ссылкой сам, ⌘K — окно адреса.
    // Списков в полосе нет (владелец 17.12): «- » и «1. » в начале строки, ⌘⇧8 и ⌘⇧7.
    // На их месте частые «library» и «table» — ниже, после B и I.
  ];
  // H · quote · code — значками в основном ряду; «⋯» и media сняты (владелец 18.12: «медиа убрать,
  // у нас есть лайбрари, остальные иконки в ряд вместо точек»).
  const BLOCKS: { label: string; glyph: GlyphName; on?: boolean; run: () => void }[] = [
    { label: 'heading', glyph: 'heading', on: st?.heading, run: heading },
    {
      label: 'quote',
      glyph: 'quote',
      on: st?.quote,
      run: () => chain().toggleWrap('blockquote').run(),
    },
    { label: 'code', glyph: 'code', on: st?.code, run: code },
  ];

  // Окно таблицы и выбор из библиотеки уводят фокус из текста: у пустого поля полоса без этого
  // пряталась бы под рукой и закрывала окно вместе с собой (владелец 18.12).
  const showTools =
    toolbar !== 'none' &&
    (toolbar === 'always' ||
      focused ||
      tableOpen ||
      !!picker ||
      !st?.empty ||
      linkOpen ||
      linkHeld ||
      voice.phase !== 'idle');

  return (
    <TokenRenderContext.Provider value={renderToken ?? null}>
      <FileTileRenderContext.Provider value={renderFileTile ?? null}>
        <div className='flex flex-col border border-borderColor bg-bgColor'>
          <div ref={textBoxRef} className='relative'>
            <EditorContent
              editor={editor}
              className={cn('min-h-24 px-3 py-2 text-textColor', PROSE, className)}
            />
            <MentionPopup ui={mention.ui} />
            {st?.table && focused && <TableCellMenu editor={editor} boxRef={textBoxRef} />}
            {st?.empty && voice.phase !== 'transcribing' && placeholder && (
              <Text
                size='small'
                variant='label'
                component='span'
                className={cn(
                  'pointer-events-none absolute left-3',
                  toolbar === 'none' ? 'top-3 sm:[@media(pointer:fine)]:top-1.5' : 'top-2',
                )}
              >
                {placeholder}
              </Text>
            )}
          </div>
          {/* Длинный текст — полоса прилипает к низу экрана, пока редактор на нём; низ редактора
            в виду — полоса на своём месте (владелец 17.12). */}
          <div
            ref={barRef}
            className={
              docked
                ? 'fixed inset-x-0 z-[var(--z-dock)] -translate-y-full border-t border-borderColor bg-bgColor'
                : 'sticky bottom-0 z-[3] bg-bgColor'
            }
          >
            {(linkOpen || linkHeld || (st?.link && focused)) && (
              <LinkBar
                editor={editor}
                key={String(linkOpen)}
                onHold={setLinkHeld}
                onClose={() => {
                  setLinkHeld(false);
                  setLinkOpen(false);
                }}
              />
            )}
            {showTools && (
              <>
                <div
                  className={cn(
                    '@container relative flex items-center pl-1',
                    !docked && 'border-t border-hairline',
                  )}
                >
                  <div
                    inert={dictating}
                    className={cn(
                      'flex min-w-0 flex-1 items-center motion-safe:transition-opacity motion-safe:duration-150',
                      dictating ? 'opacity-0' : 'delay-100',
                    )}
                  >
                    {PRIMARY.map((t) => (
                      <Button
                        key={t.label}
                        type='button'
                        variant='default'
                        aria-label={t.label}
                        aria-pressed={!!t.on}
                        {...KEEP_FOCUS}
                        onClick={t.run}
                        className={cn(TOOL, 'text-textBaseSize', t.on && TOOL_ON)}
                      >
                        <span className={t.cls}>{t.glyph}</span>
                      </Button>
                    ))}
                    {library && (
                      <Button
                        type='button'
                        variant='default'
                        aria-label='library'
                        {...KEEP_FOCUS}
                        onClick={() => setPicker('link')}
                        className={TOOL}
                      >
                        <Glyph name='folder' />
                      </Button>
                    )}
                    <TableSizePicker
                      cellClassName={TOOL}
                      icon={<Glyph name='table' />}
                      onPick={insertTable}
                      onOpenChange={setTableOpen}
                    />
                    {BLOCKS.map((t) => (
                      <Button
                        key={t.label}
                        type='button'
                        variant='default'
                        aria-label={t.label}
                        aria-pressed={!!t.on}
                        {...KEEP_FOCUS}
                        onClick={t.run}
                        className={cn(
                          TOOL,
                          t.on && TOOL_ON,
                          voice.phase === 'done' && '@max-lg:hidden',
                        )}
                      >
                        <Glyph name={t.glyph} />
                      </Button>
                    ))}
                  </div>
                  <VoiceBar voice={voice} keepFocus={KEEP_FOCUS} />
                  {canDictate && (
                    <div className='ml-3 h-11 w-11 shrink-0 md:h-10 md:w-10'>
                      <div className='pointer-events-none absolute inset-0'>
                        <VoiceRecorder {...voice} align='end' maxSeconds={VOICE_MAX_SECONDS} />
                      </div>
                    </div>
                  )}
                </div>
                {voice.phase === 'done' && voice.showRaw && (
                  <Text
                    component='p'
                    className='max-h-32 overflow-y-auto whitespace-pre-wrap border-t border-hairline px-3 py-2'
                  >
                    {voice.raw}
                  </Text>
                )}
              </>
            )}
          </div>
          {intake.dialog}
          {picker && (
            <FilePicker
              insert={picker}
              onPickTable={
                picker === 'link' && attachTable
                  ? async (file) => {
                      if (!file.id) return;
                      const block = await attachTable(file.id);
                      if (block && !editor.isDestroyed && editor.isEditable) insertMarkdown(block);
                    }
                  : undefined
              }
              onPick={(fs, as) => {
                const { from, to } = editor.state.selection;
                const sel = editor.state.doc.textBetween(from, to, ' ');
                const edit = filesEdit(sel, 0, sel.length, fs, as ?? picker);
                if (edit) insertMarkdown(edit.text);
              }}
              onPickFolder={(id, name) =>
                insertMarkdown(`[${linkLabel(name) || 'folder'}](${folderLinkPath(id)})`)
              }
              onClose={() => setPicker(null)}
            />
          )}
        </div>
      </FileTileRenderContext.Provider>
    </TokenRenderContext.Provider>
  );
}

/**
 * АДРЕС ССЫЛКИ — В ОКОШКЕ ПОД ПОЛЕМ, а не в тексте. Каретка в ссылке — окошко показывает адрес;
 * ⌘K — открывает его для новой. Enter — применить, Esc — закрыть, пусто — снять ссылку.
 */
function LinkBar({
  editor,
  onHold,
  onClose,
}: {
  editor: Editor;
  /** Фокус вошёл в поле адреса / ушёл из строки: пока он там, строка не прячется. */
  onHold: (held: boolean) => void;
  onClose: () => void;
}) {
  const current = String(editor.getAttributes('link').href ?? '');
  const [href, setHref] = useState(current);
  const inputRef = useRef<HTMLInputElement>(null);
  const editing = useRef(false);

  useLayoutEffect(() => {
    // Открыли жестом (⌘K, «link») — сразу в поле адреса; каретка просто зашла в ссылку — нет.
    if (!current) inputRef.current?.focus();
  }, [current]);

  const apply = () => {
    const next = href.trim();
    const ch = editor.chain().focus().extendMarkRange('link');
    if (!next) ch.unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive('link')) {
      const label = linkLabel(hostLabel(next)) || next;
      ch.insertContent({
        type: 'text',
        text: label,
        marks: [{ type: 'link', attrs: { href: next } }],
      }).run();
    } else ch.setLink({ href: next }).run();
    onClose();
  };

  const cancel = () => {
    onClose();
    editor.commands.focus();
  };
  const word = 'px-1 text-micro normal-case tracking-normal';

  return (
    <div
      className='flex min-w-0 items-center gap-1 border-t border-hairline px-1.5 py-1'
      onBlur={(e) => {
        // Фокус ушёл из строки (в текст, наружу) — строка снова живёт по каретке.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHold(false);
      }}
    >
      <Input
        ref={inputRef}
        name='link-href'
        aria-label='link address'
        placeholder='https://'
        value={href}
        // Нажатие в поле уводит фокус из текста раньше, чем поле его получит: без удержания строка
        // пропадала между нажатием и фокусом (владелец 18.12, «меню сразу закрывается»).
        onPointerDown={() => onHold(true)}
        onFocus={() => {
          editing.current = true;
          onHold(true);
        }}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHref(e.target.value)}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            apply();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        }}
        className='min-w-0 flex-1 border-0'
      />
      {current && /^(https?:\/\/|\/)/i.test(current) && (
        <Button type='button' variant='underline' className={word} asChild>
          <a href={current} target='_blank' rel='noreferrer noopener' {...KEEP_FOCUS}>
            open
          </a>
        </Button>
      )}
      {current && (
        <Button
          type='button'
          variant='underline'
          className={word}
          {...KEEP_FOCUS}
          onClick={() => {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
            onClose();
          }}
        >
          unlink
        </Button>
      )}
      {(
        [
          ['save link', 'check', apply],
          ['cancel', 'close', cancel],
        ] as const
      ).map(([label, glyph, onClick]) => (
        <Button
          key={glyph}
          type='button'
          variant='default'
          aria-label={label}
          {...KEEP_FOCUS}
          onClick={onClick}
          className='flex size-8 shrink-0 items-center justify-center text-lg leading-none'
        >
          <Glyph name={glyph} />
        </Button>
      ))}
    </div>
  );
}

const ALIGNS: TableAlign[] = ['left', 'center', 'right'];

const ALIGN_GLYPH: Record<TableAlign, string> = { left: '⇤', center: '↔', right: '⇥' };
const MENU_W = 216;

/**
 * Строение таблицы и выравнивание столбца — чёрный «⋯» в углу клетки с кареткой (владелец 17.12,
 * вариант «cell menu»): каретка в абзаце — его нет.
 */
function TableCellMenu({
  editor,
  boxRef,
}: {
  editor: Editor;
  boxRef: RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // Меню под нижней клеткой уходило за низ экрана под липкую полосу: при открытии
  // страница докручивается, чтобы меню целиком было над полосой.
  useEffect(() => {
    if (open) menuRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const [at, setAt] = useState<{ top: number; right: number; width: number } | null>(null);
  const [align, setAlign] = useState<TableAlign | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const place = () => {
      let cell: Element | null = null;
      try {
        const { node } = editor.view.domAtPos(editor.state.selection.from);
        cell = (node instanceof Element ? node : node.parentElement)?.closest('td,th') ?? null;
      } catch {
        cell = null;
      }
      if (!cell || !box.contains(cell)) return setAt(null);
      const c = cell.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      setAt({ top: c.top - b.top, right: Math.max(0, b.right - c.right), width: b.width });
      const a = editor.state.selection.$from.node(-1)?.attrs.align;
      setAlign(ALIGNS.includes(a) ? a : null);
    };
    place();
    editor.on('transaction', place);
    box.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      editor.off('transaction', place);
      box.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [editor, boxRef]);

  if (!at) return null;

  const run = (cmd: (s: Editor['state'], d: Editor['view']['dispatch']) => boolean) => {
    cmd(editor.state, editor.view.dispatch);
    editor.commands.focus();
  };
  const alignCol = (a: TableAlign) => {
    const state = editor.state;
    let rect;
    try {
      rect = selectedRect(state);
    } catch {
      return;
    }
    const map = TableMap.get(rect.table);
    const tr = state.tr;
    for (let c = rect.left; c < rect.right; c++)
      for (let r = 0; r < map.height; r++) {
        const pos = rect.tableStart + map.map[r * map.width + c];
        const cell = state.doc.nodeAt(pos);
        if (cell && cell.attrs.align !== a)
          tr.setNodeMarkup(pos, undefined, { ...cell.attrs, align: a });
      }
    editor.view.dispatch(tr);
    editor.commands.focus();
  };
  const ops: { label: string; run: () => void }[] = [
    { label: '+ row', run: () => run(addRowAfter) },
    { label: '− row', run: () => run(deleteRow) },
    { label: '+ col', run: () => run(addColumnAfter) },
    { label: '− col', run: () => run(deleteColumn) },
  ];
  const cellCls =
    'flex min-h-11 items-center justify-center border-hairline text-micro uppercase tracking-label hover:bg-pageBg md:min-h-8';
  // Меню не вылезает за левый край рамки: у клетки у левого края оно прижимается к краю.
  const menuRight = Math.max(0, Math.min(at.right - 1, at.width - MENU_W));

  return (
    <>
      <Button
        type='button'
        variant='default'
        aria-label='table'
        aria-expanded={open}
        {...KEEP_FOCUS}
        onClick={() => setOpen((v) => !v)}
        style={{ top: at.top + 3, right: at.right + 2 }}
        className='absolute z-[1] flex size-7 items-center justify-center border border-textColor bg-textColor text-micro leading-none text-bgColor md:size-4.5'
      >
        ⋯
      </Button>
      {open && (
        <div
          ref={menuRef}
          style={{
            top: at.top + 24,
            right: menuRight,
            width: MENU_W,
            scrollMarginBottom: CARET_CLEARANCE,
          }}
          className='absolute z-[4] grid grid-cols-2 border border-borderColor bg-bgColor'
        >
          {ops.map((o) => (
            <Button
              key={o.label}
              type='button'
              variant='default'
              {...KEEP_FOCUS}
              onClick={o.run}
              className={cn(cellCls, 'border-b even:border-l')}
            >
              {o.label}
            </Button>
          ))}
          <div className='col-span-2 flex'>
            {ALIGNS.map((a) => (
              <Button
                key={a}
                type='button'
                variant='default'
                aria-label={a}
                aria-pressed={align === a}
                {...KEEP_FOCUS}
                onClick={() => alignCol(a)}
                className={cn(
                  cellCls,
                  'flex-1 border-l first:border-l-0',
                  align === a && 'bg-pageBg',
                )}
              >
                {ALIGN_GLYPH[a]}
              </Button>
            ))}
          </div>
          <Button
            type='button'
            variant='default'
            aria-label='delete table'
            {...KEEP_FOCUS}
            onClick={() => run(deleteTable)}
            className={cn(cellCls, 'col-span-2 gap-1.5 border-t')}
          >
            <Glyph name='close' className='size-3.5' />
            table
          </Button>
        </div>
      )}
    </>
  );
}
