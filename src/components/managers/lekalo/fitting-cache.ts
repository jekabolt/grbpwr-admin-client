import { openWorkspaceDb } from 'lib/workspace/storage';
import { fileSha256Hex as sha256Hex } from 'lib/features/sha256';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import type { ShirtArtworkCutUv } from './artwork';
import type { ShirtClothFrame } from './simulation';
import type { StitchLighting } from './display-stitches';
import type { SavedClothForm } from './form-shape';

type CacheFrame = Pick<
  ShirtClothFrame,
  | 'positionsM'
  | 'normals'
  | 'frameNumber'
  | 'ranges'
  | 'maximumSeamGapMm'
  | 'patternPositionsMm'
  | 'cottonWeaveUvInDrawOrder'
  | 'seamDistancesM'
  | 'showBackside'
  | 'fitMapValues'
  | 'zippers'
  | 'buttons'
  | 'labels'
  | 'threadSegmentsM'
  | 'threadStitches'
  | 'stitchVertexCount'
  | 'threadColors'
> &
  StitchLighting;
type CachedFit = Readonly<{
  key: string;
  cloth: CacheFrame;
  chart?: ShirtArtworkCutUv;
  rails: readonly (readonly [number, Float32Array])[];
  /** The GPU fit's rest as a cloth form: a reload starts Play from it. */
  form?: SavedClothForm;
}>;
const storeName = 'final-frame';
// The mesh the page fits (?pack=5k and the screen's own mesh draw different shirts of one pattern).
// Read per key: fast | detailed switches it without a reload.
function fittingMesh() {
  const query = new URLSearchParams(globalThis.location?.search);
  return { pack: query.get('pack') ?? undefined, densefile: query.get('densefile') ?? undefined };
}

// The code that made the fitting (serve.mjs build.json): a fitting kept by older code is not this code's shirt.
// Asked once per page load; code edits reload the page.
let buildOnce: Promise<unknown> | undefined;
function fittingBuild() {
  buildOnce ??= fetch(new URL('build.json', globalThis.location?.href), { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : undefined))
    .catch(() => undefined);
  return buildOnce;
}

// The fitting's context with every object's keys in one order: a reload rebuilds the same edits with their
// pieces in another order, and the same project must give the same key.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  return value;
}

export async function fittingCacheKey(
  body: ModelDisplayedTriangleBodyOwnedInputV1,
  context: string,
) {
  const projection = projectCurrentModelDisplayedTriangleBodyInputV1(body);
  if (!projection) return;
  return sha256Hex(
    new TextEncoder().encode(
      JSON.stringify({
        // 2: frames kept before the key named the mesh may be another mesh's or an older scene's
        version: 2,
        mesh: fittingMesh(),
        build: await fittingBuild(),
        body: projection.hashes,
        pose: projection.identity.poseDocumentCanonicalKey,
        context: canonical(JSON.parse(context)),
      }),
    ),
  );
}

function withStore<T>(mode: IDBTransactionMode, access: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const opening = openWorkspaceDb('lekalo:shirt-fitting:1', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(storeName);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      try {
        const transaction = database.transaction(storeName, mode);
        const request = access(transaction.objectStore(storeName));
        transaction.oncomplete = () => {
          database.close();
          resolve(request.result);
        };
        transaction.onabort = () => {
          database.close();
          reject(transaction.error);
        };
      } catch (reason) {
        database.close();
        reject(reason);
      }
    };
  });
}

export function storeShirtFitting(
  key: string,
  frame: ShirtClothFrame & StitchLighting,
  operations: readonly number[],
  chart?: ShirtArtworkCutUv,
  form?: SavedClothForm,
) {
  const {
    positionsM,
    normals,
    frameNumber,
    ranges,
    maximumSeamGapMm,
    patternPositionsMm,
    cottonWeaveUvInDrawOrder,
    seamDistancesM,
    showBackside,
    fitMapValues,
    zippers,
    buttons,
    labels,
    threadSegmentsM,
    threadStitches,
    stitchVertexCount,
    threadColors,
    edgeThreadNormals,
  } = frame;
  const snapshot: CachedFit = {
    key,
    chart,
    form,
    rails: operations.map((operation) => [operation, frame.seamPairsForOperation(operation)]),
    cloth: {
      positionsM,
      normals,
      frameNumber,
      ranges,
      maximumSeamGapMm,
      patternPositionsMm,
      cottonWeaveUvInDrawOrder,
      seamDistancesM,
      showBackside,
      fitMapValues,
      zippers,
      buttons,
      labels,
      threadSegmentsM,
      threadStitches,
      stitchVertexCount,
      threadColors,
      edgeThreadNormals,
    },
  };
  return withStore('readwrite', (store) => store.put(snapshot, 'latest'));
}

export async function readShirtFitting(
  key: string | Promise<string | undefined>,
  body: ModelDisplayedTriangleBodyOwnedInputV1,
) {
  // There is only one entry. On an empty store Play can start without waiting for
  // the build digest. A hit must still validate the full key and current body.
  const snapshot = await withStore<CachedFit | undefined>('readonly', (store) =>
    store.get('latest'),
  );
  if (!snapshot) return;
  const expected = await key;
  if (!expected || snapshot.key !== expected || !body.isCurrent()) return;
  const { cloth, chart, rails, form } = snapshot;
  const coordinates = cloth.positionsM;
  if (
    !(coordinates instanceof Float32Array) ||
    !coordinates.length ||
    coordinates.length % 9 !== 0 ||
    coordinates.length > 4_000_000 ||
    !coordinates.every(Number.isFinite) ||
    !Array.isArray(cloth.ranges) ||
    !cloth.ranges.every(
      ({ triangleCount, triangleOffset }) =>
        Number.isSafeInteger(triangleCount) &&
        Number.isSafeInteger(triangleOffset) &&
        triangleCount > 0 &&
        triangleOffset >= 0 &&
        (triangleOffset + triangleCount) * 9 <= coordinates.length,
    )
  )
    return;
  const seamPairs = new Map(rails);
  const frame: ShirtClothFrame = {
    ...cloth,
    isCurrent: () => body.isCurrent(),
    seamPairsForOperation: (operation) => seamPairs.get(operation) ?? new Float32Array(),
  };
  return { frame, chart, form };
}
