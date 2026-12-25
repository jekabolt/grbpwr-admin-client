import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import assembly from './assembly.json';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';
import { fromPieceFraction } from './pattern-marks';
import { pointOnPomFabric, pomAnchorSchema } from './points-of-measure';

const reference = z
  .string()
  .trim()
  .max(800, 'Shorten each reference link to 800 characters or fewer.')
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      );
    } catch {
      return false;
    }
  }, 'Enter a website link beginning with http:// or https://.');

export const shirtCalloutsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(240),
      text: z
        .string()
        .trim()
        .min(1, 'Enter a construction note.')
        .max(500, 'Shorten the note to 500 characters or fewer.'),
      anchor: pomAnchorSchema.optional(),
      references: z
        .array(reference)
        .max(3, 'Keep up to three reference links, one per line.')
        .optional(),
      excluded: z.literal(true).optional(),
    }),
  )
  .max(150, 'This project has room for 150 callouts. Remove one before adding another.')
  .refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length);
export type ShirtCallout = z.infer<typeof shirtCalloutsSchema>[number];

export const shirtCalloutsKey = (fixture: ShirtFixture) =>
  `lekalo:shirt-callouts:1:${shirtWorkspaceIdentity(fixture)}`;
export function readShirtCallouts(fixture: ShirtFixture): ShirtCallout[] | undefined {
  try {
    const stored = wsLocal.getItem(shirtCalloutsKey(fixture));
    return stored === null ? undefined : shirtCalloutsSchema.parse(JSON.parse(stored));
  } catch {
    return undefined;
  }
}

export function patternCallouts(marks: readonly PatternMark[]): ShirtCallout[] {
  return marks.flatMap(({ id, mode, text, pieceId, points }) =>
    mode === 'callout' && text?.trim() && points[0]
      ? [
          {
            id,
            text,
            anchor: { kind: 'inside', pieceId, at: points[0] },
          },
        ]
      : [],
  );
}

export function demoCallouts(fixture: ShirtFixture): ShirtCallout[] {
  if (!fixture.canonicalShirt) return [];
  const notes = assembly.patternViews.notes;
  return notes.flatMap(({ id, pieceId, at, text }) => {
    const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
    if (!piece) return [];
    const anchored = pointOnPomFabric(fixture, piece, fromPieceFraction(piece, at));
    return [
      {
        id: 'shirt-callout-' + id,
        text,
        anchor: anchored ? { kind: 'inside', pieceId, at } : undefined,
      },
    ];
  });
}

export const calloutKey = (id: string) => 'callout:' + id;
export const isCalloutKey = (id: string) => id.startsWith('callout:');
export const calloutId = (key: string) => key.slice('callout:'.length);
