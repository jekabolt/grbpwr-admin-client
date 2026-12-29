import { imageKey, preparePictures, resolvePictures } from '../api/media';
import { fitText } from './text-fit';
import { useCallback, useEffect, useMemo, useRef, useLayoutEffect } from 'react';
import { z } from 'zod';
import {
  createObject,
  normaliseLink,
  duplicateItems,
  removeSelection,
  withChildren,
  assignSections,
  bounds,
  shapes,
  colors,
  tapes,
  type BoardObject,
} from '../model/objects';
import type { Point } from '../model/camera';
import { notifyFailure } from 'components/shared/notify-failure';
import { readBoardImage } from './image';
import { typing } from './use-camera';

const mime = 'application/x-grbpwr-whiteboard';
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const anchor = z.object({
  id: z.string(),
  x: z.number(),
  y: z.number(),
  magnet: z.enum(['auto', 'side', 'pin']).optional(),
});
const cap = z.enum(['None', 'Arrow', 'Triangle', 'Circle', 'Diamond']);
const object = z.object({
  id: z.string(),
  kind: z.enum([
    'section',
    'shape',
    'text',
    'sticky',
    'code',
    'table',
    'stamp',
    'timer',
    'mindmap',
    'comment',
    'image',
    'link',
    'drawing',
  ]),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  text: z.string(),
  autoWidth: z.boolean().optional(),
  fontSize: z.number().positive().optional(),
  authorHidden: z.boolean().optional(),
  rotation: z.number().finite().optional(),
  contentsHidden: z.boolean().optional(),
  stickyGrowth: z.object({ base: z.number().positive(), height: z.number().positive() }).optional(),
  monsterStamp: z.string().max(64).optional(),
  stampLook: z.object({ color: hex, cut: z.string().max(32).optional() }).optional(),
  clipboardImage: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp|gif);base64,.+/)
    .optional(),
  imageSrc: z
    .string()
    .refine((src) => imageKey.test(src) || /^data:image\/(png|jpeg|webp|gif);base64,/.test(src))
    .optional(),
  dxfSource: z
    .object({
      id: z.number().int().positive(),
      name: z.string(),
      rul: z.object({ id: z.number().int().positive(), name: z.string() }).optional(),
    })
    .optional(),
  crop: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .optional(),
  imageTurn: z.number().int().min(0).max(3).optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  imageShape: z.literal('circle').optional(),
  imageBorder: z.boolean().optional(),
  alt: z.string().max(1000).optional(),
  author: z.string(),
  locked: z.boolean(),
  groupId: z.string().optional(),
  sectionId: z.string().optional(),
  priorLocks: z.array(z.string()).optional(),
  parentNode: z.string().optional(),
  shape: z.enum(shapes),
  color: z.custom<keyof typeof colors>(
    (value) => typeof value === 'string' && Object.hasOwn(colors, value),
  ),
  fill: hex.optional(),
  stroke: hex.optional(),
  textColor: hex.optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  strokeStyle: z.enum(['Solid', 'Dashed', 'Dotted', 'None']).optional(),
  startAnchor: anchor.optional(),
  endAnchor: anchor.optional(),
  startCap: cap.optional(),
  endCap: cap.optional(),
  bend: z.object({ x: z.number(), y: z.number() }).optional(),
  labelPosition: z.number().min(0).max(1).optional(),
  points: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  drawing: z.enum(['line', 'elbow', 'curve', 'plain', 'marker', 'highlighter', 'tape']).optional(),
  strokeWidth: z.number().positive().max(200).optional(),
  tape: z.enum(tapes).optional(),
  timer: z.object({ seconds: z.number(), endsAt: z.number().optional() }).optional(),
  table: z
    .object({
      cells: z.array(z.array(z.string())),
      widths: z.array(z.number().positive()),
      heights: z.array(z.number().positive()),
      fills: z.array(z.array(z.string())).optional(),
      merges: z
        .array(
          z.object({
            row: z.number().int().min(0),
            col: z.number().int().min(0),
            rows: z.number().int().positive(),
            cols: z.number().int().positive(),
          }),
        )
        .optional(),
    })
    .optional(),
  verticalAlignment: z.enum(['top', 'middle', 'bottom']).optional(),
  alignment: z.enum(['left', 'center', 'right']).optional(),
  marks: z
    .array(
      z.object({
        from: z.number().int().nonnegative(),
        to: z.number().int().nonnegative(),
        kind: z.enum(['bold', 'strike', 'link']),
        url: z.string().optional(),
      }),
    )
    .optional(),
});
// The last board objects copied in this tab. The menu's Paste cannot read the system
// clipboard's board format (browsers only hand it to a real paste event), so it reads this.
let copied: BoardObject[] = [];

/** Copies laid out with their middle at `at`, or 24 px off the originals without one. */
function placed(rows: BoardObject[], author: string, at?: Point) {
  const copies = duplicateItems(rows, new Set(rows.map((o) => o.id)), author, at ? 0 : 24);
  const box = at && bounds(copies);
  if (!box) return copies;
  const dx = at.x - (box.x + box.width / 2),
    dy = at.y - (box.y + box.height / 2);
  return copies.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy }));
}

export function useBoardClipboard(
  items: BoardObject[],
  selected: string[],
  author: string,
  writable: boolean,
  commit: (items: BoardObject[]) => boolean,
  select: (ids: string[]) => void,
  insertImage: (image: BoardObject) => void,
  center: () => Point,
  current: { current: BoardObject[] },
) {
  const originals = useRef(new Map<string, string>());
  const sources = useMemo(() => {
    if (!selected.length) return '';
    const ids = withChildren(items, new Set(selected));
    return [
      ...new Set(
        items.flatMap((o) =>
          ids.has(o.id) && o.imageSrc && imageKey.test(o.imageSrc) ? [o.imageSrc] : [],
        ),
      ),
    ].join(',');
  }, [items, selected]);
  useEffect(() => {
    if (!sources) return;
    let controller: AbortController | undefined;
    const release = () => {
      controller?.abort();
      controller = undefined;
      originals.current.clear();
    };
    const prepare = () => {
      if (document.hidden) return release();
      if (controller) return;
      controller = new AbortController();
      void preparePictures(sources.split(','), originals.current, controller.signal).catch(() => {
        /* Local copies still work. */
      });
    };
    document.addEventListener('visibilitychange', prepare);
    window.addEventListener('pagehide', release);
    window.addEventListener('pageshow', prepare);
    prepare();
    return () => {
      document.removeEventListener('visibilitychange', prepare);
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', prepare);
      release();
    };
  }, [sources]);
  const append = useRef<((copies: BoardObject[]) => void) | null>(null);
  useLayoutEffect(() => {
    append.current = writable
      ? (copies) => {
          const ids = new Set(copies.map((o) => o.id));
          if (commit(assignSections([...current.current, ...copies], ids))) select([...ids]);
        }
      : null;
    return () => {
      append.current = null;
    };
  }, [writable, current, commit, select]);
  useEffect(() => {
    function ignore(e: ClipboardEvent) {
      return (
        typing(e.target) ||
        (e.target instanceof Element && !!e.target.closest('[role=grid],[role=dialog]'))
      );
    }
    function copy(e: ClipboardEvent) {
      if (ignore(e) || !e.clipboardData || !selected.length || (e.type === 'cut' && !writable))
        return;
      const roots = new Set(selected);
      const cut = e.type === 'cut' ? removeSelection(items, roots) : undefined;
      const ids = cut?.gone ?? withChildren(items, roots),
        rows = items.filter((o) => ids.has(o.id));
      if (!rows.length) return;
      e.preventDefault();
      const sent = new Set<string>();
      const payload = rows.map((o) => {
        const src = o.imageSrc;
        if (!src || sent.has(src) || !originals.current.has(src)) return o;
        sent.add(src);
        return { ...o, clipboardImage: originals.current.get(src) };
      });
      e.clipboardData.setData(mime, JSON.stringify(payload));
      copied = rows;
      e.clipboardData.setData('text/plain', rows.map((o) => o.text).join('\n'));
      if (cut && commit(cut.remaining)) select([]);
    }
    function paste(e: ClipboardEvent) {
      if (ignore(e) || !e.clipboardData || !writable) return;
      const raw = e.clipboardData.getData(mime);
      const file = Array.from(e.clipboardData.files).find((file) => file.type.startsWith('image/'));
      if (!raw && file) {
        e.preventDefault();
        void readBoardImage(file, center(), author)
          .then(insertImage)
          .catch((error) => notifyFailure('WHITEBOARD', 'Image could not be opened.', error));
        return;
      }
      let copies: BoardObject[];
      if (raw) {
        let data;
        try {
          data = z.array(object).safeParse(JSON.parse(raw));
        } catch {
          return;
        }
        if (!data.success) return;
        const embedded = new Map<string, string>();
        const rows = data.data.map(({ clipboardImage, ...item }) => {
          if (clipboardImage && item.imageSrc) embedded.set(item.imageSrc, clipboardImage);
          return item;
        });
        copies = placed(rows, author);
        if (copies.some((o) => o.imageSrc && imageKey.test(o.imageSrc))) {
          e.preventDefault();
          void resolvePictures(copies, embedded)
            .then((result) => append.current?.(result))
            .catch((error) =>
              notifyFailure('WHITEBOARD', 'This picture could not be pasted.', error),
            );
          return;
        }
      } else {
        const text = e.clipboardData.getData('text/plain');
        if (!text) return;
        // A pasted address becomes a link card, as in FigJam; any other text stays text.
        const href = normaliseLink(text);
        copies = [
          fitText({
            ...createObject(href ? 'link' : 'text', center(), author),
            text: href ?? text,
          }),
        ];
      }
      e.preventDefault();
      const ids = new Set(copies.map((o) => o.id));
      if (commit(assignSections([...items, ...copies], ids))) select([...ids]);
    }
    window.addEventListener('copy', copy);
    window.addEventListener('cut', copy);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', copy);
      window.removeEventListener('paste', paste);
    };
  }, [items, selected, author, writable, commit, select, insertImage, center]);

  /**
   * The menu's Paste: the last copied objects with their middle at `at`. With `replace`, FigJam's
   * Paste to replace — one copy centred on each of those objects, which go away.
   */
  const pasteCopied = useCallback(
    (at: Point, replace?: BoardObject[]) => {
      if (!writable || !copied.length) return;
      const targets = replace?.filter((o) => !o.locked) ?? [];
      if (replace && !targets.length) return;
      const remaining = replace
        ? removeSelection(items, new Set(targets.map((o) => o.id))).remaining
        : items;
      const copies = targets.length
        ? targets.flatMap((o) =>
            placed(copied, author, { x: o.x + o.width / 2, y: o.y + o.height / 2 }),
          )
        : placed(copied, author, at);
      const ids = new Set(copies.map((o) => o.id));
      if (commit(assignSections([...remaining, ...copies], ids))) select([...ids]);
    },
    [items, author, writable, commit, select],
  );
  return { pasteCopied, hasCopied: () => copied.length > 0 };
}
