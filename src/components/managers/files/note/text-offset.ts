/**
 * Сколько знаков текста стоит в `box` до точки щелчка — по текстовым узлам, без переводов строк
 * между блоками, так же, как их считает `NoteEditorHandle.focusAtText`. По этому числу двойной
 * щелчок в чтении ставит каретку правки туда же (владелец 17.12).
 */
export function textOffsetAt(box: Element, x: number, y: number): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) {
    node = pos.offsetNode;
    offset = pos.offset;
  } else {
    const r = document.caretRangeFromPoint?.(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || !box.contains(node)) return null;
  const range = document.createRange();
  range.setStart(box, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** Двойной щелчок по живому элементу (ссылка, кнопка, снимок) — его, а не правки. */
export const LIVE_TARGET = 'a, button, [role="button"], img, video, input, textarea';
