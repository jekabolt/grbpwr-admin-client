export const buttonMaterialCatalog = {
  'polished-metal': { label: 'Polished metal', color: '#b7bdc8', roughness: 0.19, metalness: 0.87 },
  'brushed-metal': { label: 'Brushed metal', color: '#a5a9ac', roughness: 0.42, metalness: 0.77 },
  'antique-brass': { label: 'Antique brass', color: '#a47a39', roughness: 0.47, metalness: 0.71 },
  'matt-resin': { label: 'Matt resin', color: '#655f57', roughness: 0.86, metalness: 0 },
  'glossy-resin': { label: 'Glossy resin', color: '#8c785f', roughness: 0.28, metalness: 0 },
  horn: { label: 'Horn', color: '#65442a', roughness: 0.37, metalness: 0 },
  shell: { label: 'Shell', color: '#e5ddd1', roughness: 0.24, metalness: 0.14 },
  corozo: { label: 'Corozo nut', color: '#b99678', roughness: 0.51, metalness: 0 },
  wood: { label: 'Wood', color: '#ad764a', roughness: 0.67, metalness: 0 },
  cloth: { label: 'Covered in the cloth', color: '#e7d9c8', roughness: 0.94, metalness: 0 },
} as const;

export type ButtonMaterial = keyof typeof buttonMaterialCatalog;
const fourHoleSewing = [
  'Cross',
  'Square',
  'Arrow',
  'Horizontal bars',
  'Vertical bars',
  'U shape',
] as const;
const threeHoleSewing = ['Triangle', 'V'] as const;
export const buttonSewingNames = [...fourHoleSewing, ...threeHoleSewing] as const;
export type ButtonSewing = (typeof buttonSewingNames)[number];

export function buttonSewingOptions(style: string | undefined): readonly ButtonSewing[] {
  return style === 'four-hole' ? fourHoleSewing : style === 'three-hole' ? threeHoleSewing : [];
}

export function resolveButtonSewing(style: string | undefined, sewing?: ButtonSewing) {
  const options = buttonSewingOptions(style);
  return sewing && options.includes(sewing) ? sewing : options[0];
}

export type ButtonLook = Readonly<{
  material?: ButtonMaterial;
  sewing?: ButtonSewing;
  clothPieceId?: string;
}>;

type Spot = readonly [number, number];
type Route = readonly [Spot, Spot];
const nw = [-0.29, 0.29] as const;
const ne = [0.29, 0.29] as const;
const sw = [-0.29, -0.29] as const;
const se = [0.29, -0.29] as const;
const west = [-0.29, 0] as const;
const east = [0.29, 0] as const;

const top = [0, 0.35] as const;
const lowerLeft = [-0.31, -0.18] as const;
const lowerRight = [0.31, -0.18] as const;

export const buttonHoleRadius = 0.14;

export function buttonHoles(style: string | undefined): readonly Spot[] {
  if (style === 'four-hole') return [nw, ne, sw, se];
  if (style === 'three-hole') return [top, lowerLeft, lowerRight];
  if (style === 'two-hole') return [west, east];
  return [];
}

export function buttonSewingRoutes(
  style: string | undefined,
  sewing: ButtonSewing = 'Cross',
): readonly Route[] {
  if (style === 'two-hole') return [[west, east]];
  switch (resolveButtonSewing(style, sewing)) {
    case 'Triangle':
      return [
        [top, lowerLeft],
        [lowerLeft, lowerRight],
        [lowerRight, top],
      ];
    case 'V':
      return [
        [lowerLeft, top],
        [top, lowerRight],
      ];
    case 'Horizontal bars':
      return [
        [nw, ne],
        [sw, se],
      ];
    case 'Vertical bars':
      return [
        [nw, sw],
        [ne, se],
      ];
    case 'U shape':
      return [
        [nw, sw],
        [sw, se],
        [se, ne],
      ];
    case 'Square':
      return [
        [nw, ne],
        [ne, se],
        [se, sw],
        [sw, nw],
      ];
    case 'Arrow':
      return [
        [nw, se],
        [ne, se],
        [sw, se],
      ];
    case 'Cross':
      return [
        [nw, se],
        [ne, sw],
      ];
    default:
      return [];
  }
}

export function buttonThreadColor(hex: number) {
  const light = (hex >> 16) * 0.2126 + ((hex >> 8) & 255) * 0.7152 + (hex & 255) * 0.0722;
  return light < 114 ? 0xe9ddcc : 0x594638;
}
