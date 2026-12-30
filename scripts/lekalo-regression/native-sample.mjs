// A single editable AAMA piece. Its two marks lie 25 mm inside the left edge.
export function nativeSample({ layer = 1, marks = true, stitch = false } = {}) {
  const lines = [];
  const put = (...v) => lines.push(...v);
  const ring = (layer, inset = 0) => {
    put(0, 'POLYLINE', 8, layer, 66, 1, 70, 1);
    for (const [x, y] of [
      [inset, inset],
      [300 - inset, inset],
      [300 - inset, 400 - inset],
      [inset, 400 - inset],
    ])
      put(0, 'VERTEX', 8, layer, 10, x, 20, y);
    put(0, 'SEQEND');
  };
  put(
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$INSUNITS',
    70,
    4,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'BLOCKS',
    0,
    'BLOCK',
    8,
    0,
    2,
    'PANEL_M',
    70,
    0,
    10,
    0,
    20,
    0,
  );
  ring(layer);
  if (stitch) ring(14, 10);
  put(0, 'LINE', 8, 7, 10, 150, 20, 60, 11, 150, 21, 340);
  if (marks) for (const y of [145, 215]) put(0, 'LINE', 8, 4, 10, 25, 20, y, 11, 29, 21, y);
  put(
    0,
    'ENDBLK',
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
    0,
    'INSERT',
    8,
    0,
    2,
    'PANEL_M',
    10,
    0,
    20,
    0,
    0,
    'ENDSEC',
    0,
    'EOF',
  );
  return lines.join('\n') + '\n';
}

// Two closed paths with no owner label must remain a view-only source.
export function unlabelledSample() {
  const raw = nativeSample({ stitch: true, marks: false });
  return (
    raw.slice(0, raw.indexOf('BLOCKS')) +
    'ENTITIES\n0\n' +
    raw
      .slice(raw.indexOf('POLYLINE'), raw.indexOf('LINE\n8\n7'))
      .replaceAll('\n8\n1\n', '\n8\nCUT\n')
      .replaceAll('\n8\n14\n', '\n8\nSEAM\n') +
    'ENDSEC\n0\nEOF\n'
  );
}
