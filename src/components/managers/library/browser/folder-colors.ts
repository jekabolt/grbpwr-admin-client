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

/** Menu swatches use square corners. Only the small metadata dot is round. */
export function folderPaint(color: string): CSSProperties | undefined {
  return isFolderColor(color) ? { backgroundColor: PAINT[color] } : undefined;
}

export function dotStyle(color: string): CSSProperties | undefined {
  const paint = folderPaint(color);
  return paint && { ...paint, borderRadius: '50%' };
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
