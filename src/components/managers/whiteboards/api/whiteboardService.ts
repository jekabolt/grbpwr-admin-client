// whiteboardService is the single seam between the whiteboard UI and the backend
// (docs/kanban-tasks-plan.md §0). Its methods mirror the future AdminService RPCs one to one
// (CLAUDE.md → Backend → RPCs), so hooks and components never change when it is flipped.
//
// UNTIL THE BACKEND SHIPS it is backed by workspace IndexedDB with a localStorage fallback: one browser, one person, nothing shared.
// Switching to `adminService.*Whiteboard*` removes `setLocalActor` but keeps the signatures.
import { v4 as uuidv4 } from 'uuid';
import {
  WhiteboardConflict,
  WhiteboardNotFound,
  readAll,
  STORE_KEY,
  listRows,
  getRow,
  addRow,
  updateRow,
  loadDocument,
} from './board-store';
import { wsLocal } from 'lib/workspace/storage';
import type { BoardObject } from '../model/objects';
import {
  ListWhiteboardsFilter,
  UNTITLED,
  Whiteboard,
  WhiteboardInsert,
  WhiteboardDocument,
} from './types';

export { WhiteboardConflict, WhiteboardNotFound, hasSkippedBoards } from './board-store';
const useDb = () => typeof indexedDB !== 'undefined';

// The real RPCs read the author from the JWT. Locally the hook tells the adapter who is calling,
// once the account is known; before that the author is blank, and «mine» matches nothing.
let localActor = '';
export function setLocalActor(username: string) {
  localActor = username;
}

type StoredBoard = Whiteboard & Partial<WhiteboardDocument>;

// Only the list row leaves the store: the document stays behind for GetWhiteboardDocument.
function metadata(b: StoredBoard): Whiteboard {
  const { uuid, title, createdBy, createdAt, updatedBy, updatedAt, archivedAt } = b;
  return {
    uuid,
    title,
    objectCount: b.objects?.length ?? b.objectCount ?? 0,
    createdBy,
    createdAt,
    updatedBy,
    updatedAt,
    archivedAt,
  };
}

function writeAll(rows: StoredBoard[]) {
  try {
    wsLocal.setItem(STORE_KEY, JSON.stringify(rows));
  } catch (error) {
    if (
      (error instanceof Error || error instanceof DOMException) &&
      error.name === 'QuotaExceededError'
    ) {
      throw new Error(
        'Board storage is full in this browser. Free up space or try a smaller image.',
      );
    }
    throw error;
  }
}

function notFound(uuid: string): Error {
  return new WhiteboardNotFound(`whiteboard ${uuid} not found`);
}

const now = () => new Date().toISOString();

async function patch(uuid: string, change: (w: StoredBoard) => StoredBoard): Promise<StoredBoard> {
  if (useDb()) return updateRow(uuid, (row) => ({ ...change(row), revision: row.revision }));
  const rows = readAll();
  const i = rows.findIndex((w) => w.uuid === uuid);
  if (i < 0) throw notFound(uuid);
  rows[i] = change(rows[i]);
  writeAll(rows);
  return rows[i];
}

// Object edits and the revision increment commit together.

export const whiteboardService = {
  async GetWhiteboardDocument(uuid: string): Promise<WhiteboardDocument> {
    if (useDb()) return loadDocument(uuid);
    const row = readAll().find((w) => w.uuid === uuid);
    if (!row) throw notFound(uuid);
    return { objects: row.objects ?? [], revision: row.revision ?? 0 };
  },
  async SaveWhiteboardDocument(
    uuid: string,
    objects: BoardObject[],
    revision: number,
    previous?: BoardObject[],
  ) {
    if (useDb()) {
      const {
        revision: saved,
        updatedAt,
        updatedBy,
      } = await updateRow(
        uuid,
        (row) => ({ ...row, updatedAt: now(), updatedBy: localActor }),
        { objects, revision },
        previous,
      );
      return { revision: saved, updatedAt, updatedBy };
    }
    const saved = await patch(uuid, (row) => {
      if ((row.revision ?? 0) !== revision)
        throw new WhiteboardConflict(
          'Board changed in another tab. Save a copy to keep both versions.',
        );
      return { ...row, objects, revision: revision + 1, updatedAt: now(), updatedBy: localActor };
    });
    return { revision: saved.revision!, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
  },
  async ListWhiteboards(filter: ListWhiteboardsFilter = {}): Promise<Whiteboard[]> {
    const search = filter.search?.trim().toLowerCase() ?? '';
    return (useDb() ? await listRows() : readAll())
      .filter((w) => !!w.archivedAt === !!filter.archived)
      .filter((w) => !filter.createdBy || w.createdBy === filter.createdBy)
      .filter((w) => !search || (w.title || UNTITLED).toLowerCase().includes(search))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(metadata);
  },

  async GetWhiteboard(uuid: string): Promise<Whiteboard> {
    if (useDb()) return metadata(await getRow(uuid));
    const found = readAll().find((w) => w.uuid === uuid);
    if (!found) throw notFound(uuid);
    return metadata(found);
  },

  async AddWhiteboard(insert: WhiteboardInsert, initial?: BoardObject[]): Promise<Whiteboard> {
    const at = now();
    const row: Whiteboard = {
      uuid: uuidv4(),
      title: insert.title.trim(),
      createdBy: localActor,
      createdAt: at,
      updatedBy: localActor,
      updatedAt: at,
      archivedAt: '',
    };
    // Recovery copies must never leave an empty board behind on quota failure.
    const stored = initial ? { ...row, objects: initial, revision: 1 } : row;
    if (useDb()) await addRow(row, initial);
    else writeAll([stored, ...readAll()]);
    return metadata(stored);
  },

  async UpdateWhiteboard(uuid: string, insert: WhiteboardInsert): Promise<Whiteboard> {
    return metadata(
      await patch(uuid, (w) => ({
        ...w,
        title: insert.title.trim(),
        updatedBy: localActor,
        updatedAt: now(),
      })),
    );
  },

  async ArchiveWhiteboard(uuid: string, archived: boolean): Promise<Whiteboard> {
    return metadata(await patch(uuid, (w) => ({ ...w, archivedAt: archived ? now() : '' })));
  },

  async DeleteWhiteboard(uuid: string): Promise<void> {
    if (useDb()) {
      await updateRow(uuid, () => null);
      return;
    }
    const rows = readAll();
    if (!rows.some((w) => w.uuid === uuid)) throw notFound(uuid);
    writeAll(rows.filter((w) => w.uuid !== uuid));
  },
};
