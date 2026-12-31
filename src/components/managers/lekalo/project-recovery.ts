import type { PatternProject } from 'api/proto-http/admin';
import type { ShirtProjectDocument } from './export-project';
import { archiveTransaction } from './grading/backup';
import {
  type PatternProjectService,
  getPatternProjectArchive,
  listPatternProjects,
  patternProjectSha256,
  SHIRT_PROJECT_FORMAT,
} from './project-store';

export type SaveCopy = {
  key: string;
  saved: number;
  name: string;
  size: string;
  projectId?: string;
  creationId?: string;
  version?: number;
  lock?: number;
  techCardId?: number;
};

// Keep rescue archives separate from the rotating five grading backups.
// The tab which sent the request can only remove its own exact pending ZIP.
function inAccount<T>(
  account: string,
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => () => T,
) {
  if (!account) throw Error('Account unavailable.');
  return archiveTransaction(mode, work, 'lekalo-saves-1-' + encodeURIComponent(account));
}
export function copyInfo(name: string, size: string, project?: PatternProject): SaveCopy {
  return {
    key: crypto.randomUUID(),
    saved: Date.now(),
    name,
    size,
    projectId: project?.id,
    version: project?.currentRevision,
    lock: project?.lockVersion,
    techCardId: project?.techCardId,
  };
}
export function listSaveCopies(account: string) {
  return inAccount(account, 'readonly', (tx) => {
    const rows: IDBRequest<SaveCopy[]> = tx.objectStore('projects').getAll();
    return () => rows.result.sort((a, b) => b.saved - a.saved);
  });
}
export async function keepSaveCopy(account: string, copy: SaveCopy, blob: Blob) {
  if (!blob.size || blob.size > 120 * 1024 * 1024) throw Error('Project exceeds the ZIP limit.');
  const bytes = await blob.arrayBuffer();
  return inAccount(account, 'readwrite', (tx) => {
    tx.objectStore('archives').add(bytes, copy.key);
    tx.objectStore('projects').add(copy);
    return () => undefined;
  });
}
export async function loadSaveCopy(account: string, key: string) {
  const bytes = await inAccount(account, 'readonly', (tx) => {
    const data: IDBRequest<ArrayBuffer | undefined> = tx.objectStore('archives').get(key);
    return () => data.result;
  });
  if (!bytes) throw Error('This copy is no longer available.');
  return new File([bytes], 'lekalo-local-copy.zip', { type: 'application/zip' });
}
export function forgetSaveCopy(account: string, key: string) {
  return inAccount(account, 'readwrite', (tx) => {
    tx.objectStore('archives').delete(key);
    tx.objectStore('projects').delete(key);
    return () => undefined;
  });
}

export type SaveAttempt = { copy: SaveCopy; blob: Blob; stored: boolean };
type Service = Pick<PatternProjectService, 'ListPatternProjects' | 'GetPatternProject'>;
type ServerRead = Awaited<ReturnType<typeof getPatternProjectArchive>>;
export type Receipt =
  | { state: 'saved' | 'match' | 'conflict' | 'unchanged'; server: ServerRead }
  | { state: 'unknown'; server?: undefined };

// A late receipt must agree with the exact request. Never select a project
// just by name or an existing document merely because it has the same ZIP.
export async function checkReceipt(
  service: Service,
  { copy, blob }: SaveAttempt,
): Promise<Receipt> {
  const digest = await patternProjectSha256(blob);
  let id = copy.projectId ?? copy.creationId;
  if (!id) {
    // Older backups have no creation key. A repeated page or a second
    // candidate is ambiguous even if the first page had exactly one match.
    const seen = new Set<string>();
    for (;;) {
      const rows = await listPatternProjects(service, { limit: 100, offset: seen.size });
      for (const p of rows) {
        if (!p.id || seen.has(p.id)) return { state: 'unknown' };
        seen.add(p.id);
        if (
          p.title !== copy.name ||
          p.payloadSha256 !== digest ||
          Number(p.payloadSize) !== blob.size ||
          Number(p.currentRevision) !== 1
        )
          continue;
        if (id) return { state: 'unknown' };
        id = p.id;
      }
      if (rows.length < 100) break;
    }
  }
  if (!id) return { state: 'unknown' };
  const server = await getPatternProjectArchive(service, id);
  const p = server.project;
  if (
    copy.projectId &&
    copy.lock != null &&
    copy.version != null &&
    Number(p.lockVersion) === Number(copy.lock) &&
    Number(p.currentRevision) === Number(copy.version)
  )
    return { state: 'unchanged', server };
  if (
    (!copy.projectId || (copy.lock != null && copy.version != null)) &&
    Number(p.lockVersion) === Number(copy.lock ?? 0) + 1 &&
    Number(p.currentRevision) === Number(copy.version ?? 0) + 1 &&
    Number(p.techCardId ?? 0) === Number(copy.techCardId ?? 0) &&
    p.title === copy.name &&
    p.format === SHIRT_PROJECT_FORMAT &&
    server.archive.size === blob.size &&
    (await patternProjectSha256(server.archive)) === digest
  )
    return { state: copy.projectId || copy.creationId ? 'saved' : 'match', server };
  return copy.projectId ? { state: 'conflict', server } : { state: 'unknown' };
}

export function changedPieces(local: ShirtProjectDocument, server: ShirtProjectDocument) {
  const describe = (doc: ShirtProjectDocument) => {
    const rows = new Map(
      doc.pieces.map((p) => [
        p.pieceId,
        JSON.stringify([
          p,
          doc.editable?.edits[p.pieceId],
          doc.patternMarks?.filter((m) => m.pieceId === p.pieceId),
          doc.editable?.geometry.grading?.sheets?.find((s) => s.pieceId === p.pieceId),
        ]),
      ]),
    );
    return rows;
  };
  const a = describe(local),
    b = describe(server);
  const names = new Map(
    [...server.pieces, ...local.pieces].map((p) => [p.pieceId, p.displayName || p.pieceId]),
  );
  return [...names].filter(([key]) => a.get(key) !== b.get(key)).map(([, name]) => name);
}
