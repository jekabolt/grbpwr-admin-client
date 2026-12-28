import type { BoardObject } from '../model/objects';
import { stickyStrip, textSizes, textStyle } from '../model/text';

/** Rendered height of the object's text at its width and size, measured in the board's own font. */
function measureText(item: BoardObject, width: number) {
  const probe = document.createElement('div');
  probe.className = 'whitespace-pre-wrap break-words text-reading';
  if (item.kind === 'code') probe.classList.add('font-mono');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: `${width}px` });
  const { fontSize, lineHeight } = textStyle(item);
  if (fontSize) probe.style.fontSize = fontSize + 'px';
  if (lineHeight) probe.style.lineHeight = String(lineHeight);
  if (item.autoWidth) {
    probe.style.width = 'max-content';
    probe.style.whiteSpace = 'pre';
  }
  probe.textContent = item.text + '\u200b';
  (document.querySelector('[data-whiteboard-editor]') ?? document.body).append(probe);
  const height = probe.scrollHeight;
  const measured = probe.offsetWidth;
  probe.remove();
  return { height, width: measured };
}
export const isTextCard = (item: BoardObject) =>
  item.kind === 'code' || item.kind === 'comment' || item.kind === 'mindmap';

export function fitText(item: BoardObject): BoardObject {
  if (isTextCard(item)) {
    const border = item.kind === 'comment' ? 2 : 0;
    const height = item.text ? measureText(item, Math.max(1, item.width - 16 - border)).height : 0;
    return { ...item, height: Math.max(48, height + 16 + border) };
  }
  if (item.kind !== 'text') return fitSticky(item);
  const size = measureText(item, item.width - 16);
  return {
    ...item,
    width: item.autoWidth ? Math.max(32, size.width + 19) : item.width,
    height: size.height + 16,
  };
}

// A note's paper has two formats. Extra lines extend the paper vertically,
// but do not change which format is restored when the text gets shorter.
const WIDE = 3 / 2;
const formatFor = (width: number, base: number) => (width >= (base * (1 + WIDE)) / 2 ? WIDE : 1);

export const minimumStickyWidth = (item: BoardObject) => 48 * stickyRatio(item);

export function stickyRatio(item: BoardObject) {
  const growth = item.stickyGrowth;
  const base = growth && growth.height === item.height ? growth.base : item.height;
  return formatFor(item.width, base);
}

export function fitSticky(item: BoardObject, ratio?: number): BoardObject {
  if (item.kind !== 'sticky') return item;
  const base = item.width / (ratio ?? stickyRatio(item));
  const footer = item.authorHidden ? 0 : 24;
  const content = item.text
    ? measureText(item, item.width - 16).height +
      16 +
      stickyStrip({ ...item, height: base }) +
      footer
    : 0;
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
  if (item.kind === 'text')
    return measureText({ ...item, autoWidth: false }, item.width - 16).height + 16;
  return fitText(item).height;
}

/** The object at a new text size, refitted; S is the default and is not stored. */
export function withFontSize(item: BoardObject, fontSize: number, ratio?: number): BoardObject {
  const next = { ...item, fontSize: fontSize === textSizes.S ? undefined : fontSize };
  if (next.kind === 'sticky') return fitSticky(next, ratio);
  if (item.kind === 'text') return fitText(next);
  return { ...next, height: fittedHeight(next) };
}
