import { TaskInsert } from '../api/types';

export type LinkKind =
  | 'techcard'
  | 'product'
  | 'order'
  | 'archive'
  | 'fitting'
  | 'sample'
  | 'run'
  | 'project';

export interface TaskLink {
  kind: LinkKind;
  id: number; // entity id (0 for order, which is keyed by uuid)
  orderUuid?: string;
  label: string; // fallback: the kind word alone — never the record's number
  to: string; // in-app route to the linked entity
}

// Derives the set of typed links attached to a task and the admin route each
// deep-links to. The `label` is the id fallback; LinkChip resolves the real name
// via the entity's single-get RPC when available.
export function taskLinks(t: TaskInsert): TaskLink[] {
  const links: TaskLink[] = [];
  if (t.techCardId > 0)
    links.push({
      kind: 'techcard',
      id: t.techCardId,
      label: 'tech card',
      to: `/tech-cards/${t.techCardId}`,
    });
  if (t.productId > 0)
    links.push({
      kind: 'product',
      id: t.productId,
      label: 'product',
      to: `/products/${t.productId}`,
    });
  if (t.orderUuid)
    links.push({
      kind: 'order',
      id: 0,
      orderUuid: t.orderUuid,
      label: 'order',
      to: `/orders/${t.orderUuid}`,
    });
  // The timeline detail route needs heading+tag+id; without resolving them we
  // deep-link to the archive list.
  if (t.archiveId > 0)
    links.push({
      kind: 'archive',
      id: t.archiveId,
      label: 'drop',
      to: `/archives`,
    });
  if (t.fittingId > 0)
    links.push({
      kind: 'fitting',
      id: t.fittingId,
      label: 'fitting',
      to: `/fittings/${t.fittingId}`,
    });
  // A sample lives inside its tech card's samples tab. The task's techCardId is only a guess at
  // the owning style (the two pickers are independent) — LinkChip re-derives the true deep link
  // from the sample's own techCardId once GetSample resolves; this is the pre-resolution fallback.
  if (t.sampleId > 0)
    links.push({
      kind: 'sample',
      id: t.sampleId,
      label: 'sample',
      to:
        t.techCardId > 0
          ? `/tech-cards/${t.techCardId}?tab=samples&sample=${t.sampleId}`
          : `/tech-cards`,
    });
  if (t.productionRunId > 0)
    links.push({
      kind: 'run',
      id: t.productionRunId,
      label: 'run',
      to: `/production-runs/${t.productionRunId}`,
    });
  // ПРОЕКТ БИБЛИОТЕКИ — не свой роут, а РЕЖИМ холста файлов: `?project=N` уже живой, и
  // страница проекта появится под тем же адресом. Отдельного `/files/:id` заводить нечего.
  if (t.projectTopicId > 0)
    links.push({
      kind: 'project',
      id: t.projectTopicId,
      label: 'project',
      to: `/files?project=${t.projectTopicId}`,
    });
  return links;
}

export function taskLinkCount(t: TaskInsert): number {
  return (
    (t.techCardId > 0 ? 1 : 0) +
    (t.productId > 0 ? 1 : 0) +
    (t.orderUuid ? 1 : 0) +
    (t.archiveId > 0 ? 1 : 0) +
    (t.fittingId > 0 ? 1 : 0) +
    (t.sampleId > 0 ? 1 : 0) +
    (t.productionRunId > 0 ? 1 : 0) +
    (t.projectTopicId > 0 ? 1 : 0)
  );
}
