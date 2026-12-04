# -*- coding: utf-8 -*-
"""Generate the point 6 report from atomically completed browser results."""
from pathlib import Path
import os
import collections
import json

root = Path(__file__).resolve().parent
lab = root.parent
raw = root / 'ablations-audited'
def load(path):
    return json.loads(path.read_bytes())
groups = {'work32': load(lab.parent / 'queue-b2f075536/files.json'), 'A': load(lab / 'files-A.json')}
rules = {
    'bracketedRowRepair': ('select:703', 'Ветка spur с двумя готовыми соседними размерами. Без стадии нет предложения.'),
    'interiorFoldEdges': ('select:241', 'Семейство перед build. Пустая карта снимает ограничения рёбер внутреннего сгиба.'),
    'pairedGlyphCorner': ('select:772', 'Ветка corner_miss при одном исходном файле. Без стадии нет предложения угла.'),
    'printedTurnRestorer': ('select:552–553', 'Отключены фабрика индекса и коррекция негодного для автоматического принятия замкнутого контура. Возвращается исходный c.outer по ссылке.'),
    'repairPrintedMitres': ('select:840', 'Повторный поиск пустого размера возле текстовой метки. Без починки пропускается предложение.'),
    'replayCornerChoices': ('select:794', 'Отключена вся выдача стадии, включая присоединение cornerBase в месте вызова. Возвращается исходный c. Само тело replayCornerChoices при пустом списке правок только копирует вход.'),
    'restoreCrossingMarks': ('select:294', 'Пересечение рядов printed-marks. Остаются точки входного кольца по ссылке.'),
    'restoreNativeTurns': ('select:280', 'Повороты исходного штриха в printed-marks. Остаются точки входного кольца по ссылке.'),
    'restoreOrderedStroke': ('select:529', 'Попытка принять контур из упорядоченных PDF-штрихов. Без стадии нет предложения.'),
    'restoreRetracedCorner': ('select:426', 'Проверка готового замкнутого fill. Без fix пропускаются и удержание, и коррекция угла.'),
    'splicePrintedSpans': ('select:364, corner:430, paired-glyph-corner:179', 'Региональный поиск, просмотр печатного угла и парный знак. Во всех трёх местах возвращаются входные точки и пустой список вставок.'),
}
ops = {'cornerBase','operatorCorner','operatorSection','gapOptions','foldPanelAlternatives','guard','printedFragments','gradeHint','gradeRefusal','gradeDetail','leakAt','adjacentGrade'}
def keylist(items):
    return ', '.join(f'`{x}`' for x in items) or '—'
text = []
def line(s=''):
    text.append(s)
line('# Проверка 11 стадий выбора печатного контура')
line()
inputs = {g:[k for k in files if (lab/f'snap-{g}'/k/'browser-input.json').is_file()] for g,files in groups.items()}
cmp = [load(p) for p in (root/'ordered-work32').glob('*.json')]
line(f"Сравнение перед отключениями охватило {len(cmp)}/32 файлов work32, {sum(r['rows'] for r in cmp)} пар. Различий между сборками по координатам, статусу или источнику — {sum(len(r['changes']) for r in cmp)} пар.")
line()
line('Единица сравнения — пара seed и rank на выходе браузерного шага pieces. Для каждого доступного снимка выполняется контроль со всеми стадиями, затем отдельный повтор для каждой вызванной стадии. Вызов учитывается и при раннем возврате внутри функции. Числа столбцов с изменениями могут пересекаться. Равенство координат означает точное равенство сериализованного массива outer, включая порядок вершин. Источник по умолчанию — fill. Операторские данные включают основу и варианты угла, варианты разрыва и сгиба, а также вердикт с местами замечаний, фрагменты штрихов и данные градации. Для стадии углов по каждой изменённой паре дополнительно сравниваются точки и вердикт основы, которую интерфейс выбирает из operatorSection, cornerBase или основного контура.')
line()
line('Для измерения используется сборка codex/guard с verifySelectedCorners, зафиксированная во время опыта как 7f7470243. Патч трёх изменённых продуктовых файлов и SHA-256 нового ordered-corner.ts совпали с записанными до фиксации. SHA-256 всех 62 входных browser.wire.gz сверен с паспортами снимков, а идентификаторы PDF — с манифестами групп. В точках входа всех 11 реализаций установлен аварийный контроль: исполнение отключённой функции прерывает повтор до сохранения результата.')
line()
line('Измерительный Vite-плагин меняет выражения вызова в памяти. Вложенные вызовы splicePrintedSpans учитываются отдельно. Для replayCornerChoices измеряется снятие всей строки выдачи операторской базы. Это более широкое отключение, чем пропуск воспроизведения ранее сохранённых правок. Хеши отдельных полей позволяют отличить это изменение от переноса вершин наружного контура.')
line()
line('## Сводка по двум наборам')
line()
line('В дробях слева указано число файлов с изменениями, справа — число уже проверенных файлов для этой стадии. Уровень вывода — результат шага pieces после всех последующих стадий.')
line()
line('| Отключение | work32 | A | На каких файлах изменился результат |')
line('|---|---:|---:|---|')
for stage in rules:
    tally=[]; found=[]
    for group,keys in inputs.items():
        finished=0; changed=[]
        for key in sorted(keys):
            f=raw/group/key/(stage+'.json')
            if not f.exists(): continue
            v=load(f); finished+=1
            if v['changes'] or v.get('familyChanges'): changed.append(key)
        tally.append(f'{len(changed)}/{finished}')
        if changed: found.append(group+' · '+keylist(changed))
    listed=' / '.join(found) or '—'
    line(f"| {stage} | {tally[0]} | {tally[1]} | {listed} |")
line()
all_complete=True
for g,ids in inputs.items():
    line(f'## {g}')
    line()
    no = sorted(set(groups[g])-set(ids))
    done=sum(all((raw/g/k/(stage+'.json')).is_file() for stage in rules) for k in ids)
    line(f'Снимки pieces есть для {len(ids)} из {len(groups[g])} файлов. Полностью завершено файлов — {done}. Вызовы и невызовы ниже относятся к контролю со всеми включёнными стадиями.')
    zero=[k for k in ids if (raw/g/k/'reference.json').is_file() and not load(raw/g/k/'reference.json')['rows']]
    if zero:
        line()
        line('Шаг pieces вернул ноль пар на следующих доступных снимках — '+keylist(zero)+'.')
    if no:
        line()
        line('Файлы без входа pieces приведены отдельно от невызовов на проигранных снимках.')
        line()
        for k in no:
            stop=lab/f'snap-{g}'/k/'browser-stop.json'
            reason=load(stop).get('reason','').split('\n')[0] if stop.is_file() else ''
            if 'no vector drawing' in reason: reason='растровые страницы, остановка при извлечении'
            elif k=='2321fc8f67f4c0': reason='остановка на вопросе мастера по листам'
            elif k=='bf70db4103c311': reason='сборка не нашла плиток выкройки'
            line(f"- `{k}` · {Path(groups[g][k]['pdf']).name} · {reason or 'нет сохранённого входа pieces'}")
    line()
    line('| Стадия | Вызвана, файлов | Без вызова, файлов | Изменены файлы / пары | Координаты | Статус | Источник | Данные оператора |')
    line('|---|---:|---:|---:|---:|---:|---:|---:|')
    detail=[]
    for stage,(where,rule) in rules.items():
        called=[];miss=[];pending=[];effects=[];count=collections.Counter()
        for k in sorted(ids):
            d=raw/g/k
            f=d/(stage+'.json')
            if not f.is_file():
                if (d/'reference.json').is_file():
                    calls=load(d/'reference.json')['calls']
                    pending.append(k+(' (вызов подтверждён)' if stage in calls else ' (в контроле вызова нет)'))
                else:
                    pending.append(k)
                continue
            row=load(f)
            ref=load(d/'reference.json')
            assert row['called']==(stage in ref['calls'])
            if not row['called']:
                assert not row['changes']
                miss.append(k)
                continue
            sites=[s.split('@')[1] for s in ref['sites'] if s.startswith(stage+'@')]
            called.append(f"{k} ({', '.join(sites)})" if stage=='splicePrintedSpans' else k)
            changes=collections.Counter()
            for item in row['changes']:
                a,b=item.get('before'),item.get('after')
                count['pairs']+=1
                if not a or not b:
                    changes['пара добавлена' if b else 'пара удалена']+=1
                    continue
                fields={key for key in a['fields'].keys()|b['fields'].keys() if a['fields'].get(key)!=b['fields'].get(key)}
                for key in ['outer','status','source']:
                    if a[key]!=b[key]:
                        count[key]+=1
                        changes['outer' if key=='outer' else f"{key} {a[key]} → {b[key]}"]+=1
                count['ops']+=bool(fields & ops)
                if stage=='replayCornerChoices' and a['review']!=b['review']:
                    changes['показываемая основа или её вердикт']+=1
                for key in sorted(fields):
                    changes[key]+=1
                if not fields and a['outer']==b['outer'] and a['candidate']!=b['candidate']:
                    changes['только сериализация кандидата']+=1
            for seed,fields in row.get('familyChanges',{}).items():
                for field in fields:
                    changes[f'семейство {seed}, {field}']+=1
            if row['changes'] or row.get('familyChanges'):
                count['files']+=1
                ids_changed=[item.get('after',item.get('before')) for item in row['changes']]
                pairs=', '.join(f"{r['seed']}/{r['rank']}" for r in ids_changed)
                note=f" Seed/rank: {pairs}." if 0<len(ids_changed)<=12 else ''
                effects.append(f"- `{k}`, изменено пар — {len(ids_changed)}. "+', '.join(f'{k} × {v}' for k,v in changes.items())+'.'+note)
        all_complete &= not pending
        line(f"| {stage} | {len(called)} | {len(miss)} | {count['files']} / {count['pairs']} | {count['outer']} | {count['status']} | {count['source']} | {count['ops']} |")
        detail.extend(['',f'### {stage}','','Место вызова в ink-contour — '+where+'. '+rule,'','Вызван — '+keylist(called)+'.','','Без вызова — '+keylist(miss)+'.','',*(effects or ['Различий на завершённых повторах нет.'])])
        if stage=='replayCornerChoices':
            total_edits=sum(load(raw/g/k/'reference.json')['cornerEdits'] for k in ids if (raw/g/k/'reference.json').is_file())
            detail.extend(['',f'В контрольных входах, для которых получен результат, сохранённых правок corner — {total_edits}.'])
        if pending: detail.extend(['','Отключение не проверено — '+keylist(pending)+'.'])
    text+=detail
line()
line('## Прежние подтверждённые примеры')
line()
line('Эти сведения позволяют сопоставить список затронутых файлов с прежними проверками разработки. Их числа относятся к указанным версиям продукта.')
line()
line('- `interiorFoldEdges` проверяли на поясе Cher (26, 28, 32), `repairPrintedMitres` — на Georgina D, размер 18. [Отчёт по этим двум исправлениям](../../codex-port-report-5.md).')
line('- `printedTurnRestorer` проверяли на Kalla и Madison. [Сверка с исходными углами](../../source-corners/report.md).')
line('- `restoreNativeTurns` на версии введения изменил один контур из 3 591, Merano C размера 00–0. [Проверка по PDF](../../native-turns-4d845fd33/report.md).')
line('- `restoreOrderedStroke` на версии введения дал 11 готовых пар в восьми файлах — Georgina, Kalla, Ventura, Olympia, Penelope, Taos, Madison и Altena. [Результаты по 32 выкройкам](../../codex-port-report-ordered.md).')
line('- Для `splicePrintedSpans` ранее подтвердили три размера Kalla. [Браузерное сравнение](../../bidirectional-import/integration-report.md).')
line('- Операторский разбор углов проверяли с ручными действиями на Taos. [Описание сценария](../../codex-port-report-operator-corner.md).')
line()
line('## Идентификаторы файлов A')
line()
for k in sorted(inputs['A']):
    line(f"- `{k}` · {Path(groups['A'][k]['pdf']).name}")
line()
line('Исходные результаты по паре, включая хеши до и после, находятся в каталоге ablations-audited/<группа>/<файл> рядом с отчётом. Нулевой эффект описывает эти снимки и сохранённые в них действия оператора. По нему нельзя судить о результате будущего ручного выбора или качестве изменившейся геометрии.')
recorded=sum((raw/g/k/(stage+'.json')).is_file() for g,ids in inputs.items() for k in ids for stage in rules)
if all_complete:
    status='**Сравнение завершено.**'
elif recorded==324:
    status='**Прогон остановлен по поручению владельца. Сохранены 324 из 682 результатов. Полностью проверены 5 из 32 файлов work32 и 24 из 30 доступных файлов A. Для Kalla готовы ещё 5 отключений.**'
else:
    status=f'**Промежуточный отчёт. Сохранено результатов — {recorded}.**'
text.insert(2,status+'\n')
if not all_complete:
    text[3:3]=['В этих результатах уже видны два эффекта, которые терялись при исходном измерении. На Leah два разных отключения (pairedGlyphCorner и вложенный splicePrintedSpans) переводят одну пару, seed 6 / rank 6, из ready / printed-marks в leak / fill. На Georgina снятие всей строки replayCornerChoices убирает cornerBase у 27 пар, из которых две переходят из leak / fill в ready / printed-marks. Координаты и данные для оператора учтены раздельно.', '', 'На Kalla удаление ограничений внутреннего сгиба меняет четыре контура, два теряют ready. Отсутствие эффекта на уже пройденных файлах не обосновывает удаление стадии. Решение о составе модулей остаётся за владельцем.', '', 'Сырые JSON всех завершённых сравнений и контрольных повторов сохранены с исходными относительными путями. [Архив результатов](ablation-evidence.json.gz). В локальном каталоге ablations-audited сохранены те же точки продолжения. Повторный запуск after-work32.sh на исходных снимках пропускает записанные результаты.', '']
out=root/'ablation-report.md'
tmp=out.with_suffix(f'.{os.getpid()}.tmp')
tmp.write_text('\n'.join(text)+'\n')
tmp.replace(out)
