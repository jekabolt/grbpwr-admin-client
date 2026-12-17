import type { AdminRef, LibraryItem } from 'api/proto-http/admin';

/** One person of «uploaded by»: the account (rich when the people list knows it) and its rows. */
export type Uploader = { ref: AdminRef; count: number };

/** A server facet row (`GetLibraryFacetsResponse.uploaders`). */
export type UploaderCount = { id: number; username: string; count: number };

function bare(id: number, username: string): AdminRef {
  return {
    id,
    username,
    specialties: undefined,
    isSuper: undefined,
    name: undefined,
    publicUsername: undefined,
    avatarUrl: undefined,
  };
}

/** The listed rows' uploaders, most rows first: the fallback when the server sends no facet. */
export function uploadersOfItems(items: LibraryItem[]): UploaderCount[] {
  const by = new Map<number, UploaderCount>();
  for (const row of items) {
    const id = row.uploadedById ?? 0;
    if (id <= 0) continue;
    const hit = by.get(id);
    if (hit) hit.count++;
    else by.set(id, { id, username: row.uploadedBy ?? '', count: 1 });
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.username.localeCompare(b.username));
}

/**
 * Everyone who uploaded at least one row, you first, then most rows first. The source is the
 * server (facet, else the listed rows), so the list stands even when the people list is empty; the
 * people list only adds names and avatars.
 */
export function uploaderList(
  counts: UploaderCount[],
  admins: AdminRef[],
  myName: string | undefined,
): { list: Uploader[]; me: AdminRef | undefined } {
  const known = new Map(admins.filter((a) => (a.id ?? 0) > 0).map((a) => [a.id ?? 0, a]));
  const list = counts
    .filter((c) => c.id > 0)
    .map((c) => ({ ref: known.get(c.id) ?? bare(c.id, c.username), count: c.count }));
  const mine = (a: AdminRef | undefined) => !!myName && a?.username === myName;
  const meRow = list.find((u) => mine(u.ref));
  const me = meRow?.ref ?? admins.find(mine);
  return { list: meRow ? [meRow, ...list.filter((u) => u !== meRow)] : list, me };
}
