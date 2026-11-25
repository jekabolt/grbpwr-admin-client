import { FEATURE, type FeatureKey } from 'lib/workspace/features';
import { isWorkspaceAddress } from './workspace-slug';
export { GRANDFATHERED_WORKSPACES, isWorkspaceSlug } from './workspace-slug';

export const BASE_PATH = process.env.NODE_ENV === 'production' ? '/grbpwr-admin-client' : '';

/**
 * Paths owned by the one-origin app outside a workspace. Keep this manifest complete: the route
 * classifier consults it before treating a slug-shaped first segment as a workspace.
 */
export const GLOBAL_ROUTES = {
  home: '/',
  overview: '/overview',
  pricing: '/pricing',
  pricingPlan: '/pricing/:plan',
  help: '/help',
  ourStory: '/our-story',
  signup: '/signup',
  login: '/login',
  newWorkspace: '/new',
  invite: '/invite/:slug',
  oauthReturn: '/auth/oauth',
  legacyEnter: '/auth/enter',
  confirm: '/confirm',
  reset: '/reset',
  restore: '/restore',
  terms: '/terms',
  privacy: '/privacy',
  patternViewer: '/p/:token',
  runPackViewer: '/r/:token',
  publicFile: '/f/:token',
  publicFolder: '/fd/:token',
  uiKit: '/ui-kit',
  dev: '/dev/*',
  internalDev: '/__*',
  assets: '/assets/*',
  api: '/api/*',
  source: '/src/*',
  mediaProxy: '/media-proxy',
  favicon: '/favicon.ico',
  faviconSvg: '/favico.svg',
} as const;

export const GLOBAL_ROUTE_MANIFEST: readonly string[] = Object.values(GLOBAL_ROUTES);

export const GLOBAL_DEV_ROUTES = {
  assemblyCarrier: '/dev/assembly-carrier',
  printSmoke: '/__print-smoke',
  modelOpenReference: '/__model-open-reference-preview-v1',
  modelFormPersonalized: '/__model-form-personalized-preview-v1',
  modelMeasurementGuide: '/__model-measurement-guide-capture-v1',
  modelPoseHandoff: '/__model-create-pose-handoff-v1',
  modelCardList: '/__model-card-list-preview-v1',
} as const;

export type RouteClassification =
  | { kind: 'global'; matched: boolean }
  | { kind: 'workspace'; slug: string; pathname: string; rest: string };

function pathOnly(value: string): string {
  const end = value.search(/[?#]/);
  return end < 0 ? value : value.slice(0, end);
}

function withoutTrailingSlash(pathname: string): string {
  return pathname === '/' ? pathname : pathname.replace(/\/+$/, '');
}

function matchesGlobalPath(pathname: string, pattern: string): boolean {
  const pathParts = pathname.split('/');
  const patternParts = pattern.split('/');
  for (let i = 0; i < patternParts.length; i++) {
    const expected = patternParts[i];
    const actual = pathParts[i];
    if (expected === '*') return true;
    if (expected.endsWith('*')) return actual?.startsWith(expected.slice(0, -1)) ?? false;
    if (expected.startsWith(':')) {
      if (!actual) return false;
      continue;
    }
    if (expected !== actual) return false;
  }
  return pathParts.length === patternParts.length;
}

/** Known global routes win; reserved first segments can only be grandfathered workspaces. */
export function classifyPathname(value: string): RouteClassification {
  const pathname = pathOnly(value) || '/';
  const matchPathname = withoutTrailingSlash(pathname) || '/';
  if (GLOBAL_ROUTE_MANIFEST.some((pattern) => matchesGlobalPath(matchPathname, pattern))) {
    return { kind: 'global', matched: true };
  }
  const parts = pathname.split('/');
  const slug = parts[0] === '' ? parts[1] ?? '' : parts[0];
  if (!isWorkspaceAddress(slug)) return { kind: 'global', matched: false };
  const offset = parts[0] === '' ? 2 : 1;
  const workspacePathname = `/${parts.slice(offset).join('/')}`;
  return {
    kind: 'workspace',
    slug,
    pathname: workspacePathname,
    rest: `${workspacePathname}${value.slice(pathname.length)}`,
  };
}

// A single navigation destination. `section` (from AdminService.ListAccountSections)
// gates the item against an account's RBAC permissions; when omitted the item is
// always shown. See usePermissions() for the gating rules.
export type NavItem = {
  label: string;
  route: string;
  // A list is any-of: the library item shows for an account with files OR media.
  section?: string | readonly string[];
  // Shown to super accounts only, whatever the section grants say. For screens the backend
  // gates on `is_super` itself (rbac SuperOnly) rather than on a section: a section key would
  // fail open for a scoped account and hand it a menu entry whose every read is refused.
  superOnly?: boolean;
  // The team switch the item lives under (design §8). Hidden when the team has it off; `core`
  // is never off. No workspace (a backend before teams) leaves every item on.
  feature?: FeatureKey | readonly FeatureKey[];
  // Not on a team host: the team's people live on `/workspace` there (wave «teams»).
  legacyOnly?: boolean;
};

// A labeled group of destinations. On desktop each group is a dropdown in the top
// bar; on mobile it renders as a titled section in the drawer.
export type NavGroup = {
  label: string;
  items: NavItem[];
};

// Canonical section keys used to gate admin-panel navigation against an account's
// RBAC permissions. Keys mirror the backend's ListAccountSections catalog; any key
// the backend does not publish simply fails open (item stays visible).
export const SECTION = {
  analytics: 'analytics',
  media: 'media',
  products: 'products',
  orders: 'orders',
  fulfillment: 'fulfillment',
  hero: 'hero',
  promo: 'promo',
  archive: 'archive',
  settings: 'settings',
  shipping: 'shipping',
  support: 'support',
  marketing: 'marketing',
  members: 'members',
  models: 'models',
  fittings: 'fittings',
  techCards: 'tech_cards',
  files: 'files',
  production: 'production',
  tasks: 'tasks',
  whiteboards: 'whiteboards',
  accounts: 'accounts',
  accounting: 'accounting',
  // Field-shaping section (NOT a screen gate): when an account lacks costing:read
  // the backend nulls out cost/margin fields across products, tech cards, metrics
  // and the dashboard. Deliberately absent from the nav arrays — there is no
  // "costing" page; canRead/canWrite(SECTION.costing) only tidy cost UI visibility.
  costing: 'costing',
} as const;

export type SectionKey = (typeof SECTION)[keyof typeof SECTION];

export enum ROUTES {
  login = '/',
  main = '/main',
  media = '/media-manager',
  addProduct = '/add-product',
  product = '/products',
  singleProduct = '/products/:id',
  hero = '/hero',
  addHero = '/add-hero',
  getHero = '/get-hero',
  promo = '/promo',
  getPromo = '/get-promo',
  emailCampaigns = '/email-campaigns',
  emailCampaign = '/email-campaigns/:id',
  emailSegments = '/email-segments',
  emailSegment = '/email-segments/:id',
  addArchive = '/add-archive',
  archives = '/archives',
  singleArchive = '/timeline/:handle',
  settings = '/settings',
  dictionaries = '/dictionaries',
  orders = '/orders',
  orderDetails = '/orders/:uuid',
  waitlist = '/waitlist',
  orderInvoice = '/orders/:uuid/invoice',
  fulfillment = '/fulfillment',
  fulfillmentCard = '/fulfillment/:uuid',
  customOrders = '/custom-orders',
  customerSupport = '/customer-support',
  shipping = '/shipping',
  members = '/members',
  memberDetails = '/members/:id',
  tierConfig = '/tier-config',
  hacker = '/hacker',
  tierAudit = '/tier-audit',
  models = '/models',
  addModel = '/add-model',
  singleModel = '/models/:id',
  fittings = '/fittings',
  addFitting = '/add-fitting',
  singleFitting = '/fittings/:id',
  lekalo = '/lekalo',
  techCards = '/tech-cards',
  addTechCard = '/add-tech-card',
  singleTechCard = '/tech-cards/:id',
  // ИМПОРТ КАРТЫ ИЗ АРХИВА. Статический сегмент рядом с `/tech-cards/:id` — и это безопасно:
  // react-router ранжирует статический сегмент ВЫШЕ динамического, поэтому `/tech-cards/import`
  // не съедается карточкой с id «import» (такого id и не бывает — id числовой).
  techCardImport = '/tech-cards/import',
  techCardPrint = '/tech-cards/:id/print',
  // READ-ONLY saved marker viewer. Protected like the print surfaces, but without Layout chrome:
  // the long fabric strip needs the full viewport and the printed marker QR opens this exact route.
  techCardMarkerViewer = '/tech-cards/:id/markers/:markerId/view',
  // ПЕЧАТЬ СХЕМЫ СБОРКИ — свой голый маршрут рядом с тех-паком: другой лист (420 / 841 мм, свой
  // @page), другая бумага. Выбор формы и силуэтов — в query (?form=route|map&shapes=on|off).
  techCardAssemblyPrint = '/tech-cards/:id/assembly-print',
  // СОСТАВНИКИ (care labels) → ZIP для печати ленты: своя голая страница рядом со схемой сборки —
  // превью четырёх сторон ленты в реальном масштабе, настройки печати/QR/количеств, дыры.
  techCardCareLabels = '/tech-cards/:id/care-labels',
  // PUBLIC pattern viewer — the page a printed tech-pack QR opens (no JWT, no dictionary).
  // Registered in src/index.tsx OUTSIDE ProtectedRoute/DictionaryProvider on purpose.
  patternViewer = '/p/:token',
  // PUBLIC run-pack viewer — the page a printed НАРЯД НА ПАРТИЮ QR opens (no JWT, no dictionary).
  // Registered in src/index.tsx OUTSIDE ProtectedRoute/Layout/DictionaryProvider, next to
  // patternViewer and for the same reasons. The QR also carries ?v={run lock version at print
  // time}, which the page compares against the live manifest to tell the floor its paper is stale.
  runPackViewer = '/r/:token',
  // PUBLIC file-share landing — адрес, который открывает человек ВНЕ компании: подрядчик,
  // типография, фотограф. Регистрируется в src/index.tsx ВНЕ ProtectedRoute/Layout/
  // DictionaryProvider рядом с двумя вьюерами выше и по тем же причинам: аккаунта у читателя нет,
  // навигация панели ему не принадлежит, а словарь — авторизованный запрос.
  //
  // Токен тот же, что в `/api/f/{token}` бэкенда (скоуп 'f'), и страница — приземление ПЕРЕД
  // байтами: имя, размер, тип и уже потом «скачать». Прямой адрес бэка тоже работает и отдаёт
  // файл сразу; отличие в том, что сюда можно прийти по мёртвой ссылке и прочитать об этом
  // фразу вместо голого 404 браузера.
  publicFile = '/f/:token',
  // Публичная страница папки по ссылке (`/api/fd/{token}`, скоуп 'd'): список всех файлов.
  publicFolder = '/fd/:token',
  // PUBLIC kit of every ui primitive: static, no data, no login (screenshot-tested).
  uiKit = '/ui-kit',
  materials = '/materials',
  productionRuns = '/production-runs',
  productionRun = '/production-runs/:id',
  // НАРЯД НА ПАРТИЮ — печатный документ ПРОГОНА, а не стиля. Тех-пак карты отвечает «как это
  // устроено», наряд — «сколько и из чего именно в ЭТОЙ партии»; поэтому у него свой роут на
  // прогоне, а не лист внутри /tech-cards/:id/print. Регистрируется в index.tsx под ProtectedBare
  // (без Layout) — по тем же причинам, что techCardPrint.
  productionRunPrint = '/production-runs/:id/print',
  tasks = '/tasks',
  taskDetails = '/tasks/:id',
  // What happened on my tasks: assigned, comments, mentions, closed blockers.
  inbox = '/inbox',
  whiteboards = '/whiteboards',
  whiteboard = '/whiteboards/:id',
  // Библиотека файлов. Карточка файла — отдельный адрес, а не состояние экрана: ссылку на
  // файл кидают в чат вместо самого файла, и именно этим команда узнаёт, что библиотека есть.
  files = '/files',
  // The teams launch linked the file library as `/library`. Keep that protected address alive:
  // an unauthenticated visit must reach the auth gate instead of missing the route tree entirely.
  library = '/library',
  // Словарь тем — отдельный экран, а не панель в библиотеке: в холсте чип по клику
  // ФИЛЬТРУЕТ, и правка имени там потребовала бы второго жеста на том же элементе.
  // Статический сегмент выигрывает у `/files/:id` по правилам ранжирования react-router,
  // поэтому «topics» никогда не разберётся как идентификатор файла.
  fileTopics = '/files/topics',
  // Витрина открытого — отдельный экран, а не фильтр холста. Холст отвечает на вопрос «где мой
  // файл», а этот — на вопрос, который иначе не задаст никто: что у нас сейчас лежит открытым
  // наружу. Тот же приём со статическим сегментом, что и у «topics»: он выигрывает у `/files/:id`
  // по рангу react-router, поэтому «shared» никогда не разберётся как идентификатор файла.
  filesShared = '/files/shared',
  // Индекс проектов — отдельный экран, а не ряд чипов. Тридцать проектов это место, где ряд
  // перестаёт работать и начинается список: он сортируется, ищется и заводит новый проект в
  // одно нажатие. Тот же приём со статическим сегментом, что у «topics» и «shared»: он
  // выигрывает у `/files/:id` по рангу react-router, поэтому «projects» никогда не разберётся
  // как идентификатор файла.
  filesProjects = '/files/projects',
  // A new note opens straight in the editor; the file is created on the first save.
  fileNewNote = '/files/new-note',
  file = '/files/:id',
  // Заметка — ОТДЕЛЬНЫЙ экран, а не режим карточки: она открывается чтением во всю ширину,
  // а карточка это модалка поверх сетки. Сегмент `note` стоит ПОСЛЕ `:id`, поэтому со
  // статическими «topics»/«shared» не спорит вовсе — те живут на месте самого `:id`.
  fileNote = '/files/:id/note',
  // Собранный адрес заметки живёт в `notePath` внизу этого файла — рядом с шаблоном, из
  // которого он собирается. Второй сборщик того же адреса заводить нельзя: ссылку на заметку
  // ставят и карточка, и плитка, и текст другой заметки, и разойдутся они молча.
  accounts = '/accounts',
  // «Мой профиль» — СВОЙ аккаунт, отдельным адресом от `/accounts`.
  //
  // Решение Р1: самоописание («чем я занимаюсь») человек правит сам, без прав на аккаунты.
  // Но пункт «accounts» в меню закрыт `SECTION.accounts`, поэтому аккаунт без accounts:read
  // не видел даже ссылки — и поле, ради которого заводился словарь специальностей, оставалось
  // пустым ровно так, как решение и предупреждало.
  //
  // Отдельный адрес, а не ветка внутри `/accounts`: экран профиля не импортирует ни список
  // аккаунтов, ни модалку прав, ни пикер разрешений, поэтому чужих учёток на нём нет не по
  // условию в разметке, а по составу чанка — условие можно случайно инвертировать правкой,
  // отсутствующий импорт нельзя. Плюс адрес значит одно и то же для всех и потому линкуется.
  //
  // Сознательно НЕ входит в NAV_GROUPS/ADMIN_GROUP: оттуда собирается `SIDE_BAR_ITEMS`, а по
  // нему `usePermissions().homeRoute` выбирает посадочную страницу — пункт без секции стоял бы
  // первым и приземлял бы каждый ограниченный аккаунт на профиль вместо его рабочего раздела.
  me = '/me',
  opex = '/opex',
  accounting = '/accounting',
  accountingAccounts = '/accounting/accounts',
  accountingReports = '/accounting/reports',
  accountingBank = '/accounting/bank',
  accountingSubledgers = '/accounting/subledgers',
  accountingPeriods = '/accounting/periods',
  accountingEvents = '/accounting/events',
  employees = '/employees',
  // Old address of the team's people; redirects to `/workspace`.
  people = '/people',
  // The team's brand and people (wave «teams»). On team hosts only.
  workspace = '/workspace',
  // The team's own shop: on/off, domain, payments, mail (lane X18). On team hosts only.
  shop = '/shop',
  // lekalo hosts: the root sheet and the team host's own entry points (design §5).
  signIn = '/login',
  confirm = '/confirm',
  reset = '/reset',
  handoff = '/auth',
  join = '/join',
  welcome = '/welcome',
}

// The workspace inbox is a view of /main. Keep /inbox for direct links and legacy hosts.
export const HOME_INBOX_HASH = '#inbox';
export const HOME_INBOX = ROUTES.main + HOME_INBOX_HASH;

/** Protected old addresses: registered under the same auth gate as their destinations. */
export const LEGACY_PROTECTED_REDIRECTS = [{ from: ROUTES.library, to: ROUTES.files }] as const;

// Primary navigation, grouped by domain. Desktop renders each group as a top-bar
// dropdown; mobile renders each as a titled drawer section. This is the single
// source of truth — desktop and mobile can no longer drift apart.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'operations',
    items: [
      {
        label: 'analytics',
        route: ROUTES.main,
        section: SECTION.analytics,
        feature: FEATURE.analytics,
      },
      { label: 'opex', route: ROUTES.opex, section: SECTION.analytics, feature: FEATURE.analytics },
      {
        label: 'employees',
        route: ROUTES.employees,
        section: SECTION.analytics,
        feature: FEATURE.analytics,
      },
      {
        label: 'accounting',
        route: ROUTES.accounting,
        section: SECTION.accounting,
        feature: FEATURE.accounting,
      },
      { label: 'orders', route: ROUTES.orders, section: SECTION.orders, feature: FEATURE.orders },
      {
        label: 'fulfillment',
        route: ROUTES.fulfillment,
        section: SECTION.fulfillment,
        feature: FEATURE.fulfillment,
      },
      { label: 'tasks', route: ROUTES.tasks, section: SECTION.tasks, feature: FEATURE.tasks },
      { label: 'whiteboards', route: ROUTES.whiteboards, section: SECTION.whiteboards },
      {
        label: 'library',
        route: ROUTES.files,
        section: [SECTION.files, SECTION.media],
        feature: [FEATURE.files, FEATURE.media],
      },
    ],
  },
  {
    label: 'catalog',
    items: [
      {
        label: 'products',
        route: ROUTES.product,
        section: SECTION.products,
        feature: FEATURE.products,
      },
      {
        label: 'waitlist',
        route: ROUTES.waitlist,
        section: SECTION.products,
        feature: FEATURE.products,
      },
      { label: 'hero', route: ROUTES.hero, section: SECTION.hero, feature: FEATURE.hero },
      { label: 'promo', route: ROUTES.promo, section: SECTION.promo, feature: FEATURE.promo },
      {
        label: 'email',
        route: ROUTES.emailCampaigns,
        section: SECTION.marketing,
        feature: FEATURE.emailCampaigns,
      },
      {
        label: 'timeline',
        route: ROUTES.archives,
        section: SECTION.archive,
        feature: FEATURE.archive,
      },
    ],
  },
  {
    label: 'production',
    items: [
      { label: 'models', route: ROUTES.models, section: SECTION.models, feature: FEATURE.models },
      {
        label: 'fittings',
        route: ROUTES.fittings,
        section: SECTION.fittings,
        feature: FEATURE.fittings,
      },
      {
        label: 'tech cards',
        route: ROUTES.techCards,
        section: SECTION.techCards,
        feature: FEATURE.techCards,
      },
      {
        label: 'materials',
        route: ROUTES.materials,
        section: SECTION.techCards,
        feature: FEATURE.materials,
      },
      {
        label: 'production',
        route: ROUTES.productionRuns,
        section: SECTION.production,
        feature: FEATURE.production,
      },
    ],
  },
  {
    label: 'members',
    items: [
      {
        label: 'members',
        route: ROUTES.members,
        section: SECTION.members,
        feature: FEATURE.membership,
      },
      {
        label: 'tier config',
        route: ROUTES.tierConfig,
        section: SECTION.members,
        feature: FEATURE.membership,
      },
      {
        label: 'tier audit',
        route: ROUTES.tierAudit,
        section: SECTION.members,
        feature: FEATURE.membership,
      },
      {
        label: 'hacker',
        route: ROUTES.hacker,
        section: SECTION.members,
        feature: FEATURE.membership,
      },
      {
        label: 'support',
        route: ROUTES.customerSupport,
        section: SECTION.support,
        feature: FEATURE.support,
      },
    ],
  },
];

// Admin cluster, surfaced to the right of the logo on desktop and as the final
// drawer section on mobile.
export const ADMIN_GROUP: NavGroup = {
  label: 'admin',
  items: [
    {
      label: 'settings',
      route: ROUTES.settings,
      section: SECTION.settings,
      feature: FEATURE.settings,
    },
    {
      label: 'shipping',
      route: ROUTES.shipping,
      section: SECTION.shipping,
      feature: FEATURE.settings,
    },
    {
      label: 'accounts',
      route: ROUTES.accounts,
      section: SECTION.accounts,
      feature: FEATURE.core,
      legacyOnly: true,
    },
    // No «ai providers» here: in teams mode the panel answers the operator console only (the
    // server refuses every team sign-in with console_only), so a team never draws it.
  ],
};

// Screens with an address and an access rule but no door: not in the menu, not in search, never
// a landing page. The route guards read them next to the nav items.
export const UNLISTED_ITEMS: NavItem[] = [
  {
    label: 'dictionaries',
    route: ROUTES.dictionaries,
    section: SECTION.settings,
    feature: FEATURE.core,
  },
];

// Flattened list of every destination, in nav order. Retained for RBAC landing-route
// resolution (usePermissions().homeRoute picks the first item an account can read).
export const SIDE_BAR_ITEMS: NavItem[] = [...NAV_GROUPS, ADMIN_GROUP].flatMap(
  (group) => group.items,
);

/**
 * Адрес экрана заметки. Собирается ИЗ `ROUTES.fileNote`, а не из второй такой же строки:
 * ссылку на заметку ставят карточка файла, плитка холста и текст другой заметки, и три
 * литерала разошлись бы при первой же правке шаблона, причём молча — маршрут остался бы
 * рабочим, а ссылки перестали бы вести куда обещано.
 */
export function notePath(id: number): string {
  return ROUTES.fileNote.replace(':id', String(id));
}

export function techCardMarkerViewerPath(techCardId: number, markerId: number): string {
  return ROUTES.techCardMarkerViewer
    .replace(':id', String(techCardId))
    .replace(':markerId', String(markerId));
}

// True when `pathname` is at `route` or nested beneath it (e.g. /products/42 is under
// /products). Used to highlight the active nav item and its parent group.
export function isActiveRoute(pathname: string, route: string): boolean {
  if (route === ROUTES.login) return pathname === ROUTES.login;
  return pathname === route || pathname.startsWith(`${route}/`);
}
