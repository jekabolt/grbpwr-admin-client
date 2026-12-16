// Перевод markdown ⇄ редактор вместе с НАСТОЯЩЕЙ схемой редактора — собирается md-roundtrip-probe.mjs.
import { getSchema } from '@tiptap/react';
import { Node as PMNode } from '@tiptap/pm/model';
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
