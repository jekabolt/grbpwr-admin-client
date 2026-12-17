export const zipperSliders = ['Auto-lock', 'Pin-lock', 'Free-running', 'Reversible'] as const;
export const legacyZipperSliders = ['Non-locking', 'Semi-lock'] as const;
export const zipperPullers = ['Tab', 'Ring', 'Teardrop', 'Cord'] as const;
export const legacyZipperPullers = ['Pull loop'] as const;

export type ZipperSliderHardware = Readonly<{
  kind: 'slider';
  slider: (typeof zipperSliders)[number] | (typeof legacyZipperSliders)[number];
  puller: (typeof zipperPullers)[number] | (typeof legacyZipperPullers)[number];
  reversed: boolean;
}>;

export type ZipperHardware =
  | ZipperSliderHardware
  | Readonly<{
      kind: 'top-stop' | 'closed-stop' | 'split-stop';
    }>;

type Outline = readonly (readonly [number, number])[];
export type ZipperHardwarePart = Readonly<{
  name: string;
  outline: Outline;
  hole?: Outline;
  lift: number;
  thickness: number;
  textile?: true;
}>;

function ellipse(x: number, y: number, a: number, b: number, count = 24): Outline {
  return Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count;
    return [x + a * Math.cos(angle), y + b * Math.sin(angle)];
  });
}

function panel(x0: number, x1: number, y0: number, y1: number): Outline {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

const shell: Record<(typeof zipperSliders)[number], Outline> = {
  'Auto-lock': [
    [-0.98, -0.5],
    [-0.75, -0.71],
    [-0.25, -0.7],
    [0.85, -0.48],
    [1, -0.35],
    [1, 0.35],
    [0.85, 0.48],
    [-0.25, 0.7],
    [-0.75, 0.71],
    [-0.98, 0.5],
  ],
  'Free-running': [
    [-1.08, -0.56],
    [-0.85, -0.7],
    [-0.35, -0.67],
    [0.93, -0.41],
    [0.93, 0.41],
    [-0.35, 0.67],
    [-0.85, 0.7],
    [-1.08, 0.56],
  ],
  'Pin-lock': [
    [-0.9, -0.64],
    [-0.6, -0.72],
    [0.12, -0.6],
    [0.87, -0.47],
    [1.01, -0.31],
    [1.01, 0.31],
    [0.87, 0.47],
    [0.12, 0.6],
    [-0.6, 0.72],
    [-0.9, 0.64],
  ],
  Reversible: [
    [-1.08, -0.53],
    [-0.84, -0.69],
    [0.71, -0.63],
    [0.98, -0.42],
    [0.98, 0.42],
    [0.71, 0.63],
    [-0.84, 0.69],
    [-1.08, 0.53],
  ],
};

const hinge: Record<(typeof zipperSliders)[number], readonly ZipperHardwarePart[]> = {
  'Auto-lock': [
    {
      name: 'Spring housing',
      outline: panel(-0.67, 0.45, -0.24, 0.24),
      lift: 0.4,
      thickness: 0.28,
    },
    { name: 'Hinge pin', outline: panel(0.39, 0.54, -0.29, 0.29), lift: 0.58, thickness: 0.15 },
  ],
  'Free-running': [
    {
      name: 'Left bridge foot',
      outline: panel(-0.2, 0.48, -0.37, -0.23),
      lift: 0.4,
      thickness: 0.29,
    },
    {
      name: 'Right bridge foot',
      outline: panel(-0.2, 0.48, 0.23, 0.37),
      lift: 0.4,
      thickness: 0.29,
    },
    { name: 'Open bridge', outline: panel(0.03, 0.48, -0.37, 0.37), lift: 0.66, thickness: 0.14 },
  ],
  'Pin-lock': [
    {
      name: 'Locking plate',
      outline: [
        [-0.63, -0.11],
        [-0.29, -0.28],
        [0.48, -0.23],
        [0.48, 0.23],
        [-0.29, 0.28],
        [-0.63, 0.11],
      ],
      lift: 0.39,
      thickness: 0.17,
    },
    {
      name: 'Retaining latch',
      outline: panel(0.29, 0.56, -0.27, 0.27),
      lift: 0.51,
      thickness: 0.19,
    },
    { name: 'Pin post', outline: ellipse(0.4, 0, 0.11, 0.11), lift: 0.69, thickness: 0.15 },
  ],
  Reversible: [
    {
      name: 'Left pivot rail',
      outline: panel(-0.59, 0.55, -0.37, -0.23),
      lift: 0.39,
      thickness: 0.32,
    },
    {
      name: 'Right pivot rail',
      outline: panel(-0.59, 0.55, 0.23, 0.37),
      lift: 0.39,
      thickness: 0.32,
    },
    {
      name: 'Crossing pivot',
      outline: panel(-0.1, 0.22, -0.37, 0.37),
      lift: 0.66,
      thickness: 0.16,
    },
  ],
};

const pulls: Record<ZipperSliderHardware['puller'], ZipperHardwarePart> = {
  Tab: {
    name: 'Tab',
    outline: [
      [0.38, -0.2],
      [0.79, -0.25],
      [1.22, -0.42],
      [2.67, -0.34],
      [2.88, -0.2],
      [2.88, 0.2],
      [2.67, 0.34],
      [1.22, 0.42],
      [0.79, 0.25],
      [0.38, 0.2],
    ],
    hole: ellipse(2.4, 0, 0.29, 0.15),
    lift: 0.58,
    thickness: 0.17,
  },
  Ring: {
    name: 'Ring',
    outline: ellipse(1.38, 0, 1, 0.9),
    hole: ellipse(1.38, 0, 0.76, 0.66),
    lift: 0.6,
    thickness: 0.24,
  },
  Teardrop: {
    name: 'Teardrop',
    outline: [
      [0.38, -0.15],
      [0.83, -0.2],
      [1.29, -0.46],
      [1.91, -0.66],
      [2.4, -0.58],
      [2.75, -0.35],
      [2.86, 0],
      [2.75, 0.35],
      [2.4, 0.58],
      [1.91, 0.66],
      [1.29, 0.46],
      [0.83, 0.2],
      [0.38, 0.15],
    ],
    hole: ellipse(1.95, 0, 0.49, 0.32),
    lift: 0.59,
    thickness: 0.21,
  },
  Cord: {
    name: 'Cord',
    outline: ellipse(1.8, 0, 1.41, 0.42),
    hole: ellipse(1.81, 0, 1.26, 0.27),
    lift: 0.62,
    thickness: 0.17,
    textile: true,
  },
  'Pull loop': {
    name: 'Pull loop',
    outline: ellipse(1.92, 0, 1.53, 0.68),
    hole: ellipse(1.97, 0, 1.18, 0.37),
    lift: 0.6,
    thickness: 0.15,
    textile: true,
  },
};

export function zipperHardwareParts(spec: ZipperHardware): readonly ZipperHardwarePart[] {
  switch (spec.kind) {
    case 'top-stop':
      return [
        {
          name: 'Top stop left',
          outline: panel(-0.48, 0.48, -0.74, -0.37),
          lift: 0,
          thickness: 0.43,
        },
        {
          name: 'Top stop right',
          outline: panel(-0.48, 0.48, 0.37, 0.74),
          lift: 0,
          thickness: 0.43,
        },
      ];
    case 'closed-stop':
      return [
        {
          name: 'Closed stop bar',
          outline: panel(-0.28, 0.28, -0.9, 0.9),
          lift: 0,
          thickness: 0.49,
        },
      ];
    case 'split-stop':
      return [
        {
          name: 'Split stop clamp',
          outline: panel(-0.41, 0.41, -0.48, 0.22),
          lift: 0,
          thickness: 0.42,
        },
      ];
    case 'slider': {
      const slider =
        spec.slider === 'Non-locking'
          ? 'Free-running'
          : spec.slider === 'Semi-lock'
            ? 'Pin-lock'
            : spec.slider;
      return [
        { name: 'Slider body', outline: shell[slider], lift: 0, thickness: 0.42 },
        ...hinge[slider],
        pulls[spec.puller],
        ...(spec.puller === 'Cord'
          ? [
              {
                name: 'Cord stopper',
                outline: ellipse(3.12, 0, 0.3, 0.26),
                lift: 0.54,
                thickness: 0.27,
                textile: true as const,
              },
            ]
          : []),
      ];
    }
  }
}
