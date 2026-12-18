import Link from '@tiptap/extension-link';
import {
  Extension,
  Mark,
  Node,
  markInputRule,
  markPasteRule,
  mergeAttributes,
} from '@tiptap/react';
import { splitListItem } from '@tiptap/pm/schema-list';
import { NodeSelection, Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';
import { CellSelection, deleteTable, goToNextCell, tableEditing } from '@tiptap/pm/tables';
import StarterKit from '@tiptap/starter-kit';

/**
 * СХЕМА ВИЗУАЛЬНОГО РЕДАКТОРА — РОВНО ГРАММАТИКА РАЗМЕТЧИКА, НИЧЕГО СВЕРХ.
 *
 * Хранится markdown (`md-convert.ts`), поэтому редактор не должен давать собрать то, чего
 * разметчик не покажет: вложенный список, список в цитате, абзац в ячейке таблицы.
 * Отсюда свои пункт списка (только абзац, глубина — отступом), своя цитата (только абзацы), свои
 * ячейки (только строка). Остальное берётся из StarterKit.
 *
 * `raw` — исходный текст блока (см. `md-convert.ts`): не рисуется, не переносится на половину
 * при разрезе Enter. Лишний `raw` безвреден: блок пишется им, только если совпал с ним по
 * содержимому.
 */

const RAW = {
  raw: { default: null, rendered: false, keepOnSplit: false },
} as const;

const RAW_TYPES = [
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'codeBlock',
  'horizontalRule',
];

const RawAttrs = Extension.create({
  name: 'mdRaw',
  addGlobalAttributes() {
    return [{ types: RAW_TYPES, attributes: { ...RAW } }];
  },
});

const MAX_INDENT = 3;

/** Пункт списка: один абзац; Tab/Shift-Tab — ступень отступа, а не вложенный список. */
const MdListItem = Node.create({
  name: 'listItem',
  content: 'paragraph',
  defining: true,
  addAttributes() {
    return {
      ...RAW,
      indent: {
        default: 0,
        keepOnSplit: true,
        parseHTML: (el) => Number(el.getAttribute('data-indent') || 0),
        renderHTML: (a) =>
          a.indent
            ? { 'data-indent': a.indent, style: `margin-left:${Number(a.indent) * 1.25}rem` }
            : {},
      },
    };
  },
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: ({ HTMLAttributes }) => ['li', HTMLAttributes, 0],
  addKeyboardShortcuts() {
    const shift = (d: number) => () => {
      const { state, view } = this.editor;
      const { $from, $to } = state.selection;
      const tr = state.tr;
      let touched = false;
      state.doc.nodesBetween($from.pos, $to.pos, (n, pos) => {
        if (n.type.name !== this.name) return true;
        const next = Math.max(0, Math.min(MAX_INDENT, Number(n.attrs.indent || 0) + d));
        if (next !== n.attrs.indent) tr.setNodeMarkup(pos, undefined, { ...n.attrs, indent: next });
        touched = true;
        return false;
      });
      if (!touched) return false;
      // В списке Tab — всегда отступ: уводить фокус из поля посреди пункта было бы хуже.
      if (tr.docChanged) view.dispatch(tr);
      return true;
    };
    return {
      Enter: () => splitListItem(this.type)(this.editor.state, this.editor.view.dispatch),
      Tab: shift(1),
      'Shift-Tab': shift(-1),
    };
  },
});

/** Цитата — только абзацы: разметчик цитату пишет строками `> `. */
const MdBlockquote = Node.create({
  name: 'blockquote',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  parseHTML: () => [{ tag: 'blockquote' }],
  renderHTML: ({ HTMLAttributes }) => ['blockquote', HTMLAttributes, 0],
  addKeyboardShortcuts() {
    return { 'Mod-Shift-b': () => this.editor.commands.toggleWrap(this.name) };
  },
});

/**
 * Код строкой, ⌘E — как у Tiptap. Заметка свой ⌘E (вход в правку) берёт, только если поле
 * клавишу не забрало (`defaultPrevented`).
 */
const MdCode = Mark.create({
  name: 'code',
  addKeyboardShortcuts() {
    return { 'Mod-e': () => this.editor.commands.toggleMark(this.name) };
  },
  excludes: '_',
  code: true,
  parseHTML: () => [{ tag: 'code' }],
  renderHTML: ({ HTMLAttributes }) => ['code', HTMLAttributes, 0],
  addInputRules() {
    return [markInputRule({ find: /(^|[^`])`([^`]+)`(?!`)$/, type: this.type })];
  },
  addPasteRules() {
    return [markPasteRule({ find: /(^|[^`])`([^`]+)`(?!`)/g, type: this.type })];
  },
});

/* ── ИНЛАЙН-ЗНАКИ, КОТОРЫХ НЕ НАБРАТЬ ТЕКСТОМ ─────────────────────────────────────────────── */

/** Картинка `![подпись](адрес)` — неделимый знак в строке; рисует его хост (`node-views.tsx`). */
export const MdImage = Node.create({
  name: 'mdImage',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({ src: { default: '' }, alt: { default: '' } }),
  parseHTML: () => [
    {
      tag: 'img[src]',
      getAttrs: (el) => ({
        src: (el as HTMLElement).getAttribute('src') ?? '',
        alt: (el as HTMLElement).getAttribute('alt') ?? '',
      }),
    },
  ],
  renderHTML: ({ HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes)],
});

/** `[](адрес)` — ссылка без подписи; текста у неё нет, поэтому знак, а не метка. */
export const MdEmptyLink = Node.create({
  name: 'mdEmptyLink',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ href: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-md-empty-link]' }],
  renderHTML: ({ node }) => [
    'span',
    { 'data-md-empty-link': '', class: 'text-labelColor' },
    `[](${node.attrs.href})`,
  ],
});

/** `[имя](/files/N)` — файл библиотеки; хост рисует его плиткой-превью (`node-views`). */
export const MdFileLink = Node.create({
  name: 'mdFileLink',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({ href: { default: '' }, label: { default: '' } }),
  parseHTML: () => [
    {
      tag: 'a[data-md-file]',
      getAttrs: (el) => ({
        href: (el as HTMLElement).getAttribute('href') ?? '',
        label: (el as HTMLElement).textContent ?? '',
      }),
    },
  ],
  renderHTML: ({ node }) => [
    'a',
    { 'data-md-file': '', 'data-file': '', href: node.attrs.href },
    node.attrs.label || node.attrs.href,
  ],
});

/** Строка задачи `[[media:N]]` / `[[sheet:N]]` — неделимая плашка на всю строку. */
export const MdToken = Node.create({
  name: 'mdToken',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({ line: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-md-token]' }],
  renderHTML: ({ node }) => ['div', { 'data-md-token': '' }, node.attrs.line],
});

/* ── ТАБЛИЦА ──────────────────────────────────────────────────────────────────────────────── */

const ALIGN = {
  align: {
    default: 'left',
    parseHTML: (el: HTMLElement) =>
      (el.style.textAlign as string) || el.getAttribute('align') || 'left',
    renderHTML: (a: Record<string, unknown>) =>
      a.align && a.align !== 'left' ? { style: `text-align:${a.align}` } : {},
  },
  // Нужны `prosemirror-tables` для карты таблицы; markdown их не знает — всегда 1.
  colspan: { default: 1, rendered: false },
  rowspan: { default: 1, rendered: false },
  colwidth: { default: null, rendered: false },
};

/** Роли узлов для `prosemirror-tables`: по ним он находит таблицу, строку и ячейку. */
const TABLE_ROLES: Record<string, string> = {
  table: 'table',
  tableRow: 'row',
  tableHeader: 'header_cell',
  tableCell: 'cell',
};
const TableRoles = Extension.create({
  name: 'mdTableRoles',
  extendNodeSchema(ext) {
    const role = TABLE_ROLES[ext.name];
    return role ? { tableRole: role } : {};
  },
});

const MdTable = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableRow+',
  isolating: true,
  addAttributes: () => ({ ...RAW }),
  parseHTML: () => [{ tag: 'table' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    { class: 'md-table' },
    ['table', HTMLAttributes, ['tbody', 0]],
  ],
  addProseMirrorPlugins() {
    return [tableEditing(), tableEdgeSelect];
  },
  addKeyboardShortcuts() {
    /**
     * ТАБЛИЦУ МОЖНО УДАЛИТЬ ЦЕЛИКОМ (владелец 18.12, «её никак нельзя выделить и удалить»).
     * Выделенная таблица — NodeSelection (⌘A в клетке, ещё раз ⌘A; или щелчок по краю) или
     * клетки на всю таблицу; Backspace / Delete её убирают, ⌘Z возвращает.
     */
    const dropTable = () => {
      const { state, view } = this.editor;
      const sel = state.selection;
      if (sel instanceof NodeSelection && sel.node.type.name === 'table')
        return this.editor.commands.deleteSelection();
      if (sel instanceof CellSelection && sel.isRowSelection() && sel.isColSelection())
        return deleteTable(state, view.dispatch);
      return false;
    };
    return {
      Tab: () => goToNextCell(1)(this.editor.state, this.editor.view.dispatch),
      'Shift-Tab': () => goToNextCell(-1)(this.editor.state, this.editor.view.dispatch),
      Backspace: dropTable,
      Delete: dropTable,
      // Первый ⌘A — текст клетки, второй — вся таблица, третий — весь документ.
      'Mod-a': () => {
        const { state, view } = this.editor;
        const sel = state.selection;
        if (sel instanceof NodeSelection) return false;
        const d = tableDepth(state);
        if (d < 0) return false;
        const $f = sel.$from;
        if (!(sel instanceof CellSelection) && $f.end() > $f.start()) {
          if (sel.from !== $f.start() || sel.to !== $f.end()) {
            view.dispatch(
              state.tr.setSelection(TextSelection.create(state.doc, $f.start(), $f.end())),
            );
            return true;
          }
        }
        view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, $f.before(d))));
        return true;
      },
    };
  },
});

function tableDepth(state: EditorState) {
  const $f = state.selection.$from;
  for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'table') return d;
  return -1;
}

/** Щелчок по внешнему краю таблицы (5px) выделяет её целиком. */
const EDGE = 5;
const tableEdgeSelect = new Plugin({
  props: {
    handleDOMEvents: {
      mousedown(view, e) {
        const wrap = (e.target as Element | null)?.closest?.('.md-table');
        const table = wrap?.querySelector('table');
        if (!wrap || !table) return false;
        const r = table.getBoundingClientRect();
        const near =
          e.clientX - r.left < EDGE ||
          r.right - e.clientX < EDGE ||
          e.clientY - r.top < EDGE ||
          r.bottom - e.clientY < EDGE;
        if (!near) return false;
        let at = -1;
        view.state.doc.descendants((node, pos) => {
          if (at >= 0) return false;
          if (node.type.name === 'table' && view.nodeDOM(pos) === wrap) at = pos;
          return node.type.name !== 'table';
        });
        if (at < 0) return false;
        e.preventDefault();
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
        view.focus();
        return true;
      },
    },
  },
});

const MdTableRow = Node.create({
  name: 'tableRow',
  content: '(tableHeader | tableCell)+',
  parseHTML: () => [{ tag: 'tr' }],
  renderHTML: ({ HTMLAttributes }) => ['tr', HTMLAttributes, 0],
});

const MdTableHeader = Node.create({
  name: 'tableHeader',
  content: 'inline*',
  isolating: true,
  addAttributes: () => ({ ...ALIGN }),
  parseHTML: () => [{ tag: 'th' }],
  renderHTML: ({ HTMLAttributes }) => ['th', HTMLAttributes, 0],
});

const MdTableCell = Node.create({
  name: 'tableCell',
  content: 'inline*',
  isolating: true,
  addAttributes: () => ({ ...ALIGN }),
  parseHTML: () => [{ tag: 'td' }],
  renderHTML: ({ HTMLAttributes }) => ['td', HTMLAttributes, 0],
});

/* ── ССЫЛКА ───────────────────────────────────────────────────────────────────────────────── */

/**
 * Ссылка — меткой, адрес правится в окошке (`link-bubble.tsx`). По щелчку не открывается: щелчок
 * в редакторе ставит каретку. Голые адреса НЕ превращаются в ссылки при наборе — разметчик и так
 * покажет их ссылкой, а лишний `[адрес](адрес)` в тексте был бы правкой, которой не просили.
 */
const MdLink = Link.extend({
  inclusive: false,
  addAttributes() {
    return {
      href: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('href') },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const href = String(HTMLAttributes.href ?? '');
    return [
      'a',
      {
        href,
        'data-file': /^\/files\/\d+$/.test(href) ? '' : undefined,
        rel: 'noopener noreferrer',
      },
      0,
    ];
  },
  addKeyboardShortcuts: () => ({}),
}).configure({ openOnClick: false, autolink: false, linkOnPaste: false });

/** Клавиши, которые держит хост: ⌘K (окно ссылки) и ⌘E/⌘S заметки. */
export const HostKeys = Extension.create<{ onLink: () => boolean }>({
  name: 'mdHostKeys',
  priority: 1000,
  addOptions: () => ({ onLink: () => false }),
  addKeyboardShortcuts() {
    return {
      'Mod-k': () => this.options.onLink(),
      // Зачёркнутый: ⌘⇧X, как в Google Docs и Notion; ⌘⇧S Tiptap тоже работает.
      'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
    };
  },
});

export function markdownExtensions(opts: { onLink: () => boolean }) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      blockquote: false,
      listItem: false,
      code: false,
      link: false,
      underline: false,
      trailingNode: false,
      listKeymap: false,
    }),
    RawAttrs,
    MdListItem,
    MdBlockquote,
    MdCode,
    MdLink,
    MdImage,
    MdEmptyLink,
    MdFileLink,
    MdToken,
    TableRoles,
    MdTable,
    MdTableRow,
    MdTableHeader,
    MdTableCell,
    HostKeys.configure({ onLink: opts.onLink }),
  ];
}
