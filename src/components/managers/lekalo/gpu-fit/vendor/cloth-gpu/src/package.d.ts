// Types for the verbatim JavaScript beside this file (not part of the copy).
/* eslint-disable @typescript-eslint/no-explicit-any */
export function fromFiles(manifest: any, files: Record<string, ArrayBuffer>): any;
export function loadPackage(
  base: string | URL,
  read?: (url: URL) => Promise<ArrayBuffer>,
): Promise<any>;
export function loadBodyField(
  url: string | URL,
  read?: (url: URL) => Promise<ArrayBuffer>,
): Promise<any>;
export function withoutCandidates<
  T extends {
    n: number;
    terms: ArrayBuffer;
    ranges: Uint32Array;
    incident: Uint32Array;
  },
>(pack: T, appendFrom?: number): T;
export function freeVertices(pack: any, list?: number[]): any;
export function withLayerPairs(pack: any, pairs: any[], options?: Record<string, number>): any;
export function placketPairsFromPattern(
  pack: any,
  options: { outer: string; lower: string; tolerance?: number },
): any;
