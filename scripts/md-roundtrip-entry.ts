// Перевод markdown ⇄ редактор вместе с НАСТОЯЩЕЙ схемой редактора — собирается md-roundtrip-probe.mjs.
import { getSchema } from '@tiptap/react';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  goToNextCell,
} from '@tiptap/pm/tables';
import { markdownExtensions } from 'components/shared/markdown-editor/extensions';
import {
  docToMd,
  fromEditor,
  mdToDoc,
  readerShape,
  type JSONNode,
} from 'components/shared/markdown-editor/md-convert';

const schema = getSchema(markdownExtensions({ onLink: () => false }));

/** Как редактор: дерево проходит через схему (проверка, склейка текста, порядок пометок). */
export function throughEditor(doc: JSONNode): JSONNode {
  const node = PMNode.fromJSON(schema, doc);
  node.check();
  return fromEditor(node.toJSON() as JSONNode);
}

export { docToMd, mdToDoc, readerShape };

/**
 * ТАБЛИЦА — ПРАВКОЙ, А НЕ ТЕКСТОМ. Пустая таблица вставляется узлом (как кнопкой «table»),
 * клетки заполняются, строки и столбцы добавляются и удаляются командами редактора, и итог
 * обязан быть таблицей GFM, которая читается обратно в ту же таблицу.
 */
export function tableEditing(): { md: string; reread: string; rows: number; cols: number } {
  const cell = (type: string, text: string) => ({
    type,
    attrs: { align: 'left' },
    content: text ? [{ type: 'text', text }] : [],
  });
  const empty = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('tableHeader', ''), cell('tableHeader', '')] },
          { type: 'tableRow', content: [cell('tableCell', ''), cell('tableCell', '')] },
        ],
      },
    ],
  };
  let state = EditorState.create({ schema, doc: PMNode.fromJSON(schema, empty) });
  const run = (cmd: (s: EditorState, d: (tr: Transaction) => void) => boolean) => {
    cmd(state, (tr) => (state = state.apply(tr)));
  };
  // Каретка в первую клетку шапки и набор текста по клеткам — Tab ходит тем же goToNextCell.
  const firstCell = () => {
    let at = -1;
    state.doc.descendants((n, pos) => {
      if (at < 0 && n.type.name === 'tableHeader') at = pos + 1;
    });
    return at;
  };
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, firstCell())));
  const words = ['name', 'qty', 'cotton', '2'];
  for (let i = 0; i < words.length; i++) {
    state = state.apply(state.tr.insertText(words[i]));
    if (i < words.length - 1) run(goToNextCell(1));
  }
  // Каретка в клетку (строка r, столбец c) — как щелчок по ней.
  const goTo = (r: number, c: number) => {
    let at = -1;
    let row = -1;
    state.doc.descendants((n, pos) => {
      if (n.type.name === 'tableRow') {
        row += 1;
        let col = 0;
        n.forEach((_cell, off) => {
          if (row === r && col === c) at = pos + 1 + off + 1;
          col += 1;
        });
      }
    });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
  };
  run(addRowAfter); // строка под «cotton»
  run(addColumnAfter); // столбец справа от «qty»
  goTo(2, 2);
  state = state.apply(state.tr.insertText('x'));
  goTo(0, 2);
  run(deleteColumn); // убрать добавленный столбец
  goTo(1, 0);
  run(addRowAfter);
  goTo(3, 1);
  run(deleteRow); // убрать одну из пустых строк
  const md = docToMd(fromEditor(state.doc.toJSON() as JSONNode));
  const back = mdToDoc(md);
  const table = (back.content ?? []).find((n) => n.type === 'table');
  const rows = table?.content?.length ?? 0;
  const cols = table?.content?.[0]?.content?.length ?? 0;
  const reread = docToMd(throughEditor(back));
  return { md, reread, rows, cols };
}
