import { expandRul, parseRul } from 'lib/pattern-import/adapters/rul';
import { isUnsupportedFormat } from 'lib/pattern-import/adapters/sniff/errors';
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';
import {
  assemblyDigest,
  readLekaloShirtCatalog,
  shirtFixtureFromCatalog,
  type ShirtFixture,
} from './fixture';
import assembly from './assembly.json';
import { restoredPanelLayout, type PanelLayout } from './torso-placement';
import { readPatternSheets, withSheetPurpose } from './pattern-sheets';
import type { LayerCard } from './sheet-layers';
import { importedRuleSheets } from './grading/rul';

export type PatternSourceFiles = Readonly<{
  extensions?: import('./project-extensions').ProjectExtensions;
  panelLayout?: PanelLayout;
  file: File;
  sheets?: readonly File[];
  card?: LayerCard;
  rul?: File;
  gradingBase?: string;
  archiveId?: string;
}>;

async function prepareGradedSource(file: File, ruleFile: File) {
  const [bytes, rulBytes] = await Promise.all([file.arrayBuffer(), ruleFile.arrayBuffer()]);
  const rul = parseRul(rulBytes, ruleFile.name);
  let expansion;
  try {
    expansion = expandRul({ dxf: bytes, dxfName: file.name, rul, rulName: ruleFile.name });
  } catch (reason) {
    if (isUnsupportedFormat(reason) && reason.code === 'rul-dxf-sized') return { bytes };
    throw reason;
  }
  const expanded = new TextEncoder().encode(expansion.text).buffer;
  const sourceSha256 =
    expansion.sample === assembly.size
      ? await assemblyDigest(bytes, await sha256Hex(new Uint8Array(bytes)))
      : undefined;
  const original =
    sourceSha256 === assembly.sha256 ? readLekaloShirtCatalog(bytes, file.name) : undefined;
  const [catalog, sampleCatalog] = await Promise.all([
    readLekaloShirtCatalog(expanded, file.name),
    original,
  ]);
  return {
    bytes,
    expanded,
    catalog,
    sampleCatalog,
    sourceSha256,
    sizes: expansion.sizes,
    grades: expansion.grades,
    rul,
    sample: expansion.sample,
  };
}

const gradedSources = new WeakMap<
  File,
  { rul: File; result: ReturnType<typeof prepareGradedSource> }
>();

function loadGradedSource(file: File, rul: File) {
  const prior = gradedSources.get(file);
  if (prior?.rul === rul) return prior.result;
  const result = prepareGradedSource(file, rul).catch((reason) => {
    if (gradedSources.get(file)?.result === result) gradedSources.delete(file);
    throw reason;
  });
  gradedSources.set(file, { rul, result });
  return result;
}

// The same immutable file is opened once per size during save and restore.
// Retain the parsed source, never an edited workspace or an archive identity.
async function plainSource(file: File) {
  const bytes = await file.arrayBuffer();
  const catalog = await readLekaloShirtCatalog(bytes, file.name);
  return { bytes, catalog };
}
const plainSources = new WeakMap<File, ReturnType<typeof plainSource>>();
function loadPlainSource(file: File) {
  const prior = plainSources.get(file);
  if (prior) return prior;
  const result = plainSource(file).catch((reason) => {
    plainSources.delete(file);
    throw reason;
  });
  plainSources.set(file, result);
  return result;
}

// All non-sample sizes use the expanded DXF digest. Look up their saved
// drawings without constructing a whole assembly for each untouched size.
export async function gradedSourceDigest(files: PatternSourceFiles) {
  if (!files.rul) return;
  const source = await loadGradedSource(files.file, files.rul);
  return 'catalog' in source ? source.catalog?.sha256 : undefined;
}

export async function readShirtPatternSource(files: PatternSourceFiles, size?: string) {
  const { file, rul, archiveId } = files;
  const scoped = (fixture: ShirtFixture): ShirtFixture =>
    archiveId || files.panelLayout
      ? {
          ...fixture,
          archiveId,
          panelLayout: restoredPanelLayout(files.panelLayout, fixture.panelLayout),
        }
      : fixture;
  if (files.sheets?.length) {
    if (rul) throw Error('grade sheets separately');
    const { fixture, source } = await readPatternSheets([file, ...files.sheets], size, files.card);
    const sheet = scoped(fixture);
    if (!archiveId) return { fixture: sheet, source: { ...source, rangeFiles: files } };
    // A project may place the same pieces differently from the open
    // drawing. Let the table restore the positions from that archive.
    const sourceFileId = fixture.sha256 + ':' + archiveId;
    return {
      fixture: {
        ...sheet,
        projection: { ...sheet.projection, sourceFileId },
        tableProjection: { ...sheet.tableProjection, sourceFileId },
      },
      source: { ...source, rangeFiles: files },
    };
  }
  const prepared = rul ? await loadGradedSource(file, rul) : undefined;
  const bytes = prepared?.bytes ?? (await loadPlainSource(file)).bytes;
  const original = {
    bytes,
    fileName: file.name,
    rangeFiles: files,
    appliedRul: prepared?.catalog ? rul : undefined,
  };
  if (!prepared?.catalog) {
    const { catalog } = await loadPlainSource(file);
    const fixture = shirtFixtureFromCatalog(catalog, file.name, size);
    return {
      fixture: scoped(withSheetPurpose(fixture, bytes, file.name, catalog)),
      source: original,
    };
  }

  const { catalog, sampleCatalog, expanded, sourceSha256, sample, sizes } = prepared;
  const targetSize = size ?? (sizes.includes('M') ? 'M' : sample);
  const gradeSource =
    sampleCatalog && targetSize !== sample
      ? shirtFixtureFromCatalog(sampleCatalog, file.name, sample)
      : undefined;
  const graded = shirtFixtureFromCatalog(catalog, file.name, targetSize, sourceSha256, gradeSource);
  if (sampleCatalog && targetSize === sample) {
    const base = shirtFixtureFromCatalog(sampleCatalog, file.name, size);
    // Validate the actual sample being displayed, including retained seam splits.
    const importedGrading = importedRuleSheets(
      { ...base, gradeContours: graded.gradeContours },
      sizes,
      prepared.grades,
    );
    return {
      fixture: scoped({
        ...base,
        sourceSizeTokens: graded.sourceSizeTokens,
        ungradedIdentities: graded.ungradedIdentities,
        sizeOptions: graded.sizeOptions,
        gradeDimensions: graded.gradeDimensions,
        gradeContours: graded.gradeContours,
        gradeArtwork: graded.gradeArtwork,
        importedGrading,
        importedRuleTable: prepared.rul,
        gradedFusingSources: graded.gradedFusingSources,
      }),
      source: original,
    };
  }
  return {
    fixture: scoped({
      ...withSheetPurpose(graded, bytes, file.name, catalog),
      importedGrading: importedRuleSheets(graded, sizes, prepared.grades),
      importedRuleTable: prepared.rul,
      ...(graded.gradedShirt && { gradeSource }),
    }),
    source: {
      bytes: expanded,
      fileName: file.name,
      uploadedBytes: bytes,
      rangeFiles: files,
      appliedRul: rul,
    },
  };
}
