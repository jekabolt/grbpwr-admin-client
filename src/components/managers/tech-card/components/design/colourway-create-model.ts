/**
 * ЧИСТАЯ ПОЛОВИНА ОРГАНА РОЖДЕНИЯ КОЛОРВЕЯ (G2-4; T45 — палитра вместо одного пантона).
 *
 * Здесь живут два ответа, каждый из которых экран обязан давать ОДИНАКОВО и которые дороже всего
 * проверять через браузер: как зовётся колорвей (сравнение имён) и почему кнопка мертва (порядок
 * отказов). Палитра и переводы — в общем редакторе (`colourway-palette-model`),
 * одном на студию, предложение ИИ и форму продукта. Компонент рядом только рисует.
 */

/**
 * ИМЯ, ПРИВЕДЁННОЕ К СРАВНЕНИЮ. Регистр и пробелы — не часть имени: «Rosso», «rosso » и «ROSSO»
 * человек читает как одно слово, и сервер уникальности имён не держит вовсе
 * (`colorway_development.go`: `dev_name` — свободная строка). Значит вся защита от двойника —
 * здесь, и она обязана быть ОДНОЙ функцией: второе написание сравнения разошлось бы с первым молча.
 *
 * ВНУТРЕННИЕ ПРОБЕЛЫ СХЛОПЫВАЮТСЯ ТОЖЕ. «deep  navy» и «deep navy» на экране неразличимы — два
 * колорвея под этими именами читались бы как один, и человек, ищущий разницу, не нашёл бы её.
 */
export function normalizeColourwayName(s?: string): string {
  return (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Система пантона — хвост его кода; живёт у палитры, здесь — то же имя для старых читателей. */
export { pantoneSystemOf } from '../colourway-palette-model';

export type CreateGateInput = {
  readOnly: boolean;
  /** Форма карточки грязная. */
  dirty: boolean;
  /** Имя как его ввели, уже без внешних пробелов. */
  name: string;
  /** Имя уже носит другой колорвей карточки (сравнение — `normalizeColourwayName`). */
  nameTaken: boolean;
  /** Сколько рядов в палитре. Колорвей рождается с палитрой: первый цвет — главный. */
  rowCount: number;
  /** Отказ палитры словами (`paletteRefusal`), null — палитра в порядке. */
  paletteRefusal: string | null;
};

/**
 * ОДИН ОТКАЗ, СЛОВАМИ: сперва то, что человек не может починить в этом окне (права), потом то,
 * что может (сохранить карточку, заполнить поля). Семейства среди вопросов нет — его подбирает
 * сервер; имя — единственный обязательный факт о цвете.
 *
 * «the card is not saved yet»: `CreateColorway` двигает `tech_card.lock_version`, и следующая
 * запись несохранённой карточки получила бы 409 (D11). Кнопки сохранения у карточки нет (O-60) —
 * запись идёт сама, и отказ снимается, как только она легла.
 */
export function createRefusal(i: CreateGateInput): string | null {
  if (i.readOnly) return 'this card is read-only';
  if (i.dirty)
    return 'the card is not saved yet — a new colourway bumps the card version, and your unsaved edits would then fail to save';
  if (!i.name) return 'give it a name — it is what the colourway is called';
  if (i.nameTaken) return 'a colourway with this name already exists';
  if (i.rowCount === 0) return 'add at least one colour — the first one is the main colour';
  return i.paletteRefusal;
}
