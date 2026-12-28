import { DocumentPreview } from '../print/document-preview';
import { PrintDegradedNotice } from 'components/managers/print/degraded-notice';
import {
  buildPrintScope,
  parsePrintQuery,
  type PrintOrient,
} from 'components/managers/print/scope';
import {
  useProductionRun,
  useRunCutPlan,
} from 'components/managers/production-runs/components/useProductionRuns';
import { depStatus, usePrintReady, type PrintDep } from 'components/managers/print/use-print-ready';
import { usePaperBrandDep } from 'lib/workspace/paper-brand-context';
import { useTechCardRelease } from 'components/managers/tech-card/components/useSamples';
import { wireInt } from 'components/managers/tech-card/components/schema';
import {
  useOpenFindingCount,
  useTechCardPrint,
} from 'components/managers/tech-cards/components/useTechCardQuery';
import { ROUTES } from 'constants/routes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  BackLink,
  Button,
  Pill,
  Select,
  Text,
  ViewSwitch,
  type ViewSwitchOption,
  Loader,
} from 'ui';
import { TechPackDocument } from './components/tech-pack-document';
import { useStyleAssembly } from './components/useAssemblyPacking';
import { useDesignBand } from './components/design/use-design-band';
import { TechpackDocument } from './techpack/document';
import { gapsToClientFindings } from './techpack/gap-findings';
import type { Gap } from './techpack/gaps';
import { createPdfT, htmlLang, parsePdfLang, PDF_LANGS, PdfLangProvider } from './techpack/i18n';
import { PDF_FONTS_CSS, usePdfFonts } from './techpack/i18n/pdf-fonts';
import { useOwnTranslation } from './techpack/i18n/use-own-translation';
import { withStudioFlats } from './techpack/studio-flats';

// This page renders OUTSIDE the app Layout (see ProtectedBare in index.tsx), so the tech
// pack is plain top-level content in normal flow. Printing then needs no isolation tricks
// (no portal / absolute / #root hiding — those print blank in Safari): we just hide the
// toolbar and let the document paginate. The doc's own max-width/padding is dropped in
// print so it fills the @page content box.
// @page (размер, поля и margin boxes колонтитула) объявлен ОДИН раз — в print/page-furniture.tsx,
// который рендерит сам документ. Два объявления @page в одном документе разрешались бы порядком
// подключения, а не смыслом.
const PRINT_CSS = `
@media print {
  html, body { background: #fff !important; }
  .techpack-toolbar { display: none !important; }
  .techpack-doc { border: 0 !important; box-shadow: none !important; }
  .techpack-doc > * { max-width: none !important; margin: 0 !important; padding: 0 !important; }
  .techpack-page { max-width: none !important; padding: 0 !important; gap: 0 !important; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

const ORIENT_OPTIONS: readonly ViewSwitchOption<PrintOrient>[] = [
  { value: 'land', label: 'landscape' },
  { value: 'port', label: 'portrait' },
];

export function TechCardPrint() {
  const { id } = useParams<{ id: string }>();
  const numId = id ? parseInt(id, 10) : undefined;
  // Скоуп печати приезжает query-параметрами: ?run=&colorway=&sizes=&profile=&booklets=&release=.
  // Без них печать неотличима от прежней — это осознанное свойство, а не переходный период:
  // внутренний тех-пак обо всём сразу остаётся валидным документом.
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parsePrintQuery(searchParams), [searchParams.toString()]);
  // The v6 document only implements paper orientation and release snapshots. Any URL carrying a
  // narrower print scope must stay on the classic document until v6 can apply that scope to every
  // section; silently ignoring even an empty/invalid filter would print a broader pack than asked.
  const hasClassicOnlyScope = ['profile', 'colorway', 'sizes', 'booklets', 'run'].some((name) =>
    searchParams.has(name),
  );
  const classic = searchParams.get('layout') === 'classic' || hasClassicOnlyScope;
  const lang = useMemo(() => parsePdfLang(searchParams), [searchParams.toString()]);
  const t = useMemo(() => createPdfT(lang), [lang]);
  // Ориентация живёт в адресе (?orient=land), как и весь скоуп: ссылка на печать воспроизводит
  // лист целиком. Книжная — умолчание, параметр для неё снимается.
  const setOrient = useCallback(
    (next: PrintOrient) => {
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          if (next === 'land') sp.set('orient', 'land');
          else sp.delete('orient');
          return sp;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const setLang = useCallback(
    (next: string) => {
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          if (next === 'en') sp.delete('lang');
          else sp.set('lang', next);
          return sp;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  // `?sheet=N` больше не читается и не разбирается. Он приходил от кнопки печати ВЕРСИИ листа в
  // ARTIFACTS, и всё, что бумага с ним делала, — печатала плашку «просили версию N, а напечатан
  // текущий документ». Версии снесены целиком, вместе с бэкендом: кнопки, которая ставила этот
  // параметр, не существует, номера версии не существует, и разбирать нечего. Незнакомый параметр
  // в адресе просто игнорируется — как и любой другой, которого печать не знает.
  // useTechCardPrint, not useTechCard: печать also needs the response-level pattern_viewer_token
  // (the per-scope QR codes of the patterns section), which the editor's hook deliberately drops.
  const { data: printData, isLoading, isError } = useTechCardPrint(numId);
  const techCard = printData?.techCard;
  // #71 root cause: the on-garment assembly bill (labels/tags) lives behind its own per-style
  // RPC — GetTechCard alone (above) never returns it, so the printed pack had nothing to render for
  // that section no matter what TechPackDocument did with the data. Fetch it here, alongside the
  // tech card, and hand it down.
  const {
    data: assemblyData,
    isLoading: assemblyLoading,
    isError: assemblyError,
  } = useStyleAssembly(numId ?? 0);

  // Прогон — только когда он запрошен. Скоуп на партию даёт документу тираж, размеры и
  // (в Ф5) ревизию, по которой партия кроится.
  const {
    data: runData,
    isLoading: runLoading,
    isError: runError,
  } = useProductionRun(query.runId, query.runId > 0);

  // Кат-лист партии: сколько панелей кроить по каждому размеру. Считает СЕРВЕР — тот же ответ
  // печатает наряд. Пересчитать «шт/изделие × тираж» на клиенте значило бы завести вторую
  // реализацию «сколько выкроить», и она разошлась бы с первой ровно в тот день, когда это
  // заметит цех.
  const {
    data: cutPlan,
    isLoading: cutPlanLoading,
    isError: cutPlanError,
  } = useRunCutPlan(query.runId, query.runId > 0);

  // РЕВИЗИЯ, ПО КОТОРОЙ ПЕЧАТАЕМ. Явный ?release= выигрывает у привязки прогона: первый —
  // осознанный выбор оператора, вторая — умолчание партии. Прогон, привязанный к релизу, обязан
  // печатать тот же снапшот, по которому сервер считает его кат-лист, иначе комплект в цех несёт
  // кат-лист одной ревизии и операции другой.
  const releaseId = query.releaseId || wireInt(runData?.run?.run?.releaseId);
  const {
    data: releaseData,
    isLoading: releaseLoading,
    isError: releaseError,
  } = useTechCardRelease(releaseId || undefined);
  // ПРИНАДЛЕЖНОСТЬ РЕЛИЗА ЭТОЙ КАРТЕ. `release_id` прогона и его `tech_card_id` — независимые
  // ссылки без кросс-чека на записи (бэковый cutspec это документирует и потому сверяет их сам,
  // деградируя на живую карту). Без сверки `/tech-cards/5/print?release=<релиз карты 77>` печатал
  // бы весь документ карты 77, но со сборкой и токеном выкроек карты 5 — химеру из двух стилей,
  // причём вьюер на неизвестный ключ группы молча открывает первую.
  const releaseForeign =
    !!releaseData?.release && wireInt(releaseData.release.techCardId) !== (numId ?? 0);
  const snapshot = releaseForeign ? undefined : releaseData?.snapshot;
  // Снапшот не прочитан — это ТРЕТЬЕ состояние, не «нет релиза» и не «есть». Печатаем живую
  // карту, но говорим об этом вслух: молчаливый фолбэк выдал бы её за замороженную ревизию.
  const snapshotBroken = !!releaseId && !snapshot && !releaseLoading;
  const design = useDesignBand(numId);
  const printCard = useMemo(
    () => snapshot ?? (techCard ? withStudioFlats(techCard, design.band) : undefined),
    [snapshot, techCard, design.band],
  );

  // OPEN FINDINGS ON PAPER — the same audit query as the card, counted the same way (seen ones
  // excluded). Only for the LIVE card: the audit reads the card as it is now, and a frozen
  // revision printed from a release is not what it describes. Client findings (the PDF gaps) join
  // this count through the hook's second argument.
  const [gaps, setGaps] = useState<Gap[]>([]);
  const gapFindings = useMemo(() => gapsToClientFindings(gaps), [gaps]);
  const audit = useOpenFindingCount(numId, gapFindings, !releaseId);
  const openFindings = releaseId ? 0 : audit.count;

  const scope = useMemo(() => {
    const card = printCard;
    if (!card) return undefined;
    return buildPrintScope({
      techCard: card,
      query,
      run: runData?.run,
      runPackToken: runData?.runPackToken,
      revision: snapshot
        ? { source: 'release', number: wireInt(releaseData?.release?.releaseNumber) }
        : { source: 'live' },
    });
  }, [printCard, snapshot, query, runData?.run, runData?.runPackToken, releaseData?.release]);

  // Статусы запросов, которые документ делает САМ (размерная таблица, материалы, релизы, модели,
  // медиа, словарь ухода). Гейт печати обязан их ждать — именно они рисуют прочерки вместо мерок
  // и пустую колонку цвета при раннем клике. Документ отдаёт их наверх одним колбэком; setState
  // из useState стабилен, поэтому цикла рендеров это не создаёт.
  const [docDeps, setDocDeps] = useState<PrintDep[]>([]);
  // Иероглифы листа на cn/ja/kr — свой шрифт, который грузится по выбору языка. Классика английская.
  const fontDep = usePdfFonts(classic ? 'en' : lang);
  // Свой текст карточки — на тот же язык, моделью; документ перемонтируется, когда перевод пришёл.
  const own = useOwnTranslation(classic ? 'en' : lang);
  const brandDep = usePaperBrandDep();

  const { ready, degraded } = usePrintReady([
    { label: 'tech card', status: depStatus(isLoading, isError) },
    ...(!snapshot
      ? [{ label: 'studio flats', status: depStatus(design.isLoading, !!design.error) }]
      : []),
    brandDep,
    { label: 'on-garment assembly', status: depStatus(assemblyLoading, assemblyError) },
    ...(!releaseId
      ? [{ label: 'construction audit', status: depStatus(audit.isLoading, audit.isError) }]
      : []),
    // Прогон попадает в гейт только когда он вообще запрошен: незапрошенный запрос вечно
    // «не загружается», и без этого условия кнопка ждала бы то, чего никто не звал.
    ...(query.runId > 0
      ? [{ label: 'production run', status: depStatus(runLoading, runError) }]
      : []),
    ...(releaseId
      ? [{ label: 'release snapshot', status: depStatus(releaseLoading, releaseError) }]
      : []),
    // Кат-лист НЕ обязателен: без него тех-пак остаётся документом стиля, а отсутствие
    // количеств лист называет вслух. Отказ в гейте — это degraded, а не блокировка.
    ...(query.runId > 0
      ? [{ label: 'cut list', status: depStatus(cutPlanLoading, cutPlanError) }]
      : []),
    ...docDeps,
    fontDep,
    own.dep,
  ]);

  // НАЗАД — один путь у двери «← back» и у Esc (O-65). Карточка открывает этот экран в той же
  // вкладке, поэтому назад — это шаг по истории: карточка возвращается тем адресом, каким её
  // оставили. Ключ 'default' значит, что вкладка началась прямо с печати (открыта отдельно или
  // адрес вставлен руками) — шагать внутри приложения некуда, и путь ведёт на карточку.
  // Один жест — один шаг: BrowserRouter меняет адрес внутри startTransition, и пока карточка
  // рисуется, этот экран ещё стоит и принимает щелчки и Esc — второй navigate(-1) увёл бы на два
  // шага назад.
  const navigate = useNavigate();
  const locationKey = useLocation().key;
  const leaving = useRef(false);
  const goBack = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (locationKey !== 'default') navigate(-1);
    else navigate(id ? `/tech-cards/${id}` : ROUTES.techCards);
  }, [id, locationKey, navigate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Не жест «назад»: Esc, который уже кто-то обработал; Esc набора через IME; автоповтор
      // зажатой клавиши — это не новое нажатие. В поле ввода Esc принадлежит полю.
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.repeat) return;
      const from = e.target as HTMLElement | null;
      if (from?.isContentEditable || from?.closest?.('input, textarea, select')) return;
      goBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goBack]);

  return (
    <div
      className={`mx-auto flex flex-col gap-4 p-4 pb-10 ${
        query.orient === 'land' ? 'max-w-[317mm]' : 'max-w-[230mm]'
      }${classic ? '' : ' techpack-page'}`}
    >
      <style>{PRINT_CSS + PDF_FONTS_CSS}</style>

      <div className='techpack-toolbar flex flex-wrap items-center justify-between gap-3 border-b border-borderColor pb-3'>
        <div className='flex items-center gap-3'>
          <>
            <BackLink
              to={id ? `/tech-cards/${id}` : ROUTES.techCards}
              title='back to the tech card · esc'
              onClick={(e: React.MouseEvent) => {
                // Ссылка остаётся ссылкой: щелчок с модификатором или средней кнопкой открывает
                // карточку по href, как прежде. Простой щелчок — тот же шаг назад, что и Esc.
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                goBack();
              }}
            />
          </>
          <Text variant='uppercase' size='large'>
            tech pack — pdf
          </Text>
        </div>
        <div className='flex min-w-0 flex-wrap items-center gap-2 max-md:w-full max-sm:[&>label]:flex-1 md:gap-3'>
          <ViewSwitch
            label='page orientation'
            value={query.orient}
            options={ORIENT_OPTIONS}
            onChange={setOrient}
          />
          {!classic && (
            <label className='flex items-center gap-2'>
              <span className='sr-only'>pdf language</span>
              <Select
                name='pdf-language'
                fullWidth
                value={lang}
                items={PDF_LANGS.map(({ code, name }) => ({ value: code, label: name }))}
                onValueChange={setLang}
                size='sm'
              />
            </label>
          )}
          <Text
            variant='label'
            size='small'
            className='order-last min-w-0 basis-full md:order-none md:flex-1 md:basis-52'
          >
            choose “save as PDF” as the destination · only Chrome prints the running head and page
            numbers
          </Text>
          <Button
            variant='main'
            size='lg'
            className='shrink-0 whitespace-nowrap uppercase max-md:grow'
            // Не «пришла ли карта», а «готов ли весь лист»: данные, шрифты и картинки. По
            // таймауту гейт отпускает кнопку сам и называет недостающее плашкой на бумаге.
            disabled={!techCard || !ready}
            onClick={() => window.print()}
          >
            save as pdf
          </Button>
          {/* Never blocks the print: the gaps are red on the paper too. */}
          {!releaseId && gaps.length > 0 && (
            <Pill tone='warn' title='pdf gaps'>{`${gaps.length} gaps`}</Pill>
          )}
        </div>
      </div>

      {isLoading ? (
        <Loader label='loading tech card…' />
      ) : isError || !techCard || !printCard ? (
        <div className='flex flex-col items-center gap-4 py-20'>
          <Text variant='inactive' className='uppercase'>
            tech card not found
          </Text>
          <BackLink to={ROUTES.techCards}>tech cards</BackLink>
        </div>
      ) : (
        <DocumentPreview landscape={query.orient === 'land'}>
          <div
            className={
              classic ? 'techpack-doc border border-borderColor shadow-sm' : 'techpack-doc'
            }
            lang={classic ? undefined : htmlLang(lang)}
            data-pdf-lang={classic ? undefined : lang}
          >
            {/* Обёртка не косметика: PRINT_CSS снимает padding с ПРЯМЫХ детей .techpack-doc, и
              плашка без неё напечаталась бы текстом впритык к рамке. */}
            {classic ? (
              <div className='px-8 pt-6'>
                <PrintDegradedNotice items={degraded} />
                {openFindings > 0 && (
                  <Text variant='uppercase' size='small' className='mb-4 break-inside-avoid'>
                    {openFindings} open {openFindings === 1 ? 'finding' : 'findings'}
                  </Text>
                )}
              </div>
            ) : (
              <PdfLangProvider lang={lang}>
                <div className='px-8 pt-6'>
                  {degraded.length > 0 && (
                    <p className='mb-4 break-inside-avoid border-2 border-black px-2 py-1.5 text-control font-semibold uppercase'>
                      {t('notices.degraded', {
                        items: degraded
                          .map((item) => t('common.generated', { text: item }))
                          .join(', '),
                      })}
                    </p>
                  )}
                </div>
              </PdfLangProvider>
            )}
            {/* ЗДЕСЬ СТОЯЛА ПЛАШКА «просили версию листа N, а напечатан текущий документ». Она была
              честным отказом ровно до тех пор, пока версии существовали: в цех мог уйти лист с
              номером версии на нём и другим содержимым внутри. Версий больше нет — расходиться
              стало не с чем, и плашка снялась вместе с параметром, который её вызывал. */}
            {scope?.colorwayMissing || scope?.runMissing ? (
              <div className='px-8'>
                <p className='mb-4 break-inside-avoid border-2 border-black px-2 py-1.5 text-control font-semibold uppercase'>
                  {classic
                    ? scope.colorwayMissing
                      ? `colourway #${query.colorwayId} is not on this card — printed for all colourways`
                      : `production run #${query.runId} not received — printed without a batch scope`
                    : scope.colorwayMissing
                      ? t('notices.colourwayMissing', { id: query.colorwayId })
                      : t('notices.runMissing', { id: query.runId })}
                </p>
              </div>
            ) : null}
            {snapshotBroken && (
              <div className='px-8'>
                <p className='mb-4 break-inside-avoid border-2 border-black px-2 py-1.5 text-control font-semibold uppercase'>
                  {classic
                    ? releaseForeign
                      ? `release #${releaseId} belongs to another tech card — ignored, the LIVE card was printed`
                      : `revision snapshot could not be read${
                          releaseData?.snapshotError ? ` (${releaseData.snapshotError})` : ''
                        } — the LIVE card was printed, not the frozen revision`
                    : releaseForeign
                      ? t('notices.releaseForeign', { id: releaseId })
                      : t('notices.snapshotBroken', {
                          error: releaseData?.snapshotError
                            ? ` (${releaseData.snapshotError})`
                            : '',
                        })}
                </p>
              </div>
            )}
            {classic ? (
              <TechPackDocument
                techCard={printCard}
                scope={scope}
                assembly={assemblyData?.items ?? []}
                patternViewerToken={printData?.patternViewerToken ?? ''}
                onDataStatus={setDocDeps}
                cutPlan={cutPlanError ? undefined : cutPlan}
              />
            ) : (
              <PdfLangProvider lang={lang}>
                <TechpackDocument
                  key={own.docKey}
                  openFindings={openFindings}
                  techCard={printCard}
                  orient={query.orient}
                  release={!!snapshot}
                  revision={
                    snapshot
                      ? t('common.revisionDotValue', {
                          number: wireInt(releaseData?.release?.releaseNumber) || '—',
                        })
                      : undefined
                  }
                  patternViewerToken={printData?.patternViewerToken ?? ''}
                  onDataStatus={setDocDeps}
                  onGaps={setGaps}
                />
              </PdfLangProvider>
            )}
          </div>
        </DocumentPreview>
      )}
    </div>
  );
}
