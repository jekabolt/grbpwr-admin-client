import { wsLocal, workspaceDbName } from 'lib/workspace/storage';
import { changes } from '../model/changes';
import type { BoardObject } from '../model/objects';
import type { Whiteboard, WhiteboardDocument } from './types';
import { boardDb, transaction, stores } from './board-db';
import { splitImage } from './media';

type Row = Whiteboard & { revision: number };
type Legacy = Whiteboard & Partial<WhiteboardDocument>;
export class WhiteboardConflict extends Error {}
export const STORE_KEY = 'whiteboards:v1';
export function readAll(raw = wsLocal.getItem(STORE_KEY)): Legacy[] {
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
  )
    throw new Error('Stored whiteboards could not be read.');
  return parsed;
}
const range = (uuid: string) => IDBKeyRange.bound([uuid], [uuid, []]);
function writeItems(
  store: IDBObjectStore,
  media: IDBObjectStore,
  uuid: string,
  items: BoardObject[],
) {
  for (const item of items) store.put(splitImage(item, media), [uuid, item.id]);
}
function ids(items: BoardObject[]) {
  const order = items.map((o) => o.id);
  if (new Set(order).size !== order.length || order.some((id) => typeof id !== 'string'))
    throw new Error('Invalid whiteboard object ids');
  return order;
}

// Import v1 once. A failed quota check, duplicate id or interrupted upgrade
// leaves the original intact. Two tabs may attempt the same migration.
let imported: { name: string; ready: Promise<IDBDatabase> } | undefined;
async function migrate() {
  const db = await boardDb();
  const raw = wsLocal.getItem(STORE_KEY);
  if (raw === null) return db;
  const rows = readAll(raw);
  let exclusive = true;
  await transaction<void>(db, [...stores], 'readwrite', (store, done, fail) => {
    for (const { objects = [], revision = 0, ...row } of rows) {
      const req = store('boards').getKey(row.uuid);
      req.onsuccess = () => {
        // A tab on a previous release could have written a second copy.
        // Never discard its snapshot if this id already exists.
        if (req.result !== undefined) {
          exclusive = false;
          return;
        }
        try {
          store('boards').add({ ...row, revision, objectCount: objects.length }, row.uuid);
          store('order').add(ids(objects), row.uuid);
          writeItems(store('objects'), store('media'), row.uuid, objects);
        } catch (error) {
          fail(error);
        }
      };
    }
    done();
  });
  if (exclusive && wsLocal.getItem(STORE_KEY) === raw) {
    // Confirm each board and its full ordered object set before releasing v1.
    await transaction<void>(db, ['boards', 'objects', 'order'], 'readonly', (store, done, fail) => {
      for (const row of rows) {
        const meta = store('boards').get(row.uuid);
        const keys = store('order').get(row.uuid);
        const count = store('objects').count(range(row.uuid));
        count.onsuccess = () => {
          if (
            !meta.result ||
            keys.result?.length !== count.result ||
            count.result !== (row.objects?.length ?? 0)
          )
            fail(new Error('Whiteboard migration incomplete'));
        };
      }
      done();
    });
    if (wsLocal.getItem(STORE_KEY) === raw) wsLocal.removeItem(STORE_KEY);
  }
  return db;
}
async function database() {
  const name = workspaceDbName('whiteboards');
  if (!imported || imported.name !== name) {
    const ready = migrate();
    imported = { name, ready };
    void ready.catch(() => {
      if (imported?.ready === ready) imported = undefined;
    });
  }
  await imported.ready;
  return boardDb();
}

export async function listRows() {
  return transaction<Row[]>(await database(), ['boards'], 'readonly', (store, done) => {
    const req = store('boards').getAll();
    req.onsuccess = () => done(req.result);
  });
}
export async function getRow(uuid: string) {
  return transaction<Row>(await database(), ['boards'], 'readonly', (store, done, fail) => {
    const req = store('boards').get(uuid);
    req.onsuccess = () => (req.result ? done(req.result) : fail(new Error('Whiteboard not found')));
  });
}
export async function loadDocument(uuid: string): Promise<WhiteboardDocument> {
  const db = await database();
  const [row, order, items] = await transaction<[Row, string[], BoardObject[]]>(
    db,
    ['boards', 'objects', 'order'],
    'readonly',
    (store, done) => {
      const meta = store('boards').get(uuid),
        keys = store('order').get(uuid),
        objects = store('objects').getAll(range(uuid));
      objects.onsuccess = () => done([meta.result, keys.result, objects.result]);
    },
  );
  if (!row || !order || order.length !== items.length) throw new Error('Missing whiteboard data');
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    revision: row.revision,
    objects: order.map((id) => {
      const item = byId.get(id);
      if (!item) throw new Error('Missing whiteboard object');
      return item;
    }),
  };
}
export async function addRow(row: Whiteboard, initial?: BoardObject[]) {
  const db = await database();
  const objects = initial ?? [];
  return transaction<void>(db, [...stores], 'readwrite', (store, done) => {
    store('boards').add(
      { ...row, revision: initial ? 1 : 0, objectCount: objects.length },
      row.uuid,
    );
    store('order').add(ids(objects), row.uuid);
    writeItems(store('objects'), store('media'), row.uuid, objects);
    done();
  });
}

export async function updateRow(
  uuid: string,
  change: (row: Row) => Row | null,
  document?: WhiteboardDocument,
  previous?: BoardObject[],
) {
  const db = await database();
  const delta = document && previous ? changes(previous, document.objects) : undefined;
  return transaction<Row>(
    db,
    document ? [...stores] : ['boards', 'objects', 'order'],
    'readwrite',
    (store, done, fail) => {
      const rows = store('boards');
      const req = rows.get(uuid);
      req.onsuccess = () => {
        try {
          const row: Row = req.result;
          if (!row) throw new Error('Whiteboard not found');
          if (document && row.revision !== document.revision)
            throw new WhiteboardConflict(
              'Board changed in another tab. Save a copy to keep both versions.',
            );
          const next = change(row);
          if (!next) {
            rows.delete(uuid);
            store('objects').delete(range(uuid));
            store('order').delete(uuid);
            done(row);
            return;
          }
          if (document) {
            const objects = store('objects');
            if (!delta) objects.delete(range(uuid));
            else for (const id of delta.remove) objects.delete([uuid, id]);
            if (!delta || delta.order) store('order').put(ids(document.objects), uuid);
            writeItems(objects, store('media'), uuid, delta?.put ?? document.objects);
            next.revision++;
            next.objectCount = document.objects.length;
          }
          rows.put(next, uuid);
          done(next);
        } catch (error) {
          fail(error);
        }
      };
    },
  );
}
