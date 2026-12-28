// whiteboardService is the single seam between the whiteboard UI and the backend
// (docs/kanban-tasks-plan.md §0). Its methods mirror the future AdminService RPCs one to one
// (CLAUDE.md → Backend → RPCs), so hooks and components never change when it is flipped.
//
// UNTIL THE BACKEND SHIPS it is backed by localStorage: one browser, one person, nothing shared —
// the editor says so with its LOCAL pill. The flip replaces the bodies below with
// `adminService.*Whiteboard*` calls and deletes `setLocalActor`; the signatures stay.
import { wsLocal } from 'lib/workspace/storage';
import type { BoardObject } from '../model/objects';
import {
  ListWhiteboardsFilter,
  UNTITLED,
  Whiteboard,
  WhiteboardInsert,
  WhiteboardDocument,
} from './types';

const STORE_KEY = 'whiteboards:v1';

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
    objectCount: b.objects?.length ?? 0,
    createdBy,
    createdAt,
    updatedBy,
    updatedAt,
    archivedAt,
  };
}

function readAll(): StoredBoard[] {
  // A read error must not turn the next Add into a write over existing boards.
  const raw = wsLocal.getItem(STORE_KEY);
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    !parsed.every(
      (row) =>
        row &&
        typeof row.uuid === 'string' &&
        typeof row.updatedAt === 'string' &&
        (row.objects === undefined || Array.isArray(row.objects)),
    )
  ) {
    throw new Error('Stored whiteboards could not be read.');
  }
  return parsed;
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
  return new Error(`whiteboard ${uuid} not found`);
}

const now = () => new Date().toISOString();

function newUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function patch(uuid: string, change: (w: StoredBoard) => StoredBoard): StoredBoard {
  const rows = readAll();
  const i = rows.findIndex((w) => w.uuid === uuid);
  if (i < 0) throw notFound(uuid);
  rows[i] = change(rows[i]);
  writeAll(rows);
  return rows[i];
}

// Objects and their revision share a row with metadata so a gesture is one storage write.

export const whiteboardService = {
  async GetWhiteboardDocument(uuid: string): Promise<WhiteboardDocument> {
    const row = readAll().find((w) => w.uuid === uuid);
    if (!row) throw notFound(uuid);
    return { objects: row.objects ?? [], revision: row.revision ?? 0 };
  },
  async SaveWhiteboardDocument(uuid: string, objects: BoardObject[], revision: number) {
    const saved = patch(uuid, (row) => {
      if ((row.revision ?? 0) !== revision)
        throw new Error('Board changed in another tab. Reload to continue.');
      return { ...row, objects, revision: revision + 1, updatedAt: now(), updatedBy: localActor };
    });
    return { revision: saved.revision!, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
  },
  async ListWhiteboards(filter: ListWhiteboardsFilter = {}): Promise<Whiteboard[]> {
    const search = filter.search?.trim().toLowerCase() ?? '';
    return readAll()
      .filter((w) => !!w.archivedAt === !!filter.archived)
      .filter((w) => !filter.createdBy || w.createdBy === filter.createdBy)
      .filter((w) => !search || (w.title || UNTITLED).toLowerCase().includes(search))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(metadata);
  },

  async GetWhiteboard(uuid: string): Promise<Whiteboard> {
    const found = readAll().find((w) => w.uuid === uuid);
    if (!found) throw notFound(uuid);
    return metadata(found);
  },

  async AddWhiteboard(insert: WhiteboardInsert): Promise<Whiteboard> {
    const at = now();
    const row: Whiteboard = {
      uuid: newUuid(),
      title: insert.title.trim(),
      createdBy: localActor,
      createdAt: at,
      updatedBy: localActor,
      updatedAt: at,
      archivedAt: '',
    };
    writeAll([row, ...readAll()]);
    return row;
  },

  async UpdateWhiteboard(uuid: string, insert: WhiteboardInsert): Promise<Whiteboard> {
    return metadata(
      patch(uuid, (w) => ({
        ...w,
        title: insert.title.trim(),
        updatedBy: localActor,
        updatedAt: now(),
      })),
    );
  },

  async ArchiveWhiteboard(uuid: string, archived: boolean): Promise<Whiteboard> {
    return metadata(patch(uuid, (w) => ({ ...w, archivedAt: archived ? now() : '' })));
  },

  async DeleteWhiteboard(uuid: string): Promise<void> {
    const rows = readAll();
    if (!rows.some((w) => w.uuid === uuid)) throw notFound(uuid);
    writeAll(rows.filter((w) => w.uuid !== uuid));
  },
};
