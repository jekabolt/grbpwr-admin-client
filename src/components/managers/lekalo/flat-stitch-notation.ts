import type { EdgeFinishStroke } from './edge-treatment-geometry';
import type { ShirtPoint } from './fixture';
import type { StitchFinish } from './stitch-finish';

export type FlatStitchKind =
  | 'topstitch' | 'bartack' | 'overlock' | 'zigzag' | 'coverstitch'
  | 'chainstitch' | 'multi-needle' | 'flatlock' | 'quilting' | 'stitch-line';

export type FlatStitch = Readonly<{ kind: FlatStitchKind; label: string }>;
export type FlatStitchRange = Readonly<{
  segmentOffset: number;
  segmentCount: number;
  stitch: FlatStitch;
}>;

export const plainFlatStitch: FlatStitch = { kind: 'stitch-line', label: 'Stitch line' };
export const otherThreadwork: FlatStitch = { kind: 'stitch-line', label: 'Other threadwork' };

export function authoredFlatStitch(finish?: StitchFinish): FlatStitch {
  if (!finish) return plainFlatStitch;
  const { technique, style } = finish;
  if (technique === 'Bartack') return { kind: 'bartack', label: 'Bartack' };
  if (technique === 'Quilting') return { kind: 'quilting', label: 'Quilting' };
  const kind = /coverstitch/i.test(style) ? 'coverstitch'
    : style.startsWith('Chainstitch') ? 'chainstitch'
      : style === 'Flatlock' ? 'flatlock'
        : style === 'Zigzag lockstitch' ? 'zigzag'
          : /^(Twin needle|Triple needle|Denim twin|Jeans triple)/.test(style) ? 'multi-needle'
            : technique === 'Stitch line' ? 'stitch-line' : 'topstitch';
  return { kind, label: style === 'Lockstitch' || style === technique ? technique : technique + ' · ' + style };
}

export function edgeFlatStitch(kind: EdgeFinishStroke['kind']): FlatStitch {
  switch (kind) {
    case 'overlock-two': return { kind: 'overlock', label: 'Overlock · 2 threads' };
    case 'overlock-three': return { kind: 'overlock', label: 'Overlock · 3 threads' };
    case 'overlock-four': return { kind: 'overlock', label: 'Overlock · 4 threads' };
    case 'lettuce-edge': return { kind: 'overlock', label: 'Lettuce edge' };
    case 'zigzag': return { kind: 'zigzag', label: 'Zigzag' };
  }
}

export type FlatStitchInk = { color: string; width: number; dash?: readonly number[] };
const stroke = (y: number): ShirtPoint[] => [{ x: 2, y }, { x: 38, y }];
const zigzag = (count: number, xStart = 2, xEnd = 38): ShirtPoint[] =>
  Array.from({ length: count + 1 }, (_, i) => ({ x: xStart + (xEnd - xStart) * i / count, y: i % 2 ? 3 : 9 }));

export const flatStitchNotation: Record<FlatStitchKind, FlatStitchInk & {
  sample: readonly (readonly ShirtPoint[])[];
}> = {
  topstitch: { color: '#225586', width: 1.5, dash: [5, 3], sample: [stroke(6)] },
  bartack: { color: '#882e42', width: 2.45, sample: [zigzag(12, 12, 28)] },
  overlock: { color: '#17634c', width: 1.5, sample: [zigzag(12), stroke(9)] },
  zigzag: { color: '#744419', width: 1.6, sample: [zigzag(8)] },
  coverstitch: { color: '#5d4a91', width: 1.55, dash: [5, 2.5], sample: [stroke(3.5), stroke(8.5)] },
  chainstitch: { color: '#394d79', width: 1.4, dash: [7, 2, 1, 2], sample: [stroke(6)] },
  'multi-needle': { color: '#225586', width: 1.4, dash: [4, 2], sample: [stroke(3.8), stroke(8.2)] },
  flatlock: { color: '#216471', width: 1.55, sample: [zigzag(16), stroke(3), stroke(9)] },
  quilting: { color: '#634861', width: 1.4, dash: [3, 2], sample: [stroke(3.8), stroke(8.2)] },
  'stitch-line': { color: '#565656', width: 1.15, dash: [3, 3], sample: [stroke(6)] },
};

export function flatStitchKey(stitch: FlatStitch) {
  return stitch.kind + ':' + stitch.label;
}
