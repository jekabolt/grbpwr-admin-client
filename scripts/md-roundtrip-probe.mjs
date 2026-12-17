// MARKDOWN ⇄ ВИЗУАЛЬНЫЙ РЕДАКТОР: ТУДА-ОБРАТНО БЕЗ ПОТЕРЬ.
//
// Описания задач, комментарии и заметки хранятся markdown; визуальный редактор правит их деревом
// (`shared/markdown-editor/md-convert.ts`). Три вопроса к каждому тексту:
//   0. схема — дерево принимает настоящая схема редактора (а не только этот модуль);
//   1. ровно — открыли и закрыли, не тронув: текст тот же до знака;
//   2. правка — каждый блок переписан заново (как после правки): читатель видит то же;
//   3. точка — переписанный текст переписывается в себя же (второе сохранение ничего не меняет).
//
//   node scripts/md-roundtrip-probe.mjs                 — встроенные образцы
//   node scripts/md-roundtrip-probe.mjs texts.json      — плюс живые тексты: JSON-массив строк
//                                                         или объект из массивов строк
import { build as esbuild } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const outfile = resolve(tmpdir(), `md-roundtrip-${process.pid}.mjs`);
await esbuild({
  entryPoints: [resolve(HERE, 'md-roundtrip-entry.ts')],
  bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile, logLevel: 'warning',
  absWorkingDir: REPO, jsx: 'automatic',
  alias: {
    components: resolve(REPO, 'src/components'), lib: resolve(REPO, 'src/lib'),
    api: resolve(REPO, 'src/api'), utils: resolve(REPO, 'src/utils'),
    ui: resolve(REPO, 'src/ui'), constants: resolve(REPO, 'src/constants'),
  },
});
const m = await import(pathToFileURL(outfile).href);

const SAMPLES = [
  '',
  'one line',
  '\n\nleading blanks\n',
  'para one\nsecond line\n\n\n\npara two   \n',
  '# title\n## sub\n### small\n####not a heading',
  '* star item\n+ plus item\n  - nested **bold**\n\n1) first\n3. third\n10. tenth',
  '> quote line\n>second\n> **bold** and [link](https://x.com/a)',
  '```js\nconst a = `x`;\n# not heading\n```\nafter',
  '```\nunterminated\nfence',
  '| a | b |\n|:--|--:|\n| 1 | 2 \\| 3 |\nnext para',
  '---\n***\n___',
  'see https://allegro.pl/oferta/123 and [shop](https://shop.com) or **2 x 144,90 zł !!!! в карточке**',
  '![pic](/files/12) ![pic2](/files/13)',
  'ткани закупленные\n[Закупка ткани Прато.html](/files/44)\n- [plan.pdf](/files/7) **[b](/files/8)**',
  'text ![media 3](https://cdn.x.com/a.jpg) more [file](/files/4) `code` *it* ***both***',
  'before\n[[media:12#3]]\n[[sheet:5]] tail\nafter',
  '**[bold link](https://a.b)** and [](https://empty)',
  'trailing spaces  \n\ttab line\n',
  'a * b * c and 2*3*4 and **unclosed',
  '**a****b** x **[b](https://u.io)** *[c](/files/2)* `k`**z**',
  '- a\n  - b\n    - c\n1. x\n   2. y',
  '|  |  |\n| --- | --- |\n|  |  |',
  'intro\n| name | qty |\n| :---: | ---: |\n| **cotton** | [2](/files/3) |\n|  | `x` |',
];

const texts = [...SAMPLES.map((t, i) => ({ where: `образец ${i}`, t }))];
for (const path of process.argv.slice(2)) {
  const j = JSON.parse(await readFile(path, 'utf8'));
  const groups = Array.isArray(j) ? { [path]: j } : j;
  for (const [k, arr] of Object.entries(groups))
    arr.forEach((t, i) => typeof t === 'string' && texts.push({ where: `${k}#${i}`, t }));
}

const strip = (n) => {
  if (Array.isArray(n)) return n.map(strip);
  if (!n || typeof n !== 'object') return n;
  const o = {};
  for (const [k, v] of Object.entries(n)) if (k !== 'raw') o[k] = strip(v);
  return o;
};

let bad = 0;
const fails = { схема: 0, ровно: 0, правка: 0, точка: 0 };
const show = (what, where, a, b) => {
  bad++;
  fails[what]++;
  if (fails[what] <= 5)
    console.log(`  FAIL ${what} ${where}\n    было: ${JSON.stringify(a).slice(0, 300)}\n    стало: ${JSON.stringify(b).slice(0, 300)}`);
};
for (const { where, t } of texts) {
  let viaEditor;
  try {
    viaEditor = m.throughEditor(m.mdToDoc(t));
  } catch (e) {
    show('схема', where, t, String(e));
    continue;
  }
  const back = m.docToMd(viaEditor);
  if (back !== t) show('ровно', where, t, back);
  const edited = m.docToMd(m.throughEditor(strip(m.mdToDoc(t))));
  if (m.readerShape(edited) !== m.readerShape(t)) show('правка', where, m.readerShape(t), m.readerShape(edited));
  const again = m.docToMd(m.throughEditor(strip(m.mdToDoc(edited))));
  if (again !== edited) show('точка', where, edited, again);
}
// Таблица правкой: пустая вставка → клетки → строки/столбцы → GFM → снова таблица.
const te = m.tableEditing();
const teOk =
  te.rows === 3 && te.cols === 2 && te.md === te.reread &&
  /\| name\s*\| qty\s*\|/.test(te.md) && /\| cotton\s*\| 2\s*\|/.test(te.md);
if (!teOk) {
  bad = true;
  console.log('таблица правкой: ✗', JSON.stringify(te));
} else console.log(`таблица правкой: ✓ ${te.rows}×${te.cols}`);
console.log(`${texts.length} текстов; схема −${fails.схема}, ровно −${fails.ровно}, правка −${fails.правка}, точка −${fails.точка}`);
process.exit(bad ? 1 : 0);
