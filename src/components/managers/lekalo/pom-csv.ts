import {
  nextPomCode,
  pomModeLabels,
  pomSizeSchema,
  shirtPomsSchema,
  type ShirtPom,
} from './points-of-measure';

const fieldNames = [
  'Code',
  'Point of measure',
  'Tolerance below (mm)',
  'Tolerance above (mm)',
  'QC',
  'Method',
  'Convention',
  'How to measure',
] as const;
const units = { mm: 1, cm: 10, in: 25.4 };
export type PomCsvUnit = keyof typeof units;
type CsvPom = { pom: ShirtPom; values: readonly (number | undefined)[] };

const safeCell = (value: string) => {
  const startsWithFormula = /^[=+@-]/.test(value.trim());
  return '"' + (startsWithFormula ? "'" : '') + value.replaceAll('"', '""') + '"';
};

export function exportPomCsv(rows: readonly CsvPom[], sizes: readonly string[]) {
  return (
    '\ufeff' +
    [
      [...fieldNames, ...sizes.map((size) => size + ' (mm)')],
      ...rows
        .filter(({ pom }) => !pom.excluded)
        .map(({ pom, values }) => [
          pom.code,
          pom.name,
          String(pom.lowerMm ?? ''),
          String(pom.upperMm ?? ''),
          pom.qc ? 'Yes' : '',
          pom.torsoSection
            ? 'Around torso'
            : pom.spatial
              ? '3D distance'
              : pom.pin
                ? 'Point'
                : Array.from(new Set(pom.parts.map(({ mode }) => pomModeLabels[mode]))).join(' / '),
          pom.fullRound || pom.torsoSection ? 'Full round' : 'Measured path',
          pom.instructions ?? '',
          ...values.map((value) =>
            value === undefined ? '' : String(Math.round(value * 10000) / 10000),
          ),
        ]),
    ]
      .map((cells) => cells.map(safeCell).join(','))
      .join('\r\n')
  );
}

function parseCells(text: string) {
  const csv = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const firstLine = csv.slice(0, csv.indexOf('\n') < 0 ? undefined : csv.indexOf('\n'));
  const separators = firstLine.replace(/"(?:[^"]|"")*"/g, '');
  const delimiter = separators.includes('\t')
    ? '\t'
    : separators.includes(';') && !separators.includes(',')
      ? ';'
      : ',';
  const lines: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoting = false;
  let closedQuote = false;
  function endCell() {
    row.push(value.trim());
    value = '';
    closedQuote = false;
  }
  function endRow() {
    endCell();
    if (row.some(Boolean)) lines.push(row);
    row = [];
  }
  for (let i = 0; i < csv.length; i++) {
    const character = csv[i];
    if (quoting) {
      if (character !== '"') value += character;
      else if (csv[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoting = false;
        closedQuote = true;
      }
    } else if (character === delimiter) endCell();
    else if (character === '\n') endRow();
    else if (character === '"' && !value.trim() && !closedQuote) {
      value = '';
      quoting = true;
    } else if (closedQuote && character.trim())
      throw new Error('Unexpected text after a quoted CSV field.');
    else if (!closedQuote) value += character;
  }
  if (quoting) throw new Error('Close the quoted field in the CSV.');
  endRow();
  return lines;
}

const unescapeFormulaCell = (value: string) => value.replace(/^'([=+@-])/, '$1');
const nameHeaders = new Set(['point of measure', 'measurement', 'name', 'pom']);
const otherHeaders = new Set([
  'code',
  'id',
  'qc',
  'method',
  'convention',
  'grade type',
  'how to measure',
  'instructions',
  'tolerance below',
  'tolerance above',
  'tol -',
  'tol −',
  'tol +',
  'tolerance',
  'unit',
  'units',
  'driven by',
  '×',
  'grade',
]);

function splitUnit(header: string) {
  const match = header.match(/^(.*?)\s*\((mm|cm|in)\)$/i);
  return {
    label: (match?.[1] ?? header).trim(),
    unit: match?.[2].toLowerCase() as PomCsvUnit | undefined,
  };
}

// Use only explicit project labels as aliases. Never infer a height from a size code.
export function inspectPomCsv(
  text: string,
  sizes: readonly string[],
  labels: readonly string[] = sizes,
) {
  const [headers, ...records] = parseCells(text);
  if (!headers || !records.length)
    throw new Error('The CSV must contain a header and at least one measurement.');
  if (records.length > 150) throw new Error('Import up to 150 measurements at once.');
  const heading = headers.map((header) => header.toLowerCase().trim());
  const single = (names: string[]) => {
    const matches = heading.flatMap((h, i) => (names.includes(splitUnit(h).label) ? [i] : []));
    if (matches.length > 1) throw Error('Repeated column “' + headers[matches[1]] + '”.');
    return matches[0] ?? -1;
  };
  const unitColumn = single(['unit', 'units']);
  single(['code', 'id']);
  single(['tol -', 'tol −', 'tolerance below']);
  single(['tol +', 'tolerance above']);
  single(['qc']);
  single(['convention']);
  single(['how to measure', 'instructions']);
  if (single([...nameHeaders]) < 0)
    throw new Error('Include a Measurement or Point of measure column.');
  const rowUnits = records.map((cells, i) => {
    const unit = cells[unitColumn]?.trim().toLowerCase();
    if (!unit) return;
    if (unit !== 'mm' && unit !== 'cm' && unit !== 'in')
      throw Error('Unknown unit on row ' + (i + 2) + '.');
    return unit;
  });
  const columns = headers.flatMap((header, index) => {
    const { label, unit } = splitUnit(header);
    if (
      !label ||
      nameHeaders.has(label.toLowerCase()) ||
      otherHeaders.has(label.toLowerCase()) ||
      /^diff @ /i.test(label)
    )
      return [];
    const key = label.toUpperCase().replace(/\s+SAMPLE$/, '');
    const matches = sizes.filter(
      (s, i) => s.toUpperCase() === key || labels[i]?.toUpperCase() === key,
    );
    const known = matches.length === 1 ? matches[0] : undefined;
    const proposed = !matches.length ? pomSizeSchema.safeParse(key).data : undefined;
    return [{ index, header, label, unit, known, proposed }];
  });
  return { headers, records, heading, columns, rowUnits };
}

export function importPomCsv(
  text: string,
  existing: readonly ShirtPom[],
  sizes: readonly string[],
  defaultUnit: keyof typeof units,
  newId: () => string,
  review?: { labels: readonly string[]; mapping: ReadonlyMap<number, string> },
) {
  const {
    headers,
    records,
    heading,
    columns: input,
    rowUnits,
  } = inspectPomCsv(text, sizes, review?.labels);
  const nameColumn = heading.findIndex((header) => nameHeaders.has(header));
  if (nameColumn < 0) throw new Error('Include a Measurement or Point of measure column.');
  const codeColumn = heading.findIndex((header) => header === 'code' || header === 'id');
  const qcColumn = heading.indexOf('qc');
  const conventionColumn = heading.indexOf('convention');
  const noteColumn = heading.findIndex(
    (header) => header === 'how to measure' || header === 'instructions',
  );
  const lowerColumn = headers.findIndex((header) =>
    ['tol -', 'tol −', 'tolerance below'].includes(splitUnit(header).label.toLowerCase()),
  );
  const upperColumn = headers.findIndex((header) =>
    ['tol +', 'tolerance above'].includes(splitUnit(header).label.toLowerCase()),
  );
  const inputSizes = new Set<string>();
  const columns = input.flatMap(({ label, index, unit, known, proposed }) => {
    const size = review?.mapping.get(index) ?? known ?? (!review ? proposed : undefined);
    if (size === '') return [];
    if (review && !size) throw Error('Match or skip “' + label + '”.');
    if (!size) throw new Error(`Invalid size column “${label}”.`);
    if (!sizes.includes(size) && size !== proposed) throw Error('Check size ' + size + '.');
    if (inputSizes.has(size)) throw new Error(`Size ${size} is listed twice.`);
    inputSizes.add(size);
    return [{ index, size, unit }];
  });
  const result = [...existing];
  const codes = new Set(existing.map((pom) => pom.code.toUpperCase()));
  const importedCodes = new Set<string>();
  const seenNames = new Set<string>();
  const changes: {
    code: string;
    name: string;
    added: boolean;
    values: { size: string; from?: number; to?: number }[];
  }[] = [];
  const availableByName = new Map<string, ShirtPom[]>();
  for (const pom of existing) {
    const key = pom.name.toLowerCase();
    availableByName.set(key, [...(availableByName.get(key) ?? []), pom]);
  }
  function numeric(cells: string[], column: number, unit: keyof typeof units) {
    const cell = unescapeFormulaCell(cells[column] ?? '').trim();
    if (!cell || cell === '—' || cell === '-') return undefined;
    const value = Number(cell.replace('−', '-').replace(',', '.')) * units[unit];
    if (!Number.isFinite(value) || value < 0)
      throw new Error(`Invalid length in column “${headers[column]}”.`);
    return value;
  }
  let added = 0,
    updated = 0;
  records.forEach((cells, index) => {
    if (cells.length > headers.length)
      throw new Error(`Row ${index + 2} has more fields than the header.`);
    const name = unescapeFormulaCell(cells[nameColumn] ?? '');
    if (!name) throw new Error(`Enter a measurement name on row ${index + 2}.`);
    const explicitCode = unescapeFormulaCell(cells[codeColumn] ?? '');
    const matches = availableByName.get(name.toLowerCase());
    if (!explicitCode && ((matches?.length ?? 0) > 1 || seenNames.has(name.toLowerCase())))
      throw Error('Use distinct codes for “' + name + '” on row ' + (index + 2) + '.');
    seenNames.add(name.toLowerCase());
    const prior = explicitCode
      ? existing.find((row) => row.code.toUpperCase() === explicitCode.toUpperCase())
      : matches?.length === 1
        ? matches[0]
        : undefined;
    const code = explicitCode || prior?.code || nextPomCode(codes);
    const key = code.toUpperCase();
    if (importedCodes.has(key)) throw new Error(`Measurement code ${code} is listed twice.`);
    codes.add(key);
    importedCodes.add(key);
    const values = { ...prior?.specMm };
    const fallback = rowUnits[index] ?? defaultUnit;
    const cellsChanged = columns.map(({ size, unit, index }) => {
      const value = numeric(cells, index, unit ?? fallback);
      if (value !== undefined) values[size] = value;
      return { size, from: prior?.specMm?.[size], to: value };
    });
    changes.push({ code, name, added: !prior, values: cellsChanged });
    const row: ShirtPom = {
      ...(prior ?? { id: newId(), parts: [], manual: true, grade: { type: 'manual' } }),
      code,
      name,
      specMm: Object.keys(values).length ? values : undefined,
      lowerMm:
        lowerColumn < 0
          ? prior?.lowerMm
          : numeric(cells, lowerColumn, splitUnit(headers[lowerColumn]).unit ?? fallback) ??
            prior?.lowerMm,
      upperMm:
        upperColumn < 0
          ? prior?.upperMm
          : numeric(cells, upperColumn, splitUnit(headers[upperColumn]).unit ?? fallback) ??
            prior?.upperMm,
      qc:
        qcColumn < 0 ? prior?.qc : /^(yes|true|1)$/i.test(cells[qcColumn] ?? '') ? true : undefined,
      fullRound:
        prior?.parts.length || prior?.torsoSection || conventionColumn < 0
          ? prior?.fullRound
          : /^full round$/i.test(cells[conventionColumn] ?? '')
            ? true
            : undefined,
      instructions:
        noteColumn < 0
          ? prior?.instructions
          : unescapeFormulaCell(cells[noteColumn] ?? '') || undefined,
    };
    if (prior) {
      result[result.findIndex(({ id }) => id === prior.id)] = row;
      updated++;
    } else {
      result.push(row);
      added++;
    }
  });
  return { rows: shirtPomsSchema.parse(result), sizes: [...inputSizes], added, updated, changes };
}
