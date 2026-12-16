import { adminService } from 'api/api';
import type {
  FileTopic,
  common_ArchiveList,
  common_Fitting,
  common_Order,
  common_Colorway,
  common_ProductionRun,
  common_Sample,
  common_TechCardListItem,
} from 'api/proto-http/admin';
import { filesService } from 'components/managers/files/api/filesService';
import { ARCHIVED_WORD } from 'components/managers/files/components/topic-chips';
import { isProjectTopic } from 'components/managers/files/hooks/useFiles';
import { formatFittingDate, statusLabel } from 'components/managers/fittings/components/utils';
import { runStatusLabel } from 'components/managers/production-runs/components/options';
import { samplePurposeLabel } from 'components/managers/tech-card/components/sample-options';
import { EntityConfig, EntityOption } from '../components/entity-picker';
import { techCardName } from './tech-card-name';

// НИ ОДНОГО НОМЕРА ЗАПИСИ В ПОДПИСЯХ (правило владельца): вместо id — имя, а где имени нет,
// то, по чему вещь узнают (дата, статус, имя техкарты). Порядковый номер образца на карте —
// смысловой, он остаётся, но без «#».

// Maps the four typed task links to their real admin/frontend list + single-get
// RPCs. Tech cards and orders search server-side; products and archives have no
// server text search, so they load a recent page and filter in memory.

// ---- tech card (adminService.ListTechCards has a `name` search) -------------
function techCardOption(tc: common_TechCardListItem): EntityOption {
  return {
    value: tc.id ?? 0,
    label: [tc.styleNumber, tc.name].filter(Boolean).join(' · ') || 'tech card',
    sublabel: tc.brand || '',
  };
}

export const techCardConfig: EntityConfig = {
  kind: 'techcard',
  empty: 0,
  mode: 'server',
  searchPlaceholder: 'search tech cards by name / style…',
  emptyResult: 'no tech cards',
  load: async (q) => {
    const r = await adminService.ListTechCards({
      limit: 12,
      offset: undefined,
      orderFactor: undefined,
      stage: undefined,
      // фильтра коллекции у пикера сущностей нет — он ищет по имени
      collection: undefined,
      gender: undefined,
      brand: undefined,
      name: q || undefined,
      purpose: undefined,
      skuSeason: undefined,
      productId: undefined,
      categoryIds: undefined,
    });
    return (r.techCards ?? []).map(techCardOption);
  },
  resolve: async (value) => {
    const r: any = await adminService.GetTechCard({
      id: value as number,
      vatCountryCode: undefined,
      clothFormSizeId: undefined,
      clothFormModelId: undefined,
    });
    const h = r?.techCard?.techCard;
    if (!h) return null;
    return {
      value,
      label: [h.styleNumber, h.name].filter(Boolean).join(' · ') || 'tech card',
      sublabel: h.brand || '',
    };
  },
};

// ---- product (GetColorwaysPaged has no name search → client filter) ----------
function productName(p: common_Colorway): string {
  return p.display?.translations?.[0]?.name || p.slug || 'product';
}
function productOption(p: common_Colorway): EntityOption {
  return {
    value: p.id ?? 0,
    label: productName(p),
    sublabel: p.baseSku || p.slug || '',
    thumbnail: p.display?.thumbnail?.media?.thumbnail?.mediaUrl,
  };
}

export const productConfig: EntityConfig = {
  kind: 'product',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search products by name / sku…',
  emptyResult: 'no products',
  load: async () => {
    const r = await adminService.GetColorwaysPaged({
      limit: 100,
      offset: undefined,
      sortFactors: undefined,
      orderFactor: 'ORDER_FACTOR_DESC',
      filterConditions: undefined,
      statuses: undefined,
    });
    return (r.colorways ?? []).map(productOption);
  },
  resolve: async (value) => {
    const r: any = await adminService.GetColorwayByID({ colorwayId: value as number });
    const p: common_Colorway | undefined = r?.colorway?.colorway;
    return p ? productOption(p) : null;
  },
};

// ---- order (ListOrders searches by email / id / uuid) ----------------------
// У заказа нет имени: его узнают по покупателю и дню. Номер и uuid заказа — только в поиске.
export function orderName(o: common_Order): string {
  const buyer = [o.buyerFirstName, o.buyerLastName].filter(Boolean).join(' ') || o.buyerEmail;
  const day = o.placed ? formatFittingDate(o.placed) : '';
  return [buyer, day !== '—' ? day : ''].filter(Boolean).join(' · ') || 'order';
}
function orderOption(o: common_Order): EntityOption {
  return {
    value: o.uuid ?? '',
    label: orderName(o),
    sublabel: [o.totalPrice?.value, o.currency].filter(Boolean).join(' '),
  };
}

export const orderConfig: EntityConfig = {
  kind: 'order',
  empty: '',
  mode: 'server',
  searchPlaceholder: 'search orders by id / email / uuid…',
  emptyResult: 'no orders',
  load: async (q) => {
    const t = q.trim();
    const r = await adminService.ListOrders({
      status: undefined,
      paymentMethod: undefined,
      email: t.includes('@') ? t : undefined,
      orderId: /^\d+$/.test(t) ? Number(t) : undefined,
      orderUuid: t && !t.includes('@') && !/^\d+$/.test(t) ? t : undefined,
      limit: 12,
      offset: undefined,
      orderFactor: 'ORDER_FACTOR_DESC',
    });
    return (r.orders ?? []).map(orderOption);
  },
  resolve: async (value) => {
    const r = await adminService.ListOrders({
      status: undefined,
      paymentMethod: undefined,
      email: undefined,
      orderId: undefined,
      orderUuid: value as string,
      limit: 1,
      offset: undefined,
      orderFactor: 'ORDER_FACTOR_DESC',
    });
    const o = (r.orders ?? [])[0];
    return o ? orderOption(o) : { value, label: 'order', sublabel: '' };
  },
};

// ---- archive / timeline drop (adminService.GetArchivesPaged, no search) -----
// The task link is stored as TaskInsert.archiveId, and archiveConfig.resolve round-trips through
// adminService.GetArchiveByID({ id }) — so an option's `value` has to be the internal numeric id.
// Since the R3/R6 cutover the STOREFRONT list item (StorefrontArchiveList) no longer carries that
// id (only the public `code`), which made every option collapse to 0: the picker rendered duplicate
// keys and choosing a drop set archiveId 0, which link-editor reads as "unset", so the link could
// never be saved. Admin's own GetArchivesPaged returns common_ArchiveList WITH the id, so read the
// list from there. (hero/components/archive-picker.tsx has the identical gap against the storefront
// list and needs the same treatment.)
function archiveOption(a: common_ArchiveList): EntityOption {
  const id = a.id ?? 0;
  return {
    value: id,
    label: a.translations?.[0]?.heading || a.slug || 'drop',
    sublabel: a.tag || a.code || '',
    thumbnail: a.thumbnail?.media?.thumbnail?.mediaUrl,
  };
}

// ---- fitting / примерка (ListFittings has no text search → client filter) ---
// A fitting has no name field, so compose a label from its date + status; the
// client-side filter matches on that text (and the id sublabel).
function fittingOption(f: common_Fitting): EntityOption {
  const date = formatFittingDate(f.fitting?.fittingDate);
  return {
    value: f.id ?? 0,
    label: date && date !== '—' ? `fitting · ${date}` : 'fitting',
    sublabel: statusLabel(f.fitting?.status),
  };
}

export const fittingConfig: EntityConfig = {
  kind: 'fitting',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search fittings by date / status…',
  emptyResult: 'no fittings',
  load: async () => {
    const r = await adminService.ListFittings({
      limit: 100,
      offset: undefined,
      orderFactor: 'ORDER_FACTOR_DESC',
      productId: undefined,
      modelId: undefined,
      techCardId: undefined,
    });
    return (r.fittings ?? []).map(fittingOption);
  },
  resolve: async (value) => {
    const r = await adminService.GetFitting({ id: value as number });
    return r?.fitting ? fittingOption(r.fitting) : null;
  },
};

// ---- sample / образец (ListSamples across all styles — B-4) -----------------
// A sample has no name: label from its per-card number (meaningful, shown without «#») +
// purpose; the sublabel names its tech card.
function sampleTitle(s: common_Sample): string {
  const n = s.number ? `sample ${s.number}` : 'sample';
  return `${n} · ${samplePurposeLabel(s.sample?.purpose)}`;
}
async function sampleOption(s: common_Sample): Promise<EntityOption> {
  return {
    value: s.id ?? 0,
    label: sampleTitle(s),
    sublabel: await techCardName(s.sample?.techCardId),
  };
}

export const sampleConfig: EntityConfig = {
  kind: 'sample',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search samples by #/purpose…',
  emptyResult: 'no samples',
  load: async () => {
    const r = await adminService.ListSamples({
      limit: 100,
      offset: 0,
      orderFactor: 'ORDER_FACTOR_DESC',
      techCardId: 0,
      status: '',
      purpose: '',
    });
    return Promise.all((r.samples ?? []).map(sampleOption));
  },
  resolve: async (value) => {
    const r = await adminService.GetSample({ id: value as number });
    return r?.sample ? sampleOption(r.sample) : null;
  },
};

// ---- production run / партия (ListProductionRuns has no text search → client filter) ---
// A run has no name: label from its owning style + status.
async function runOption(r: common_ProductionRun): Promise<EntityOption> {
  const tc = await techCardName(r.run?.techCardId);
  return {
    value: r.id ?? 0,
    label: [tc || 'run', runStatusLabel(r.run?.status)].join(' · '),
    sublabel: '',
  };
}

export const runConfig: EntityConfig = {
  kind: 'run',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search runs by #/status…',
  emptyResult: 'no production runs',
  load: async () => {
    const r = await adminService.ListProductionRuns({
      techCardId: undefined,
      status: undefined,
      limit: 100,
      offset: undefined,
      staleDays: undefined,
      overdueOnly: undefined,
    });
    return Promise.all((r.runs ?? []).map(runOption));
  },
  resolve: async (value) => {
    const r = await adminService.GetProductionRun({ id: value as number });
    return r?.run ? runOption(r.run) : null;
  },
};

// ---- project / проект библиотеки файлов (0322) ------------------------------
// Тема с типом `project` — съёмка, лукбук, дроп. Своего списка у неё нет: словарь тем
// отдаётся целиком одним запросом, поэтому режим `client` — как у продуктов и партий.
function projectOption(t: FileTopic): EntityOption {
  const id = t.id ?? 0;
  return {
    value: id,
    label: t.name || 'project',
    // Число файлов — из ТОГО ЖЕ ответа, которым нарисован список: второго счёта тем же
    // вопросом раздел не заводит.
    sublabel: [t.filesCount ? `${t.filesCount} files` : '', t.archived ? ARCHIVED_WORD : '']
      .filter(Boolean)
      .join(' · '),
  };
}

export const projectConfig: EntityConfig = {
  kind: 'project',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search projects by name…',
  emptyResult: 'no projects',
  /**
   * ПИКЕР ПРЕДЛАГАЕТ ТОЛЬКО ЖИВЫЕ ПРОЕКТЫ — двумя разными отсевами, и оба несущие.
   *
   * АРХИВ снимается ЗАПРОСОМ (`listTopics(false)`): архив темы значит «работа закончена»,
   * и заводить с доски задачу на законченную съёмку — не тот жест, который предлагают
   * буднично. Путь к ней остаётся: страница самого проекта.
   *
   * ЯРЛЫК снимается УСЛОВИЕМ `isProjectTopic` — тем самым, что живёт в разделе файлов, а не
   * второй его копией: сервер отвечает `tasks can only be linked to a project topic`, и
   * предлагать в пикере жест, у которого один исход — отказ, нельзя.
   */
  load: async () => {
    const r = await filesService.listTopics(false);
    return (r.topics ?? []).filter(isProjectTopic).map(projectOption);
  },
  /**
   * РАЗРЕШЕНИЕ ИМЕНИ — СО СЛОВАРЁМ ЦЕЛИКОМ, ВКЛЮЧАЯ АРХИВ. Чип старой задачи обязан
   * называться именем и после того, как съёмку заархивировали: «project #17» на карточке,
   * которая вчера звалась «съёмка осень», читается как потерянная ссылка. Пометка архива
   * при этом стоит рядом — тем же словом, что на экране тем.
   */
  resolve: async (value) => {
    const r = await filesService.listTopics(true);
    const t = (r.topics ?? []).find((x) => Number(x.id) === Number(value));
    return t ? projectOption(t) : null;
  },
};

export const archiveConfig: EntityConfig = {
  kind: 'archive',
  empty: 0,
  mode: 'client',
  searchPlaceholder: 'search timeline drops…',
  emptyResult: 'no drops',
  load: async () => {
    const r = await adminService.GetArchivesPaged({
      limit: 100,
      offset: undefined,
      orderFactor: 'ORDER_FACTOR_DESC',
    });
    // A drop with no id cannot be linked (0 = unset) — drop it rather than offer a dead option.
    return (r.archives ?? []).filter((a) => !!a.id).map(archiveOption);
  },
  resolve: async (value) => {
    const r: any = await adminService.GetArchiveByID({ id: value as number });
    const a = r?.archive?.archiveList;
    if (!a) return null;
    return {
      value,
      label: a.translations?.[0]?.heading || a.slug || 'drop',
      sublabel: a.tag || '',
      thumbnail: a.thumbnail?.media?.thumbnail?.mediaUrl,
    };
  },
};
