import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtPoint } from './fixture';

export const draftLineKinds = ['guideline', 'pattern', 'point'] as const;
export type DraftLineKind = (typeof draftLineKinds)[number];
export const draftDirections = ['up', 'down', 'left', 'right', 'toward', 'square'] as const;
export type DraftDirection = (typeof draftDirections)[number];

const id = z.string().min(1).max(100);
const mm = z.number().finite().min(-100000).max(100000);
const coordinate = z.object({ x: mm, y: mm });
const rule = z.discriminatedUnion('type', [
  z.object({ type: z.literal('fixed'), at: coordinate }),
  z.object({
    type: z.literal('edge'),
    edge: z.enum(['top', 'left', 'bottom', 'right']),
    distance: z.number().finite().min(0).max(100000),
  }),
  z.object({
    type: z.literal('offset'),
    from: id,
    direction: z.enum(draftDirections),
    toward: id.optional(),
    distance: z.string().trim().min(1).max(120),
  }),
]);
const draftSheetSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  origin: coordinate,
  width: mm.min(10),
  height: mm.min(10),
  grain: z.number().min(-360).max(360),
  notes: z.string().max(2000),
  measurements: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.number().finite().nonnegative()),
  points: z.array(z.object({ id, name: z.string().trim().min(1).max(40), rule })).max(256),
  lines: z.array(z.object({ from: id, to: id, kind: z.enum(['guideline', 'pattern']) })).max(512),
}).superRefine((sheet, ctx) => {
  const resolved = new Set<string>();
  for (const point of sheet.points) {
    const { rule } = point;
    if (resolved.has(point.id) || (rule.type === 'offset' &&
      (!resolved.has(rule.from) || (rule.toward && !resolved.has(rule.toward)) ||
       (['toward', 'square'].includes(rule.direction) && (!rule.toward || rule.toward === rule.from))))) {
      ctx.addIssue({ code: 'custom', message: 'Draft points must refer to earlier, distinct points.' });
      return;
    }
    resolved.add(point.id);
  }
  if (sheet.lines.some(({ from, to }) => from === to || !resolved.has(from) || !resolved.has(to))) {
    ctx.addIssue({ code: 'custom', message: 'Draft lines must connect two existing points.' });
    return;
  }
  try {
    resolveDraftPoints(sheet);
  } catch (reason) {
    ctx.addIssue({ code: 'custom', message: reason instanceof Error ? reason.message : String(reason) });
  }
});
export const draftSheetsSchema = z.array(draftSheetSchema).max(32)
  .refine((sheets) => new Set(sheets.map(({ id }) => id)).size === sheets.length);
export type DraftSheet = z.infer<typeof draftSheetSchema>;
export type DraftSheetPoint = DraftSheet['points'][number];
export type DraftPointRule = DraftSheetPoint['rule'];

export const draftSheetsKey = (workspace: string) => `lekalo:shirt-draft-sheets:1:${workspace}`;

export function readDraftSheets(workspace: string): DraftSheet[] {
  try {
    return draftSheetsSchema.parse(JSON.parse(wsLocal.getItem(draftSheetsKey(workspace)) ?? '[]'));
  } catch {
    return [];
  }
}

export function evaluateDraftDistance(expression: string, measurements: DraftSheet['measurements']) {
  const source = expression.toLowerCase().replaceAll(',', '.').replaceAll(/\s/g, '');
  const tokens = source.match(/\d*\.\d+|\d+\.?\d*|[a-z][a-z0-9_]*|[+*/()-]/g) ?? [];
  if (!tokens.length || tokens.join('') !== source || source.length > 120)
    throw new Error('Enter a distance in centimetres or a measurement formula.');

  let index = 0;
  function atom(): number {
    const token = tokens[index++];
    if (token === '-') return -atom();
    if (token === '+') return atom();
    if (token === '(') {
      const value = sum();
      if (tokens[index++] !== ')') throw new Error('Close the parentheses in the distance.');
      return value;
    }
    if (!token || token === ')') throw new Error('Complete the distance expression.');
    if (Object.hasOwn(measurements, token)) return measurements[token]! / 10;
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error(`Unknown measurement “${token}”.`);
    return value;
  }
  function product() {
    let value = atom();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = tokens[index++];
      const right = atom();
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  }
  function sum() {
    let value = product();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++];
      const right = product();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }
  const value = sum() * 10;
  if (index !== tokens.length || !Number.isFinite(value) || value <= 0 || value > 10000)
    throw new Error('Enter a positive distance up to 1000 cm.');
  return value;
}

export function resolveDraftPoints(sheet: DraftSheet) {
  const positions = new Map<string, ShirtPoint>();
  for (const { id, rule } of sheet.points) {
    if (rule.type === 'fixed') {
      positions.set(id, rule.at);
      continue;
    }
    if (rule.type === 'edge') {
      const along = rule.distance;
      const limit = rule.edge === 'top' || rule.edge === 'bottom' ? sheet.width : sheet.height;
      if (along > limit + 0.001) throw new Error('An edge point is farther from the end than the edge allows.');
      positions.set(id, {
        top: { x: sheet.width - along, y: 0 },
        left: { x: 0, y: along },
        bottom: { x: along, y: sheet.height },
        right: { x: sheet.width, y: sheet.height - along },
      }[rule.edge]);
      continue;
    }
    const from = positions.get(rule.from);
    if (!from) throw new Error('Choose an existing point as the origin.');
    let direction: ShirtPoint;
    if (rule.direction === 'toward' || rule.direction === 'square') {
      const toward = rule.toward && positions.get(rule.toward);
      if (!toward) throw new Error('Choose a second point to set the direction.');
      const x = toward.x - from.x;
      const y = toward.y - from.y;
      const length = Math.hypot(x, y);
      if (length < 0.05) throw new Error('Choose two points with different positions.');
      direction = rule.direction === 'toward' ? { x: x / length, y: y / length } : { x: -y / length, y: x / length };
    } else {
      direction = {
        up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
      }[rule.direction];
    }
    const distance = evaluateDraftDistance(rule.distance, sheet.measurements);
    const at = { x: from.x + direction.x * distance, y: from.y + direction.y * distance };
    positions.set(id, at);
  }
  return positions;
}

export function nextDraftPointName(points: readonly DraftSheetPoint[]) {
  const names = new Set(points.map(({ name }) => name));
  for (let i = 0; i <= points.length; i++) {
    const letter = String.fromCharCode(65 + (i % 26));
    const name = i < 26 ? letter : `${String.fromCharCode(64 + Math.floor(i / 26))}${letter}`;
    if (!names.has(name)) return name;
  }
  return 'Point';
}

export function traceDraftLoops(sheet: DraftSheet) {
  const positions = resolveDraftPoints(sheet);
  const links = new Map<string, string[]>();
  for (const line of sheet.lines) {
    if (line.kind !== 'pattern') continue;
    for (const [from, to] of [[line.from, line.to], [line.to, line.from]] as const) {
      const next = links.get(from) ?? [];
      if (next.includes(to)) throw new Error('Remove duplicate pattern lines before tracing.');
      next.push(to);
      links.set(from, next);
    }
  }
  if (!links.size || [...links.values()].some((next) => next.length !== 2))
    throw new Error('Connect pattern lines into closed outlines before tracing.');

  const visited = new Set<string>();
  const outlines: ShirtPoint[][] = [];
  for (const start of links.keys()) {
    if (visited.has(start)) continue;
    const outline: ShirtPoint[] = [];
    let current = start;
    let previous: string | undefined;
    do {
      const point = positions.get(current)!;
      outline.push({ x: sheet.origin.x + point.x, y: sheet.origin.y - point.y });
      visited.add(current);
      const next = links.get(current)!.find((candidate) => candidate !== previous)!;
      previous = current;
      current = next;
    } while (current !== start);
    if (signedArea(outline) < 0) outline.reverse();
    outlines.push(outline);
  }
  return outlines;
}
