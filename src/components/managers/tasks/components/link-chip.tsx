import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { filesService } from 'components/managers/files/api/filesService';
import { ARCHIVED_WORD } from 'components/managers/files/components/topic-chips';
import { formatFittingDate, statusLabel } from 'components/managers/fittings/components/utils';
import { runStatusLabel } from 'components/managers/production-runs/components/options';
import { samplePurposeLabel } from 'components/managers/tech-card/components/sample-options';
import { Link } from 'react-router-dom';
import { orderName } from '../utils/entity-configs';
import { TaskLink } from '../utils/links';
import { techCardName } from '../utils/tech-card-name';

// Best-effort resolution via the linked entity's real single-get RPC: a display name and,
// for samples, the authoritative deep link (the sample's OWN techCardId — the task's techcard
// picker is independent, so links.ts can only guess the owning style).
// Defensive: any shape mismatch or network error falls back to the kind word / static route.
// Never a record number in the label — the fallback is the kind word alone.
type ResolvedLink = { name: string | null; to?: string };

function useLinkName(link: TaskLink) {
  return useQuery({
    queryKey: ['tasks', 'link-name', link.kind, link.id || link.orderUuid],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<ResolvedLink> => {
      try {
        if (link.kind === 'techcard') {
          const r: any = await adminService.GetTechCard({
            id: link.id,
            vatCountryCode: undefined,
            clothFormSizeId: undefined,
            clothFormModelId: undefined,
          });
          return { name: r?.techCard?.techCard?.name || null };
        }
        if (link.kind === 'product') {
          const r: any = await adminService.GetColorwayByID({ colorwayId: link.id });
          return {
            name:
              r?.colorway?.colorway?.display?.translations?.[0]?.name ||
              r?.colorway?.colorway?.slug ||
              null,
          };
        }
        if (link.kind === 'archive') {
          const r: any = await adminService.GetArchiveByID({ id: link.id });
          return { name: r?.archive?.archiveList?.slug || null };
        }
        if (link.kind === 'fitting') {
          // No name field — compose date · status like the fitting card list.
          const r = await adminService.GetFitting({ id: link.id });
          const f = r?.fitting?.fitting;
          if (!f) return { name: null };
          const date = formatFittingDate(f.fittingDate);
          return { name: [date, statusLabel(f.status)].filter(Boolean).join(' · ') || null };
        }
        if (link.kind === 'sample') {
          // No name field — compose the per-card number + purpose, and rebuild the deep
          // link from the sample's own owning tech card.
          const r = await adminService.GetSample({ id: link.id });
          const s = r?.sample;
          if (!s) return { name: null };
          const tcId = s.sample?.techCardId;
          const card = await techCardName(tcId);
          return {
            name: [s.number || '', samplePurposeLabel(s.sample?.purpose), card]
              .filter(Boolean)
              .join(' · '),
            to: tcId ? `/tech-cards/${tcId}?tab=samples&sample=${link.id}` : undefined,
          };
        }
        if (link.kind === 'project') {
          // СЛОВАРЬ С АРХИВОМ: чип обязан звать съёмку по имени и после того, как её убрали
          // с глаз, иначе «project #17» читается как оборванная ссылка. Пометка архива —
          // тем же словом, что на экране тем.
          const r = await filesService.listTopics(true);
          const t = (r.topics ?? []).find((x) => Number(x.id) === link.id);
          if (!t?.name) return { name: null };
          return { name: t.archived ? `${t.name} · ${ARCHIVED_WORD}` : t.name };
        }
        if (link.kind === 'run') {
          // No name field — compose status + owning style.
          const r = await adminService.GetProductionRun({ id: link.id });
          const run = r?.run?.run;
          if (!run) return { name: null };
          const card = await techCardName(run.techCardId);
          return { name: [card, runStatusLabel(run.status)].filter(Boolean).join(' · ') };
        }
        if (link.kind === 'order' && link.orderUuid) {
          const r = await adminService.ListOrders({
            status: undefined,
            paymentMethod: undefined,
            email: undefined,
            orderId: undefined,
            orderUuid: link.orderUuid,
            limit: 1,
            offset: undefined,
            orderFactor: 'ORDER_FACTOR_DESC',
          });
          const o = (r.orders ?? [])[0];
          return { name: o ? orderName(o) : null };
        }
        return { name: null };
      } catch {
        return { name: null };
      }
    },
  });
}

const KIND_PREFIX: Record<TaskLink['kind'], string> = {
  techcard: 'tech card',
  product: 'product',
  order: 'order',
  archive: 'drop',
  fitting: 'fitting',
  sample: 'sample',
  run: 'run',
  project: 'project',
};

export function LinkChip({ link, onNavigate }: { link: TaskLink; onNavigate?: () => void }) {
  const { data, isPending } = useLinkName(link);
  // Пока имя едет — серая полоска вместо него, а не номер записи: id в интерфейсе не
  // показываем.
  const loading = isPending;
  const prefix = KIND_PREFIX[link.kind];
  const text = data?.name ? `${prefix}: ${data.name}` : loading ? prefix : link.label;
  // Same box metrics as Pill/Chip, but a real navigating anchor.
  return (
    <Link
      to={data?.to ?? link.to}
      onClick={onNavigate}
      title={text}
      className='inline-flex min-h-11 max-w-full items-center truncate border border-borderColor px-2 py-px text-micro uppercase tracking-pill text-labelColor transition-colors hover:bg-textColor hover:text-bgColor sm:[@media(pointer:fine)]:min-h-0'
    >
      {loading ? (
        <>
          {prefix}:
          <span aria-hidden className='ml-1 inline-block h-[0.8em] w-12 bg-hairline' />
        </>
      ) : (
        text
      )}
    </Link>
  );
}
