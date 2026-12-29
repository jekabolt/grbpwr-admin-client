import { memo, useLayoutEffect, useRef, useState } from 'react';
import { loadPicture, loadThumbnails } from '../api/media';
import type { ThumbnailStore } from './thumbnail-store';
import { photoStacks, type Photo, type Layer } from '../model/photo-layers';
import { ObjectView } from './board-object';

type Stack = { photos: Photo[]; next: number };

async function render(
  canvas: HTMLCanvasElement,
  l: Layer,
  store: ThumbnailStore,
  signal: AbortSignal,
) {
  const stopped = () => signal.aborted || document.hidden;
  if (stopped()) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('No photo surface');
  const sx = l.w / l.width,
    sy = l.h / l.height;
  ctx.setTransform(sx, 0, 0, sy, -l.x * sx, -l.y * sy);

  const upgrades = new Map<string, Photo[]>();
  const stacks: Stack[] = photoStacks(l).map((photos) => {
    const first = photos[0];
    if (photos.length === 1 && first.level === 512) {
      const key = first.item.imageSrc!;
      const copies = upgrades.get(key);
      if (copies) copies.push(first);
      else upgrades.set(key, [first]);
      return { photos: [{ item: first.item, level: 128 }], next: 0 };
    }
    return { photos, next: 0 };
  });
  // In A/B/A stacks, painting the last A early would cover B incorrectly.
  // Reserve only repeated renditions, within the shared picture-level budget.
  const seen = new Set<string>();
  const releases = new Map<string, () => void>();
  for (const stack of stacks) {
    for (const { item, level } of stack.photos) {
      if (level === 128) continue;
      const id = item.imageSrc! + '/' + level;
      if (seen.has(id) && !releases.has(id)) releases.set(id, store.detail.reserve(id, level));
      seen.add(id);
    }
  }
  const release = () => {
    for (const drop of releases.values()) drop();
    releases.clear();
  };
  let painted = 0;
  const draw = ({ item: o }: Photo, bitmap: ImageBitmap) => {
    ctx.drawImage(bitmap, o.x, o.y, o.width, o.height);
    painted++;
  };
  const decode = async (key: string, level: number, shared: AbortSignal, ready?: Blob) => {
    const blob = ready ?? (await loadPicture(key, level, shared, level, level === 128));
    if (shared.aborted || document.hidden) return;
    if (!blob || blob.type === 'image/gif') throw Error('Photo unavailable');
    return createImageBitmap(blob);
  };

  // A stack can advance only from the bottom. Separate stacks are disjoint,
  // so every ready copy can be painted without waiting on unrelated originals.
  const advance = (active: Stack[]) => {
    const pending = new Map<string, Stack[]>();
    for (const stack of active) {
      while (stack.next < stack.photos.length) {
        const photo = stack.photos[stack.next];
        const key = photo.item.imageSrc!;
        const bitmap =
          photo.level === 128 ? store.get(key) : store.detail.get(key + '/' + photo.level);
        if (!bitmap) {
          const id = key + '/' + photo.level;
          const copies = pending.get(id);
          if (copies) copies.push(stack);
          else pending.set(id, [stack]);
          break;
        }
        draw(photo, bitmap);
        stack.next++;
      }
    }
    canvas.dataset.painted = String(painted);
    return Array.from(pending.values());
  };
  const paint = (copies: Stack[], ready?: Blob) => {
    const { item, level } = copies[0].photos[copies[0].next];
    const key = item.imageSrc!;
    const queue = level !== 128 ? store.detail : ready ? store.small : store.cold;
    return queue.paint(
      level === 128 ? key : key + '/' + level,
      signal,
      (shared) => decode(key, level, shared, ready),
      (bitmap) => {
        if (stopped()) return;
        for (const stack of copies) {
          do {
            draw(stack.photos[stack.next++], bitmap);
          } while (
            stack.photos[stack.next]?.item.imageSrc === key &&
            stack.photos[stack.next].level === level
          );
        }
        canvas.dataset.painted = String(painted);
      },
    );
  };
  const fill = async (active: Stack[]): Promise<void> => {
    let pending = advance(active);
    const deferred: Stack[][] = [];
    while (pending.length && !stopped()) {
      const readyStacks: Stack[] = [];
      for (let i = 0; i < pending.length; i += 24) {
        const chunk = pending.slice(i, i + 24);
        const keys = chunk
          .map(([s]) => s.photos[s.next])
          .filter((p) => p.level === 128)
          .map((p) => p.item.imageSrc!);
        const thumbs = await loadThumbnails(keys, signal);
        if (stopped()) return;
        const jobs: Promise<void>[] = [];
        for (const copies of chunk) {
          const { item, level } = copies[0].photos[copies[0].next];
          const ready = level === 128 && thumbs.get(item.imageSrc!);
          if (ready) {
            jobs.push(paint(copies, ready));
            for (const stack of copies)
              if (stack.next + 1 < stack.photos.length) readyStacks.push(stack);
          } else deferred.push(copies);
        }
        await Promise.all(jobs);
        if (stopped()) return;
      }
      pending = advance(readyStacks);
    }
    // Drain every ready stack before requesting cold originals. When a
    // missing base arrives, immediately release its own dependent cells.
    await Promise.all(
      deferred.map(async (copies) => {
        if (stopped()) return;
        await paint(copies);
        if (!stopped() && copies.some((s) => s.next < s.photos.length)) await fill(copies);
      }),
    );
  };

  if (releases.size) signal.addEventListener('abort', release, { once: true });
  try {
    await fill(stacks);
  } finally {
    signal.removeEventListener('abort', release);
    release();
  }
  if (stopped()) return;
  await Promise.all(
    Array.from(upgrades, ([key, copies]) =>
      store.detail.paint(
        key + '/512',
        signal,
        (shared) => decode(key, 512, shared),
        (bitmap) => {
          if (stopped()) return;
          for (const { item } of copies) {
            ctx.clearRect(item.x, item.y, item.width, item.height);
            ctx.drawImage(bitmap, item.x, item.y, item.width, item.height);
          }
        },
      ),
    ),
  );
}

export const PhotoLayer = memo(
  function PhotoLayer({ layer, thumbnails }: { layer: Layer; thumbnails: ThumbnailStore }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [failed, setFailed] = useState(false);
    useLayoutEffect(() => {
      const canvas = ref.current;
      if (!canvas || failed) return;
      canvas.width = layer.w;
      canvas.height = layer.h;
      canvas.dataset.painted = '0';
      const controller = new AbortController();
      void render(canvas, layer, thumbnails, controller.signal).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
      return () => {
        controller.abort();
        canvas.width = canvas.height = 0;
      };
    }, [layer, failed, thumbnails]);
    if (failed)
      return (
        <>
          {layer.photos.map(({ item, level }) => (
            <ObjectView
              key={item.id}
              item={item}
              imageLevel={level}
              selected={false}
              editing={false}
            />
          ))}
        </>
      );
    return (
      <>
        <foreignObject
          pointerEvents='none'
          transform={`translate(${layer.x} ${layer.y}) scale(${layer.width / layer.w} ${layer.height / layer.h})`}
          width={layer.w}
          height={layer.h}
        >
          <canvas ref={ref} className='block' aria-hidden='true' />
        </foreignObject>
        {layer.photos.map(({ item: o }) => (
          <rect
            key={o.id}
            role='img'
            aria-label={o.alt || 'Image'}
            data-object={o.id}
            x={o.x}
            y={o.y}
            width={o.width}
            height={o.height}
            fill='transparent'
          />
        ))}
      </>
    );
  },
  (a, b) =>
    a.thumbnails === b.thumbnails &&
    a.layer.w === b.layer.w &&
    a.layer.h === b.layer.h &&
    a.layer.photos.length === b.layer.photos.length &&
    a.layer.photos.every(
      ({ item, level }, i) => item === b.layer.photos[i].item && level === b.layer.photos[i].level,
    ),
);
