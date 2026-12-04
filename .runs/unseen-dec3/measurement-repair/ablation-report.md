# Проверка 11 стадий выбора печатного контура

**Прогон остановлен по поручению владельца. Сохранены 324 из 682 результатов. Полностью проверены 5 из 32 файлов work32 и 24 из 30 доступных файлов A. Для Kalla готовы ещё 5 отключений.**

В этих результатах уже видны два эффекта, которые терялись при исходном измерении. На Leah два разных отключения (pairedGlyphCorner и вложенный splicePrintedSpans) переводят одну пару, seed 6 / rank 6, из ready / printed-marks в leak / fill. На Georgina снятие всей строки replayCornerChoices убирает cornerBase у 27 пар, из которых две переходят из leak / fill в ready / printed-marks. Координаты и данные для оператора учтены раздельно.

На Kalla удаление ограничений внутреннего сгиба меняет четыре контура, два теряют ready. Отсутствие эффекта на уже пройденных файлах не обосновывает удаление стадии. Решение о составе модулей остаётся за владельцем.

Сырые JSON всех завершённых сравнений и контрольных повторов сохранены с исходными относительными путями. [Архив результатов](ablation-evidence.json.gz). В локальном каталоге ablations-audited сохранены те же точки продолжения. Повторный запуск after-work32.sh на исходных снимках пропускает записанные результаты.

Сравнение перед отключениями охватило 32/32 файлов work32, 4095 пар. Различий между сборками по координатам, статусу или источнику — 0 пар.

Единица сравнения — пара seed и rank на выходе браузерного шага pieces. Для каждого доступного снимка выполняется контроль со всеми стадиями, затем отдельный повтор для каждой вызванной стадии. Вызов учитывается и при раннем возврате внутри функции. Числа столбцов с изменениями могут пересекаться. Равенство координат означает точное равенство сериализованного массива outer, включая порядок вершин. Источник по умолчанию — fill. Операторские данные включают основу и варианты угла, варианты разрыва и сгиба, а также вердикт с местами замечаний, фрагменты штрихов и данные градации. Для стадии углов по каждой изменённой паре дополнительно сравниваются точки и вердикт основы, которую интерфейс выбирает из operatorSection, cornerBase или основного контура.

Для измерения используется сборка codex/guard с verifySelectedCorners, зафиксированная во время опыта как 7f7470243. Патч трёх изменённых продуктовых файлов и SHA-256 нового ordered-corner.ts совпали с записанными до фиксации. SHA-256 всех 62 входных browser.wire.gz сверен с паспортами снимков, а идентификаторы PDF — с манифестами групп. В точках входа всех 11 реализаций установлен аварийный контроль: исполнение отключённой функции прерывает повтор до сохранения результата.

Измерительный Vite-плагин меняет выражения вызова в памяти. Вложенные вызовы splicePrintedSpans учитываются отдельно. Для replayCornerChoices измеряется снятие всей строки выдачи операторской базы. Это более широкое отключение, чем пропуск воспроизведения ранее сохранённых правок. Хеши отдельных полей позволяют отличить это изменение от переноса вершин наружного контура.

## Сводка по двум наборам

В дробях слева указано число файлов с изменениями, справа — число уже проверенных файлов для этой стадии. Уровень вывода — результат шага pieces после всех последующих стадий.

| Отключение | work32 | A | На каких файлах изменился результат |
|---|---:|---:|---|
| bracketedRowRepair | 0/6 | 0/24 | — |
| interiorFoldEdges | 1/6 | 0/24 | work32 · `MDF346-Kalla` |
| pairedGlyphCorner | 1/6 | 0/24 | work32 · `Leah` |
| printedTurnRestorer | 1/6 | 0/24 | work32 · `MDF346-Kalla` |
| repairPrintedMitres | 0/6 | 0/24 | — |
| replayCornerChoices | 5/5 | 14/24 | work32 · `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340` / A · `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `66a51728bbc286`, `699fb13f3ae510`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07` |
| restoreCrossingMarks | 1/5 | 0/24 | work32 · `MDF340` |
| restoreNativeTurns | 0/5 | 0/24 | — |
| restoreOrderedStroke | 0/5 | 0/24 | — |
| restoreRetracedCorner | 1/5 | 0/24 | work32 · `A4-MDF354-The-Georgina` |
| splicePrintedSpans | 1/5 | 0/24 | work32 · `Leah` |

## work32

Снимки pieces есть для 32 из 32 файлов. Полностью завершено файлов — 5. Вызовы и невызовы ниже относятся к контролю со всеми включёнными стадиями.

| Стадия | Вызвана, файлов | Без вызова, файлов | Изменены файлы / пары | Координаты | Статус | Источник | Данные оператора |
|---|---:|---:|---:|---:|---:|---:|---:|
| bracketedRowRepair | 2 | 4 | 0 / 0 | 0 | 0 | 0 | 0 |
| interiorFoldEdges | 6 | 0 | 1 / 4 | 4 | 2 | 3 | 2 |
| pairedGlyphCorner | 4 | 2 | 1 / 1 | 1 | 1 | 1 | 1 |
| printedTurnRestorer | 6 | 0 | 1 / 1 | 1 | 0 | 0 | 0 |
| repairPrintedMitres | 1 | 5 | 0 / 0 | 0 | 0 | 0 | 0 |
| replayCornerChoices | 5 | 0 | 5 / 110 | 2 | 2 | 2 | 110 |
| restoreCrossingMarks | 5 | 0 | 1 / 1 | 1 | 0 | 0 | 0 |
| restoreNativeTurns | 5 | 0 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreOrderedStroke | 2 | 3 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreRetracedCorner | 4 | 1 | 1 / 1 | 1 | 0 | 0 | 0 |
| splicePrintedSpans | 1 | 4 | 1 / 1 | 1 | 1 | 1 | 1 |

### bracketedRowRepair

Место вызова в ink-contour — select:703. Ветка spur с двумя готовыми соседними размерами. Без стадии нет предложения.

Вызван — `MDF340`, `MDF346-Kalla`.

Без вызова — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`.

Различий на завершённых повторах нет.

Отключение не проверено — `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### interiorFoldEdges

Место вызова в ink-contour — select:241. Семейство перед build. Пустая карта снимает ограничения рёбер внутреннего сгиба.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`.

Без вызова — —.

- `MDF346-Kalla`, изменено пар — 4. outer × 4, status ready → held × 2, source printed-marks → fill × 3, areaMm2 × 4, bbox × 4, contourSource × 3, cornerBase × 2, guard × 2, inside × 4, nest × 3, p95Mm × 3, rankFrom × 3, sourceCoverage × 4, walls × 4, textsInside × 1, семейство 0, monotone × 1. Seed/rank: 0/11, 0/12, 0/13, 0/14.

Отключение не проверено — `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### pairedGlyphCorner

Место вызова в ink-contour — select:772. Ветка corner_miss при одном исходном файле. Без стадии нет предложения угла.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF340`, `MDF346-Kalla`.

Без вызова — `MDF238-Lita`, `MDF280-Savannah`.

- `Leah`, изменено пар — 1. outer × 1, status ready → leak × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1. Seed/rank: 6/6.

Отключение не проверено — `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### printedTurnRestorer

Место вызова в ink-contour — select:552–553. Отключены фабрика индекса и коррекция негодного для автоматического принятия замкнутого контура. Возвращается исходный c.outer по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`.

Без вызова — —.

- `MDF346-Kalla`, изменено пар — 1. outer × 1, areaMm2 × 1, bbox × 1, p95Mm × 1, sourceCoverage × 1, walls × 1. Seed/rank: 13/1.

Отключение не проверено — `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### repairPrintedMitres

Место вызова в ink-contour — select:840. Повторный поиск пустого размера возле текстовой метки. Без починки пропускается предложение.

Вызван — `MDF346-Kalla`.

Без вызова — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`.

Различий на завершённых повторах нет.

Отключение не проверено — `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### replayCornerChoices

Место вызова в ink-contour — select:794. Отключена вся выдача стадии, включая присоединение cornerBase в месте вызова. Возвращается исходный c. Само тело replayCornerChoices при пустом списке правок только копирует вход.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`.

Без вызова — —.

- `A4-MDF354-The-Georgina`, изменено пар — 27. показываемая основа или её вердикт × 24, cornerBase × 27, outer × 2, status leak → ready × 2, source fill → printed-marks × 2, areaMm2 × 2, bbox × 2, contourSource × 2, gradeTryWhy × 1, guard × 2, inside × 2, leakAt × 2, nest × 2, outcome × 2, p95Mm × 2, printedFragments × 2, rankFrom × 2, sourceCoverage × 2, textsInside × 2, walls × 2, gradeHint × 1.
- `Leah`, изменено пар — 12. показываемая основа или её вердикт × 12, cornerBase × 12. Seed/rank: 1/2, 1/4, 1/6, 1/10, 1/14, 1/16, 4/6, 4/16, 4/17, 5/2, 5/17, 6/4.
- `MDF238-Lita`, изменено пар — 11. показываемая основа или её вердикт × 3, cornerBase × 11. Seed/rank: 0/4, 0/5, 4/0, 9/0, 9/1, 9/2, 9/3, 9/4, 9/5, 9/6, 9/7.
- `MDF280-Savannah`, изменено пар — 5. показываемая основа или её вердикт × 5, cornerBase × 5. Seed/rank: 1/15, 1/17, 3/16, 5/5, 9/16.
- `MDF340`, изменено пар — 55. показываемая основа или её вердикт × 55, cornerBase × 55.

В контрольных входах, для которых получен результат, сохранённых правок corner — 0.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### restoreCrossingMarks

Место вызова в ink-contour — select:294. Пересечение рядов printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`.

Без вызова — —.

- `MDF340`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 4/10.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### restoreNativeTurns

Место вызова в ink-contour — select:280. Повороты исходного штриха в printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`.

Без вызова — —.

Различий на завершённых повторах нет.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### restoreOrderedStroke

Место вызова в ink-contour — select:529. Попытка принять контур из упорядоченных PDF-штрихов. Без стадии нет предложения.

Вызван — `A4-MDF354-The-Georgina`, `MDF238-Lita`.

Без вызова — `Leah`, `MDF280-Savannah`, `MDF340`.

Различий на завершённых повторах нет.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### restoreRetracedCorner

Место вызова в ink-contour — select:426. Проверка готового замкнутого fill. Без fix пропускаются и удержание, и коррекция угла.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF340`.

Без вызова — `MDF280-Savannah`.

- `A4-MDF354-The-Georgina`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1, walls × 1. Seed/rank: 0/3.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

### splicePrintedSpans

Место вызова в ink-contour — select:364, corner:430, paired-glyph-corner:179. Региональный поиск, просмотр печатного угла и парный знак. Во всех трёх местах возвращаются входные точки и пустой список вставок.

Вызван — `Leah (paired-glyph-corner.ts:179)`.

Без вызова — `A4-MDF354-The-Georgina`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`.

- `Leah`, изменено пар — 1. outer × 1, status ready → leak × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1. Seed/rank: 6/6.

Отключение не проверено — `MDF346-Kalla (вызов подтверждён)`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.
## A

Снимки pieces есть для 30 из 40 файлов. Полностью завершено файлов — 24. Вызовы и невызовы ниже относятся к контролю со всеми включёнными стадиями.

Шаг pieces вернул ноль пар на следующих доступных снимках — `f542c9c782e395`.

Файлы без входа pieces приведены отдельно от невызовов на проигранных снимках.

- `005cbb80edb064` · Beaded-Crop-Top-Pattern.pdf · растровые страницы, остановка при извлечении
- `2321fc8f67f4c0` · MoodFabrics.com-Alyssum-Pattern.pdf · остановка на вопросе мастера по листам
- `67c15fb1c8c98f` · Moto-Jacket-Pattern.pdf · растровые страницы, остановка при извлечении
- `6c15edf0a11807` · St.-Patricks-Dress-Pattern.pdf · растровые страницы, остановка при извлечении
- `b6d3252dd36ba8` · Star-Lord-Pattern.pdf · Source-size discovery stopped at file read: PDF pages contain images only.
- `babc63d68b774e` · peterpancollarpattern_bymood1.pdf · растровые страницы, остановка при извлечении
- `bf70db4103c311` · MoodFabrics.com-MDF206-Verbena-Pattern-2.pdf · сборка не нашла плиток выкройки
- `c035091b93afd4` · Travel-Accessories-Patterns.pdf · растровые страницы, остановка при извлечении
- `d0cc7742327355` · bikini-pattern-1.pdf · растровые страницы, остановка при извлечении
- `f23e1989033752` · Skirt-Pocket.pdf · растровые страницы, остановка при извлечении

| Стадия | Вызвана, файлов | Без вызова, файлов | Изменены файлы / пары | Координаты | Статус | Источник | Данные оператора |
|---|---:|---:|---:|---:|---:|---:|---:|
| bracketedRowRepair | 2 | 22 | 0 / 0 | 0 | 0 | 0 | 0 |
| interiorFoldEdges | 19 | 5 | 0 / 0 | 0 | 0 | 0 | 0 |
| pairedGlyphCorner | 3 | 21 | 0 / 0 | 0 | 0 | 0 | 0 |
| printedTurnRestorer | 14 | 10 | 0 / 0 | 0 | 0 | 0 | 0 |
| repairPrintedMitres | 0 | 24 | 0 / 0 | 0 | 0 | 0 | 0 |
| replayCornerChoices | 14 | 10 | 14 / 175 | 0 | 0 | 0 | 175 |
| restoreCrossingMarks | 7 | 17 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreNativeTurns | 7 | 17 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreOrderedStroke | 3 | 21 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreRetracedCorner | 6 | 18 | 0 / 0 | 0 | 0 | 0 | 0 |
| splicePrintedSpans | 0 | 24 | 0 / 0 | 0 | 0 | 0 | 0 |

### bracketedRowRepair

Место вызова в ink-contour — select:703. Ветка spur с двумя готовыми соседними размерами. Без стадии нет предложения.

Вызван — `16a03f76689435`, `1931a9c911f53c`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### interiorFoldEdges

Место вызова в ink-contour — select:241. Семейство перед build. Пустая карта снимает ограничения рёбер внутреннего сгиба.

Вызван — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`.

Без вызова — `2ab85722be17c6`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### pairedGlyphCorner

Место вызова в ink-contour — select:772. Ветка corner_miss при одном исходном файле. Без стадии нет предложения угла.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `9186530e40283a`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### printedTurnRestorer

Место вызова в ink-contour — select:552–553. Отключены фабрика индекса и коррекция негодного для автоматического принятия замкнутого контура. Возвращается исходный c.outer по ссылке.

Вызван — `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `66a51728bbc286`, `699fb13f3ae510`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### repairPrintedMitres

Место вызова в ink-contour — select:840. Повторный поиск пустого размера возле текстовой метки. Без починки пропускается предложение.

Вызван — —.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### replayCornerChoices

Место вызова в ink-contour — select:794. Отключена вся выдача стадии, включая присоединение cornerBase в месте вызова. Возвращается исходный c. Само тело replayCornerChoices при пустом списке правок только копирует вход.

Вызван — `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `66a51728bbc286`, `699fb13f3ae510`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

- `0d66242a1c2d9a`, изменено пар — 4. cornerBase × 4. Seed/rank: 1/0, 1/1, 1/2, 1/3.
- `16a03f76689435`, изменено пар — 5. показываемая основа или её вердикт × 5, cornerBase × 5. Seed/rank: 0/2, 0/6, 1/1, 6/4, 7/5.
- `1931a9c911f53c`, изменено пар — 13. показываемая основа или её вердикт × 6, cornerBase × 13.
- `66a51728bbc286`, изменено пар — 21. показываемая основа или её вердикт × 21, cornerBase × 21.
- `699fb13f3ae510`, изменено пар — 63. показываемая основа или её вердикт × 23, cornerBase × 63.
- `8bc9169c3c4095`, изменено пар — 10. показываемая основа или её вердикт × 6, cornerBase × 10. Seed/rank: 0/2, 0/4, 0/5, 0/6, 0/7, 3/0, 3/1, 3/2, 3/3, 3/4.
- `9186530e40283a`, изменено пар — 4. показываемая основа или её вердикт × 4, cornerBase × 4. Seed/rank: 0/3, 1/0, 1/2, 2/1.
- `9cae3a31d4f849`, изменено пар — 8. cornerBase × 8. Seed/rank: 3/0, 3/1, 3/2, 3/3, 3/4, 3/5, 3/6, 3/7.
- `a35f431034257e`, изменено пар — 16. показываемая основа или её вердикт × 8, cornerBase × 16.
- `aefa3a2b59307e`, изменено пар — 7. показываемая основа или её вердикт × 7, cornerBase × 7. Seed/rank: 7/4, 7/5, 7/6, 7/7, 7/8, 7/9, 7/10.
- `c795158dd5a5ad`, изменено пар — 7. cornerBase × 7. Seed/rank: 13/0, 13/1, 13/2, 13/4, 13/5, 13/6, 13/7.
- `d23a47f83b1bfa`, изменено пар — 13. показываемая основа или её вердикт × 13, cornerBase × 13.
- `e3068881e93b92`, изменено пар — 3. показываемая основа или её вердикт × 3, cornerBase × 3. Seed/rank: 1/4, 1/8, 2/7.
- `ecaf540683ef07`, изменено пар — 1. показываемая основа или её вердикт × 1, cornerBase × 1. Seed/rank: 0/0.

В контрольных входах, для которых получен результат, сохранённых правок corner — 0.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### restoreCrossingMarks

Место вызова в ink-contour — select:294. Пересечение рядов printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `8bc9169c3c4095`, `9186530e40283a`, `c795158dd5a5ad`, `e3068881e93b92`, `ecaf540683ef07`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `d23a47f83b1bfa`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### restoreNativeTurns

Место вызова в ink-contour — select:280. Повороты исходного штриха в printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `8bc9169c3c4095`, `9186530e40283a`, `c795158dd5a5ad`, `e3068881e93b92`, `ecaf540683ef07`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `d23a47f83b1bfa`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### restoreOrderedStroke

Место вызова в ink-contour — select:529. Попытка принять контур из упорядоченных PDF-штрихов. Без стадии нет предложения.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `e3068881e93b92`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### restoreRetracedCorner

Место вызова в ink-contour — select:426. Проверка готового замкнутого fill. Без fix пропускаются и удержание, и коррекция угла.

Вызван — `0d66242a1c2d9a`, `1931a9c911f53c`, `8bc9169c3c4095`, `aefa3a2b59307e`, `c795158dd5a5ad`, `ecaf540683ef07`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `16a03f76689435`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `d23a47f83b1bfa`, `e3068881e93b92`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

### splicePrintedSpans

Место вызова в ink-contour — select:364, corner:430, paired-glyph-corner:179. Региональный поиск, просмотр печатного угла и парный знак. Во всех трёх местах возвращаются входные точки и пустой список вставок.

Вызван — —.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

Отключение не проверено — `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

## Прежние подтверждённые примеры

Эти сведения позволяют сопоставить список затронутых файлов с прежними проверками разработки. Их числа относятся к указанным версиям продукта.

- `interiorFoldEdges` проверяли на поясе Cher (26, 28, 32), `repairPrintedMitres` — на Georgina D, размер 18. [Отчёт по этим двум исправлениям](../../codex-port-report-5.md).
- `printedTurnRestorer` проверяли на Kalla и Madison. [Сверка с исходными углами](../../source-corners/report.md).
- `restoreNativeTurns` на версии введения изменил один контур из 3 591, Merano C размера 00–0. [Проверка по PDF](../../native-turns-4d845fd33/report.md).
- `restoreOrderedStroke` на версии введения дал 11 готовых пар в восьми файлах — Georgina, Kalla, Ventura, Olympia, Penelope, Taos, Madison и Altena. [Результаты по 32 выкройкам](../../codex-port-report-ordered.md).
- Для `splicePrintedSpans` ранее подтвердили три размера Kalla. [Браузерное сравнение](../../bidirectional-import/integration-report.md).
- Операторский разбор углов проверяли с ручными действиями на Taos. [Описание сценария](../../codex-port-report-operator-corner.md).

## Идентификаторы файлов A

- `0804e5b4cf1dc9` · MoodFabrics.com-MDF152-Callisia-Pattern.pdf
- `0d66242a1c2d9a` · MoodFabrics.com-MDF213-Amaryllis_Pattern-1.pdf
- `0dbe1467835aa6` · MoodFabrics.com-MDF103-Darmera-Pattern-2.pdf
- `16a03f76689435` · MDF424-Palermo-Pajamas-Free-Sewing-Pattern-Sizes-XXS-4XL-A4-Letter-Patterns-Mood-Fabrics.pdf
- `1931a9c911f53c` · MDF513-Ametrine-Anorak-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `2ab85722be17c6` · MDF559-Boho-Bow-Bag-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog-1.pdf
- `497c06bec0126c` · MDF503-Clarkston-Carpenter-Pants-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `4d70789d7fafe7` · MoodFabrics.com-MDF215-Kids-Doctor-Pattern-1.pdf
- `63af8c77c93769` · MDF457-Baratti-Blouson-Dress-Free-Sewing-Pattern-Sizes-XS-5XL-A4-Letter-Patterns-Mood-Fabrics.pdf
- `66a51728bbc286` · MoodFabrics.com-Felicia-Pattern.pdf
- `699fb13f3ae510` · MoodFabrics.com-MDF251-Basquiat-Pattern.pdf
- `69c55686a9975b` · MoodFabrics.com-MDF234-Maisel-Pattern-1.pdf
- `69c8cd6e573915` · MDF473-Ketchum-Jumpsuit-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `6e5a847426cf0b` · MDF471-Tarrytown-Tracksuit-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `75ed22fb1ac522` · MoodFabrics.com-MDF150-Cress-Pattern.pdf
- `891ced16cd2492` · MoodFabrics.com-Tansy-Pattern-Girls-Sizes.pdf
- `8bc9169c3c4095` · MoodFabrics.com-MDF184-Citrus-Pattern-1.pdf
- `9186530e40283a` · MDF429-Ischia-Cardigan-Free-Sewing-Pattern-Sizes-XS-5XL-A4-Letter-Patterns-Mood-Fabrics-.pdf
- `9cae3a31d4f849` · MoodFabrics.com-MDF161-Eucalyptus-Pattern.pdf
- `a35f431034257e` · MoodFabrics.com-MDF168-Janet-Pattern.pdf
- `aa9726d19e2b41` · MDF510-Poseidon-Pleated-Skirt-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `aefa3a2b59307e` · MoodFabrics.com-Rosemary-Pattern.pdf
- `c783af8a38cfc3` · MDF403-The-Lapis-Peplum-Jumper-Sizes-XXS-4XL-A4-Letter-Patterns.pdf
- `c795158dd5a5ad` · MoodFabrics.com-MDF048-Oak-Pattern.pdf
- `d23a47f83b1bfa` · MoodFabrics.com-Solandra-Pattern.pdf
- `e3068881e93b92` · MDF437-Oahu-Swim-Suit-Free-Sewing-Pattern-Sizes-00-2-30-32-A4-Letter-Patterns-Mood-Fabrics.pdf
- `ecaf540683ef07` · MoodFabrics.com-MDF139-Vallea-Pattern.pdf
- `edef0a2dfd55b4` · MDF496-Topeka-Keyhole-Dress-Free-Sewing-Pattern-A4-Letter-Patterns-Mood-Fabrics-Sewciety-Blog.pdf
- `f4f68a54484da5` · MoodFabrics.com-Evergreen-Pattern.pdf
- `f542c9c782e395` · MoodFabrics.com-MDF133-Romulea-Pattern-1.pdf

Исходные результаты по паре, включая хеши до и после, находятся в каталоге ablations-audited/<группа>/<файл> рядом с отчётом. Нулевой эффект описывает эти снимки и сохранённые в них действия оператора. По нему нельзя судить о результате будущего ручного выбора или качестве изменившейся геометрии.
