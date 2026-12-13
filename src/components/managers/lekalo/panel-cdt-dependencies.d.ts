// The panel triangulator uses the project's pinned cdt2d 1.0.0.
declare module 'cdt2d/lib/triangulation.js' {
  import type { Cdt2dEdge, Cdt2dTriangle } from 'cdt2d';
  export type Index = {
    stars: number[][];
    addTriangle(a: number, b: number, c: number): void;
    flip(a: number, b: number): void;
    isConstraint(a: number, b: number): boolean;
    opposite(a: number, b: number): number;
    cells(): Cdt2dTriangle[];
  };
  export default function makeIndex(count: number, constraints: Cdt2dEdge[]): Index;
}

declare module 'cdt2d/lib/filter.js' {
  import type { Index } from 'cdt2d/lib/triangulation.js';
  import type { Cdt2dTriangle } from 'cdt2d';
  export default function filter(index: Index, side: -1): Cdt2dTriangle[];
}

declare module 'robust-in-sphere' {
  import type { Cdt2dPoint } from 'cdt2d';
  const sphere: { 4(a: Cdt2dPoint, b: Cdt2dPoint, c: Cdt2dPoint, d: Cdt2dPoint): number };
  export default sphere;
}
