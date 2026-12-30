import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || process.env.LEKALO_REPORT || 'test-results/20e/review';
const rows = readFileSync(join(dir, 'results.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s));
const summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
const before = JSON.parse(readFileSync(new URL('./before-20e.json', import.meta.url)));
const escape = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const labels = {
  archive: 'Ошибка ZIP',
  preview: 'Только просмотр',
  opened: 'Открыт',
  saved: 'ZIP сохранён',
  roundtrip: 'DXF проверен',
  export: 'Выдача остановлена',
  reopen: 'Ошибка чтения',
  import: 'Не открыт',
  read: 'Ошибка файла',
};
const label = (k) => escape(labels[k] || k || 'Новый');
const failed = new Set(summary.failures.map(([id]) => id));
const row = (r) => {
  const issue = [
    r.error,
    ...(r.outlineChanges ? ['Требует выбора · снимок → черновик', ...r.outlineChanges] : []),
    ...(r.reasons || []).map(([id, title, why]) => [id, title, why].join(' · ')),
  ]
    .filter(Boolean)
    .join('\n');
  const earlier = before[r.id]?.[0];
  const success = ['saved', 'roundtrip'].includes(r.stage);
  const improved =
    (success && earlier !== r.stage) || (earlier === 'import' && r.stage === 'export');
  return (
    '<tr data-stage="' +
    escape(r.stage) +
    '" data-conflict="' +
    Number(!!r.outlineChanges) +
    '" data-flat="' +
    Number(!!r.previewOnly) +
    '" data-marks="' +
    Number(
      !!r.reasons?.some(([, title]) => title === 'Imported notch') ||
        /Notch [0-9]/.test(r.error ?? ''),
    ) +
    '" data-gain="' +
    Number(improved) +
    '" data-fail="' +
    Number(failed.has(r.id)) +
    '"><td>' +
    escape(r.name) +
    '<small>' +
    escape(r.id) +
    (r.appliedRul ? ' · RUL' : '') +
    '</small></td><td>' +
    label(earlier) +
    '</td><td class="' +
    (success && !r.outlineChanges ? 'pass' : 'warn') +
    '">' +
    (r.previewOnly ? 'Просмотр слоёв' : label(r.stage)) +
    '</td><td>' +
    escape(r.pieces ?? '—') +
    '</td><td>' +
    escape(r.range?.join(' · ') || '—') +
    '</td><td>' +
    escape(issue || '—') +
    '</td></tr>'
  );
};
const head = `<!DOCTYPE html><html lang="ru"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lekalo / Проверка 20E</title>
<style>body{margin:0 auto;padding:24px;color:#18181c;font:14px/1.5 system-ui;max-width:1600px}h1{font-size:21px;margin:6px 0}header,small{font:12px/1.5 ui-monospace,monospace;color:#555}small{display:block}nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:20px 0}input,select{background:white;border:1px solid #bbb;padding:10px;font:inherit;min-height:44px;max-width:100%}input{flex:1;min-width:170px}section{overflow:auto;max-height:70vh}table{width:100%;border-spacing:0;font-size:13px;text-align:left}th{position:sticky;top:0;background:#eee}td,th{border-bottom:1px solid #ddd;padding:10px;vertical-align:top}td:first-child{min-width:200px;max-width:25vw;overflow-wrap:anywhere}td:last-child{white-space:pre-wrap;overflow-wrap:anywhere;min-width:240px}td:nth-child(3){min-width:136px}.pass{color:#176739}.warn{color:#963900}tr[data-fail="1"]{background:#ffeded}tr:hover{background:#efefff}p{max-width:860px}</style>
<header>LEKALO / 20E / ЛОКАЛЬНАЯ ПРОВЕРКА</header>
<h1>Проверено ${rows.length} файлов и сочетаний DXF + RUL</h1>
<p>Сохранены и повторно открыты ${summary.totals.saved || 0} ZIP. В ${rows.filter((r) => r.outlineChanges).length} из них нужен выбор между сохранённым снимком и редактируемым контуром. Полный цикл выпуска в техкарту прошли ${summary.totals.roundtrip || 0} DXF. Выдача остановлена в ${summary.totals.export || 0} случаях. Для редактирования недоступно ${summary.totals.import || 0} исходников. У ${rows.filter((r) => r.previewOnly).length} есть просмотр слоёв.</p>
<p>Отклонений от контрольной версии — ${failed.size}. Известный отказ при импорте или выдаче может повторяться без регрессии. Сохранение ZIP подтверждает сохранность черновика и не заменяет проверку кроя перед производством.</p>
<nav><input id="query" type="search" placeholder="Поиск по файлу, детали или причине" aria-label="Поиск"><select id="filter" aria-label="Результат"><option value="">Все случаи</option><option value="conflict">Расхождения в ZIP</option><option value="gain">Стали доступны в 20E</option><option value="saved">ZIP сохранён</option><option value="roundtrip">DXF проверен</option><option value="export">Выдача остановлена</option><option value="import">Недоступно редактирование</option><option value="flat">Просмотр слоёв</option><option value="marks">Спорные надсечки</option><option value="fail">Отклонения</option></select><output aria-live="polite"></output></nav>
<section><table><thead><tr><th>Источник</th><th>До 20E</th><th>Сейчас</th><th>Деталей</th><th>Размеры</th><th>Диагностика редактора</th></tr></thead><tbody>`;
const tail = `</tbody></table></section>
<script>
const q=document.querySelector('#query'),sel=document.querySelector('#filter');
function show(){let n=0;for(const tr of document.querySelectorAll('tbody tr')){
 const match=!sel.value||tr.dataset.stage===sel.value||tr.dataset[sel.value]==='1';
 tr.hidden=!(match&&tr.textContent.toLowerCase().includes(q.value.toLowerCase()));
 if(!tr.hidden)n++}
 document.querySelector('output').textContent='Показано '+n;
}
q.addEventListener('input',show);sel.addEventListener('change',show);show();
</script></html>`;
writeFileSync(join(dir, 'review.html'), head + rows.map(row).join('\n') + tail, { mode: 0o600 });
