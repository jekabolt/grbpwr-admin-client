/**
 * ИМПОРТ ТЕХ-КАРТЫ ИЗ АРХИВА — двухшаговый экран: сначала СУХОЙ ПРОГОН, потом фиксация.
 *
 * Почему два шага, а не один: архив приезжает из другой базы, и часть ссылок в нём здесь не
 * разрешается (материала нет в каталоге, размера нет в словаре). Сухой прогон показывает это
 * ДО записи, чтобы человек решил, импортировать ли карту с дырами, а не обнаружил их потом.
 *
 * Заливка идёт МИМО сгенерированного клиента: 256-мегабайтный архив не помещается в одно
 * gRPC-сообщение, поэтому сервер выставил её обычным multipart-POST'ом.
 */
import { useMutation } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { authHeaders, bearer } from 'api/auth-headers';
import { noteAuthStatus } from 'api/session';
import { TechCardImportReport } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { wakeSeamHints } from 'lib/seam-hints/wake';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { complete, DirectUnavailable, presign, putToBucket } from 'lib/direct-upload';
import { inMemoryBlob } from 'lib/upload-body';
import {
  BackLink,
  Button,
  CalloutBox,
  Section,
  SectionStack,
  Text,
  Toolbar,
  ToolbarSpacer,
} from 'ui';
import { ImportReportCounters, ImportReportTable } from './import-report-table';

const UPLOAD_PATH = '/api/techcard-archive/upload';

function endpoint(): string {
  const base = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');
  return `${base}${UPLOAD_PATH}`;
}

// report допускает отсутствие СОЗНАТЕЛЬНО: с EmitUnpopulated незаполненное сообщение приезжает
// ЯВНЫМ null, а не пропущенным ключом, и `?? {}` тут не спасает — пустой объект не удовлетворяет
// типу, у которого все поля объявлены (пусть и как `| undefined`).
type UploadResult = { importId: string; dryRun: boolean; report?: TechCardImportReport };

/**
 * Отказ заливки словами. Сервер отвечает `{"error": "..."}` и для 413 присылает ГОТОВУЮ фразу
 * про потолок — показываем её. Своя фраза нужна только на случай, когда 413 пришёл не от нас,
 * а от инфраструктуры (прокси, который режет тело и отдаёт html): тогда читать нечего.
 */
async function uploadFailure(res: Response): Promise<string> {
  let serverSaid = '';
  try {
    const text = await res.text();
    if (text) {
      try {
        serverSaid = (JSON.parse(text) as { error?: string }).error ?? '';
      } catch {
        /* тело не json — так отвечает инфраструктура, а не приложение */
      }
    }
  } catch {
    /* тело не прочиталось */
  }
  if (serverSaid) return serverSaid;
  if (res.status === 413) return 'the archive is larger than the 256 MiB this server accepts';
  return `upload failed (${res.status})`;
}

/** Достаёт id карты из деталей отказа «уже импортировано» (google.rpc.ErrorInfo). */
function alreadyImportedCardId(error: unknown): number | null {
  const details = (error as { details?: unknown[] } | undefined)?.details;
  if (!Array.isArray(details)) return null;
  for (const d of details) {
    if (!d || typeof d !== 'object') continue;
    const info = d as { reason?: unknown; metadata?: Record<string, unknown> };
    if (info.reason !== 'TECH_CARD_IMPORT_ALREADY_COMMITTED') continue;
    const raw = info.metadata?.tech_card_id;
    const id = Number(raw);
    if (Number.isFinite(id) && id > 0) return id;
  }
  return null;
}

type ArchiveAnswer = {
  import_id?: string;
  dry_run?: boolean;
  report?: TechCardImportReport;
};

async function uploadArchivePost(archive: Blob, name: string): Promise<ArchiveAnswer> {
  const form = new FormData();
  form.append('archive', archive, name);
  const sent = bearer();
  const res = await fetch(endpoint(), { method: 'POST', headers: authHeaders(), body: form });
  noteAuthStatus(res.status, sent);
  if (!res.ok) throw new Error(await uploadFailure(res));
  return (await res.json()) as ArchiveAnswer;
}

/**
 * The archive straight to the bucket, then the dry run on the server (lib/direct-upload): Safari
 * stalls large POSTs to the API. `null` = the direct road is closed, nothing was recorded.
 */
async function uploadArchiveDirect(archive: Blob, name: string): Promise<ArchiveAnswer | null> {
  try {
    const ticket = await presign('archive', {
      name,
      type: archive.type || 'application/zip',
      size: archive.size,
    });
    await putToBucket(ticket, archive);
    return await complete<ArchiveAnswer>('/api/techcard-archive/upload-complete', {
      token: ticket.token,
    });
  } catch (e) {
    if (e instanceof DirectUnavailable) return null;
    throw e;
  }
}

export function TechCardImport() {
  const { canWrite } = usePermissions();
  // A refusal of the archive or of the import: on the page, over the place it came from.
  const [refusal, setRefusal] = useState<string | null>(null);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');

  /**
   * ЧТО ПОКАЗЫВАТЬ, ХРАНИТСЯ ЯВНО, А НЕ ВЫВОДИТСЯ ИЗ ЗАПРОСА. Отключённый запрос в react-query
   * держит `isPending=true` вечно, поэтому «ждём выбор файла» нельзя отличить от «идёт заливка»
   * по флагам запроса. Здесь состояние экрана — это `result`: его нет, значит файла ещё не
   * было; мутации отвечают только за «прямо сейчас летит запрос».
   */
  const [result, setResult] = useState<UploadResult | null>(null);

  const upload = useMutation({
    mutationFn: async (file: File): Promise<UploadResult> => {
      // Из памяти, а не с диска: Safari 26.5–26.6 теряет байты дискового File (lib/upload-body).
      const archive = await inMemoryBlob(file);
      const body =
        (await uploadArchiveDirect(archive, file.name)) ??
        (await uploadArchivePost(archive, file.name));
      if (!body.import_id) throw new Error('the server accepted the archive but named no import');
      // `dry_run` — НЕ УКРАШЕНИЕ (так и сказано в `techcard_archive_upload.go`): тело заливки
      // повторяет тело фиксации минус id карты, и отличить «что БЫЛО БЫ» от «что СТАЛО» клиент
      // обязан по этому полю, а не по отсутствующему ключу. Обещание экрана «ничего не записано»
      // — ровно то, что оно удостоверяет, поэтому обещание берётся отсюда, а не из веры.
      return {
        importId: body.import_id,
        dryRun: body.dry_run === true,
        report: body.report ?? undefined,
      };
    },
    // ПОВТОР ЗДЕСЬ РАЗРУШИТЕЛЕН. Глобальный `mutations.retry: 1` (см. `src/index.tsx`) шлёт
    // второй запрос на любой отказ — а отказы этой заливки ДЕТЕРМИНИРОВАНЫ: 413 (архив больше
    // потолка), 403, битый zip. Повтор не меняет ни один из них, зато отправляет по проводу
    // ВТОРЫЕ 256 мегабайт и вдвое оттягивает момент, когда человек прочтёт отказ.
    retry: false,
    onSuccess: (r) => setResult(r),
    onError: (e: unknown) => setRefusal(e instanceof Error ? e.message : 'upload failed'),
  });

  const commit = useMutation({
    // ПОВТОР ЗДЕСЬ РАЗРУШИТЕЛЕН ВДВОЙНЕ. Фиксация ПЕРЕНОСИТ ВСЕ медиа и выкройки архива в бакет
    // ЕЩЁ ДО транзакции, поэтому второй заход за одно нажатие — это второй перенос всех байтов,
    // и запускает его не человек, а react-query (глобальный `mutations.retry: 1`, `src/index.tsx`).
    // Единственный отказ, у которого повтор осмыслен, — «уже импортировано», и он разобран ниже
    // руками: там нужно открыть готовую карту, а не звать сервер снова.
    retry: false,
    mutationFn: (importId: string) => adminService.CommitTechCardImport({ importId }),
    onSuccess: (res) => {
      const id = res.techCardId ?? 0;
      if (!id) {
        setRefusal('the import finished but named no card');
        return;
      }
      // An imported card gets its roles and joins map by itself (§5a).
      wakeSeamHints(id);
      // The card opening is the receipt.
      navigate(`/tech-cards/${id}`);
    },
    onError: (error: unknown) => {
      // ПОВТОР — НЕ АВАРИЯ. Двойной клик и возврат на этот экран по «назад» дают тот же отказ,
      // и у него есть готовый ответ: карта уже существует, надо просто её открыть.
      const existing = alreadyImportedCardId(error);
      if (existing) {
        navigate(`/tech-cards/${existing}`);
        return;
      }
      setRefusal(error instanceof Error ? error.message : 'import failed');
    },
  });

  function accept(files: FileList | null) {
    // ВТОРОЙ АРХИВ ВО ВРЕМЯ ЗАЛИВКИ НЕ ПРИНИМАЕТСЯ. Дропзона — не кнопка, её нельзя погасить
    // `disabled`, а `upload.mutate` на летящей мутации не встаёт в очередь, а начинает вторую
    // заливку. От брошенной первой остаются строка `tech_card_import` и объект в бакете, на
    // которые уже никто не смотрит: их некому ни зафиксировать, ни убрать.
    if (upload.isPending) {
      setRefusal('an archive is already being read — wait for it to finish');
      return;
    }
    const file = files?.[0];
    if (!file) return;
    setRefusal(null);
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setRefusal('only a .zip archive can be imported');
      return;
    }
    setFileName(file.name);
    setResult(null);
    upload.mutate(file);
  }

  function reset() {
    setRefusal(null);
    setResult(null);
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  }

  if (!canWrite(SECTION.techCards)) {
    return (
      <div className='flex flex-col items-center gap-4 py-20'>
        <Text variant='uppercase'>importing a tech card needs write access</Text>
        <BackLink to={ROUTES.techCards}>tech cards</BackLink>
      </div>
    );
  }

  const lines = result?.report?.lines ?? [];
  const counters = result?.report?.counters ?? [];

  return (
    <div className='flex flex-col gap-2.5 pb-16'>
      <Toolbar>
        <BackLink to={ROUTES.techCards}>tech cards</BackLink>
        <Text component='h1' variant='uppercase' tracking='section' className='font-bold'>
          import tech card
        </Text>
        <ToolbarSpacer />
        {result ? (
          <Button type='button' variant='secondary' size='sm' onClick={reset}>
            choose another file
          </Button>
        ) : null}
      </Toolbar>

      <SectionStack>
        {!result ? (
          <Section
            title='archive'
            question='which .zip should this base read? nothing is written until you confirm.'
          >
            {/* Дропзона — <div>, а не <button>: внутрь кладётся текст в две строки, а кнопка в
                этой системе меряется по содержимому и ложится поверх соседей. Клавиатурный путь
                закрыт отдельной кнопкой ниже, а не ролью на контейнере. */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                accept(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center gap-2.5 border border-dashed p-10 ${
                dragging ? 'border-textColor bg-pageBg' : 'border-borderColor'
              }`}
            >
              <Text variant='uppercase'>
                {upload.isPending ? 'reading the archive…' : 'drop a .zip here'}
              </Text>
              <Text size='micro' variant='label'>
                {fileName || 'one archive, up to 256 MiB'}
              </Text>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                loading={upload.isPending}
                onClick={() => inputRef.current?.click()}
              >
                choose file
              </Button>
              <input
                ref={inputRef}
                type='file'
                accept='.zip,application/zip'
                className='hidden'
                onChange={(e) => accept(e.target.files)}
              />
            </div>
            {refusal && (
              <CalloutBox tone='error' className='mt-2.5'>
                {refusal}
              </CalloutBox>
            )}
          </Section>
        ) : (
          <>
            {/* СЧЁТЧИКИ — БЕЗ `Section`: StatGrid уже своя поверхность (DESIGN.md), и обёртка
                дала бы коробку в коробке — самый заметный способ промахнуться мимо системы. */}
            <div className='flex flex-col gap-2.5'>
              <Text size='micro' variant='label'>
                {result.dryRun
                  ? 'a dry run — nothing is written until «import».'
                  : 'the server did not call this a dry run — read the report before importing.'}{' '}
                {fileName}
                {result.report?.styleNumber ? ` · ${result.report.styleNumber}` : ''}
              </Text>
              <ImportReportCounters counters={counters} />
            </div>

            <Section
              title='report'
              question='every row the import could not take whole, and what closes it.'
              action={
                <Button
                  type='button'
                  variant='underline'
                  size='xs'
                  className='text-labelColor hover:text-textColor'
                  loading={commit.isPending}
                  // `loading` в этом примитиве — ТОЛЬКО содержимое кнопки: ни `disabled`, ни
                  // `pointer-events-none` он не ставит (см. `ui/components/button.tsx`), и второй
                  // клик проходит насквозь. Фиксация тяжёлая — перенос всех медиа и выкроек, —
                  // поэтому гасим явно; данные при этом целы, гонку закрывает сервер.
                  disabled={commit.isPending}
                  onClick={() => {
                    setRefusal(null);
                    commit.mutate(result.importId);
                  }}
                >
                  import
                </Button>
              }
            >
              {/* ОТЧЁТА НЕТ и ОТЧЁТ ПУСТ — РАЗНЫЕ ВЕЩИ, а таблица различить их не может: она
                  видит только строки. Пустой отчёт означает «импорт чистый» и говорит это
                  словами; отсутствующий отчёт не означает ничего, и сказать за него «nothing
                  needs attention» значило бы поручиться за проверку, которой не было. */}
              {refusal && (
                <CalloutBox tone='error' className='mb-2.5'>
                  {refusal}
                </CalloutBox>
              )}
              {result.report ? (
                <ImportReportTable lines={lines} />
              ) : (
                <Text variant='uppercase'>
                  the server sent no report — nothing here says this import is clean
                </Text>
              )}
            </Section>
          </>
        )}
      </SectionStack>
    </div>
  );
}
