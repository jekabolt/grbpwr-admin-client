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

// A note's paper has two formats. Extra lines extend the paper vertically,
// but do not change which format is restored when the text gets shorter.
const WIDE = 3 / 2;
const formatFor = (width: number, base: number) => (width >= (base * (1 + WIDE)) / 2 ? WIDE : 1);

export const minimumStickyWidth = (item: BoardObject) => 48 * stickyRatio(item);

export function stickyRatio(item: BoardObject) {
  const base = item.stickyGrowth?.height === item.height ? item.stickyGrowth.base : item.height;
  return formatFor(item.width, base);
}

export function fitSticky(item: BoardObject, ratio = stickyRatio(item)): BoardObject {
  if (item.kind !== 'sticky') return item;
  const base = item.width / ratio;
  const footer = item.authorHidden ? 0 : 24;
  const content = item.text ? textHeight(item, item.width - 16) + 16 + footer : 0;
  const height = Math.max(base, content);
  return { ...item, height, stickyGrowth: height > base ? { base, height } : undefined };
}

export function resizeStickySide(item: BoardObject, west: boolean, dx: number) {
  const base = item.width / stickyRatio(item);
  const desired = item.width + (west ? -dx : dx);
  const ratio = formatFor(desired, base);
  const width = base * ratio;
  if (width === item.width && (item.height === base || item.stickyGrowth?.height === item.height))
    return item;
  const x = west ? item.x + item.width - width : item.x;
  return fitSticky({ ...item, x, width }, ratio);
}

export function fittedHeight(item: BoardObject) {
  if (item.kind === 'text') return textHeight(item, item.width - 16) + 16;
  return fitSticky(item).height;
}

/** The object at a new text size, refitted; S is the default and is not stored. */
export function withFontSize(item: BoardObject, fontSize: number, ratio?: number): BoardObject {
  const next = { ...item, fontSize: fontSize === textSizes.S ? undefined : fontSize };
  if (next.kind === 'sticky') return fitSticky(next, ratio);
  return { ...next, height: fittedHeight(next) };
}
