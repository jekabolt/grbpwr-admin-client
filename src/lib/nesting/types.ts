// Shared contract of the nesting (раскладка) feature. This is the ONLY module under
// lib/nesting/ that main-thread UI code may import — everything else (dxf-parser,
// clipper2-js, the geometry) must stay reachable only from the worker graph so none of it
// lands in the main bundle.

import type { ConversionManifest } from 'lib/pattern-import/types';
import type { GradeMapJob, GradeMapJobResult } from 'lib/fusing-dxf/grade-map-source';
import type {
  RollSearchJob,
  RollSearchPlan,
  RollSearchResult,
} from 'lib/pattern-export/roll-search';

export type Pt = { x: number; y: number };

export type Unit = 'auto' | 'mm' | 'cm' | 'in';

// Rotations are whole degrees CCW. Grain runs along the strip (+X), so 90/270 are cross-grain
// and 0/180 differ only in which way the piece FACES — which matters on napped cloth.
export type RotationDeg = 0 | 90 | 180 | 270;

// НАПРАВЛЕНИЕ ТКАНИ, as the BOM line records it (migration 0073). 'unknown' is the state of
// almost every existing line — it is the ABSENCE of an answer, not a value, and it must never
// be silently read as «any»: on napped cloth a 180° flip puts one piece's pile against its
// neighbour's and the garment comes out two-tone under the lights.
export type FabricDirection = 'unknown' | 'any' | 'one_way' | 'two_way';

// The rotations a piece may wear. THE rule, and it lives in types.ts (the only module
// main-thread UI may import) for one reason: it has to be applied on BOTH sides of the worker
// boundary — the engine when it searches, and the manual editor when it offers «повернуть».
// A transform applied on only one side of that boundary was already a production bug once
// (beb34ca1: the grain rotation lived on the main thread and never reached the worker, so the
// screen showed rotated contours with placements computed for unrotated ones).
//
// two_way and any both permit the flip: «направленная ⇒ переворот запрещён» is the binary
// reading, and it is wrong — two_way is exactly the cloth whose nap reads the same both ways.
// 90/270 stay governed by allowCrossGrain alone, as they always were.
export function allowedRotations(
  direction: FabricDirection,
  allowCrossGrain: boolean,
): RotationDeg[] {
  const base: RotationDeg[] = allowCrossGrain ? [0, 90, 180, 270] : [0, 180];
  return allowsFlip(direction) ? base : base.filter((r) => r !== 180);
}

// РАЗРЕШЕНО ЛИ КЛАСТЬ ДЕТАЛЬ ПРОТИВ ХОДА ПОЛОСЫ — и это ОДИН вопрос на два действия.
//
// Полуоборот (180°) и ЗЕРКАЛО (Placement.flipped, см. договор ниже) делают с деталью физически
// одно и то же: разворачивают её собственное +X в противоположную сторону, то есть кладут её
// против ворса. На ворсовой ткани это одна и та же ошибка, и выражать её двумя разными
// правилами значит завести две политики, которые однажды разойдутся. Поэтому предикат один, а
// allowedRotations выше — его следствие.
//
// БЕЛЫЙ СПИСОК, а не «всё кроме one_way», и это не стилистика.
//
// Читать «всё кроме one_way» значило бы разрешить переворот на unknown, а сервер его там НЕ
// ПРИНИМАЕТ: ValidateMarkerFabricDirection отказывает с direction_unknown любой раскладке,
// которая несёт 180° или зеркало, пока направление не проставлено ни у одной строки скоупа —
// и, по признанию самого этого файла, не проставлено оно почти нигде. Разница между двумя
// прочтениями поэтому не «чуть хуже маркер», а ДВАДЦАТЬ СЕКУНД ПОИСКА В МУСОРНОЕ ВЕДРО: оператор
// выбирает детали, ждёт весь бюджет, жмёт «сохранить» и получает отказ — в единственный момент,
// когда результат уже нельзя ни поправить, ни пересчитать дешевле.
//
// unknown — это ОТСУТСТВИЕ ответа, и единственное действие, доступное клиенту без ответа, это
// построить раскладку, законную при ЛЮБОМ ответе. Она чуть длиннее, чем могла бы быть на
// ненаправленной ткани, и это осознанная цена: поле заставляют заполнить бейдж «направление?» на
// строке BOM и кампания Д1, а не отказ после долгого счёта.
//
// Держать предикат отдельно от allowedRotations всё же приходится: набор поворотов зависит ещё и
// от allowCrossGrain, а зеркало — нет.
export function allowsFlip(direction: FabricDirection): boolean {
  return direction === 'any' || direction === 'two_way';
}

export type ParseOpts = {
  // Manual override; 'auto' reads $INSUNITS and falls back to mm (the AAMA norm).
  unit: Unit;
  // Sagitta tolerance for arc/spline tessellation, cm.
  tol: number;
  // Endpoint-snap tolerance for chaining open segments into loops, cm.
  tolChain: number;
};

// ЧТО КОНВЕРТЕР ЗАЯВИЛ ПРО ЭТУ ДЕТАЛЬ (F6b, 08-CONTRACT §3.1). Есть ТОЛЬКО у деталей из файла, несущего
// манифест конвертации (`lib/pattern-import/manifest`), и ставится воркером разбора — один раз, у
// источника. Едет на самой детали, а не отдельным каналом рядом с разбором, потому что детали
// проходят через десяток потребителей (модалка сопоставления, раскладка, очередь партии, норма,
// продолжение раскладки, вкладка выкроек), и каждый из них, забывший переслать боковой канал, молча
// вернулся бы к угадыванию — то есть один и тот же файл резался бы по-разному на разных экранах.
// Отсутствует — значит «манифеста нет, ведём себя ровно как до F6b».
export type PieceManifestFacts = {
  // Карточка, для которой файл сконвертирован (manifest.techCardId). Размеры манифеста ДРУГОЙ
  // карточки сами в ряд не пишутся (F14f, use-block-sizes ownManifest).
  techCardId: number;
  // Идентичность детали, как её написал конвертер («FP_L», «BP»).
  identity: string;
  // Размерный хвост, как он написан в имени блока; '' у неградуируемой детали.
  size: string;
  // Размер карточки (size id), под который блок выгружен; 0 у неградуируемой.
  sizeId: number;
  // Имя детали КАРТОЧКИ по умолчанию: у пары — без руки («FP» для FP_L и FP_R), иначе идентичность.
  cardName: string;
  pairHand: 'L' | 'R' | null;
  pairOf: string | null;
  // Деталь со сгиба, развёрнутая конвертером в полную: линия сгиба лежит на слое 8 как справка.
  unfolded: boolean;
  // L13/L14: a HALF on fold — the drawing carries the half, its fold line is the AAMA mirror line
  // (layer 6). The card cuts half ∪ its mirror (geom/fold-unit.ts), never the half once.
  halfFold: boolean;
  // Слои, как их записал конвертер: крой (финальный), шов, долевая.
  cutLayer: string;
  seamLayer: string;
  grainLayer: string;
  // Припуск, уже вложенный в линию кроя, СМ (единица движка).
  cutAllowanceCm: number;
};

export type PieceDTO = {
  id: number;
  // Block name from the DXF when the file is AAMA-shaped, else «деталь N».
  name: string;
  // The RAW DXF block name, kept apart from the display name above: '' when the file carried
  // no per-piece block (a lone «модель» entity) and the display name is a synthetic «деталь N».
  // This is the key markers and cut-piece aliases match on, so it must never be a fallback.
  blockName?: string;
  // The DXF layer this contour was drawn on. One block routinely carries the piece TWICE — the
  // sewing line and the cutting line on different layers — so a block yields one candidate per
  // layer and the choice is made where every size is visible at once (a layer that does not
  // change between sizes is not the piece). Optional: a piece restored from a saved marker has
  // no layer, only the geometry that was actually laid out.
  layer?: string;
  // Долевая, как она нарисована в файле: прямые незамкнутые отрезки блока с их слоями и углами
  // (ось, [0,180)). Какой слой её несёт, решается там, где виден весь файл. Пусто у детали из
  // сохранённого маркера — там ориентация уже применена.
  // `a`/`b` — концы отрезка в абсолютных координатах чертежа, чтобы лист мог его нарисовать.
  grain?: { layer: string; angleDeg: number; lengthCm: number; a: Pt; b: Pt }[];
  /** Grain in this normalized piece frame, retained after orientation for screen/PDF display. */
  displayGrain?: { layer: string; a: Pt; b: Pt };
  // Внутренняя геометрия детали со слоями — линия шва, надсечки, свёрла, вытачки, базовые
  // линии. Координаты в СИСТЕМЕ КОНТУРА (тот же сдвиг, что у poly), поэтому она едет вместе с
  // деталью через поворот по долевой и через размещение на полосе. Без этого раскройщик
  // получает маркер без единой надсечки.
  inner?: { layer: string; closed: boolean; pts: Pt[] }[];
  // Which uploaded file the piece came from (display).
  source: string;
  // Index of that file in the parsed batch. `source` is a DISPLAY name and two sheets can
  // legitimately carry the same one (two revisions re-exported under one factory filename, or
  // two rows both falling back to the same placeholder), so anything that needs to tell files
  // apart must use this, not the name.
  fileIndex?: number;
  // Outer contour, CCW, cm, origin at the piece's bbox min corner.
  poly: Pt[];
  bboxW: number; // cm
  bboxH: number; // cm
  areaCm2: number;
  // Where the piece SAT IN THE DRAWING, cm — the bbox min corner in the file's own coordinates.
  // The contour above is normalized to its own bbox because that is what placement needs, which
  // throws away the sheet layout; naming pieces by hand needs it back, since «which one is this»
  // is answered by where it lies among its neighbours, not by a name the exporter invented.
  // DXF Y points up, so a faithful view flips it.
  //
  // Optional because a piece restored from a SAVED MARKER has no sheet to sit on — the blob
  // stores a layout, not the drawing it was cut from. Absent means «this piece cannot be shown
  // in its file»; it must never be defaulted to 0, which would pile every piece on the origin
  // and read as a parser bug.
  originX?: number;
  originY?: number;
  // См. PieceManifestFacts. Только у деталей файла с манифестом конвертации.
  manifest?: PieceManifestFacts;
  // L14: a half on fold, as the card cuts it (geom/fold-unit.ts, applied with the seam allowance).
  // 'unit' — poly is the half ∪ its mirror across the fold line (what folded fabric yields);
  // 'refused' — poly is still the half, and no marker or norm may use it (the reason says why).
  // Absent: not a fold piece.
  fold?: { kind: 'unit'; halfAreaCm2: number } | { kind: 'refused'; reason: string };
};

// Worker wire format for PieceDTO geometry. The ordinary object shape above is deliberately kept
// at every reader: only the worker boundary is packed. Sending 80k individual `{x,y}` objects
// through structured clone dominated card 61's hand-over; one transferable Float64Array crosses
// that boundary without a second copy and the client rebuilds the exact PieceDTO shape.
export type PackedPointRange = [start: number, length: number];

export type PackedPieceDTO = Omit<PieceDTO, 'poly' | 'grain' | 'displayGrain' | 'inner'> & {
  poly: PackedPointRange;
  grain?: Array<{
    layer: string;
    angleDeg: number;
    lengthCm: number;
    points: PackedPointRange;
  }>;
  displayGrain?: { layer: string; points: PackedPointRange };
  inner?: Array<{ layer: string; closed: boolean; pts: PackedPointRange }>;
};

export type PackedPieces = {
  pieces: PackedPieceDTO[];
  coordinates: Float64Array;
};

export type NestPieceConfig = {
  pieceId: number;
  quantity: number;
  // Сколько из `quantity` экземпляров кроятся ЗЕРКАЛЬНО. Парная деталь (левая и правая полочка)
  // — это quantity 2 при flippedQuantity 1: один и тот же контур, вывернутый наизнанку, а не
  // повёрнутый (никакой поворот зеркала не даёт).
  //
  // ЧИСЛО, а не флаг «деталь парная», по двум причинам. Во-первых, флаг не отвечает на вопрос
  // «сколько из четырёх», и движку пришлось бы делить пополам с собственным правилом округления
  // — ещё одна политика, которую никто не задавал. Во-вторых, число задаёт распределение
  // ОДНОЗНАЧНО, а значит и детерминированно: зеркальными считаются ПОСЛЕДНИЕ flippedQuantity
  // экземпляров (instance >= quantity − flippedQuantity), всегда одни и те же на любой машине.
  //
  // Отсутствует/0 — зеркал нет, поведение ровно то же, что до Ф1.2. Значения вне [0, quantity]
  // движок обрезает: это заведомо ошибка вызывающего, и ронять из-за неё раскладку не за что.
  flippedQuantity?: number;
  // ГРУППА ДЕТАЛИ — непрозрачная метка вызывающего, по которой движок строит ВТОРОЙ засев
  // (см. groupedSeedOrder в nest/index.ts). На смешанном настиле сюда едет размер, и тогда засев
  // воспроизводит «уложи один размер, потом следующий» — допустимое решение смешанной задачи,
  // доступное даром. Замер Ф2.6 показал, что без него поиск на реальных выкройках проигрывает
  // этой дармовщине до 3.8 % длины: 516.0 см против склейки в 497.6 см.
  //
  // Движок в метку НЕ ЗАГЛЯДЫВАЕТ и размеров не знает — ему нужно только РАВЕНСТВО меток.
  // Отсутствует или одна на всех — второго засева нет, поведение ровно прежнее.
  groupKey?: string;
};

export type NestConfig = {
  pieces: NestPieceConfig[];
  fabricWidthCm: number;
  // Optional target the verdict is judged against; nesting itself is unbounded along X.
  targetLengthCm?: number;
  // ДЛИНА РАСКРОЕЧНОГО СТОЛА (полезная, за вычетом запасов на концы настила), см. В отличие от
  // targetLengthCm это НЕ вердикт, а граница укладки: полоса режется по min(естественная граница,
  // maxLengthCm), и всё, что не влезло, уходит в unplaced с причиной 'table-full'. Отсутствует —
  // полоса не ограничена, поведение прежнее. Не-конечное или ≤ 0 трактуется как «не задано».
  maxLengthCm?: number;
  gapCm: number;
  edgeMarginCm: number;
  allowCrossGrain: boolean; // adds 90/270 to the rotation set
  // НАПРАВЛЕНИЕ of the cloth this marker is laid on, resolved from the BOM line(s) the sheets
  // are bound to — STRICTEST WINS across a назначение that owns several lines, because one
  // napped article in the scope makes the whole scope napped.
  //
  // Travels as a value, and the rotation set is derived from it INSIDE the worker
  // (allowedRotations), for the same reason the grain layer and the seam allowance travel as a
  // name and a number: geometry does not cross this boundary, and a policy applied only on the
  // main thread does not reach the search.
  fabricDirection: FabricDirection;
  // Слой DXF с долевой. Воркер разворачивает по нему детали ПЕРЕД укладкой: движок считает, что
  // деталь нарисована долевой вдоль полосы, а в реальных файлах это не так. Едет именно имя
  // слоя, а не готовая геометрия — геометрия через эту границу не ходит вовсе, и единственный
  // способ гарантировать, что экран и движок смотрят на одно, это применить одну чистую функцию
  // к одному входу по обе стороны. '' — не разворачивать.
  grainLayer: string;
  // ПРИПУСК НА ШОВ, см. Градуированный контур в лекальном DXF — это ЛИНИЯ ШВА; кроят по линии
  // кроя, то есть по контуру, раздутому наружу на припуск. Раскладка по линии шва занижает
  // расход, и ткани в заказе не хватает.
  //
  // Едет ЧИСЛО, а раздувает контуры сам воркер (geom/seam-allowance.ts) — ровно по той же
  // причине, что и слой долевой выше: геометрия через эту границу не ходит, и припуск,
  // применённый на главном потоке, до движка не доехал бы. 0 — раскладывать по линии шва.
  seamAllowanceCm: number;
  timeBudgetMs: number;
  // RDP simplification epsilon for NFP inputs, cm.
  rdpEpsCm: number;
};

export type Placement = {
  pieceId: number;
  // 0-based copy number for quantity > 1 (display only).
  instance: number;
  rot: RotationDeg;
  // ЗЕРКАЛО: контур отражён ДО поворота (см. договор ниже). Опционально ровно потому, что
  // отсутствие — это ответ, а не пробел: раскладки, сохранённые до схемы 3, и размещения,
  // построенные вручную, зеркала не несут, и читать их надо как «не отражено». Никогда не
  // выводите зеркальность из чего-либо ещё (из чётности instance, из имени детали): движок
  // пишет этот флаг явно на каждом размещении.
  flipped?: boolean;
  // Translation of the piece's local origin, cm, strip frame (x along fabric, y across).
  x: number;
  y: number;
};

// ── ПРЕОБРАЗОВАНИЕ РАЗМЕЩЕНИЯ: одно на весь движок ─────────────────────────────────────
//
// Точка контура попадает на полосу так:
//
//     placed(p) = R(rot) · M^flipped · p + (x, y),      M: (x, y) ↦ (−x, y)
//
// то есть ЗЕРКАЛО ПРИМЕНЯЕТСЯ ДО ПОВОРОТА, а отражение идёт по оси Y (левое-правое в системе
// полосы). Обе половины этой строки — договор, а не деталь реализации, и обе умеют разойтись
// молча.
//
//   • ПОРЯДОК. M·R(θ) = R(−θ)·M, поэтому «зеркало до поворота» и «зеркало после» расходятся
//     на 2θ, а не на знак: у детали на 90° две реализации разъедутся на 180°, и разъедутся
//     БЕЗ ЕДИНОГО ПРИЗНАКА — контур остаётся контуром, площадь та же, за полосу ничего не
//     вылезает. Ровно эта ловушка описана на стороне РАЗБОРА (dxf/transform.ts): у зеркального
//     INSERT'а флип по семантике OCS идёт ПОСЛЕ поворота и сворачивать его в масштаб нельзя.
//     Здесь порядок выбираем мы, и выбираем «зеркало первым»: тогда rot значит одно и то же
//     для зеркальной детали и для обычной — «повернуть» остаётся тем же действием в обе
//     стороны, — а зеркальная деталь это просто ДРУГАЯ деталь, которую кладут как любую.
//   • ОСЬ. M переворачивает деталь ВДОЛЬ полосы: её собственное +X смотрит в обратную сторону
//     — ровно то, что делает полуоборот. Поэтому allowsFlip выше управляет и 180°, и зеркалом
//     одним предикатом: на ворсовой ткани оба кладут деталь против ворса.
//     Зеркало, БЕЗОПАСНОЕ по ворсу («перевернуть выкройку через долевую», M по оси X), в этом
//     договоре выражается как flipped + rot 180 — и на one_way запрещено вместе с самим 180°.
//     Это решение СЕРВЕРА (он не примет маркер с переворотом на направленной ткани), а не
//     геометрии; если его когда-нибудь смягчат, смягчать надо именно «flipped+180 на one_way»,
//     а не переопределять ось.
//
//     ОСЬ ПРОВЕРИТЬ ИЗНУТРИ НЕЧЕМ, и это надо знать, читая пробы. M_x = R(180)·M_y, а 180°
//     доступен ровно тогда, когда доступно зеркало, поэтому движок, последовательно
//     отражающий по ДРУГОЙ оси, выдаст геометрически те же маркеры — у зеркальных размещений
//     будет отличаться только записанный rot (на 180°). Зелёными останутся все пробы разом:
//     знак площади, «не совмещаются поворотом», совпадение DXF с SVG, перебор всех 128
//     комбинаций NFP, сравнение с честно удвоенным набором. Ось — ДОГОВОР, а не измерение, и
//     его авторитет лежит в комментарии к полю `flipped` серверного контракта (proto): там
//     записано то же выражение, та же ось и та же причина порядка. Расходиться с ним нельзя —
//     блоб и обе отрисовки читают одно, а поймать расхождение будет нечем.
//
// Всё, что кладёт контур на полосу, обязано звать ЭТИ функции: экранный SVG, плоттерный DXF,
// планировщик подписей, проверка зазоров ручного редактора и подготовка геометрии движка.
// Вторая, «своя» реализация того же преобразования — главный способ получить деталь,
// отзеркаленную на экране и не отзеркаленную в файле, по которому режут.
export function rotatePt(p: Pt, rot: RotationDeg): Pt {
  switch (rot) {
    case 0:
      return p;
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
  }
}

// Само зеркало, отдельно: отражение по оси Y, ДО поворота.
export function mirrorPt(p: Pt): Pt {
  return { x: -p.x, y: p.y };
}

// Деталь в её ВАРИАНТЕ (зеркало + поворот), без сдвига.
export function variantPt(p: Pt, rot: RotationDeg, flipped = false): Pt {
  return rotatePt(flipped ? mirrorPt(p) : p, rot);
}

export function variantPoly(poly: readonly Pt[], rot: RotationDeg, flipped = false): Pt[] {
  return poly.map((p) => variantPt(p, rot, flipped));
}

// Куда именно легла точка/контур на полосе. Порядок вершин СОХРАНЯЕТСЯ: у отражённого контура
// обход меняется на противоположный (CCW → CW), и это правильно — «знак площади перевернулся»
// и есть признак того, что деталь зеркальная. Разворачивать список ради CCW значило бы стереть
// единственную проверяемую подпись зеркала; ни резак, ни отрисовка направления обхода не
// требуют (плоттер режет по вершинам, SVG заливает non-zero простой контур одинаково).
export function placedPt(p: Pt, t: PlacedTransform): Pt {
  const r = variantPt(p, t.rot, t.flipped);
  return { x: r.x + t.x, y: r.y + t.y };
}

export function placedPoly(poly: readonly Pt[], t: PlacedTransform): Pt[] {
  return poly.map((p) => placedPt(p, t));
}

export type PlacedTransform = Pick<Placement, 'rot' | 'x' | 'y' | 'flipped'>;

// Why an instance is NOT on the marker. The engine used to have no way to say this: a
// piece too wide for the fabric was dropped before the gene list was built, and a piece the
// placer could not fit was laid down ANYWAY, overlapping, with usedLength growing as if it
// had gone somewhere. Both are now answered here, and the two are different news:
//   'width'    — no allowed rotation fits the fabric width. Nothing the search can do.
//   'no-space' — the placer found no feasible position on the strip. The strip is
//                practically unbounded along X, so this is a genuine pathology (a pocket
//                whose only opening is an NFP×NFP corner) and not «the marker is full».
//   'missing'  — the job asked for a piece the parse does not contain. Only reachable from
//                a stale config, and it exists so placed + unplaced === total holds even
//                then, instead of the counts quietly disagreeing.
//   'mirror'   — экземпляр заказан ЗЕРКАЛЬНЫМ, а ткань переворота не допускает (allowsFlip): либо
//                она направленная (one_way), либо направление у неё НЕ ЗАДАНО, и тогда сервер всё
//                равно не примет норму с переворотом. Единственный честный ответ: положить нечем.
//                Альтернатива — молча положить незеркальную копию — это и есть тот самый брак,
//                ради которого зеркало заводили: сорок четыре левые полочки и ни одной правой,
//                и на маркере это неотличимо от нормы.
//   'table-full' — задан NestConfig.maxLengthCm, и экземпляр не влез в длину стола. Это НЕ
//                патология (в отличие от 'no-space'), а ожидаемый ответ «стол кончился»: лечится
//                меньшим числом изделий на слой или более длинным столом, а не поиском.
//   'fold'     — a half on fold that cannot be cut as drawn (PieceDTO.fold 'refused'): laying the
//                half once would cut half a piece per garment.
export type UnplacedReason = 'width' | 'no-space' | 'missing' | 'mirror' | 'table-full' | 'fold';

export type UnplacedPiece = {
  pieceId: number;
  instance: number;
  reason: UnplacedReason;
};

// What the run actually did, as opposed to what the screen used to imply it did. The
// operator waits N seconds and reads «оптимизировано» — with generations=0 that word is a
// lie: the marker is the first greedy stack, unsearched. Telemetry is what lets the screen
// say so.
export type NestTelemetry = {
  // NFP prepass coverage. done < total means the rest was computed lazily inside the GA.
  nfpDone: number;
  nfpTotal: number;
  // Individuals scored. 0 with generations 0 means not even the seed was evaluated.
  evaluated: number;
  // The contour simplification the engine actually used — raised above the requested value
  // when the job is too big to precompute at that fidelity (see nest/index.ts).
  rdpEpsCm: number;
  requestedRdpEpsCm: number;
  // Convex-hull count the prepass was predicted to cost, and what it really took. The pair
  // of them is how the calibration constant behind the eps choice stays honest.
  predictedHulls: number;
  // Во что эти оболочки были ОЦЕНЕНЫ по времени — то самое число, которое сравнивалось с долей
  // бюджета и выбрало ступень упрощения. Без него телеметрия показывает оболочки и факт, но не
  // показывает решение: оценка в оболочках и оценка во времени расходятся в разы там, где
  // объединение уходит за обрыв clipper'а, и именно на этом расхождении предпросчёт однажды
  // съел весь бюджет. Пара (predictedPrepassMs, prepassMs) — то, чем эта оценка проверяется.
  predictedPrepassMs: number;
  prepassMs: number;
};

export type NestResult = {
  placements: Placement[];
  usedLengthCm: number;
  efficiency: number; // Σ piece area / (width × usedLength), 0..1
  placedCount: number;
  totalCount: number;
  // Instances that did NOT make it onto the fabric, with the reason. Invariant the probe
  // asserts: placedCount + unplaced.length === totalCount — for a run that FINISHED. A
  // cancelled run makes no claim about the pieces it never got to, so it reports what it
  // placed and nothing else; `cancelled` is what tells the two apart.
  unplaced: UnplacedPiece[];
  generation: number;
  elapsedMs: number;
  // The run was cancelled — the result is best-so-far, not a finished search.
  cancelled: boolean;
  // Non-fatal geometry notes (e.g. a degenerate contour fell back to its convex hull).
  warnings: string[];
  // Absent on a marker restored from storage: the blob keeps a layout, not a run.
  telemetry?: NestTelemetry;
};

// WebKit can fail to read a synthetic File after cloning it into a worker.
// Use bytes for sheets already held in memory, and keep lazy reads for disk files.
export type ParseSheet = File | { name: string; sheetBuffer: ArrayBuffer };

export type WorkerRequest =
  // parseId on nest ties the job to the parse it was configured against — a nest that
  // races a newer parse is rejected instead of silently nesting the wrong geometry.
  | { type: 'parse'; id: number; files: ParseSheet[]; opts: ParseOpts }
  // URL-backed parsing is the persistent-cache path. Cache lookup and any download both happen in
  // the worker, so an IndexedDB hit never clones the large parsed value onto the main thread and
  // never touches the network. Successful downloads are compacted in source order exactly like
  // the old Promise.allSettled caller; sourceIndices carries that mapping back explicitly.
  | {
      type: 'parse-sources';
      cacheName: string;
      id: number;
      sources: Array<{ name: string; url: string }>;
      opts: ParseOpts;
      /** Auth for the backend media proxy (a worker has no localStorage); absent on the legacy proxy. */
      proxyHeaders?: Record<string, string>;
    }
  | { type: 'nest'; id: number; parseId: number; config: NestConfig }
  /** Roll print layout (pattern-export/roll-search.ts): seed first, then the budgeted GA. */
  | { type: 'roll-search'; id: number; job: RollSearchJob }
  /** Grade maps of fused zone pieces (lib/fusing-dxf/grade-map-source.ts), built off the main thread. */
  | { type: 'grade-maps'; id: number; jobs: GradeMapJob[] }
  | { type: 'cancel'; id: number };

export type WorkerResponse =
  | {
      type: 'parsed';
      id: number;
      packedPieces: PackedPieces;
      detectedUnit: Exclude<Unit, 'auto'>;
      warnings: string[];
      // Сколько листов пачки разобрать НЕ удалось. Число едет наружу отдельно от warnings, потому
      // что это СТРУКТУРНЫЙ факт, а не текст: по нему вызывающая сторона решает, можно ли считать
      // отсутствие блока доказательством его исчезновения (модалка «детали кроя из DXF» по такому
      // доказательству УДАЛЯЕТ детали кроя вместе со строками рецепта и замеренными площадями).
      // Догадка по подстроке предупреждения этим доказательством быть не может.
      failedFiles: number;
      // ВТОРАЯ ПОЛОВИНА ТОГО ЖЕ ФАКТА (находка 1 второго адверсарного ревью): блоки, тихо
      // пропущенные ВНУТРИ прочитавшихся листов — отсутствующее определение, вложенность глубже
      // предела, исчерпанный бюджет инстансов. Разбор при этом выглядит «успешным», а деталь такого
      // блока — исчезнувшей из чертежа, то есть кандидатом на удаление по умолчанию. Число, как и
      // failedFiles, а не подстрока предупреждения.
      skippedBlocks: number;
      // ИМЕНА ВСТРЕЧЕННЫХ БЛОКОВ (находка 1 третьего адверсарного ревью) — набор присутствия,
      // отдельный от `pieces`. Блок может быть в чертеже и не дать ни одного контура: порог
      // площади, незамкнутая линия, `sanitizeLoop` (dxf/pieces.ts). Для раскладки такой блок
      // правильно отсутствует, для вопроса «деталь исчезла из чертежа» — присутствует, и путать эти
      // два ответа значит предлагать к удалению живую деталь со всем, что на ней держится.
      blockNames: string[];
      // Манифест конвертации по индексу файла пачки; null — файл без манифеста (F6b).
      manifests: (ConversionManifest | null)[];
      // Codex C3: почему манифест файла не принят (null — принят или его нет).
      manifestDistrust?: (string | null)[];
      /** Original source indices that reached parsing, in their compacted batch order. */
      sourceIndices?: number[];
      /** Original source indices whose download failed; these are never cached. */
      downloadFailedIndices?: number[];
    }
  | {
      type: 'progress';
      id: number;
      phase: 'nfp' | 'ga';
      generation?: number;
      best?: NestResult;
      // NFP prepass progress (phase 'nfp').
      nfpDone?: number;
      nfpTotal?: number;
    }
  | { type: 'result'; id: number; result: NestResult }
  /** The roll search's deterministic plan, posted before its GA starts. */
  | { type: 'roll-seed'; id: number; seed: RollSearchPlan }
  | { type: 'roll-result'; id: number; result: RollSearchResult }
  | { type: 'grade-maps'; id: number; maps: GradeMapJobResult[] }
  | { type: 'error'; id: number; message: string };

export const NEST_DEFAULTS = {
  fabricWidthCm: 140,
  gapCm: 0.5,
  edgeMarginCm: 0,
  // Припуск по умолчанию — 1.00 см, и это ИЗМЕРЕНИЕ, а не отраслевая привычка. В обоих реальных
  // файлах («summer men.dxf», «summer men_ganjubas (3).dxf») блоки базового размера M несут на
  // слое 1 линию кроя, а на слое 14 линию шва, и расстояние между ними равно 1.00 см на
  // ДЕСЯТОМ, пятидесятом и девяностом процентиле точек сразу — то есть припуск там ровный.
  // Проверено и обратно: наш офсет линии шва на 1.00 см воспроизводит файловую линию кроя с
  // расхождением площади −0.04…−0.27%.
  //
  // Разница «деталь выступает за свой bbox на 4.25 см» к припуску отношения не имеет: слой 1 в
  // этих файлах НЕ ГРАДУИРУЕТСЯ (одна и та же линия кроя размера M лежит во всех пяти блоках),
  // поэтому у XS он больше своей линии шва на припуск ПЛЮС всю градацию. Подставить 4.25 см
  // значило бы заказать ткани почти вдвое больше нужного.
  seamAllowanceCm: 1,
  allowCrossGrain: false,
  timeBudgetMs: 20_000,
  tol: 0.02,
  tolChain: 0.05,
  rdpEpsCm: 0.05,
} as const;

// Closed loops smaller than this are drill holes / notch marks, not pieces.
export const MIN_PIECE_AREA_CM2 = 4;
