import { z } from 'zod';
import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';
import { fromPieceFraction } from './pattern-marks';
import { pointOnPomFabric, pomAnchorSchema } from './points-of-measure';

const reference = z
  .string()
  .trim()
  .max(800)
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
      text: z.string().trim().min(1).max(500),
      anchor: pomAnchorSchema.optional(),
      references: z.array(reference).max(3).optional(),
      excluded: z.literal(true).optional(),
    }),
  )
  .max(150)
  .refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length);
export type ShirtCallout = z.infer<typeof shirtCalloutsSchema>[number];

export const shirtCalloutsKey = (fixture: ShirtFixture) =>
  `lekalo:shirt-callouts:1:${shirtWorkspaceIdentity(fixture)}`;
export function readShirtCallouts(fixture: ShirtFixture): ShirtCallout[] | undefined {
  try {
    const stored = localStorage.getItem(shirtCalloutsKey(fixture));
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
  const notes = [
    {
      id: 'placket',
      pieceId: 'FP_R',
      at: { x: 0.53, y: 0.43 },
      text: 'Topstitch the front placket parallel to the folded edge.',
    },
    {
      id: 'yoke',
      pieceId: 'BP_1',
      at: { x: 0.5, y: 0.87 },
      text: 'Center the back pleat between the yoke notches before stitching.',
    },
    {
      id: 'collar',
      pieceId: 'CLR_3',
      at: { x: 0.5, y: 0.5 },
      text: 'Align the collar center with the neckline match point.',
    },
  ];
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
