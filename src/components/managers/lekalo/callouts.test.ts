import { expect, it } from 'vitest';
import { shirtCalloutsSchema } from './callouts';

const link = 'https://example.com/';
const note = { id: 'a', text: 'T'.repeat(500) };
const references = [link + 'a'.repeat(800 - link.length), link + '2', link + '3'];

it('accepts a full construction note and three references at the limit', () => {
  expect(shirtCalloutsSchema.safeParse([{ ...note, references }]).success).toBe(true);
});

it.each([
  [{ ...note, references: [...references, link + '4'] }, 'three reference links'],
  [{ ...note, references: [references[0] + 'a'] }, '800 characters'],
  [{ ...note, text: '   ' }, 'Enter a construction note'],
  [{ ...note, references: ['not a link'] }, 'website link'],
] as const)('explains how to correct an invalid callout, case %#', (entry, hint) => {
  const result = shirtCalloutsSchema.safeParse([entry]);
  expect(result.error?.issues[0]?.message).toContain(hint);
});
