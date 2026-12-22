import { useEffect } from 'react';
import { z } from 'zod';
import {
  createObject,
  normaliseLink,
  duplicateItems,
  withChildren,
  assignSections,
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
  imageSrc: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp|gif);base64,/)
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
  startAnchor: z.object({ id: z.string(), x: z.number(), y: z.number() }).optional(),
  endAnchor: z.object({ id: z.string(), x: z.number(), y: z.number() }).optional(),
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
export function useBoardClipboard(
  items: BoardObject[],
  selected: string[],
  author: string,
  writable: boolean,
  commit: (items: BoardObject[]) => boolean,
  select: (ids: string[]) => void,
  insertImage: (image: BoardObject) => void,
  center: () => Point,
) {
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
      const roots = new Set(
        selected.filter((id) => e.type !== 'cut' || !items.find((o) => o.id === id)?.locked),
      );
      const ids = withChildren(items, roots),
        rows = items.filter((o) => ids.has(o.id));
      if (!rows.length) return;
      e.preventDefault();
      e.clipboardData.setData(mime, JSON.stringify(rows));
      e.clipboardData.setData('text/plain', rows.map((o) => o.text).join('\n'));
      if (e.type === 'cut' && commit(items.filter((o) => !ids.has(o.id)))) select([]);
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
        copies = duplicateItems(data.data, new Set(data.data.map((o) => o.id)), author, 24);
      } else {
        const text = e.clipboardData.getData('text/plain');
        if (!text) return;
        // A pasted address becomes a link card, as in FigJam; any other text stays text.
        const href = normaliseLink(text);
        copies = [
          { ...createObject(href ? 'link' : 'text', center(), author), text: href ?? text },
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
}
