import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createSessionCache } from 'api/session';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { LoginBlock } from 'components/login/login';
import ProtectedRoute from 'components/login/protectedRoute';
import { Archive } from 'components/managers/archive';
import { Archives } from 'components/managers/archives';
import { CustomerPage } from 'components/managers/customer-support';
import { Shipping } from 'components/managers/shipping';
import { accountsKeys } from 'components/managers/accounts/utils/hooks';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { LEGACY_PROTECTED_REDIRECTS, ROUTES, SECTION } from 'constants/routes';
import { ContextProvider } from 'context';
import { initObservability, observabilityEnabled, reportBoundaryError } from 'lib/observability';
import { startEarlyKeys } from 'lib/early-keys';
import { DictionaryProvider } from 'lib/providers/dictionary-provider';
import { recoverStaleBuild, registerStaleBuildProbe } from 'lib/stale-reload';
import {
  lazy,
  StrictMode,
  Suspense,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { TooltipProvider } from 'ui';
import { FileDropLayer } from 'components/managers/files/components/drop-overlay';
import { Layout } from 'components/shell/layout';
import { currentHost, titleForHost } from 'lib/host';
import { EntryGuard, FeatureGuard, WorkspaceProvider } from 'lib/workspace/provider';
import { SectionGuard } from 'lib/workspace/section-guard';
import './global.css';

// A deploy replaces every hashed chunk, so a tab that was already open asks for a file that is no
// longer there. vercel.json rewrites anything unmatched to /index.html, so the 404 comes back as
// HTML and the browser refuses it: "'text/html' is not a valid JavaScript MIME type". Nothing is
// broken — the tab is stale, and it only surfaces on a route that had not been visited yet, which
// is why it reads as "this page is broken" rather than "reload me".
//
// The error boundary could not fix it either: resetErrorBoundary re-renders and asks for the SAME
// dead URL, so "Try again" fails identically every time.
// Reload once to pick up the new manifest (lib/stale-reload.ts holds the stamp and why it is one).
// The constraint mirrors React.lazy's own (ComponentType<any>) rather than narrowing it: anything
// tighter is not assignable to what lazy() accepts, and narrowing here would only re-type the 44
// routes this wraps.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyRoute<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(() =>
    factory().catch((err) => {
      if (isStaleChunkError(err)) {
        const recovery = recoverStaleBuild();
        if (recovery !== 'none') {
          // Never resolves: either the reload takes over, or the current page stays mounted while
          // the user decides when it is safe to use the warning's explicit reload action.
          return new Promise<{ default: T }>(() => {});
        }
      }
      throw err;
    }),
  );
}

// The same failure is worded differently by every engine, and none of them use an error code.
function isStaleChunkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /dynamically imported module|MIME type|module script failed|Loading chunk|error loading/i.test(
    msg,
  );
}

// A fresh load of the new-note page: keys typed before its chunk arrives go into the note.
if (typeof window !== 'undefined' && window.location.pathname === ROUTES.fileNewNote) {
  startEarlyKeys();
}

// Lazy load routes for code splitting
const Hero = lazyRoute(() =>
  import('components/managers/hero/components').then((m) => ({ default: m.Hero })),
);
const EmailManager = lazyRoute(() =>
  import('components/managers/email/email-manager').then((m) => ({ default: m.EmailManager })),
);
const CampaignBuilder = lazyRoute(() =>
  import('components/managers/email/components').then((m) => ({ default: m.CampaignBuilder })),
);
const SegmentEditor = lazyRoute(() =>
  import('components/managers/email/components/segment-builder/segment-editor').then((m) => ({
    default: m.SegmentEditor,
  })),
);
const OrderDetails = lazyRoute(() =>
  import('components/managers/order/page').then((m) => ({ default: m.OrderDetails })),
);
const OrdersCatalog = lazyRoute(() =>
  import('components/managers/orders-catalog/page').then((m) => ({ default: m.OrdersCatalog })),
);
const CustomOrders = lazyRoute(() =>
  import('components/managers/custom-orders').then((m) => ({ default: m.CustomOrders })),
);
const Analitic = lazyRoute(() =>
  import('components/managers/page/index').then((m) => ({ default: m.Analitic })),
);
const Product = lazyRoute(() =>
  import('components/managers/product/page').then((m) => ({ default: m.Product })),
);
const ProductsCatalog = lazyRoute(() => import('components/managers/products-catalog/page'));
const Waitlist = lazyRoute(() =>
  import('components/managers/waitlist/page').then((m) => ({ default: m.Waitlist })),
);
const Promo = lazyRoute(() =>
  import('components/managers/promo').then((m) => ({ default: m.Promo })),
);
const Settings = lazyRoute(() =>
  import('components/managers/settings').then((m) => ({ default: m.Settings })),
);
const Dictionaries = lazyRoute(() =>
  import('components/managers/dictionaries/page').then((m) => ({ default: m.Dictionaries })),
);
const Members = lazyRoute(() =>
  import('components/managers/membership/members/page').then((m) => ({ default: m.Members })),
);
const MemberDetails = lazyRoute(() =>
  import('components/managers/membership/member-details/page').then((m) => ({
    default: m.MemberDetails,
  })),
);
const TierConfig = lazyRoute(() =>
  import('components/managers/membership/tier-config/page').then((m) => ({
    default: m.TierConfig,
  })),
);
const HackerManager = lazyRoute(() =>
  import('components/managers/membership/hacker/page').then((m) => ({ default: m.HackerManager })),
);
const TierAudit = lazyRoute(() =>
  import('components/managers/membership/audit/page').then((m) => ({ default: m.TierAudit })),
);
const Models = lazyRoute(() =>
  import('components/managers/models').then((m) => ({ default: m.Models })),
);
const Model = lazyRoute(() =>
  import('components/managers/model/page').then((m) => ({ default: m.Model })),
);
const ModelOpenReferencePreviewDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import('components/managers/model/components/model-open-reference-preview-dev-page').then(
        (m) => ({ default: m.ModelOpenReferencePreviewDevPage }),
      ),
    )
  : null;
const AssemblyCarrierDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import(
        'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/assembly-carrier-dev-page'
      ).then((m) => ({ default: m.AssemblyCarrierDevPage })),
    )
  : null;
const ModelFormPersonalizedPreviewDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import('components/managers/model/components/model-form-personalized-preview-dev-page').then(
        (m) => ({ default: m.ModelFormPersonalizedPreviewDevPage }),
      ),
    )
  : null;
const ModelMeasurementGuideCaptureDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import('components/managers/model/components/model-measurement-guide-capture-dev-page').then(
        (m) => ({ default: m.ModelMeasurementGuideCaptureDevPage }),
      ),
    )
  : null;
const ModelCreatePoseHandoffDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import('components/managers/model/components/model-create-pose-handoff-dev-page').then(
        (m) => ({ default: m.ModelCreatePoseHandoffDevPage }),
      ),
    )
  : null;
const ModelCardListDevPage = import.meta.env.DEV
  ? lazyRoute(() =>
      import('components/managers/models/components/model-card-list-dev-page').then((m) => ({
        default: m.ModelCardListDevPage,
      })),
    )
  : null;
const Fittings = lazyRoute(() =>
  import('components/managers/fittings').then((m) => ({ default: m.Fittings })),
);
const Fitting = lazyRoute(() =>
  import('components/managers/fitting/page').then((m) => ({ default: m.Fitting })),
);
const LekaloWorkbench = lazyRoute(() =>
  import('components/managers/lekalo/workbench').then((m) => ({ default: m.LekaloWorkbench })),
);
const TechCards = lazyRoute(() =>
  import('components/managers/tech-cards').then((m) => ({ default: m.TechCards })),
);
const TechCard = lazyRoute(() =>
  import('components/managers/tech-card/page').then((m) => ({ default: m.TechCard })),
);
const TechCardImport = lazyRoute(() =>
  import('components/managers/tech-card/import/page').then((m) => ({ default: m.TechCardImport })),
);
const TechCardPrint = lazyRoute(() =>
  import('components/managers/tech-card/print-page').then((m) => ({ default: m.TechCardPrint })),
);
const TechCardMarkerViewer = lazyRoute(() =>
  import('components/managers/tech-card/marker-viewer/page').then((m) => ({
    default: m.TechCardMarkerViewer,
  })),
);
const TechCardAssemblyPrint = lazyRoute(() =>
  import('components/managers/tech-card/assembly-print/page').then((m) => ({
    default: m.TechCardAssemblyPrint,
  })),
);
const TechCardCareLabelsRedirect = lazyRoute(() =>
  import('components/managers/tech-card/care-labels/redirect').then((m) => ({
    default: m.TechCardCareLabelsRedirect,
  })),
);
const OrderInvoicePrint = lazyRoute(() =>
  import('components/managers/order/invoice-page').then((m) => ({ default: m.OrderInvoicePrint })),
);
const Materials = lazyRoute(() =>
  import('components/managers/materials').then((m) => ({ default: m.Materials })),
);
const ProductionRuns = lazyRoute(() =>
  import('components/managers/production-runs').then((m) => ({ default: m.ProductionRuns })),
);
const ProductionRunDetail = lazyRoute(() =>
  import('components/managers/production-runs/detail-page').then((m) => ({
    default: m.ProductionRunDetail,
  })),
);
const RunPackPrint = lazyRoute(() =>
  import('components/managers/production-runs/print-page').then((m) => ({
    default: m.RunPackPrint,
  })),
);
const Accounts = lazyRoute(() =>
  import('components/managers/accounts').then((m) => ({ default: m.Accounts })),
);
// Прямым путём, а НЕ через баррель `components/managers/accounts`: баррель тянет `page.tsx`,
// а с ним таблицу аккаунтов и модалки прав. Профиль открыт любому вошедшему, и его чанк не
// должен содержать управление чужими учётками даже мёртвым кодом.
const MyProfile = lazyRoute(() =>
  import('components/managers/accounts/profile-page').then((m) => ({ default: m.MyProfile })),
);
const AiProviders = lazyRoute(() =>
  import('components/managers/ai-providers/page').then((m) => ({ default: m.AiProviders })),
);
// The one library (photos, videos, documents); a project board still renders the files page.
const FilesLibrary = lazyRoute(() => import('components/managers/library/page/library-page'));
const FileNote = lazyRoute(() => import('components/managers/files/note/note-page'));
const FileNewNote = lazyRoute(() => import('components/managers/files/note/new-note-page'));

const Tasks = lazyRoute(() =>
  import('components/managers/tasks').then((m) => ({ default: m.Tasks })),
);
const Opex = lazyRoute(() =>
  import('components/managers/opex/page').then((m) => ({ default: m.OpexPage })),
);
const AcctJournal = lazyRoute(() =>
  import('components/managers/accounting/journal/page').then((m) => ({
    default: m.AcctJournalPage,
  })),
);
const AcctAccounts = lazyRoute(() =>
  import('components/managers/accounting/accounts/page').then((m) => ({
    default: m.AcctAccountsPage,
  })),
);
const AcctReports = lazyRoute(() =>
  import('components/managers/accounting/reports/page').then((m) => ({
    default: m.AcctReportsPage,
  })),
);
const AcctBank = lazyRoute(() =>
  import('components/managers/accounting/bank/page').then((m) => ({
    default: m.AcctBankPage,
  })),
);
const AcctSubledgers = lazyRoute(() =>
  import('components/managers/accounting/subledgers/page').then((m) => ({
    default: m.AcctSubledgersPage,
  })),
);
const AcctPeriods = lazyRoute(() =>
  import('components/managers/accounting/periods/page').then((m) => ({
    default: m.AcctPeriodsPage,
  })),
);
const AcctEvents = lazyRoute(() =>
  import('components/managers/accounting/events/page').then((m) => ({
    default: m.AcctEventsPage,
  })),
);
const Employees = lazyRoute(() =>
  import('components/managers/employees').then((m) => ({ default: m.Employees })),
);
const Inbox = lazyRoute(() => import('components/managers/tasks/inbox/inbox-page'));
const TaskDetail = lazyRoute(() =>
  import('components/managers/tasks/task-detail/page').then((m) => ({ default: m.TaskDetail })),
);
const Fulfillment = lazyRoute(() =>
  import('components/managers/fulfillment').then((m) => ({ default: m.Fulfillment })),
);
const FulfillmentCardDetail = lazyRoute(() =>
  import('components/managers/fulfillment/card-detail/page').then((m) => ({
    default: m.FulfillmentCardDetail,
  })),
);
const PatternViewerPage = lazyRoute(() =>
  import('components/pattern-viewer/page').then((m) => ({ default: m.PatternViewerPage })),
);
const UiKitPage = lazyRoute(() =>
  import('components/ui-kit/page').then((m) => ({ default: m.UiKitPage })),
);
const RunPackViewerPage = lazyRoute(() =>
  import('components/run-pack-viewer/page').then((m) => ({ default: m.RunPackViewerPage })),
);
const FileShareViewerPage = lazyRoute(() =>
  import('components/file-share-viewer/page').then((m) => ({ default: m.FileShareViewerPage })),
);
const FolderShareViewerPage = lazyRoute(() =>
  import('components/file-share-viewer/folder-page').then((m) => ({
    default: m.FolderShareViewerPage,
  })),
);
// Стенд печати: обе бумаги на синтетических данных, без бэкенда и без логина. Существует потому,
// что между «код компилируется» и «компонент выполняется» лежит целый класс ошибок — печать уже
// роняли TDZ-ошибкой, которую пропустили и tsc, и четыре прохода ревью, а поймал бы один рендер.
// Лениво и только в дев-сборке: в прод-бандл фикстура не попадает.
const PrintSmokePage = lazyRoute(() =>
  import('components/managers/print/print-smoke').then((m) => ({ default: m.PrintSmokePage })),
);

// Lekalo hosts (design §4): the root host is only sign-up / log-in, the console host is the
// operator shell, a team host is this admin plus its own log-in, hand-off and invite pages.
const HOST = currentHost();
const HOST_KIND = HOST.kind;
document.title = titleForHost(HOST, document.title);
const RootApp = lazyRoute(() => import('components/auth/root-app'));
const ConsoleApp = lazyRoute(() => import('components/shell/console-layout'));
const ConsoleHome = lazyRoute(() => import('components/console/console-page'));
const WorkspacePage = lazyRoute(() => import('components/workspace/workspace-page'));
const ShopPage = lazyRoute(() => import('components/shop/shop-page'));
const MyWork = lazyRoute(() => import('components/home/my-work'));
const Handoff = lazyRoute(() =>
  import('components/auth/handoff').then((m) => ({ default: m.Handoff })),
);
const Welcome = lazyRoute(() => import('components/welcome/welcome-page'));
const Join = lazyRoute(() => import('components/auth/join').then((m) => ({ default: m.Join })));

// Configure QueryClient with best practices
const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 1000 * 60 * 5, // 5 minutes
        retry: 1,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 1,
      },
    },
  });
// one cache per signed-in person: another account or a sign-out gets a new, empty one and remounts the
// tree; a swapped token of the same person re-reads it in place
const sessionCache = createSessionCache(makeQueryClient, accountsKeys.current());

const SessionQueries = ({ children }: { children: ReactNode }) => {
  const { client, n } = useSyncExternalStore(sessionCache.subscribe, sessionCache.current);
  return (
    <QueryClientProvider key={n} client={client}>
      {children}
    </QueryClientProvider>
  );
};

// Error fallback component. A stale chunk gets its own wording and its own button: retrying the
// render asks for the same missing file, so "Try again" is the one thing that cannot work here.
const ErrorFallback = ({ error, resetErrorBoundary }: FallbackProps) => {
  const stale = isStaleChunkError(error);
  return (
    <div style={{ padding: '2rem', textAlign: 'center' }}>
      {/* Explicit size: this screen is inline-styled on purpose (it must render when everything
          else is broken), and the body is 12px — an unsized heading would come out as body copy. */}
      <h2 style={{ fontSize: '18px' }}>
        {stale ? 'This tab is running an old version' : 'Something went wrong'}
      </h2>
      <pre style={{ color: 'var(--color-error)', marginTop: '1rem' }}>
        {stale
          ? 'The app was updated while this tab was open. Reload to get the current version.'
          : error instanceof Error
            ? error.message
            : String(error)}
      </pre>
      <button
        onClick={stale ? () => window.location.reload() : resetErrorBoundary}
        style={{ marginTop: '1rem', padding: '0.5rem 1rem' }}
      >
        {stale ? 'Reload' : 'Try again'}
      </button>
    </div>
  );
};

// Loading fallback
const LoadingFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
    Loading...
  </div>
);

// The /main landing is analytics. Scoped accounts without analytics access are
// redirected to the first section they can open, instead of a permission error.
// A team host has no store analytics: its home is «my work» (the person's tasks, fittings, runs,
// files). The legacy grbpwr host keeps the analytics landing as it was.
const AnalyticsHome = () => {
  const { canRead, homeRoute, isLoading } = usePermissions();
  if (isLoading) return <LoadingFallback />;
  if (HOST_KIND === 'team') return <MyWork />;
  if (canRead(SECTION.analytics)) return <Analitic />;
  if (homeRoute && homeRoute !== ROUTES.main) return <Navigate to={homeRoute} replace />;
  return (
    <div style={{ padding: '2rem', textAlign: 'center' }}>
      No sections are available for your account. Ask a super admin to grant access.
    </div>
  );
};

const ProtectedLayout = () => (
  <ProtectedRoute>
    {/* Mounted inside the auth gate so the dictionary is fetched only once a
        valid token exists (after login), not at app boot before login. */}
    <DictionaryProvider>
      <WorkspaceProvider>
        <Layout>
          <Suspense fallback={<LoadingFallback />}>
            <EntryGuard>
              <FeatureGuard>
                <SectionGuard>
                  <Outlet />
                </SectionGuard>
              </FeatureGuard>
            </EntryGuard>
          </Suspense>
        </Layout>
      </WorkspaceProvider>
    </DictionaryProvider>
  </ProtectedRoute>
);

// Authed + dictionary, but WITHOUT the Layout chrome — for full-page surfaces like the
// printable tech pack that must render in clean normal flow.
const ProtectedBare = () => (
  <ProtectedRoute>
    <DictionaryProvider>
      <WorkspaceProvider>
        <Suspense fallback={<LoadingFallback />}>
          <EntryGuard>
            <FeatureGuard>
              <SectionGuard>
                <Outlet />
              </SectionGuard>
            </FeatureGuard>
          </EntryGuard>
        </Suspense>
      </WorkspaceProvider>
    </DictionaryProvider>
  </ProtectedRoute>
);

// The root and console hosts get their own route trees; team and legacy hosts keep the admin's.
const HostRoutes = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<LoadingFallback />}>
    {HOST_KIND === 'root' ? (
      <RootApp />
    ) : HOST_KIND === 'console' ? (
      <ConsoleApp home={<ConsoleHome />} />
    ) : (
      children
    )}
  </Suspense>
);

const container = document.getElementById('root');
if (!container) throw new Error('Root element not found');

const root = createRoot(container);

const app = (
  <StrictMode>
    <ErrorBoundary
      FallbackComponent={ErrorFallback}
      onError={reportBoundaryError}
      onReset={() => (window.location.href = '/')}
    >
      <ContextProvider>
        <SessionQueries>
          <BrowserRouter>
            {/* One drag placeholder for the whole app: screens register targets (lib/file-drop). */}
            <FileDropLayer />
            <HostRoutes>
              <Routes>
                <Route
                  path={ROUTES.login}
                  element={
                    HOST_KIND === 'team' ? (
                      <ProtectedRoute>
                        <Navigate to={ROUTES.main} replace />
                      </ProtectedRoute>
                    ) : (
                      <LoginBlock />
                    )
                  }
                />
                {HOST_KIND === 'team' && <Route path={ROUTES.handoff} element={<Handoff />} />}
                {HOST_KIND === 'team' && <Route path={ROUTES.join} element={<Join />} />}
                {/* Any other address on a team host (the site's `/login`, `/signup`, a stale link)
                    goes to the team's main page; signed out, the sign-in shows there. */}
                {HOST_KIND === 'team' && (
                  <Route path='*' element={<Navigate to={ROUTES.main} replace />} />
                )}
                <Route path='/' element={<ProtectedLayout />}>
                  {LEGACY_PROTECTED_REDIRECTS.map(({ from, to }) => (
                    <Route key={from} path={from} element={<Navigate to={to} replace />} />
                  ))}
                  {HOST_KIND === 'team' && (
                    <Route index element={<Navigate to={ROUTES.main} replace />} />
                  )}
                  <Route path={ROUTES.main} element={<AnalyticsHome />} />
                  {import.meta.env.DEV && AssemblyCarrierDevPage ? (
                    <Route path='/dev/assembly-carrier' element={<AssemblyCarrierDevPage />} />
                  ) : null}
                  {/* Media lives in the one library now: old links land on its pictures. */}
                  <Route
                    path={ROUTES.media}
                    element={<Navigate to={`${ROUTES.files}?kind=pictures,video`} replace />}
                  />
                  <Route path={ROUTES.singleProduct} element={<Product />} />
                  <Route path={ROUTES.product} element={<ProductsCatalog />} />
                  <Route path={ROUTES.waitlist} element={<Waitlist />} />
                  <Route path={ROUTES.addProduct} element={<Product />} />
                  <Route path={ROUTES.hero} element={<Hero />} />
                  <Route path={ROUTES.promo} element={<Promo />} />
                  <Route path={ROUTES.emailCampaign} element={<CampaignBuilder />} />
                  <Route path={ROUTES.emailCampaigns} element={<EmailManager />} />
                  <Route path={ROUTES.emailSegment} element={<SegmentEditor />} />
                  <Route
                    path={ROUTES.emailSegments}
                    element={<Navigate to={`${ROUTES.emailCampaigns}?tab=segments`} replace />}
                  />
                  <Route path={ROUTES.settings} element={<Settings />} />
                  <Route path={ROUTES.dictionaries} element={<Dictionaries />} />
                  <Route path={ROUTES.shipping} element={<Shipping />} />
                  {/* Super only: the page itself sends everyone else to /me (no route guard
                      exists; each page gates itself, as /accounts does). */}
                  <Route path={ROUTES.aiProviders} element={<AiProviders />} />
                  <Route path={ROUTES.orderDetails} element={<OrderDetails />} />
                  <Route path={ROUTES.customOrders} element={<CustomOrders />} />
                  <Route path={ROUTES.orders} element={<OrdersCatalog />} />
                  <Route path={ROUTES.fulfillmentCard} element={<FulfillmentCardDetail />} />
                  <Route path={ROUTES.fulfillment} element={<Fulfillment />} />
                  <Route path={ROUTES.singleArchive} element={<Archive />} />
                  <Route path={ROUTES.archives} element={<Archives />} />
                  <Route path={ROUTES.addArchive} element={<Archive />} />
                  <Route path={ROUTES.customerSupport} element={<CustomerPage />} />
                  <Route path={ROUTES.members} element={<Members />} />
                  <Route path={ROUTES.memberDetails} element={<MemberDetails />} />
                  <Route path={ROUTES.tierConfig} element={<TierConfig />} />
                  <Route path={ROUTES.hacker} element={<HackerManager />} />
                  <Route path={ROUTES.tierAudit} element={<TierAudit />} />
                  <Route path={ROUTES.models} element={<Models />} />
                  <Route path={ROUTES.addModel} element={<Model />} />
                  <Route path={ROUTES.singleModel} element={<Model />} />
                  <Route path={ROUTES.fittings} element={<Fittings />} />
                  <Route path={ROUTES.addFitting} element={<Fitting />} />
                  <Route path={ROUTES.singleFitting} element={<Fitting />} />
                  <Route path={ROUTES.lekalo} element={<LekaloWorkbench />} />
                  <Route path={ROUTES.techCards} element={<TechCards />} />
                  <Route path={ROUTES.addTechCard} element={<TechCard />} />
                  {/* Перед `singleTechCard` для читаемости; побеждает он не порядком, а
                      рангом статического сегмента (react-router сортирует маршруты сам). */}
                  <Route path={ROUTES.techCardImport} element={<TechCardImport />} />
                  <Route path={ROUTES.singleTechCard} element={<TechCard />} />
                  <Route path={ROUTES.materials} element={<Materials />} />
                  <Route path={ROUTES.productionRun} element={<ProductionRunDetail />} />
                  <Route path={ROUTES.productionRuns} element={<ProductionRuns />} />
                  <Route path={ROUTES.tasks} element={<Tasks />} />
                  {/* Один компонент на оба адреса: /files/:id — это тот же экран с открытой
                      карточкой поверх сетки, а не отдельная страница. */}
                  <Route path={ROUTES.files} element={<FilesLibrary />} />
                  {/* Topics, shared and projects left the UI (05.12): old links land on the
                      library. Static segments, so they never parse as `/files/:id`. */}
                  <Route
                    path={ROUTES.fileTopics}
                    element={<Navigate to={ROUTES.files} replace />}
                  />
                  <Route
                    path={ROUTES.filesShared}
                    element={<Navigate to={ROUTES.files} replace />}
                  />
                  <Route
                    path={ROUTES.filesProjects}
                    element={<Navigate to={ROUTES.files} replace />}
                  />
                  {/* Заметка объявлена раньше `/files/:id` для читаемости; порядок и здесь ни
                      на что не влияет — маршруты различаются длиной, а не рангом сегмента. */}
                  <Route path={ROUTES.fileNewNote} element={<FileNewNote />} />
                  <Route path={ROUTES.fileNote} element={<FileNote />} />
                  <Route path={ROUTES.file} element={<FilesLibrary />} />
                  <Route path={ROUTES.opex} element={<Opex />} />
                  {/* All accounting screens share one TooltipProvider (the design in
                      ui/components/tooltip.tsx): <Tooltip> is raw Radix and throws without a
                      provider ancestor, and one shared provider also shares hover timing. */}
                  <Route
                    element={
                      <TooltipProvider delayDuration={200} skipDelayDuration={150}>
                        <Outlet />
                      </TooltipProvider>
                    }
                  >
                    <Route path={ROUTES.accounting} element={<AcctJournal />} />
                    <Route path={ROUTES.accountingAccounts} element={<AcctAccounts />} />
                    <Route path={ROUTES.accountingReports} element={<AcctReports />} />
                    <Route path={ROUTES.accountingBank} element={<AcctBank />} />
                    <Route path={ROUTES.accountingSubledgers} element={<AcctSubledgers />} />
                    <Route path={ROUTES.accountingPeriods} element={<AcctPeriods />} />
                    <Route path={ROUTES.accountingEvents} element={<AcctEvents />} />
                  </Route>
                  <Route path={ROUTES.employees} element={<Employees />} />
                  <Route path={ROUTES.taskDetails} element={<TaskDetail />} />
                  <Route path={ROUTES.inbox} element={<Inbox />} />
                  <Route
                    path={ROUTES.accounts}
                    element={
                      HOST_KIND === 'team' ? (
                        <Navigate to={ROUTES.workspace} replace />
                      ) : (
                        <Accounts />
                      )
                    }
                  />
                  {/* Свой аккаунт открыт любому вошедшему и потому НЕ гейтится секцией —
                      в отличие от /accounts, который гейт закрывает и который уводит сюда
                      редиректом, когда accounts:read нет. */}
                  <Route path={ROUTES.me} element={<MyProfile />} />
                  {HOST_KIND === 'team' && (
                    <Route path={ROUTES.workspace} element={<WorkspacePage />} />
                  )}
                  {HOST_KIND === 'team' && <Route path={ROUTES.shop} element={<ShopPage />} />}
                  {HOST_KIND === 'team' && (
                    <Route
                      path={ROUTES.people}
                      element={<Navigate to={ROUTES.workspace} replace />}
                    />
                  )}
                </Route>
                {/* Layout-less protected route: a standalone page so the browser print
                    engine (Safari especially) renders the document in normal flow, with
                    no app chrome to isolate via fragile print CSS. */}
                <Route path='/' element={<ProtectedBare />}>
                  <Route path={ROUTES.welcome} element={<Welcome />} />
                  <Route path={ROUTES.techCardPrint} element={<TechCardPrint />} />
                  <Route path={ROUTES.techCardMarkerViewer} element={<TechCardMarkerViewer />} />
                  {/* Схема сборки на одном листе (420 / 841 мм): лист сам объявляет @page,
                      поэтому тоже голый маршрут — под Layout ему нечего делать. */}
                  <Route path={ROUTES.techCardAssemblyPrint} element={<TechCardAssemblyPrint />} />
                  {/* Старый адрес печати составников: печать теперь модал во вкладке labels. */}
                  <Route
                    path={ROUTES.techCardCareLabels}
                    element={<TechCardCareLabelsRedirect />}
                  />
                  {/* Наряд на партию — бумага ПРОГОНА, не стиля: тех-пак печатает устройство
                      изделия, наряд — тираж этой партии. Отсюда отдельный печатный роут. */}
                  <Route path={ROUTES.productionRunPrint} element={<RunPackPrint />} />
                  <Route path={ROUTES.orderInvoice} element={<OrderInvoicePrint />} />
                </Route>
                {/* PUBLIC pattern viewer — what a printed tech-pack QR opens on a factory
                    phone. Deliberately outside ProtectedRoute (no JWT), outside Layout (no
                    admin chrome) and outside DictionaryProvider (the dictionary is an authed
                    fetch; a page that needs it is not public). */}
                <Route path={ROUTES.patternViewer} element={<PatternViewerPage />} />
                {/* PUBLIC run-pack viewer — what a printed НАРЯД НА ПАРТИЮ QR opens on a cutting
                    floor phone. Same three exclusions as the pattern viewer above, for the same
                    reasons: no JWT, no admin chrome, no dictionary (all names ride in the
                    manifest). Its ?v= carries the run's lock version at print time, so the page
                    can tell the floor the paper in its hands is out of date. */}
                <Route path={ROUTES.runPackViewer} element={<RunPackViewerPage />} />
                {/* PUBLIC file-share landing — страница, которую открывает человек ВНЕ компании
                    по присланной ссылке. Те же три исключения, что у двух вьюеров выше, и по тем
                    же причинам: аккаунта у читателя нет (никакого JWT), навигация панели ему не
                    принадлежит (никакого Layout), словарь — авторизованный запрос (никакого
                    DictionaryProvider). Всё, что странице нужно, приезжает с публичного
                    `/api/f/{token}?mode=json`. */}
                <Route path={ROUTES.publicFile} element={<FileShareViewerPage />} />
                <Route path={ROUTES.publicFolder} element={<FolderShareViewerPage />} />
                {/* PUBLIC ui-kit: every primitive from 'ui' on one static page, no fetch, no JWT.
                    Public so the screenshot test (yarn test:ui-kit) opens it without a backend. */}
                <Route path={ROUTES.uiKit} element={<UiKitPage />} />
                {/* Стенд печати. DictionaryProvider свой: без токена он ничего не запрашивает и
                    отдаёт пустой словарь — ровно то состояние, в котором документ обязан
                    печататься, называя недостающее, а не падать. */}
                {import.meta.env.DEV && (
                  <Route
                    path='/__print-smoke'
                    element={
                      <DictionaryProvider>
                        <PrintSmokePage />
                      </DictionaryProvider>
                    }
                  />
                )}
                {import.meta.env.DEV && (
                  <Route
                    path='/__model-open-reference-preview-v1'
                    element={
                      ModelOpenReferencePreviewDevPage ? <ModelOpenReferencePreviewDevPage /> : null
                    }
                  />
                )}
                {import.meta.env.DEV && (
                  <Route
                    path='/__model-form-personalized-preview-v1'
                    element={
                      ModelFormPersonalizedPreviewDevPage ? (
                        <ModelFormPersonalizedPreviewDevPage />
                      ) : null
                    }
                  />
                )}
                {import.meta.env.DEV && (
                  <Route
                    path='/__model-measurement-guide-capture-v1'
                    element={
                      ModelMeasurementGuideCaptureDevPage ? (
                        <ModelMeasurementGuideCaptureDevPage />
                      ) : null
                    }
                  />
                )}
                {import.meta.env.DEV && (
                  <Route
                    path='/__model-create-pose-handoff-v1'
                    element={
                      ModelCreatePoseHandoffDevPage ? <ModelCreatePoseHandoffDevPage /> : null
                    }
                  />
                )}
                {import.meta.env.DEV && (
                  <Route
                    path='/__model-card-list-preview-v1'
                    element={ModelCardListDevPage ? <ModelCardListDevPage /> : null}
                  />
                )}
              </Routes>
            </HostRoutes>
          </BrowserRouter>
          <ReactQueryDevtools initialIsOpen={false} />
        </SessionQueries>
      </ContextProvider>
    </ErrorBoundary>
  </StrictMode>
);

// An already-open route can remain fully executable after a deploy and therefore never throw a
// chunk error. Check the entry hash only when the user returns to a production tab.
if (!import.meta.env.DEV) registerStaleBuildProbe();

// With a DSN, error reporting starts before the first render so a crash on boot is caught too.
// The wait is capped: a slow or blocked Sentry chunk must not hold the app back.
if (observabilityEnabled) {
  const cap = new Promise((resolve) => setTimeout(resolve, 3000));
  Promise.race([initObservability(), cap]).then(() => root.render(app));
} else {
  root.render(app);
}
