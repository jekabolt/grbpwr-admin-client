# Проверка 11 стадий выбора печатного контура

**Сравнение завершено.**

Сверены 32 снимка work32 и 30 снимков A. Для каждого файла учтены все 11 стадий. При возобновлении 324 сохранённых результата оставлены в замере, добавлены 358. Каждое отключение сравнивалось с контрольным повтором того же снимка на сборке 7f7470243.

Контрольные выходы и различия по парам и семействам собраны с путями исходных JSON. [Скачать архив результатов](ablation-evidence.json.gz).

На A все 330 результатов покрывают 1 742 пары. Снятие всей стадии replayCornerChoices меняет данные для оператора у 208 пар в 20 файлах при прежних внешнем контуре, статусе и источнике. Отключение interiorFoldEdges на Tarrytown Tracksuit меняет координаты, статус и источник одной пары, seed 7 / rank 8 переходит из ready / printed-marks в held / fill. Остальные девять отключений сохраняют весь измеренный выход A.

В пределах обоих наборов выход не изменился при отключении следующих стадий — repairPrintedMitres (файлов с вызовом — 2).

Сравнение перед отключениями охватило 32/32 файлов work32, 4095 пар. Различий между сборками по координатам, статусу или источнику — 0 пар.

Единица сравнения — пара seed и rank на выходе браузерного шага pieces. Для каждого доступного снимка выполняется контроль со всеми стадиями, затем отдельный повтор для каждой вызванной стадии. Вызов учитывается и при раннем возврате внутри функции. Числа столбцов с изменениями могут пересекаться. Равенство координат означает точное равенство сериализованного массива outer, включая порядок вершин. Источник по умолчанию — fill. Операторские данные включают основу и варианты угла, варианты разрыва и сгиба, а также вердикт с местами замечаний, фрагменты штрихов и данные градации. Для стадии углов по каждой изменённой паре дополнительно сравниваются точки и вердикт основы, которую интерфейс выбирает из operatorSection, cornerBase или основного контура.

Для измерения используется сборка codex/guard с verifySelectedCorners, зафиксированная во время опыта как 7f7470243. Патч трёх изменённых продуктовых файлов и SHA-256 нового ordered-corner.ts совпали с записанными до фиксации. SHA-256 всех 62 входных browser.wire.gz сверен с паспортами снимков, а идентификаторы PDF — с манифестами групп. В точках входа всех 11 реализаций установлен аварийный контроль: исполнение отключённой функции прерывает повтор до сохранения результата.

Измерительный Vite-плагин меняет выражения вызова в памяти. Вложенные вызовы splicePrintedSpans учитываются отдельно. Для replayCornerChoices измеряется снятие всей строки выдачи операторской базы. Это более широкое отключение, чем пропуск воспроизведения ранее сохранённых правок. Хеши отдельных полей позволяют отличить это изменение от переноса вершин наружного контура.

## Сводка по двум наборам

В дробях слева указано число файлов с изменениями, справа — число уже проверенных файлов для этой стадии. Уровень вывода — результат шага pieces после всех последующих стадий.

| Отключение | work32 | A | На каких файлах изменился результат |
|---|---:|---:|---|
| bracketedRowRepair | 1/32 | 0/30 | work32 · `MDF521-Reims` |
| interiorFoldEdges | 3/32 | 1/30 | work32 · `MDF346-Kalla`, `MDF383-The-Cher-Jacket`, `MDF549-Sedona` / A · `6e5a847426cf0b` |
| pairedGlyphCorner | 2/32 | 0/30 | work32 · `Leah`, `MDF450-Madison` |
| printedTurnRestorer | 1/32 | 0/30 | work32 · `MDF346-Kalla` |
| repairPrintedMitres | 0/32 | 0/30 | — |
| replayCornerChoices | 31/32 | 20/30 | work32 · `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum` / A · `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4` |
| restoreCrossingMarks | 1/32 | 0/30 | work32 · `MDF340` |
| restoreNativeTurns | 2/32 | 0/30 | work32 · `MDF363-The-Memoir-Dress-View-A`, `MDF522-Merano` |
| restoreOrderedStroke | 7/32 | 0/30 | work32 · `MDF346-Kalla`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF400-The-Penelope`, `MDF433-Taos`, `MDF450-Madison`, `MDF492-Altena` |
| restoreRetracedCorner | 4/32 | 0/30 | work32 · `A4-MDF354-The-Georgina`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF433-Taos` |
| splicePrintedSpans | 3/32 | 0/30 | work32 · `Leah`, `MDF346-Kalla`, `MDF450-Madison` |

## work32

Снимки pieces есть для 32 из 32 файлов. Полностью завершено файлов — 32. Вызовы и невызовы ниже относятся к контролю со всеми включёнными стадиями.

| Стадия | Вызвана, файлов | Без вызова, файлов | Изменены файлы / пары | Координаты | Статус | Источник | Данные оператора |
|---|---:|---:|---:|---:|---:|---:|---:|
| bracketedRowRepair | 16 | 16 | 1 / 1 | 1 | 1 | 1 | 1 |
| interiorFoldEdges | 32 | 0 | 3 / 24 | 23 | 9 | 12 | 11 |
| pairedGlyphCorner | 22 | 10 | 2 / 2 | 2 | 2 | 2 | 2 |
| printedTurnRestorer | 31 | 1 | 1 / 1 | 1 | 0 | 0 | 0 |
| repairPrintedMitres | 1 | 31 | 0 / 0 | 0 | 0 | 0 | 0 |
| replayCornerChoices | 31 | 1 | 31 / 554 | 12 | 12 | 12 | 554 |
| restoreCrossingMarks | 31 | 1 | 1 / 1 | 1 | 0 | 0 | 0 |
| restoreNativeTurns | 31 | 1 | 2 / 2 | 2 | 0 | 0 | 0 |
| restoreOrderedStroke | 18 | 14 | 7 / 10 | 10 | 10 | 10 | 10 |
| restoreRetracedCorner | 28 | 4 | 4 / 4 | 4 | 0 | 0 | 0 |
| splicePrintedSpans | 3 | 29 | 3 / 5 | 5 | 5 | 5 | 5 |

### bracketedRowRepair

Место вызова в ink-contour — select:703. Ветка spur с двумя готовыми соседними размерами. Без стадии нет предложения.

Вызван — `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MFD393-The-Emma`.

Без вызова — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF365`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF518-Estoril`, `MDF549-Sedona`, `Xeranthemum`.

- `MDF521-Reims`, изменено пар — 1. outer × 1, status ready → held × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, continuity × 1, continuityVerdict × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 11/16.

### interiorFoldEdges

Место вызова в ink-contour — select:241. Семейство перед build. Пустая карта снимает ограничения рёбер внутреннего сгиба.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

Без вызова — —.

- `MDF346-Kalla`, изменено пар — 4. outer × 4, status ready → held × 2, source printed-marks → fill × 3, areaMm2 × 4, bbox × 4, contourSource × 3, cornerBase × 2, guard × 2, inside × 4, nest × 3, p95Mm × 3, rankFrom × 3, sourceCoverage × 4, walls × 4, textsInside × 1, семейство 0, monotone × 1. Seed/rank: 0/11, 0/12, 0/13, 0/14.
- `MDF383-The-Cher-Jacket`, изменено пар — 17. outer × 16, areaMm2 × 16, bbox × 16, inside × 16, sourceCoverage × 16, textsInside × 11, walls × 16, p95Mm × 10, status ready → held × 5, source printed-marks → fill × 5, contourSource × 6, cornerBase × 6, guard × 7, nest × 6, rankFrom × 6, status held → ready × 1, source fill → printed-marks × 1, adjacentGrade × 1, repair × 1, семейство 6, monotone × 1, семейство 7, monotone × 1, семейство 8, monotone × 1.
- `MDF549-Sedona`, изменено пар — 3. outer × 3, source fill → printed-marks × 3, areaMm2 × 3, bbox × 3, contourSource × 3, derived × 1, inside × 3, nest × 3, p95Mm × 3, rankFrom × 3, textsInside × 3, walls × 3, sourceCoverage × 2, status held → ready × 1, cornerBase × 1, guard × 1. Seed/rank: 15/5, 15/6, 15/8.

### pairedGlyphCorner

Место вызова в ink-contour — select:772. Ветка corner_miss при одном исходном файле. Без стадии нет предложения угла.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF340`, `MDF346-Kalla`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF521-Reims`, `MDF543-Matrix`, `MDF549-Sedona`.

Без вызова — `MDF238-Lita`, `MDF280-Savannah`, `MDF348-The-Cassandra`, `MDF390-The-Corella`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF518-Estoril`, `MDF522-Merano`, `MFD393-The-Emma`, `Xeranthemum`.

- `Leah`, изменено пар — 1. outer × 1, status ready → leak × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1. Seed/rank: 6/6.
- `MDF450-Madison`, изменено пар — 1. outer × 1, status ready → held × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 7/6.

### printedTurnRestorer

Место вызова в ink-contour — select:552–553. Отключены фабрика индекса и коррекция негодного для автоматического принятия замкнутого контура. Возвращается исходный c.outer по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

Без вызова — `MDF435-Biarritz`.

- `MDF346-Kalla`, изменено пар — 1. outer × 1, areaMm2 × 1, bbox × 1, p95Mm × 1, sourceCoverage × 1, walls × 1. Seed/rank: 13/1.

### repairPrintedMitres

Место вызова в ink-contour — select:840. Повторный поиск пустого размера возле текстовой метки. Без починки пропускается предложение.

Вызван — `MDF346-Kalla`.

Без вызова — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

Различий на завершённых повторах нет.

### replayCornerChoices

Место вызова в ink-contour — select:794. Отключена вся выдача стадии, включая присоединение cornerBase в месте вызова. Возвращается исходный c. Само тело replayCornerChoices при пустом списке правок только копирует вход.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

Без вызова — `MDF435-Biarritz`.

- `A4-MDF354-The-Georgina`, изменено пар — 27. показываемая основа или её вердикт × 24, cornerBase × 27, outer × 2, status leak → ready × 2, source fill → printed-marks × 2, areaMm2 × 2, bbox × 2, contourSource × 2, gradeTryWhy × 1, guard × 2, inside × 2, leakAt × 2, nest × 2, outcome × 2, p95Mm × 2, printedFragments × 2, rankFrom × 2, sourceCoverage × 2, textsInside × 2, walls × 2, gradeHint × 1.
- `Leah`, изменено пар — 12. показываемая основа или её вердикт × 12, cornerBase × 12. Seed/rank: 1/2, 1/4, 1/6, 1/10, 1/14, 1/16, 4/6, 4/16, 4/17, 5/2, 5/17, 6/4.
- `MDF238-Lita`, изменено пар — 11. показываемая основа или её вердикт × 3, cornerBase × 11. Seed/rank: 0/4, 0/5, 4/0, 9/0, 9/1, 9/2, 9/3, 9/4, 9/5, 9/6, 9/7.
- `MDF280-Savannah`, изменено пар — 5. показываемая основа или её вердикт × 5, cornerBase × 5. Seed/rank: 1/15, 1/17, 3/16, 5/5, 9/16.
- `MDF340`, изменено пар — 55. показываемая основа или её вердикт × 55, cornerBase × 55.
- `MDF346-Kalla`, изменено пар — 36. показываемая основа или её вердикт × 36, cornerBase × 36.
- `MDF348-The-Cassandra`, изменено пар — 1. показываемая основа или её вердикт × 1, cornerBase × 1. Seed/rank: 1/8.
- `MDF363-The-Memoir-Dress-View-A`, изменено пар — 48. показываемая основа или её вердикт × 39, cornerBase × 48.
- `MDF365`, изменено пар — 34. показываемая основа или её вердикт × 34, cornerBase × 34.
- `MDF372-The-Ventura`, изменено пар — 23. показываемая основа или её вердикт × 21, cornerBase × 23, outer × 1, status leak → ready × 1, source fill → printed-marks × 1, areaMm2 × 1, bbox × 1, contourSource × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1.
- `MDF373-The-Olympia`, изменено пар — 25. показываемая основа или её вердикт × 23, cornerBase × 25, outer × 2, status leak → ready × 2, source fill → printed-marks × 2, areaMm2 × 2, bbox × 2, contourSource × 2, gradeHint × 2, guard × 2, inside × 2, leakAt × 2, nest × 2, outcome × 2, p95Mm × 2, printedFragments × 2, rankFrom × 2, sourceCoverage × 2, textsInside × 2, walls × 2.
- `MDF383-The-Cher-Jacket`, изменено пар — 39. показываемая основа или её вердикт × 38, cornerBase × 39.
- `MDF390-The-Corella`, изменено пар — 3. показываемая основа или её вердикт × 3, cornerBase × 3. Seed/rank: 0/0, 0/6, 1/6.
- `MDF400-The-Penelope`, изменено пар — 12. показываемая основа или её вердикт × 12, cornerBase × 12. Seed/rank: 0/0, 0/7, 0/8, 0/9, 0/10, 0/13, 1/1, 1/6, 1/9, 1/13, 1/14, 1/17.
- `MDF408-The-Axel`, изменено пар — 18. показываемая основа или её вердикт × 18, cornerBase × 18, outer × 1, status leak → ready × 1, source fill → printed-marks × 1, areaMm2 × 1, bbox × 1, contourSource × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1.
- `MDF433-Taos`, изменено пар — 13. показываемая основа или её вердикт × 13, cornerBase × 13, outer × 2, status leak → ready × 2, source fill → printed-marks × 2, areaMm2 × 2, bbox × 2, contourSource × 2, gradeHint × 1, guard × 2, inside × 2, leakAt × 2, nest × 2, outcome × 2, p95Mm × 2, printedFragments × 2, rankFrom × 2, sourceCoverage × 2, textsInside × 2, walls × 2, gradeTryWhy × 1.
- `MDF436-Sarasota`, изменено пар — 11. показываемая основа или её вердикт × 2, cornerBase × 11. Seed/rank: 2/4, 3/1, 5/0, 5/1, 5/2, 5/3, 5/4, 5/5, 5/6, 5/7, 5/8.
- `MDF450-Madison`, изменено пар — 56. показываемая основа или её вердикт × 38, cornerBase × 56, outer × 2, status leak → ready × 2, source fill → printed-marks × 2, areaMm2 × 2, bbox × 2, contourSource × 2, gradeHint × 2, guard × 2, inside × 2, leakAt × 2, nest × 2, outcome × 2, p95Mm × 2, printedFragments × 2, rankFrom × 2, sourceCoverage × 2, textsInside × 2, walls × 2.
- `MDF451-Lumiere`, изменено пар — 7. cornerBase × 7, показываемая основа или её вердикт × 6. Seed/rank: 0/10, 1/4, 1/10, 2/6, 2/13, 2/17, 3/17.
- `MDF453-Kitchen-Pickleball`, изменено пар — 14. показываемая основа или её вердикт × 14, cornerBase × 14.
- `MDF456-Anne-Waistcoat`, изменено пар — 13. показываемая основа или её вердикт × 13, cornerBase × 13.
- `MDF492-Altena`, изменено пар — 10. показываемая основа или её вердикт × 10, cornerBase × 10, outer × 1, status leak → ready × 1, source fill → printed-marks × 1, areaMm2 × 1, bbox × 1, contourSource × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1. Seed/rank: 0/1, 0/10, 0/13, 0/14, 1/6, 1/8, 1/12, 1/14, 2/13, 2/14.
- `MDF501-Spokane`, изменено пар — 4. показываемая основа или её вердикт × 4, cornerBase × 4. Seed/rank: 0/3, 0/6, 2/8, 5/1.
- `MDF502-Harrington`, изменено пар — 4. показываемая основа или её вердикт × 4, cornerBase × 4. Seed/rank: 0/2, 1/6, 3/3, 3/6.
- `MDF518-Estoril`, изменено пар — 8. показываемая основа или её вердикт × 8, cornerBase × 8. Seed/rank: 1/4, 1/6, 1/8, 5/4, 5/5, 7/0, 7/5, 7/8.
- `MDF521-Reims`, изменено пар — 24. показываемая основа или её вердикт × 24, cornerBase × 24, outer × 1, status leak → ready × 1, source fill → printed-marks × 1, areaMm2 × 1, bbox × 1, contourSource × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1.
- `MDF522-Merano`, изменено пар — 10. показываемая основа или её вердикт × 3, cornerBase × 10. Seed/rank: 0/4, 1/0, 1/6, 2/1, 2/2, 2/3, 2/4, 2/5, 3/6, 3/8.
- `MDF543-Matrix`, изменено пар — 4. показываемая основа или её вердикт × 4, cornerBase × 4. Seed/rank: 1/3, 2/2, 2/6, 3/6.
- `MDF549-Sedona`, изменено пар — 16. показываемая основа или её вердикт × 9, cornerBase × 16.
- `MFD393-The-Emma`, изменено пар — 10. показываемая основа или её вердикт × 10, cornerBase × 10. Seed/rank: 2/10, 2/16, 3/13, 3/14, 6/8, 6/13, 6/16, 7/6, 7/12, 7/13.
- `Xeranthemum`, изменено пар — 1. показываемая основа или её вердикт × 1, cornerBase × 1. Seed/rank: 0/2.

В контрольных входах, для которых получен результат, сохранённых правок corner — 0.

### restoreCrossingMarks

Место вызова в ink-contour — select:294. Пересечение рядов printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`.

Без вызова — `Xeranthemum`.

- `MDF340`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 4/10.

### restoreNativeTurns

Место вызова в ink-contour — select:280. Повороты исходного штриха в printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF346-Kalla`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`.

Без вызова — `Xeranthemum`.

- `MDF363-The-Memoir-Dress-View-A`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 11/12.
- `MDF522-Merano`, изменено пар — 1. outer × 1, areaMm2 × 1, bbox × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 3/0.

### restoreOrderedStroke

Место вызова в ink-contour — select:529. Попытка принять контур из упорядоченных PDF-штрихов. Без стадии нет предложения.

Вызван — `A4-MDF354-The-Georgina`, `MDF238-Lita`, `MDF346-Kalla`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF450-Madison`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF518-Estoril`, `MDF521-Reims`, `MDF549-Sedona`.

Без вызова — `Leah`, `MDF280-Savannah`, `MDF340`, `MDF348-The-Cassandra`, `MDF390-The-Corella`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF451-Lumiere`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF522-Merano`, `MDF543-Matrix`, `MFD393-The-Emma`, `Xeranthemum`.

- `MDF346-Kalla`, изменено пар — 1. outer × 1, status ready → held × 1, source ordered-stroke → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 7/9.
- `MDF372-The-Ventura`, изменено пар — 3. outer × 3, status ready → held × 3, source ordered-stroke → fill × 3, areaMm2 × 3, bbox × 3, contourSource × 3, cornerBase × 3, guard × 3, inside × 3, nest × 3, p95Mm × 3, rankFrom × 3, sourceCoverage × 3, walls × 3. Seed/rank: 0/15, 1/15, 9/15.
- `MDF373-The-Olympia`, изменено пар — 1. outer × 1, status ready → held × 1, source ordered-stroke → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 4/15.
- `MDF400-The-Penelope`, изменено пар — 1. outer × 1, status ready → held × 1, source ordered-stroke → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 0/15.
- `MDF433-Taos`, изменено пар — 2. outer × 2, status ready → held × 2, source ordered-stroke → fill × 2, areaMm2 × 2, bbox × 2, contourSource × 2, cornerBase × 2, guard × 2, inside × 2, nest × 2, p95Mm × 2, rankFrom × 2, sourceCoverage × 2, walls × 2. Seed/rank: 2/11, 5/15.
- `MDF450-Madison`, изменено пар — 1. outer × 1, status ready → held × 1, source ordered-stroke → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 9/15.
- `MDF492-Altena`, изменено пар — 1. outer × 1, status ready → held × 1, source ordered-stroke → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 0/15.

### restoreRetracedCorner

Место вызова в ink-contour — select:426. Проверка готового замкнутого fill. Без fix пропускаются и удержание, и коррекция угла.

Вызван — `A4-MDF354-The-Georgina`, `Leah`, `MDF238-Lita`, `MDF340`, `MDF346-Kalla`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF450-Madison`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`.

Без вызова — `MDF280-Savannah`, `MDF348-The-Cassandra`, `MDF436-Sarasota`, `Xeranthemum`.

- `A4-MDF354-The-Georgina`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1, walls × 1. Seed/rank: 0/3.
- `MDF373-The-Olympia`, изменено пар — 1. outer × 1, areaMm2 × 1, sourceCoverage × 1, walls × 1. Seed/rank: 3/15.
- `MDF383-The-Cher-Jacket`, изменено пар — 1. outer × 1, areaMm2 × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 1/12.
- `MDF433-Taos`, изменено пар — 1. outer × 1, areaMm2 × 1, bbox × 1, inside × 1, p95Mm × 1, sourceCoverage × 1. Seed/rank: 3/13.

### splicePrintedSpans

Место вызова в ink-contour — select:364, corner:430, paired-glyph-corner:179. Региональный поиск, просмотр печатного угла и парный знак. Во всех трёх местах возвращаются входные точки и пустой список вставок.

Вызван — `Leah (paired-glyph-corner.ts:179)`, `MDF346-Kalla (select.ts:364)`, `MDF450-Madison (paired-glyph-corner.ts:179)`.

Без вызова — `A4-MDF354-The-Georgina`, `MDF238-Lita`, `MDF280-Savannah`, `MDF340`, `MDF348-The-Cassandra`, `MDF363-The-Memoir-Dress-View-A`, `MDF365`, `MDF372-The-Ventura`, `MDF373-The-Olympia`, `MDF383-The-Cher-Jacket`, `MDF390-The-Corella`, `MDF400-The-Penelope`, `MDF408-The-Axel`, `MDF433-Taos`, `MDF435-Biarritz`, `MDF436-Sarasota`, `MDF451-Lumiere`, `MDF453-Kitchen-Pickleball`, `MDF456-Anne-Waistcoat`, `MDF492-Altena`, `MDF501-Spokane`, `MDF502-Harrington`, `MDF518-Estoril`, `MDF521-Reims`, `MDF522-Merano`, `MDF543-Matrix`, `MDF549-Sedona`, `MFD393-The-Emma`, `Xeranthemum`.

- `Leah`, изменено пар — 1. outer × 1, status ready → leak × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, gradeHint × 1, guard × 1, inside × 1, leakAt × 1, nest × 1, outcome × 1, p95Mm × 1, printedFragments × 1, rankFrom × 1, sourceCoverage × 1, textsInside × 1, walls × 1. Seed/rank: 6/6.
- `MDF346-Kalla`, изменено пар — 3. outer × 3, status ready → refused × 3, source printed-marks → fill × 3, areaMm2 × 3, bbox × 3, contourSource × 3, gradeDetail × 3, gradeRefusal × 3, guard × 3, inside × 3, outcome × 3, p95Mm × 3, rankFrom × 3, sourceCoverage × 3, textsInside × 3, walls × 3. Seed/rank: 2/5, 2/11, 2/17.
- `MDF450-Madison`, изменено пар — 1. outer × 1, status ready → held × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1, walls × 1. Seed/rank: 7/6.
## A

Снимки pieces есть для 30 из 40 файлов. Полностью завершено файлов — 30. Вызовы и невызовы ниже относятся к контролю со всеми включёнными стадиями.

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
| bracketedRowRepair | 5 | 25 | 0 / 0 | 0 | 0 | 0 | 0 |
| interiorFoldEdges | 25 | 5 | 1 / 1 | 1 | 1 | 1 | 1 |
| pairedGlyphCorner | 8 | 22 | 0 / 0 | 0 | 0 | 0 | 0 |
| printedTurnRestorer | 20 | 10 | 0 / 0 | 0 | 0 | 0 | 0 |
| repairPrintedMitres | 1 | 29 | 0 / 0 | 0 | 0 | 0 | 0 |
| replayCornerChoices | 20 | 10 | 20 / 208 | 0 | 0 | 0 | 208 |
| restoreCrossingMarks | 13 | 17 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreNativeTurns | 13 | 17 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreOrderedStroke | 6 | 24 | 0 / 0 | 0 | 0 | 0 | 0 |
| restoreRetracedCorner | 12 | 18 | 0 / 0 | 0 | 0 | 0 | 0 |
| splicePrintedSpans | 0 | 30 | 0 / 0 | 0 | 0 | 0 | 0 |

### bracketedRowRepair

Место вызова в ink-contour — select:703. Ветка spur с двумя готовыми соседними размерами. Без стадии нет предложения.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `6e5a847426cf0b`, `c783af8a38cfc3`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `497c06bec0126c`, `4d70789d7fafe7`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `69c8cd6e573915`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### interiorFoldEdges

Место вызова в ink-contour — select:241. Семейство перед build. Пустая карта снимает ограничения рёбер внутреннего сгиба.

Вызван — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `4d70789d7fafe7`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `69c8cd6e573915`, `6e5a847426cf0b`, `75ed22fb1ac522`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `2ab85722be17c6`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

- `6e5a847426cf0b`, изменено пар — 1. outer × 1, status ready → held × 1, source printed-marks → fill × 1, areaMm2 × 1, bbox × 1, contourSource × 1, cornerBase × 1, guard × 1, inside × 1, nest × 1, p95Mm × 1, rankFrom × 1, sourceCoverage × 1. Seed/rank: 7/8.

### pairedGlyphCorner

Место вызова в ink-contour — select:772. Ветка corner_miss при одном исходном файле. Без стадии нет предложения угла.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `9186530e40283a`, `c783af8a38cfc3`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### printedTurnRestorer

Место вызова в ink-contour — select:552–553. Отключены фабрика индекса и коррекция негодного для автоматического принятия замкнутого контура. Возвращается исходный c.outer по ссылке.

Вызван — `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### repairPrintedMitres

Место вызова в ink-contour — select:840. Повторный поиск пустого размера возле текстовой метки. Без починки пропускается предложение.

Вызван — `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `2ab85722be17c6`, `497c06bec0126c`, `4d70789d7fafe7`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `69c8cd6e573915`, `6e5a847426cf0b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### replayCornerChoices

Место вызова в ink-contour — select:794. Отключена вся выдача стадии, включая присоединение cornerBase в месте вызова. Возвращается исходный c. Само тело replayCornerChoices при пустом списке правок только копирует вход.

Вызван — `0d66242a1c2d9a`, `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `aa9726d19e2b41`, `f4f68a54484da5`, `f542c9c782e395`.

- `0d66242a1c2d9a`, изменено пар — 4. cornerBase × 4. Seed/rank: 1/0, 1/1, 1/2, 1/3.
- `16a03f76689435`, изменено пар — 5. показываемая основа или её вердикт × 5, cornerBase × 5. Seed/rank: 0/2, 0/6, 1/1, 6/4, 7/5.
- `1931a9c911f53c`, изменено пар — 13. показываемая основа или её вердикт × 6, cornerBase × 13.
- `497c06bec0126c`, изменено пар — 9. показываемая основа или её вердикт × 9, cornerBase × 9. Seed/rank: 1/6, 7/0, 11/2, 11/4, 11/6, 12/0, 12/2, 12/4, 12/6.
- `63af8c77c93769`, изменено пар — 3. показываемая основа или её вердикт × 3, cornerBase × 3. Seed/rank: 0/3, 3/2, 4/1.
- `66a51728bbc286`, изменено пар — 21. показываемая основа или её вердикт × 21, cornerBase × 21.
- `699fb13f3ae510`, изменено пар — 63. показываемая основа или её вердикт × 23, cornerBase × 63.
- `69c8cd6e573915`, изменено пар — 5. показываемая основа или её вердикт × 5, cornerBase × 5. Seed/rank: 0/2, 2/0, 2/2, 5/2, 5/4.
- `6e5a847426cf0b`, изменено пар — 2. показываемая основа или её вердикт × 2, cornerBase × 2. Seed/rank: 1/8, 4/1.
- `8bc9169c3c4095`, изменено пар — 10. показываемая основа или её вердикт × 6, cornerBase × 10. Seed/rank: 0/2, 0/4, 0/5, 0/6, 0/7, 3/0, 3/1, 3/2, 3/3, 3/4.
- `9186530e40283a`, изменено пар — 4. показываемая основа или её вердикт × 4, cornerBase × 4. Seed/rank: 0/3, 1/0, 1/2, 2/1.
- `9cae3a31d4f849`, изменено пар — 8. cornerBase × 8. Seed/rank: 3/0, 3/1, 3/2, 3/3, 3/4, 3/5, 3/6, 3/7.
- `a35f431034257e`, изменено пар — 16. показываемая основа или её вердикт × 8, cornerBase × 16.
- `aefa3a2b59307e`, изменено пар — 7. показываемая основа или её вердикт × 7, cornerBase × 7. Seed/rank: 7/4, 7/5, 7/6, 7/7, 7/8, 7/9, 7/10.
- `c783af8a38cfc3`, изменено пар — 9. показываемая основа или её вердикт × 7, cornerBase × 9. Seed/rank: 1/2, 2/1, 2/4, 5/2, 5/4, 5/5, 6/7, 6/8, 7/6.
- `c795158dd5a5ad`, изменено пар — 7. cornerBase × 7. Seed/rank: 13/0, 13/1, 13/2, 13/4, 13/5, 13/6, 13/7.
- `d23a47f83b1bfa`, изменено пар — 13. показываемая основа или её вердикт × 13, cornerBase × 13.
- `e3068881e93b92`, изменено пар — 3. показываемая основа или её вердикт × 3, cornerBase × 3. Seed/rank: 1/4, 1/8, 2/7.
- `ecaf540683ef07`, изменено пар — 1. показываемая основа или её вердикт × 1, cornerBase × 1. Seed/rank: 0/0.
- `edef0a2dfd55b4`, изменено пар — 5. показываемая основа или её вердикт × 3, cornerBase × 5. Seed/rank: 0/4, 2/0, 2/7, 2/8, 4/4.

В контрольных входах, для которых получен результат, сохранённых правок corner — 0.

### restoreCrossingMarks

Место вызова в ink-contour — select:294. Пересечение рядов printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `9186530e40283a`, `c783af8a38cfc3`, `c795158dd5a5ad`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `d23a47f83b1bfa`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### restoreNativeTurns

Место вызова в ink-contour — select:280. Повороты исходного штриха в printed-marks. Остаются точки входного кольца по ссылке.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `9186530e40283a`, `c783af8a38cfc3`, `c795158dd5a5ad`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `d23a47f83b1bfa`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### restoreOrderedStroke

Место вызова в ink-contour — select:529. Попытка принять контур из упорядоченных PDF-штрихов. Без стадии нет предложения.

Вызван — `16a03f76689435`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `c783af8a38cfc3`, `e3068881e93b92`.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `69c8cd6e573915`, `6e5a847426cf0b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `ecaf540683ef07`, `edef0a2dfd55b4`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### restoreRetracedCorner

Место вызова в ink-contour — select:426. Проверка готового замкнутого fill. Без fix пропускаются и удержание, и коррекция угла.

Вызван — `0d66242a1c2d9a`, `1931a9c911f53c`, `497c06bec0126c`, `63af8c77c93769`, `69c8cd6e573915`, `6e5a847426cf0b`, `8bc9169c3c4095`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `ecaf540683ef07`, `edef0a2dfd55b4`.

Без вызова — `0804e5b4cf1dc9`, `0dbe1467835aa6`, `16a03f76689435`, `2ab85722be17c6`, `4d70789d7fafe7`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `75ed22fb1ac522`, `891ced16cd2492`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `d23a47f83b1bfa`, `e3068881e93b92`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

### splicePrintedSpans

Место вызова в ink-contour — select:364, corner:430, paired-glyph-corner:179. Региональный поиск, просмотр печатного угла и парный знак. Во всех трёх местах возвращаются входные точки и пустой список вставок.

Вызван — —.

Без вызова — `0804e5b4cf1dc9`, `0d66242a1c2d9a`, `0dbe1467835aa6`, `16a03f76689435`, `1931a9c911f53c`, `2ab85722be17c6`, `497c06bec0126c`, `4d70789d7fafe7`, `63af8c77c93769`, `66a51728bbc286`, `699fb13f3ae510`, `69c55686a9975b`, `69c8cd6e573915`, `6e5a847426cf0b`, `75ed22fb1ac522`, `891ced16cd2492`, `8bc9169c3c4095`, `9186530e40283a`, `9cae3a31d4f849`, `a35f431034257e`, `aa9726d19e2b41`, `aefa3a2b59307e`, `c783af8a38cfc3`, `c795158dd5a5ad`, `d23a47f83b1bfa`, `e3068881e93b92`, `ecaf540683ef07`, `edef0a2dfd55b4`, `f4f68a54484da5`, `f542c9c782e395`.

Различий на завершённых повторах нет.

## Прежние подтверждённые примеры

Эти сведения позволяют сопоставить список затронутых файлов с прежними проверками разработки. Их числа относятся к указанным версиям продукта.

- `interiorFoldEdges` проверяли на поясе Cher (26, 28, 32), `repairPrintedMitres` — на Georgina D, размер 18. [Отчёт по этим двум исправлениям](../../codex-port-report-5.md).
- `printedTurnRestorer` проверяли на Kalla и Madison. [Сверка с исходными углами](../../source-corners/report.md).
- `restoreNativeTurns` на версии введения изменил один контур из 3 591, Merano C размера 00–0. [Проверка по PDF](../../native-turns-4d845fd33/report.md).
- `restoreOrderedStroke` на версии введения дал 11 готовых пар в восьми файлах — Georgina, Kalla, Ventura, Olympia, Penelope, Taos, Madison и Altena. [Результаты по 32 выкройкам](../../codex-port-report-ordered.md).
- Для `restoreRetracedCorner` прежняя приёмка подтверждает изменения контура Georgina A размера 4, Olympia J размера 28, Cher B размера 22 и Taos F размера 24. [Сравнение с исходными штрихами](../../retrace-product/report.md).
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
