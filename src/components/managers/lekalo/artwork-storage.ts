import { openWorkspaceDb } from 'lib/workspace/storage';
import { sha256Hex } from 'lib/features/sha256';
import { useEffect, useMemo, useRef, useState } from 'react';

import { getShirtArtworkPieces, type ShirtArtworkImage, type ShirtArtworkPiece } from './artwork';
import type { ShirtFixture } from './fixture';
import {
  defaultShirtPrintPlacement,
  paintShirtPrint,
  type ShirtPrintPlacement,
} from './print-placement';

const storeName = 'prints';
const maxFileBytes = 16 * 1024 * 1024;
const maxImageSide = 4096;
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];

type StoredPrint = Readonly<{
  scope: string;
  pieceId: string;
  fileName: string;
  blob: Blob | ArrayBuffer;
  placement?: ShirtPrintPlacement;
}>;

async function transact<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = openWorkspaceDb('lekalo-shirt-artwork', 1);
    open.onupgradeneeded = () => {
      const prints = open.result.createObjectStore(storeName, { keyPath: ['scope', 'pieceId'] });
      prints.createIndex('by-scope', 'scope');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  db.onversionchange = () => db.close();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const write = request(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(write.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function putPrint(record: StoredPrint & { blob: Blob }) {
  try {
    await transact('readwrite', (store) => store.put(record));
  } catch (error) {
    // Some WebKit stores cannot prepare Blob data. Retry the same PNG bytes
    // in a fresh transaction, without hiding quota or permission errors.
    if (!(error instanceof DOMException) || error.name !== 'UnknownError') throw error;
    const bytes = await record.blob.arrayBuffer();
    await transact('readwrite', (store) => store.put({ ...record, blob: bytes }));
  }
}

async function loadImage(
  { fileName, blob: stored, placement }: StoredPrint,
  piece: ShirtArtworkPiece,
): Promise<ShirtArtworkImage> {
  const blob = stored instanceof ArrayBuffer ? new Blob([stored], { type: 'image/png' }) : stored;
  if (blob.size > maxFileBytes) throw new Error('Choose a PNG under 16 MB.');
  const header = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  if (
    header.length !== 24 ||
    !pngSignature.every((byte, i) => byte === header[i]) ||
    String.fromCharCode(...header.subarray(12, 16)) !== 'IHDR'
  )
    throw new Error('Choose a valid PNG file.');
  const view = new DataView(header.buffer);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height || Math.max(width, height) > maxImageSide)
    throw new Error('Choose a PNG up to 4096 × 4096 pixels.');

  const image = new Image();
  const imageUrl = URL.createObjectURL(blob.slice(0, blob.size, 'image/png'));
  image.src = imageUrl;
  try {
    await image.decode();
    if (image.naturalWidth !== width || image.naturalHeight !== height)
      throw new Error('PNG dimensions differ from its header.');
  } catch {
    URL.revokeObjectURL(imageUrl);
    throw new Error('This PNG could not be opened.');
  }

  try {
    const position = placement ?? defaultShirtPrintPlacement(piece, image, fileName);
    const sha256 = await sha256Hex(blob);
    const chart = paintShirtPrint(piece, image, position);
    return { fileName, bytes: blob, sha256, imageUrl, ...chart, placement: position };
  } catch (reason) {
    URL.revokeObjectURL(imageUrl);
    throw reason;
  }
}

function disposeImage(image: ShirtArtworkImage) {
  image.texture.dispose();
  URL.revokeObjectURL(image.imageUrl);
}

type Status = 'loading' | 'ready' | 'saving' | 'unavailable';
type Snapshot = Readonly<{
  scope: string;
  status: Status;
  images: ReadonlyMap<string, ShirtArtworkImage>;
  error: string | null;
}>;

function initialSnapshot(scope: string): Snapshot {
  return { scope, status: 'loading', images: new Map(), error: null };
}

function artworkScope(fixture: ShirtFixture) {
  return (
    `${fixture.sha256}:${fixture.projection.sizeToken}` +
    (fixture.archiveId ? ':' + fixture.archiveId : '')
  );
}

export async function restoreShirtArtwork(
  fixture: ShirtFixture,
  artwork: readonly {
    pieceId: string;
    fileName: string;
    blob: Blob;
    placement?: ShirtPrintPlacement;
  }[],
) {
  const scope = artworkScope(fixture);
  const pieces = getShirtArtworkPieces(fixture);
  for (const print of artwork) {
    const piece = pieces.find(({ pieceId }) => pieceId === print.pieceId);
    if (!piece) throw new Error('Archived artwork refers to an unknown piece.');
    const record = { ...print, scope };
    const image = await loadImage(record, piece);
    disposeImage(image);
    await putPrint(record);
  }
}

// A grading edit rebuilds the fixture without necessarily changing a print
// chart. Releasing its texture on every edit also drops the PNG during undo.
function samePrintCharts(a: readonly ShirtArtworkPiece[], b: readonly ShirtArtworkPiece[]) {
  return (
    a.length === b.length &&
    a.every(({ pieceId, boundsMm: p }, i) => {
      const q = b[i].boundsMm;
      return (
        pieceId === b[i].pieceId &&
        p.minX === q.minX &&
        p.minY === q.minY &&
        p.maxX === q.maxX &&
        p.maxY === q.maxY
      );
    })
  );
}
export function useShirtArtwork(fixture: ShirtFixture, source: ShirtFixture = fixture) {
  const scope = artworkScope(fixture);
  const pieces = useMemo(() => getShirtArtworkPieces(fixture), [fixture]);
  const [charts, setCharts] = useState({ source, pieces });
  if (
    charts.source !== source ||
    (charts.pieces !== pieces && !samePrintCharts(charts.pieces, pieces))
  )
    setCharts({ source, pieces });
  const [snapshot, setSnapshot] = useState(() => initialSnapshot(scope));
  const current = useRef<{
    scope: string;
    write: (pieceId: string, file: File | null, placement?: ShirtPrintPlacement) => Promise<void>;
  } | null>(null);

  useEffect(() => {
    const rows = new Map(charts.pieces.map((piece) => [piece.pieceId, piece]));
    const images = new Map<string, ShirtArtworkImage>();
    let alive = true;
    let status: Status = 'loading';
    const publish = (next: Status, error: string | null = null) => {
      if (!alive) return;
      status = next;
      setSnapshot({ scope, status, images: new Map(images), error });
    };

    current.current = {
      scope,
      async write(pieceId, file, placement) {
        const piece = rows.get(pieceId);
        if (!piece || !alive || status !== 'ready') return;
        publish('saving');
        let replacement: ShirtArtworkImage | undefined;
        try {
          const previous = images.get(pieceId);
          if (file || (placement && previous)) {
            const record = {
              scope,
              pieceId,
              fileName: file?.name ?? previous!.fileName,
              blob: file ?? previous!.bytes,
              placement: placement ?? previous?.placement,
            };
            replacement = await loadImage(record, piece);
            if (!alive) return;
            await putPrint(record);
          } else {
            await transact('readwrite', (store) => store.delete([scope, pieceId]));
          }
          if (!alive) return;
          if (previous) disposeImage(previous);
          if (replacement) images.set(pieceId, replacement);
          else images.delete(pieceId);
          replacement = undefined;
          publish('ready');
        } catch (reason) {
          const message =
            reason instanceof Error && !(reason instanceof DOMException)
              ? reason.message
              : 'The print change could not be saved in this browser.';
          publish('ready', message);
        } finally {
          if (replacement) disposeImage(replacement);
        }
      },
    };

    publish('loading');
    void (async () => {
      try {
        const stored = await transact<StoredPrint[]>('readonly', (store) =>
          store.index('by-scope').getAll(scope),
        );
        let unreadable = false;
        for (const record of stored) {
          if (!alive) return;
          const piece = rows.get(record.pieceId);
          if (!piece) continue;
          try {
            const image = await loadImage(record, piece);
            if (alive) images.set(record.pieceId, image);
            else disposeImage(image);
          } catch {
            unreadable = true;
          }
        }
        publish('ready', unreadable ? 'A saved PNG could not be reopened. Upload it again.' : null);
      } catch {
        publish('unavailable', 'This browser could not open local print storage.');
      }
    })();

    return () => {
      alive = false;
      current.current = null;
      images.forEach(disposeImage);
    };
  }, [scope, charts]);

  const state = snapshot.scope === scope ? snapshot : initialSnapshot(scope);
  return {
    ...state,
    pieces,
    changePlacement(pieceId: string, placement: ShirtPrintPlacement) {
      const owner = current.current;
      if (owner?.scope === scope) return owner.write(pieceId, null, placement);
      return Promise.resolve();
    },
    changePrint(pieceId: string, file: File | null, placement?: ShirtPrintPlacement) {
      const owner = current.current;
      if (owner?.scope === scope) return owner.write(pieceId, file, placement);
      return Promise.resolve();
    },
  };
}

export type ShirtArtworkState = ReturnType<typeof useShirtArtwork>;
