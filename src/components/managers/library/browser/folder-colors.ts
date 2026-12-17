import { createElement, type CSSProperties } from 'react';

/**
 * The folder colour marks, Finder's dots. The only coloured element of the library (the owner
 * asked for them); the words are the server's (`LibraryFolder.color`), '' = none.
 */
export const FOLDER_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'grey',
] as const;

export type FolderColor = (typeof FOLDER_COLORS)[number];

const PAINT: Record<FolderColor, string> = {
  red: '#e5484d',
  orange: '#f08c00',
  yellow: '#f5c400',
  green: '#2f9e44',
  blue: '#1c7ed6',
  purple: '#9c36b5',
  grey: '#999999',
};

export function isFolderColor(c: string): c is FolderColor {
  return (FOLDER_COLORS as readonly string[]).includes(c);
}

/** The round dot's paint; undefined for no mark (or a word this client does not know). */
export function dotStyle(color: string): CSSProperties | undefined {
  if (!isFolderColor(color)) return undefined;
  return { backgroundColor: PAINT[color], borderRadius: '50%' };
}

/** The shared 8px colour mark before a folder or private file name. */
export function FolderDot({ color }: { color: string }) {
  const style = dotStyle(color);
  if (!style) return null;
  return createElement('span', {
    'aria-hidden': true,
    className: 'mr-1.5 inline-block size-2 align-middle',
    style,
  });
}
