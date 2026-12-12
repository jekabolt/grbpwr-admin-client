import { sha256Hex } from 'lib/features/sha256';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import type { ShirtArtworkCutUv } from './artwork';
import type { ShirtClothFrame } from './simulation';

type CacheFrame = Pick<
  ShirtClothFrame,
  | 'positionsM'
  | 'normals'
  | 'frameNumber'
  | 'ranges'
  | 'maximumSeamGapMm'
  | 'patternPositionsMm'
  | 'cottonWeaveUvInDrawOrder'
  | 'showBackside'
  | 'fitMapValues'
  | 'zippers'
  | 'buttons'
  | 'labels'
  | 'threadSegmentsM'
  | 'threadStitches'
  | 'stitchVertexCount'
  | 'threadColors'
>;
type CachedFit = Readonly<{
  key: string;
  cloth: CacheFrame;
  chart?: ShirtArtworkCutUv;
  rails: readonly (readonly [number, Float32Array])[];
}>;
const storeName = 'final-frame';

export async function fittingCacheKey(
  body: ModelDisplayedTriangleBodyOwnedInputV1,
  context: string,
) {
  const projection = projectCurrentModelDisplayedTriangleBodyInputV1(body);
  if (!projection) return;
  return sha256Hex(
    new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        body: projection.hashes,
        pose: projection.identity.poseDocumentCanonicalKey,
        context,
      }),
    ),
  );
}

function withStore<T>(mode: IDBTransactionMode, access: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const opening = indexedDB.open('lekalo:shirt-fitting:1', 1);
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
  frame: ShirtClothFrame,
  operations: readonly number[],
  chart?: ShirtArtworkCutUv,
) {
  const {
    positionsM,
    normals,
    frameNumber,
    ranges,
    maximumSeamGapMm,
    patternPositionsMm,
    cottonWeaveUvInDrawOrder,
    showBackside,
    fitMapValues,
    zippers,
    buttons,
    labels,
    threadSegmentsM,
    threadStitches,
    stitchVertexCount,
    threadColors,
  } = frame;
  const snapshot: CachedFit = {
    key,
    chart,
    rails: operations.map((operation) => [operation, frame.seamPairsForOperation(operation)]),
    cloth: {
      positionsM,
      normals,
      frameNumber,
      ranges,
      maximumSeamGapMm,
      patternPositionsMm,
      cottonWeaveUvInDrawOrder,
      showBackside,
      fitMapValues,
      zippers,
      buttons,
      labels,
      threadSegmentsM,
      threadStitches,
      stitchVertexCount,
      threadColors,
    },
  };
  return withStore('readwrite', (store) => store.put(snapshot, 'latest'));
}

export async function readShirtFitting(key: string, body: ModelDisplayedTriangleBodyOwnedInputV1) {
  const snapshot = await withStore<CachedFit | undefined>('readonly', (store) =>
    store.get('latest'),
  );
  if (!snapshot || snapshot.key !== key || !body.isCurrent()) return;
  const { cloth, chart, rails } = snapshot;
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
  return { frame, chart };
}
