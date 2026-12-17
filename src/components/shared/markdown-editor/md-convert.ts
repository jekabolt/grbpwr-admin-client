import { folderRefId } from 'components/shared/markdown/refs';
import { parse, type Block } from 'components/shared/markdown/doc';
import {
  isTableRow,
  parseTable,
  serializeTable,
  splitCells,
  type TableAlign,
} from 'components/shared/markdown/table';

/**
 * MARKDOWN ⇄ ДЕРЕВО ВИЗУАЛЬНОГО РЕДАКТОРА — БЕЗ ПОТЕРЬ.
 *
 * Хранится по-прежнему markdown: его читают разметчик (`shared/markdown/doc.tsx`), публичная
 * страница файла, помощник AI, сравнение версий заметки и MCP. Редактор — только способ его
 * править. Отсюда два требования, и оба проверяются тестом на живых текстах
 * (`scripts/md-roundtrip.mjs`):
 *
 * 1. НЕТРОНУТОЕ НЕ МЕНЯЕТСЯ НИ НА ЗНАК. Каждый блок помнит свой исходный текст (`raw`). При записи
 *    блок, чьё содержимое совпадает с тем, что даёт разбор его `raw`, пишется своим `raw` — со
 *    звёздочками вместо дефисов, `1)` вместо `1.`, лишними пробелами, тремя пустыми строками.
 *    Иначе первая правка старой заметки показала бы «изменения» во всём тексте.
 * 2. ПРАВЛЕННОЕ ЧИТАЕТСЯ ТАК ЖЕ. Изменённый блок пишется каноничным markdown, который разметчик
 *    понимает ровно так, как его показывал редактор.
 *
 * Грамматика — ровно грамматика `doc.tsx`, не CommonMark: строчные блоки, плоские списки,
 * заголовки до `###`, ссылки и картинки `[..](..)`, `**`, `*`, `` ` ``, таблицы, ограды кода.
 * Плюс две строки задач: `[[media:N]]` и `[[sheet:N]]` — неделимые плашки.
 */

export type JSONMark = { type: string; attrs?: Record<string, unknown> };
export type JSONNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JSONNode[];
  text?: string;
  marks?: JSONMark[];
};

/* ───────────────────────────── inline ───────────────────────────── */

/**
 * Тот же порядок, что у `INLINE` в `doc.tsx`, плюс `***жирный курсив***` первым: иначе
 * `**` съел бы его как жирный со звёздочкой внутри.
 */
const INLINE =
  /(`[^`]+`)|(\*\*\*[^*]+?\*\*\*)|(\*\*[^*]+?\*\*)|(\*[^*\s][^*]*?\*)|(!?\[[^\]]*\]\([^)\s]*\))|(~~[^~\s][^~]*?~~)/g;

const TOKEN_LINE = /\[\[(?:media:\d+(?:#\d+)?|sheet:\d+)\]\]/;

function text(t: string, marks: JSONMark[]): JSONNode | null {
  if (!t) return null;
  return marks.length ? { type: 'text', text: t, marks } : { type: 'text', text: t };
}

export function parseInline(src: string, marks: JSONMark[] = []): JSONNode[] {
  const out: JSONNode[] = [];
  const push = (n: JSONNode | null) => {
    if (n) out.push(n);
  };
  const re = new RegExp(INLINE.source, 'g');
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    push(text(src.slice(last, m.index), marks));
    const tok = m[0];
    if (m[1]) push(text(tok.slice(1, -1), [...marks, { type: 'code' }]));
    else if (m[2])
      out.push(...parseInline(tok.slice(3, -3), [...marks, { type: 'bold' }, { type: 'italic' }]));
    else if (m[3]) out.push(...parseInline(tok.slice(2, -2), [...marks, { type: 'bold' }]));
    else if (m[4]) out.push(...parseInline(tok.slice(1, -1), [...marks, { type: 'italic' }]));
    else if (m[6]) out.push(...parseInline(tok.slice(2, -2), [...marks, { type: 'strike' }]));
    else {
      const image = tok.startsWith('!');
      const mid = tok.indexOf('](');
      const label = tok.slice(image ? 2 : 1, mid);
      const href = tok.slice(mid + 2, -1);
      if (image) out.push({ type: 'mdImage', attrs: { src: href, alt: label } });
      else if (label === '') out.push({ type: 'mdEmptyLink', attrs: { href } });
      // Файл библиотеки сам по себе (без жирного/курсива вокруг) — плитка-превью, как в показе.
      else if (!marks.length && (/^\/files\/\d+$/.test(href) || folderRefId(href) !== null))
        out.push({ type: 'mdFileLink', attrs: { href, label } });
      else push(text(label, [...marks, { type: 'link', attrs: { href } }]));
    }
    last = m.index + tok.length;
  }
  push(text(src.slice(last), marks));
  return out;
}

const has = (n: JSONNode, t: string) => !!n.marks?.some((m) => m.type === t);
const hrefOf = (n: JSONNode) =>
  (n.marks?.find((m) => m.type === 'link')?.attrs?.href as string | undefined) ?? null;

/** Пробелы по краям выносятся за маркеры: `* x*` разметчик курсивом не считает. */
function wrap(s: string, mk: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  return m[2] ? `${m[1]}${mk}${m[2]}${mk}${m[3]}` : s;
}

/**
 * Строка из inline-узлов. Порядок вложенности — тот, что разметчик умеет показать:
 * жирный/курсив СНАРУЖИ ссылки (`**[a](u)**`), код — только сам по себе (подпись ссылки
 * разметчик рисует простым текстом, поэтому код внутри ссылки теряет моноширинность, а не ссылку).
 */
export function serializeInline(nodes: JSONNode[] | undefined, breakAs = '\n'): string {
  if (!nodes) return '';
  // Склейка соседних кусков одной ссылки: «[**жир**обычн](u)» пишется ОДНОЙ ссылкой, а не двумя.
  type Run = {
    href: string | null;
    bold: boolean;
    italic: boolean;
    strike: boolean;
    parts: JSONNode[];
  };
  const runs: Run[] = [];
  for (const n of nodes) {
    if (n.type === 'hardBreak') {
      runs.push({ href: null, bold: false, italic: false, strike: false, parts: [n] });
      continue;
    }
    const href = n.type === 'text' ? hrefOf(n) : null;
    const bold = n.type === 'text' && has(n, 'bold');
    const italic = n.type === 'text' && has(n, 'italic');
    const strike = n.type === 'text' && has(n, 'strike');
    const prev = runs[runs.length - 1];
    if (
      prev &&
      prev.href === href &&
      prev.bold === bold &&
      prev.italic === italic &&
      prev.strike === strike &&
      n.type === 'text' &&
      prev.parts[0].type === 'text'
    )
      prev.parts.push(n);
    else runs.push({ href, bold, italic, strike, parts: [n] });
  }
  let out = '';
  for (const r of runs) {
    let s = '';
    for (const n of r.parts) {
      if (n.type === 'hardBreak') s += breakAs;
      else if (n.type === 'mdImage') s += `![${n.attrs?.alt ?? ''}](${n.attrs?.src ?? ''})`;
      else if (n.type === 'mdEmptyLink') s += `[](${n.attrs?.href ?? ''})`;
      else if (n.type === 'mdFileLink') s += `[${n.attrs?.label ?? ''}](${n.attrs?.href ?? ''})`;
      else if (n.type === 'text') s += has(n, 'code') && !r.href ? `\`${n.text}\`` : n.text ?? '';
    }
    if (r.href !== null) {
      // Голый адрес, подписанный самим собой, — автоссылка: пишется как набран.
      s = s === r.href && /^https?:\/\//i.test(s) ? s : `[${s}](${r.href})`;
    }
    if (r.bold && r.italic) s = wrap(s, '***');
    else if (r.bold) s = wrap(s, '**');
    else if (r.italic) s = wrap(s, '*');
    if (r.strike) s = wrap(s, '~~');
    out += s;
  }
  return out;
}

/** Строки → inline-узлы с переводами строк между ними. */
function linesInline(lines: string[]): JSONNode[] {
  const out: JSONNode[] = [];
  lines.forEach((l, i) => {
    if (i > 0) out.push({ type: 'hardBreak' });
    out.push(...parseInline(l));
  });
  return out;
}

/* ───────────────────────────── blocks ───────────────────────────── */

const LIST_UL = /^(\s*)([-*+])(\s+)/;
const LIST_OL = /^(\s*)(\d+)([.)])(\s+)/;
const indentOf = (ws: string) => Math.min(3, Math.floor(ws.replace(/\t/g, '  ').length / 2));

function para(content: JSONNode[], raw?: string[]): JSONNode {
  const n: JSONNode = { type: 'paragraph' };
  if (raw) n.attrs = { raw };
  if (content.length) n.content = content;
  return n;
}

function blockToNode(b: Block, raw: string[]): JSONNode {
  switch (b.kind) {
    case 'gap':
      return para([], raw);
    case 'rule':
      return { type: 'horizontalRule', attrs: { raw } };
    case 'h1':
    case 'h2':
    case 'h3': {
      const n: JSONNode = { type: 'heading', attrs: { level: Number(b.kind[1]), raw } };
      const c = parseInline(b.lines[0]);
      if (c.length) n.content = c;
      return n;
    }
    case 'quote':
      return { type: 'blockquote', attrs: { raw }, content: [para(linesInline(b.lines))] };
    case 'ul':
    case 'ol': {
      const ordered = b.kind === 'ol';
      const items = raw.map((line, i) => {
        const m = ordered ? LIST_OL.exec(line) : LIST_UL.exec(line);
        const indent = m ? indentOf(m[1]) : 0;
        const c = parseInline(b.lines[i] ?? '');
        return {
          type: 'listItem',
          attrs: { indent, raw: [line] },
          content: [para(c)],
        } as JSONNode;
      });
      const first = ordered ? LIST_OL.exec(raw[0]) : null;
      return {
        type: ordered ? 'orderedList' : 'bulletList',
        attrs: ordered ? { start: first ? Number(first[2]) : 1, raw } : { raw },
        content: items,
      };
    }
    case 'code': {
      const n: JSONNode = { type: 'codeBlock', attrs: { raw } };
      const body = b.lines.join('\n');
      if (body) n.content = [{ type: 'text', text: body }];
      return n;
    }
    case 'table': {
      const t = parseTable(b.lines)!;
      const cell = (type: string, src: string, align: TableAlign) => {
        const n: JSONNode = { type, attrs: { align } };
        const c = parseInline(src);
        if (c.length) n.content = c;
        return n;
      };
      return {
        type: 'table',
        attrs: { raw },
        content: [
          { type: 'tableRow', content: t.header.map((h, i) => cell('tableHeader', h, t.align[i])) },
          ...t.rows.map((r) => ({
            type: 'tableRow',
            content: r.map((c, i) => cell('tableCell', c, t.align[i])),
          })),
        ],
      };
    }
    default:
      return para(linesInline(b.lines), raw);
  }
}

/**
 * Разбор куска без строк-плашек. Границы блоков берутся из `Block.line` разметчика: блок занимает
 * строки от своей до начала следующего, и это и есть его `raw`.
 */
function chunkToNodes(lines: string[]): JSONNode[] {
  const blocks = parse(lines.join('\n'));
  const out: JSONNode[] = [];
  // Пустые строки в начале куска разметчик молча пропускает; редактор хранит их пустым абзацем.
  const firstAt = blocks.length ? blocks[0].line : lines.length;
  if (firstAt > 0) out.push(para([], lines.slice(0, firstAt)));
  blocks.forEach((b, i) => {
    const end = i + 1 < blocks.length ? blocks[i + 1].line : lines.length;
    const raw = lines.slice(b.line, end);
    if (b.kind === 'table' && !parseTable(b.lines)) {
      out.push(para(linesInline(b.lines), raw));
      return;
    }
    out.push(blockToNode(b, raw));
  });
  return out;
}

export function mdToDoc(src: string): JSONNode {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: JSONNode[] = [];
  let chunk: string[] = [];
  const flush = () => {
    if (chunk.length) out.push(...chunkToNodes(chunk));
    chunk = [];
  };
  for (const line of lines) {
    if (TOKEN_LINE.test(line)) {
      flush();
      out.push({ type: 'mdToken', attrs: { line } });
    } else chunk.push(line);
  }
  flush();
  if (!out.length) out.push(para([], ['']));
  return { type: 'doc', content: out };
}

/* ───────────────────────────── serialize ───────────────────────────── */

/** Сравнение без `raw` и без порядка ключей: «то же ли содержимое, что даёт разбор `raw`». */
function canon(n: unknown): string {
  return JSON.stringify(inlineNormal(n), (k, v) => {
    if (k === 'raw') return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const o: Record<string, unknown> = {};
      for (const key of Object.keys(v).sort()) {
        const val = (v as Record<string, unknown>)[key];
        // Пустые attrs/content и атрибуты по умолчанию не отличают узлы.
        if (val === undefined || val === null) continue;
        if (Array.isArray(val) && !val.length) continue;
        if (
          key === 'attrs' &&
          val &&
          typeof val === 'object' &&
          !Object.keys(val).filter((x) => x !== 'raw').length
        )
          continue;
        o[key] = val;
      }
      return o;
    }
    return v;
  });
}

const markKey = (m: JSONMark) => m.type + (m.attrs?.href !== undefined ? `:${m.attrs.href}` : '');

/**
 * Вид строки, каким его держит редактор: пометки в одном порядке, соседние куски текста с
 * одинаковыми пометками — одним куском (`**a****b**` у редактора — это «ab» жирным).
 */
function inlineNormal(n: unknown): unknown {
  if (Array.isArray(n)) {
    const out: unknown[] = [];
    for (const raw of n.map(inlineNormal)) {
      const cur = raw as JSONNode;
      const prev = out[out.length - 1] as JSONNode | undefined;
      if (
        cur?.type === 'text' &&
        prev?.type === 'text' &&
        (prev.marks ?? []).map(markKey).join('|') === (cur.marks ?? []).map(markKey).join('|')
      ) {
        out[out.length - 1] = { ...prev, text: (prev.text ?? '') + (cur.text ?? '') };
      } else out.push(raw);
    }
    return out;
  }
  if (!n || typeof n !== 'object') return n;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(n)) {
    if (k === 'marks' && Array.isArray(v))
      o[k] = v.length
        ? [...(v as JSONMark[])].sort((a, b) => markKey(a).localeCompare(markKey(b)))
        : undefined;
    else o[k] = inlineNormal(v);
  }
  return o;
}

/** Какие атрибуты узла значат что-то для markdown. Прочие (у ссылки `target`, у ячейки `colspan`) — шум редактора. */
const KEEP: Record<string, string[]> = {
  paragraph: ['raw'],
  heading: ['level', 'raw'],
  blockquote: ['raw'],
  bulletList: ['raw'],
  orderedList: ['start', 'raw'],
  listItem: ['indent', 'raw'],
  codeBlock: ['raw'],
  horizontalRule: ['raw'],
  table: ['raw'],
  tableHeader: ['align'],
  tableCell: ['align'],
  mdImage: ['src', 'alt'],
  mdEmptyLink: ['href'],
  mdFileLink: ['href', 'label'],
  mdToken: ['line'],
  link: ['href'],
};

function pick(type: string, attrs: Record<string, unknown> | undefined) {
  const keep = KEEP[type];
  if (!keep || !attrs) return undefined;
  const o: Record<string, unknown> = {};
  for (const k of keep) if (attrs[k] !== undefined && attrs[k] !== null) o[k] = attrs[k];
  return Object.keys(o).length ? o : undefined;
}

/** JSON редактора → JSON этого модуля: только значимые атрибуты. */
export function fromEditor(n: JSONNode): JSONNode {
  const out: JSONNode = { type: n.type };
  const attrs = pick(n.type, n.attrs);
  if (attrs) out.attrs = attrs;
  if (n.text !== undefined) out.text = n.text;
  if (n.marks?.length)
    out.marks = n.marks.map((m) => {
      const a = pick(m.type, m.attrs);
      return a ? { type: m.type, attrs: a } : { type: m.type };
    });
  if (n.content) out.content = n.content.map(fromEditor);
  return out;
}

function rawOf(n: JSONNode): string[] | null {
  const r = n.attrs?.raw;
  return Array.isArray(r) && r.every((x) => typeof x === 'string') ? (r as string[]) : null;
}

/** Блок не трогали, если разбор его `raw` даёт ровно его же. */
function untouched(n: JSONNode, raw: string[]): boolean {
  const again = chunkToNodes(raw);
  return again.length === 1 && canon(again[0]) === canon(n);
}

function itemLine(item: JSONNode, marker: string): string {
  const raw = rawOf(item);
  const p = item.content?.[0];
  const body = serializeInline(p?.content, ' ');
  if (raw && raw.length === 1) {
    const ordered = /^\d/.test(marker);
    const m = ordered ? LIST_OL.exec(raw[0]) : LIST_UL.exec(raw[0]);
    if (
      m &&
      indentOf(m[1]) === Number(item.attrs?.indent ?? 0) &&
      raw[0].slice(m[0].length) === body
    )
      return raw[0];
  }
  return '  '.repeat(Number(item.attrs?.indent ?? 0)) + marker + body;
}

function blockLines(n: JSONNode): string[] {
  const raw = rawOf(n);
  if (raw && untouched(n, raw)) return raw;
  switch (n.type) {
    case 'paragraph': {
      if (!n.content?.length) return raw && raw.every((l) => !l.trim()) ? raw : [''];
      return serializeInline(n.content).split('\n');
    }
    case 'heading':
      return ['#'.repeat(Number(n.attrs?.level ?? 1)) + ' ' + serializeInline(n.content, ' ')];
    case 'horizontalRule':
      return ['---'];
    case 'mdToken':
      return [String(n.attrs?.line ?? '')];
    case 'blockquote':
      return (n.content ?? [])
        .flatMap((p) => serializeInline(p.content).split('\n'))
        .map((l) => (l ? `> ${l}` : '>'));
    case 'bulletList':
      return (n.content ?? []).map((it) => itemLine(it, '- '));
    case 'orderedList': {
      const start = Number(n.attrs?.start ?? 1) || 1;
      return (n.content ?? []).map((it, i) => itemLine(it, `${start + i}. `));
    }
    case 'codeBlock': {
      const open = raw && /^\s*```/.test(raw[0]) ? raw[0] : '```';
      const body = n.content?.map((c) => c.text ?? '').join('') ?? '';
      return [open, ...(body === '' ? [] : body.split('\n')), '```'];
    }
    case 'table': {
      const rows = n.content ?? [];
      const head = rows[0]?.content ?? [];
      const width = Math.max(1, head.length);
      const cells = (r: JSONNode) =>
        Array.from({ length: width }, (_, i) => serializeInline(r.content?.[i]?.content, ' '));
      return serializeTable({
        header: cells(rows[0] ?? { type: 'tableRow' }),
        align: Array.from(
          { length: width },
          (_, i) => (head[i]?.attrs?.align as TableAlign) || 'left',
        ),
        rows: rows.slice(1).map(cells),
      }).lines;
    }
    default:
      return n.content ? [serializeInline(n.content)] : [];
  }
}

export function docToMd(doc: JSONNode): string {
  // Блоки идут строка в строку: соседние абзацы при следующем чтении сольются в один с переносом —
  // на экране это то же самое (абзацы в редакторе без отступов, пустая строка — свой абзац).
  // Исключение одно: таблица доедает следующую строку с чертой, поэтому после неё — пустая строка.
  const lines: string[] = [];
  let prev: JSONNode | null = null;
  for (const n of doc.content ?? []) {
    const own = blockLines(n);
    if (prev?.type === 'table' && own.length && isTableRow(own[0]) && own[0].trim()) lines.push('');
    lines.push(...own);
    prev = n;
  }
  return lines.join('\n');
}

/**
 * Для сравнений в тестах: то, что видит читатель, — блоки, отступы пунктов и строки как дерево
 * пометок (`**a****b**` и `**ab**` читатель видит одинаково), без привязки к номерам строк.
 */
export function readerShape(src: string): string {
  const line = (l: string) => canon(parseInline(l.trimEnd()));
  return JSON.stringify(
    parse(src).map((b) => ({
      k: b.kind === 'gallery' ? 'p' : b.kind,
      i: b.indents,
      l:
        b.kind === 'table'
          ? (() => {
              const t = parseTable(b.lines);
              return t
                ? { ...t, header: t.header.map(line), rows: t.rows.map((r) => r.map(line)) }
                : b.lines;
            })()
          : b.kind === 'code'
            ? b.lines
            : b.lines.map(line),
    })),
  );
}

export { splitCells };
