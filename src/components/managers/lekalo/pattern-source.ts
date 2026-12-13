import { expandRul, parseRul } from 'lib/pattern-import/adapters/rul';
import { isUnsupportedFormat } from 'lib/pattern-import/adapters/sniff/errors';
import { sha256Hex } from 'lib/features/sha256';
import { prepareLekaloShirtFixture, readLekaloShirtCatalog, shirtFixtureFromCatalog } from './fixture';
import assembly from './assembly.json';

export type PatternSourceFiles = Readonly<{ file: File; rul?: File; archiveId?: string }>;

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
  const sourceSha256 = expansion.sample === assembly.size ? await sha256Hex(new Uint8Array(bytes)) : undefined;
  const original = sourceSha256 === assembly.sha256 ? readLekaloShirtCatalog(bytes, file.name) : undefined;
  const [catalog, sampleCatalog] = await Promise.all([readLekaloShirtCatalog(expanded, file.name), original]);
  return { bytes, expanded, catalog, sampleCatalog, sourceSha256, sizes: expansion.sizes, sample: expansion.sample };
}

const gradedSources = new WeakMap<File, { rul: File; result: ReturnType<typeof prepareGradedSource> }>();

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

export async function readShirtPatternSource(files: PatternSourceFiles, size?: string) {
  const { file, rul, archiveId } = files;
  const scoped = <T extends Awaited<ReturnType<typeof prepareLekaloShirtFixture>>>(fixture: T) =>
    archiveId ? { ...fixture, archiveId } : fixture;
  const prepared = rul ? await loadGradedSource(file, rul) : undefined;
  const bytes = prepared?.bytes ?? await file.arrayBuffer();
  const original = { bytes, fileName: file.name };
  if (!prepared?.catalog)
    return { fixture: scoped(await prepareLekaloShirtFixture(bytes, file.name, size)), source: original };

  const { catalog, sampleCatalog, expanded, sourceSha256, sample, sizes } = prepared;
  const targetSize = size ?? (sizes.includes('M') ? 'M' : sample);
  const graded = shirtFixtureFromCatalog(catalog, file.name, targetSize, sourceSha256);
  if (sampleCatalog && targetSize === sample) {
    const base = shirtFixtureFromCatalog(sampleCatalog, file.name, size);
    return {
      fixture: scoped({
        ...base,
        sourceSizeTokens: graded.sourceSizeTokens,
        ungradedIdentities: graded.ungradedIdentities,
        sizeOptions: graded.sizeOptions,
        gradeDimensions: graded.gradeDimensions,
        gradeContours: graded.gradeContours,
        gradedFusingSources: graded.gradedFusingSources,
      }),
      source: original,
    };
  }
  return {
    fixture: scoped(graded),
    source: { bytes: expanded, fileName: file.name, uploadedBytes: bytes },
  };
}
