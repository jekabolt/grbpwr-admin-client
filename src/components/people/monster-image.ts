import { wsLocal } from 'lib/workspace/storage';
import { monsterCount } from './monsters';

// The PNG is the avatar, including on clients that know nothing about monsters.
// Match the server's content-addressed URL to restore the interactive SVG locally.
const key = 'animated-avatar.v1';
let last: { url: string; id: number } | undefined;

export function rememberMonster(url: string, id: number) {
  if (!url) return;
  last = { url, id };
  try {
    if (!url.startsWith('data:')) wsLocal.setItem(key, JSON.stringify(last));
  } catch {
    /* Storage is optional. */
  }
}

export function savedMonster(url?: string) {
  if (!url) return;
  try {
    const entry = last ?? JSON.parse(wsLocal.getItem(key) || 'null');
    if (
      entry?.url === url &&
      Number.isInteger(entry.id) &&
      entry.id >= 0 &&
      entry.id < monsterCount
    )
      return entry.id as number;
  } catch {
    /* Use the server image. */
  }
}

export async function monsterPNG(svg: SVGSVGElement) {
  // Strip the body lean, gaze and blink before exporting the resting pose.
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('style');
  copy.setAttribute('width', '256');
  copy.setAttribute('height', '256');
  copy.querySelectorAll('[style]').forEach((node) => node.removeAttribute('style'));
  const image = new Image();
  image.src =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0);
  const png = canvas.toDataURL('image/png').split(',')[1];
  if (!png) throw new Error('Empty image');
  return png;
}
