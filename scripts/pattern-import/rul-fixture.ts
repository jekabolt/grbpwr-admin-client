// ── A · grammar: the D6673 guide's AccuMark example (DH Patterns, "ePattern ASTM Standard") ───
export const SPEC_RUL = [
  'ASTM/D13Proposal 1 Version: D 6673-04',
  'AUTHOR: GERBER TECHNOLOGY',
  'PRODUCT: ACCUMARK',
  'VERSION: 8.4.1',
  'CREATION DATE: 26-01-2011',
  'CREATION TIME: 13:59',
  'UNITS: METRIC',
  'GRADE RULE TABLE: B9000',
  'NUMBER OF SIZES: 8',
  'SIZE LIST: 34 36 38 40 42 44 46 48',
  'SAMPLE SIZE: 36',
  'RULE: DELTA 1',
  '0.00, 0.00 0.00, 0.00 0.00, 0.00 0.00, 0.00',
  '0.00, 0.00 0.00, 0.00 0.00, 0.00 0.00, 0.00',
  'RULE: DELTA 2',
  '7.00, 0.00 0.00, 0.00 -7.00, 0.00 -14.00, 0.00',
  '-20.00, 0.00 -25.98, 0.00 -31.98, 0.00 -37.98, 0.00',
  'RULE: DELTA 3',
  '-3.00, 0.00 0.00, 0.00 3.00, 0.00 6.00, 0.00',
  '10.00, 0.00 14.00, 0.00 17.98, 0.00 21.98, 0.00',
  'END',
  '',
].join('\r\n');

// ── B · a hand-written base DXF ───────────────────────────────────────────────────────────────
// FRONT, drawn in 36: a 200 × 300 box on layer 1, corners A(0,0) #1, B(200,0) #2, C(200,300) #3,
// D(0,300) #2; a curve vertex E(200,150) on B–C with `# -1`; a notch POINT on layer 4 at (100,0)
// (on A–B, no rule: follows the boundary); a drill on layer 13 at (100,150) with #3; a grain LINE
// on layer 7 without rules (stays as drawn — the grain is not the grade axis, D6673 layer 5 is);
// labels; model-space Units / Sample Size.
export const T = (layer: string, x: number, y: number, s: string) =>
  `  0\r\nTEXT\r\n  8\r\n${layer}\r\n 10\r\n${x}\r\n 20\r\n${y}\r\n 30\r\n0.0\r\n 40\r\n0.25\r\n  1\r\n${s}\r\n`;
export const P = (layer: string, x: number, y: number) =>
  `  0\r\nPOINT\r\n  8\r\n${layer}\r\n 10\r\n${x}\r\n 20\r\n${y}\r\n 30\r\n0.0\r\n`;
export const V = (x: number, y: number) =>
  `  0\r\nVERTEX\r\n  8\r\n1\r\n 10\r\n${x}\r\n 20\r\n${y}\r\n 30\r\n0.0\r\n`;
export function baseDxf(
  o: {
    units?: string;
    extra?: string;
    size?: string;
    sample?: string;
    texts?: string;
    drill?: string;
    drillAt?: [number, number];
  } = {},
) {
  const [drillX, drillY] = o.drillAt ?? [100, 150];
  const pts: [number, number][] = [
    [0, 0],
    [200, 0],
    [200, 150],
    [200, 300],
    [0, 300],
  ];
  return [
    '  0\r\nSECTION\r\n  2\r\nHEADER\r\n  9\r\n$ACADVER\r\n  1\r\nAC1009\r\n  0\r\nENDSEC\r\n',
    '  0\r\nSECTION\r\n  2\r\nBLOCKS\r\n',
    '  0\r\nBLOCK\r\n  8\r\n1\r\n  2\r\nFRONT\r\n 70\r\n0\r\n 10\r\n0.0\r\n 20\r\n0.0\r\n 30\r\n0.0\r\n  3\r\nFRONT\r\n',
    '  0\r\nPOLYLINE\r\n  8\r\n1\r\n 66\r\n1\r\n 70\r\n1\r\n',
    ...pts.map(([x, y]) => V(x, y)),
    '  0\r\nSEQEND\r\n  8\r\n1\r\n',
    P('2', 0, 0),
    P('2', 200, 0),
    P('3', 200, 150),
    P('2', 200, 300),
    P('2', 0, 300),
    o.texts ??
      [
        T('1', 0, 0, '# 1'),
        T('1', 200, 0, '# 2'),
        T('1', 200, 150, '# -1'),
        T('1', 200, 300, '# 3'),
        T('1', 0, 300, '# 2'),
      ].join(''),
    P('4', 100, 0),
    P('13', drillX, drillY),
    o.drill ?? T('13', drillX, drillY, '# 3'),
    '  0\r\nLINE\r\n  8\r\n7\r\n 10\r\n50\r\n 20\r\n50\r\n 30\r\n0.0\r\n 11\r\n50\r\n 21\r\n250\r\n 31\r\n0.0\r\n',
    o.extra ?? '',
    T('1', 20, 280, 'Piece Name: FRONT'),
    T('1', 20, 270, `Size: ${o.size ?? '36'}`),
    T('1', 20, 260, 'Quantity: 1'),
    '  0\r\nENDBLK\r\n  8\r\n1\r\n',
    '  0\r\nENDSEC\r\n',
    '  0\r\nSECTION\r\n  2\r\nENTITIES\r\n',
    '  0\r\nINSERT\r\n  8\r\n1\r\n  2\r\nFRONT\r\n 10\r\n0.0\r\n 20\r\n0.0\r\n 30\r\n0.0\r\n',
    T('1', 0, 0, `Units: ${o.units ?? 'METRIC'}`),
    T('1', 0, 0, `Sample Size: ${o.sample ?? '36'}`),
    T('1', 0, 0, 'Grade Rule Table: B9000'),
    '  0\r\nENDSEC\r\n  0\r\nEOF\r\n',
  ].join('');
}

export function twoPieceDxf(size = '36') {
  const dxf = baseDxf({ size, sample: size });
  const duplicate = (text: string) => text + text.replaceAll('FRONT', 'BACK');
  return dxf
    .replace(/  0\r\nBLOCK\r\n[\s\S]*?(?=  0\r\nENDSEC)/, duplicate)
    .replace(/  0\r\nINSERT\r\n[\s\S]*?(?=  0\r\nTEXT)/, duplicate);
}
