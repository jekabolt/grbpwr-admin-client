import { savePicture, imageKey, importPicture } from '../api/media';
import type { LibraryItem } from 'components/managers/library/api/types';
import { isDxfFile } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { canvasHasAlpha, encodeWithinLimit } from 'lib/features/encode-within-limit';
import { fetchMediaBlob } from 'lib/features/media-blob';
import type { BoardObject } from '../model/objects';
import { createObject } from '../model/objects';
import type { Point } from '../model/camera';

export async function readBoardImage(file: File, center: Point, author: string) {
  if (typeof indexedDB !== 'undefined') {
    const photo = await importPicture(file);
    return boardImage(photo, center, author, photo.imageSrc);
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('Image decoder unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  // Older browsers without IndexedDB keep the inline format.
  const src = encodeWithinLimit(
    (type) => canvas.toDataURL(type, 0.85),
    'image/webp',
    () => canvasHasAlpha(canvas),
    Infinity,
  );
  return boardImage(canvas, center, author, src);
}

function boardImage(
  canvas: { width: number; height: number },
  center: Point,
  author: string,
  imageSrc: string,
) {
  if (!imageKey.test(imageSrc) && !imageSrc.startsWith('data:image/'))
    throw Error('Image encoding failed');
  const scale = Math.min(1, 480 / Math.max(canvas.width, canvas.height));
  const width = canvas.width * scale,
    height = canvas.height * scale;
  return {
    ...createObject('image', { x: center.x - width / 2, y: center.y - height / 2 }, author),
    width,
    height,
    imageSrc,
  };
}

export function boardPicture(item: LibraryItem) {
  const file = item.file;
  return (
    !!(file && isDxfFile(file)) ||
    item.kind === 'LIBRARY_KIND_IMAGE' ||
    (!!file && /^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(file.contentType ?? ''))
  );
}

function rule(item: LibraryItem) {
  return !!item.file && /[.]rul$/i.test(item.file.fileName || item.name || '');
}

export function boardAsset(item: LibraryItem) {
  return boardPicture(item) || rule(item);
}

// Do not infer the pairing from the order of selection or from similar prefixes.
export function pairRules(items: LibraryItem[]) {
  const name = (item: LibraryItem) => item.file?.fileName || item.name || '';
  const stem = (item: LibraryItem) =>
    name(item)
      .replace(/[.](dxf|rul)$/i, '')
      .normalize('NFC')
      .toLowerCase();
  const rules = new Map<LibraryItem, LibraryItem>();
  for (const item of items.filter(rule)) {
    const matches = items.filter(
      (other) => other.file && isDxfFile(other.file) && !rule(other) && stem(other) === stem(item),
    );
    if (matches.length !== 1 || rules.has(matches[0]!))
      return { rules, error: 'Select one matching DXF and RUL for ' + name(item) };
    rules.set(matches[0]!, item);
  }
  return { rules, error: '' };
}

export async function gradedDxf(file: File, rules: File) {
  const { parseRul, expandRul } = await import('lib/pattern-import/adapters/rul');
  const rul = parseRul(await rules.arrayBuffer(), rules.name);
  const expanded = expandRul({
    dxf: await file.arrayBuffer(),
    dxfName: file.name,
    rul,
    rulName: rules.name,
  });
  return new File([expanded.text], file.name.replace(/[.]dxf$/i, '') + '-graded.dxf', {
    type: 'application/dxf',
  });
}

async function sourceFile(file: NonNullable<LibraryItem['file']>, name: string) {
  const url = file.url || file.downloadUrl;
  if (!url) throw Error('Source file unavailable');
  const bytes = await fetchMediaBlob(url);
  return new File([bytes], name, { type: file.contentType || bytes.type });
}

export async function reopenGraded(source: NonNullable<BoardObject['dxfSource']>) {
  if (!source.rul) throw Error('No grading file');
  const { filesService } = await import('components/managers/files/api/filesService');
  const read = async (ref: { id: number; name: string }) => {
    const { file } = await filesService.getFile(ref.id);
    if (!file) throw Error('Original file unavailable');
    return sourceFile(file, ref.name);
  };
  return gradedDxf(await read(source), await read(source.rul));
}

export async function readLibraryPicture(
  item: LibraryItem,
  center: Point,
  author: string,
  ruleItem?: LibraryItem,
): Promise<BoardObject> {
  const { file, media } = item;
  const url =
    file?.url ||
    file?.downloadUrl ||
    media?.media?.fullSize?.mediaUrl ||
    media?.media?.compressed?.mediaUrl;
  if (!url || !boardPicture(item)) throw Error('Image or DXF unavailable');
  const bytes = await fetchMediaBlob(url);
  const name = file?.fileName || item.name || 'image';
  const source = new File([bytes], name, { type: file?.contentType || bytes.type });
  if (!file || !isDxfFile(file)) return readBoardImage(source, center, author);
  const { previewFromDxf } = await import('components/managers/files/utils/dxf-preview');
  const ruleFile = ruleItem?.file;
  const rul = ruleFile?.id
    ? { id: ruleFile.id, name: ruleFile.fileName || ruleItem?.name || 'pattern.rul' }
    : undefined;
  if (ruleItem && !rul) throw Error('Grading file unavailable');
  const preview = await previewFromDxf(
    rul && ruleFile ? await gradedDxf(source, await sourceFile(ruleFile, rul.name)) : source,
  );
  if (!preview || !file.id) throw Error('No pattern pieces found in this DXF');
  return {
    // Keep sharp line drawings in their original preview format.
    ...boardImage(
      preview,
      center,
      author,
      typeof indexedDB === 'undefined'
        ? preview.toDataURL('image/webp', 0.85)
        : await savePicture(preview),
    ),
    alt: name,
    dxfSource: { id: file.id, name, rul },
  };
}

// A single undo step, in selection order. Avoid a very wide row on a tablet.
export function arrangePictures(
  images: BoardObject[],
  center: Point,
  existing: BoardObject[] = [],
): BoardObject[] {
  if (!images.length) return [];
  const columns = Math.ceil(Math.sqrt(images.length));
  const rows = Math.ceil(images.length / columns);
  const stepX = Math.max(...images.map((image) => image.width)) + 24;
  const stepY = Math.max(...images.map((image) => image.height)) + 24;
  const grid = images.map((image, index) => ({
    ...image,
    x: center.x + ((index % columns) - (columns - 1) / 2) * stepX - image.width / 2,
    y: center.y + (Math.floor(index / columns) - (rows - 1) / 2) * stepY - image.height / 2,
  }));
  // Fit centres an existing photo. Offset a repeated insertion without moving originals.
  let offset = 0;
  while (
    existing.some(
      (o) =>
        o.kind === 'image' &&
        grid.some((p) => Math.abs(o.x - p.x - offset) < 1 && Math.abs(o.y - p.y - offset) < 1),
    )
  )
    offset += 24;
  return offset ? grid.map((p) => ({ ...p, x: p.x + offset, y: p.y + offset })) : grid;
}
