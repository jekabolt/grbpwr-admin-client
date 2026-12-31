import { expandRul, parseRul } from 'lib/pattern-import/adapters/rul';
import { isUnsupportedFormat } from 'lib/pattern-import/adapters/sniff/errors';
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';
import { assemblyDigest, readLekaloShirtCatalog } from './fixture';
import assembly from './assembly.json';

export type GradedInput = {
  bytes: ArrayBuffer;
  rulBytes: ArrayBuffer;
  dxfName: string;
  rulName: string;
};

export async function prepareGradedSource({ bytes, rulBytes, dxfName, rulName }: GradedInput) {
  const rul = parseRul(rulBytes, rulName);
  let expansion;
  try {
    expansion = expandRul({ dxf: bytes, dxfName, rul, rulName });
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
    sourceSha256 === assembly.sha256 ? readLekaloShirtCatalog(bytes, dxfName) : undefined;
  const [catalog, sampleCatalog] = await Promise.all([
    readLekaloShirtCatalog(expanded, dxfName),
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
