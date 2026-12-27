import type { BoardObject } from '../model/objects';
import { textSizes, textStyle } from '../model/text';

/** Rendered height of the object's text at its width and size, measured in the board's own font. */
function textHeight(item: BoardObject, width: number) {
  const probe = document.createElement('div');
  probe.className = 'whitespace-pre-wrap break-words text-reading';
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: `${width}px` });
  const { fontSize, lineHeight } = textStyle(item);
  if (fontSize)
    Object.assign(probe.style, { fontSize: `${fontSize}px`, lineHeight: `${lineHeight}` });
  probe.textContent = item.text || ' ';
  (document.querySelector('[data-whiteboard-editor]') ?? document.body).append(probe);
  const height = probe.scrollHeight;
  probe.remove();
  return height;
}

/**
 * The height FigJam gives an object after its text changes size: a sticky grows to hold its text
 * (never below square), a text box hugs it. Other kinds keep their size.
 */
export function fittedHeight(item: BoardObject) {
  if (item.kind === 'text') return textHeight(item, item.width - 16) + 16;
  if (item.kind !== 'sticky') return item.height;
  const author = item.authorHidden ? 0 : 24;
  return Math.max(item.width, textHeight(item, item.width - 16) + 16 + author);
}

/** The object at a new text size, refitted; Small is the default and is not stored. */
export function withFontSize(item: BoardObject, fontSize: number): BoardObject {
  const next = { ...item, fontSize: fontSize === textSizes.Small ? undefined : fontSize };
  return { ...next, height: fittedHeight(next) };
}
