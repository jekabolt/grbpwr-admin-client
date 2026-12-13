import { sha256Hex } from 'lib/features/sha256';
import { PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_ASSEMBLY_PROJECTION_V1 } from 'lib/pattern-import/dxf-product-phase-e-assembly-workbench-v1';
import type { ShirtDxfSource } from './export-project';
import type { ShirtFixture } from './fixture';

export type ShirtDraftProject = Readonly<{
  kind: 'draft';
  id: string;
  name: string;
  size: string;
}>;

export function isShirtDraftProject(value: unknown): value is ShirtDraftProject {
  return (
    !!value &&
    typeof value === 'object' &&
    'kind' in value && value.kind === 'draft' &&
    'id' in value && typeof value.id === 'string' && /^[a-f0-9-]{36}$/.test(value.id) &&
    'name' in value && typeof value.name === 'string' && !!value.name.trim() &&
    'size' in value && typeof value.size === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(value.size)
  );
}

export async function readShirtDraftProject(
  project: ShirtDraftProject,
): Promise<{ fixture: ShirtFixture; source: ShirtDxfSource }> {
  // A distinct source namespace keeps the draft independent of every imported pattern.
  const source: ShirtDxfSource = {
    fileName: 'draft-' + project.id + '.dxf',
    bytes: new TextEncoder().encode(
      ['999', project.id, '0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', ''].join(
        '\n',
      ),
    ).buffer,
    draft: true,
  };
  const sha256 = await sha256Hex(source.bytes);
  if (!sha256) throw new Error('The browser could not create a project identity.');
  const projection: ShirtFixture['projection'] = {
    schemaVersion: PATTERN_IMPORT_DXF_PRODUCT_PHASE_E_ASSEMBLY_PROJECTION_V1,
    expectedCatalogCanonicalSha256: sha256,
    sizeSelectionCanonicalSha256: sha256,
    sourceFileId: project.id,
    sizeToken: project.size,
    joinMode: 'catalog-ordinal-to-phase-d-point',
    pieces: [],
    geometryPlacementApplied: false,
  };
  return {
    source,
    fixture: {
      projection,
      tableProjection: projection,
      unverifiedStitchContours: new Set(),
      pieceFeatures: new Map(),
      pieceDisplayNames: new Map(),
      pieces: [],
      seams: [],
      backYokePleat: undefined,
      sha256,
      canonicalShirt: false,
      gradedShirt: false,
      exactShirtSource: false,
      sourceSizeTokens: [project.size],
      ungradedIdentities: new Set(),
      sizeOptions: [project.size],
      gradeDimensions: new Map(),
      gradeContours: new Map(),
      gradedFusingSources: new Map(),
    },
  };
}
