import type { AdminRef, LibraryItem } from 'api/proto-http/admin';
import { describe, expect, it } from 'vitest';
import { uploaderList, uploadersOfItems } from './uploaders';

const admin = (id: number, username: string, name?: string) => ({ id, username, name }) as AdminRef;
const row = (uploadedById: number, uploadedBy: string) =>
  ({ uploadedById, uploadedBy }) as LibraryItem;

describe('uploaderList', () => {
  it('lists every uploader even when the people list is empty', () => {
    const { list, me } = uploaderList(
      [
        { id: 3, username: 'anna', count: 5 },
        { id: 7, username: 'kirill', count: 2 },
        { id: 9, username: 'olga', count: 1 },
        { id: 11, username: 'pavel', count: 1 },
      ],
      [],
      'kirill',
    );
    expect(list.map((u) => u.ref.username)).toEqual(['kirill', 'anna', 'olga', 'pavel']);
    expect(me?.id).toBe(7);
  });

  it('takes names from the people list, keeps the server order otherwise', () => {
    const { list, me } = uploaderList(
      [
        { id: 3, username: 'anna', count: 5 },
        { id: 7, username: 'kirill', count: 2 },
      ],
      [admin(7, 'kirill', 'Kirill K'), admin(12, 'me')],
      'me',
    );
    expect(list.map((u) => u.ref.name ?? u.ref.username)).toEqual(['anna', 'Kirill K']);
    expect(me?.id).toBe(12);
  });
});

describe('uploadersOfItems', () => {
  it('counts the listed rows per uploader, most first, skipping rows without one', () => {
    expect(
      uploadersOfItems([row(3, 'anna'), row(0, ''), row(7, 'kirill'), row(7, 'kirill')]),
    ).toEqual([
      { id: 7, username: 'kirill', count: 2 },
      { id: 3, username: 'anna', count: 1 },
    ]);
  });
});
