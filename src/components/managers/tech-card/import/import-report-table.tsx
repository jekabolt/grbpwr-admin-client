/**
 * ОТЧЁТ ИМПОРТА — ОДНА таблица на два экрана: страницу импорта (сухой прогон и результат
 * фиксации) и модалку на карточке, которая показывает тот же отчёт спустя дни. Поэтому в самой
 * `ImportReportTable` НЕТ ни загрузки, ни кнопок, ни навигации: компонент получает готовый отчёт
 * и рисует его. Пишущее действие в файле ровно одно — `ApplyColorwaysAction`, и оно вынесено
 * ОТДЕЛЬНЫМ экспортом, а не спрятано внутрь таблицы: страница импорта показывает отчёт СУХОГО
 * ПРОГОНА, когда карточки ещё не существует, и кнопке там не на что ссылаться.
 *
 * СЛОВАРЬ ПРИЧИН ЗАКРЫТ НА СЕРВЕРЕ И РАСТЁТ БЕЗ НАС. Незнакомый код показывается КАК ЕСТЬ, а не
 * прячется и не заменяется на «unknown»: сервер новее клиента — это норма (контракт называет
 * причины строками, а не enum'ом, именно чтобы новая причина доехала до старого клиента, а не
 * исчезла молча). Спрятать незнакомую причину значило бы отчитаться о потере, не назвав её.
 */
import { useMutation } from '@tanstack/react-query';
import { adminService } from 'api/api';
import {
  TechCardImportCounter,
  TechCardImportReport,
  TechCardImportReportLine,
} from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SECTION } from 'constants/routes';
import { notify } from 'lib/stores/store';
import { Button, Pill, Stat, StatGrid, Text, EmptyCell, FoldCaret } from 'ui';

/**
 * Человеческий перевод кодов причин. Источник — закрытый словарь `internal/techcardarchive/
 * reasons.go` (таблица в FORMAT.md §7). Одна причина — одна строка, без сокращений: строка
 * отчёта существует ровно затем, чтобы человек понял, КУДА ИДТИ.
 */
const REASON_TEXT: Record<string, string> = {
  material_not_found: 'No matching article.',
  material_ambiguous: 'Multiple matches. No article linked.',
  material_unit_mismatch: 'Unit mismatch. No link.',
  media_missing: 'File missing from ZIP.',
  media_object_missing: 'Source file unavailable.',
  media_upload_failed: 'Upload failed. Slot cleared.',
  media_vanished: 'Media deleted during import. Slot cleared.',
  pattern_invalid: 'Unreadable file or invalid DXF/PDF.',
  size_unknown: 'Unknown size.',
  size_not_in_card_range: 'Size outside range. Rows skipped.',
  measurement_unknown: 'Unknown measurement.',
  work_token_unknown: 'Unknown work token.',
  category_unknown: 'No match. Category left blank.',
  assembly_component_not_found: 'Component style not found.',
  colorways_not_applied: 'Colourways for reference only.',
  colorway_exists: 'Existing colour kept its recipe.',
  colorway_not_created: 'Could not create colourway.',
  colorway_pin_lost: 'Material not found. Using BOM article.',
  composition_not_derived: 'Composition recalculated from fabrics.',
  wastage_claim_degraded: 'Source lost. Treated as manual.',
  norm_marker_lost: 'Norm kept without marker stamp.',
  language_unknown: 'Storefront language unavailable.',
  style_number_taken: 'Style number in use.',
  unknown_entry: 'Unrecognised file.',
  archive_row_invalid: 'Invalid row skipped.',
  card_not_importable: 'Card failed validation. Import blocked.',
};

/**
 * Тон статуса — ТОЛЬКО семантические токены (правило админки). Красный в этой системе означает
 * УБЫТОК, поэтому `skipped` — серый, а не красный: пропущенная строка это не потеря денег, это
 * работа, которую человек доделает руками. `degraded` — синий: система читает «на полпути,
 * нужен человек» именно синим.
 */
function statusTone(status: string): 'ok' | 'attention' | 'mut' {
  if (status === 'imported') return 'ok';
  if (status === 'degraded') return 'attention';
  return 'mut';
}

function entityLabel(entity: string | undefined) {
  return entity === 'assembly_component' ? 'component' : entity?.replaceAll('_', ' ');
}

export function ImportReportCounters({ counters }: { counters: TechCardImportCounter[] }) {
  if (counters.length === 0) return null;
  return (
    <StatGrid min={130}>
      {counters.map((c, i) => (
        <Stat
          // Индекс в ключе — потому что `entity` НЕ гарантирован: два счётчика с пустым именем
          // дали бы один ключ на двоих. Список не переупорядочивается и не фильтруется, он
          // рисуется один раз из готового отчёта, поэтому индекс здесь ничего не ломает.
          key={`${c.entity ?? ''}-${i}`}
          label={entityLabel(c.entity) || <EmptyCell />}
          value={c.imported ?? 0}
          sub={[c.skipped && `${c.skipped} skipped`, c.degraded && `${c.degraded} partial`]
            .filter(Boolean)
            .join(' · ')}
        />
      ))}
    </StatGrid>
  );
}

/**
 * ЧТО СЧИТАЕТСЯ «ЦВЕТОМ, КОТОРОГО НА КАРТОЧКЕ ЕЩЁ НЕТ». Не всякая пропущенная строка колорвея —
 * работа для этой кнопки, и посчитать лишнюю значит повесить орган на экран НАВСЕГДА: нажатие
 * такую строку не меняет, значит следующий отчёт снова её принесёт, и так до бесконечности.
 *
 * ГЕЙТ СТОИТ НА КОДЕ ПРИЧИНЫ, А НЕ НА ФОРМЕ REF, и это не вкусовщина. Раньше он читал «статус
 * skipped + ref начинается с `color_code=` + в ref нет ` bom_line_key=` / ` piece_line_key=`», то
 * есть пытался угадать смысл строки по её адресу. Форма ref — не контракт: сервер волен назвать
 * строку ряда рецепта как угодно (и называет — `color_code=X recipe_row=N` у ряда, который не
 * назвал НИ ОДНОГО ключа), а код причины — единственная закрытая ось отчёта
 * (`internal/techcardarchive/reasons.go`). Угадывание стоило двух ложных «pending»:
 *
 *   - РЯД РЕЦЕПТА БЕЗ КЛЮЧЕЙ (`color_code=X recipe_row=N`): цвет завёлся, не приехал один ряд,
 *     повтор его не чинит — а старый гейт проходил по всем четырём условиям;
 *   - КОЛОРВЕЙ С ПУСТЫМ КОДОМ ЦВЕТА (`color_code=` / `archive_row_invalid`): сломан сам архив, и
 *     на ЭТОЙ стороне такую дыру не закрывает ничто (см. комментарий к `ReasonArchiveRowInvalid`).
 *     Кнопка вылечить её не может в принципе.
 *
 * ЛЕЧАТСЯ НАЖАТИЕМ РОВНО ДВА КОДА, и множество закрыто:
 *
 *   - `colorways_not_applied` — фиксация написала по строке на каждый цвет payload'а, ни один не
 *     создан; это и есть работа кнопки;
 *   - `colorway_not_created` — предыдущее нажатие БЫЛО и цвет не завёлся (нет цвета в словаре,
 *     цвет занят архивным колорвеем, дедлок). Все три инструкции сервера кончаются словами «press
 *     the button again».
 *
 * `entity === 'colorway'` ОБЯЗАТЕЛЕН отдельно: `colorways_not_applied` пишется ещё и на РАСКЛАДКУ
 * (`EntityMarker`, degraded — раскладка мерилась на одном колорвее), и это не работа для кнопки.
 * Проверка формы ref остаётся ровно одна и ровно за одним: `colorways_not_applied` приезжает и на
 * ДЕТАЛЬ КРОЯ (`ref: piece_line_key=…` — деталь назвала ткань поколорвейно), а такую строку сервер
 * сознательно НЕ трогает (`supersedes` в `techcard_archive_colorways.go`, FORMAT.md §5.3): она
 * переживает любое нажатие, в том числе полностью удачное.
 */
const COLOUR_REF = /^color_code=/;
const CURED_BY_PRESSING = new Set(['colorways_not_applied', 'colorway_not_created']);

function pendingColours(lines: TechCardImportReportLine[]): number {
  const refs = new Set<string>();
  for (const l of lines) {
    if (l.entity !== 'colorway') continue;
    if (!CURED_BY_PRESSING.has(l.reason ?? '')) continue;
    const ref = l.ref ?? '';
    if (!COLOUR_REF.test(ref)) continue;
    refs.add(ref);
  }
  return refs.size;
}

/**
 * КОЛОРВЕИ ИЗ АРХИВА — ВТОРОЙ, ЯВНЫЙ ШАГ ИМПОРТА.
 *
 * Импорт колорвеев НЕ СОЗДАЁТ: колорвей — это ПРОДУКТ, и решение завести продукт нельзя
 * делегировать файлу. `colorways.json` приезжает справкой, фиксация пишет по строке
 * `colorways_not_applied` на каждый цвет, и только человек, прочитавший отчёт, нажимает эту
 * кнопку. Подпись кнопки ДОСЛОВНО совпадает с той, что сервер называет в колонке «what to do»
 * (`reasonGuide[ReasonColorwaysNotApplied]`: «Press «import colourways»»): текст
 * отчёта отправляет к кнопке ПО ИМЕНИ, и разойтись они не имеют права.
 *
 * ПРАВО — `products:write`, А НЕ `tech_cards:write`. Это не описка и не копия гейта соседей:
 * `internal/rbac/rbac.go` классифицирует `ApplyTechCardImportColorways` как wr(SectionProducts),
 * потому что жест создаёт ПРОДУКТЫ той же внутренней дорогой, что `CreateColorway`. Технолог с
 * правом на тех-карты и без права на продукты кнопки не получает — но получает СТРОКУ, почему её
 * нет: отчёт прямо над ней велит «нажми кнопку», и молча убрать орган значило бы отправить
 * человека искать несуществующее.
 *
 * ОТЧЁТ ЗАМЕЩАЕТСЯ ОТВЕТОМ, А НЕ ДОПИСЫВАЕТСЯ. Сервер возвращает ХРАНИМЫЙ отчёт, переписанный
 * этим применением; дописать его к показанному значило бы оставить на экране обе версии одной
 * новости — ту, что говорит «колорвеи не приехали», рядом с только что заведёнными колорвеями.
 */
export function ApplyColorwaysAction({
  techCardId,
  lines,
  onApplied,
}: {
  techCardId: number;
  lines: TechCardImportReportLine[];
  onApplied: (report: TechCardImportReport) => void;
}) {
  const { canWrite } = usePermissions();

  const apply = useMutation({
    // ПОВТОР ЗДЕСЬ СОЗДАЁТ ПРОДУКТЫ. Глобальный `mutations.retry: 1` (`src/index.tsx`) шлёт
    // второй запрос на любой отказ — а отказы этого вызова ДЕТЕРМИНИРОВАНЫ: 403 (нет
    // products:write), 404 (у карточки нет отчёта), FailedPrecondition (импорт не зафиксирован).
    // Повтор не меняет ни один из них. Сам жест идемпотентен по цвету, так что второй заход не
    // наплодил бы дублей, — но он прошёл бы ещё раз по всем цветам, по каждому взял бы
    // оптимистичный токен карточки и отодвинул бы момент, когда человек прочтёт отказ.
    retry: false,
    mutationFn: () => adminService.ApplyTechCardImportColorways({ techCardId }),
    onSuccess: (res) => {
      // Отчёт подменяем ДО тоста: тост исчезает, а таблица под ним остаётся, и она обязана
      // говорить то же, что сервер только что записал.
      // The refreshed report is the receipt: created colours leave it, the rest say why per row.
      if (res.report) onApplied(res.report);
    },
    onError: (error: unknown) =>
      notify({
        sev: 'error',
        subject: 'COLOURWAYS',
        text: 'not created',
        detail: error instanceof Error ? error.message : undefined,
      }),
  });

  const pending = pendingColours(lines);
  if (pending === 0) return null;

  if (!canWrite(SECTION.products)) {
    return (
      <Text size='micro' variant='label'>
        Ask a catalogue editor to import {pending} colourway{pending === 1 ? '' : 's'}.
      </Text>
    );
  }

  return (
    <div className='flex flex-col gap-1.5 border border-borderColor p-2.5'>
      <div className='flex flex-wrap items-center gap-2.5'>
        <Text size='control'>{pending} missing</Text>
        <Button
          type='button'
          variant='main'
          size='sm'
          className='ml-auto min-h-8! uppercase'
          aria-label='import colourways'
          loading={apply.isPending}
          // `loading` в этом примитиве — ТОЛЬКО содержимое кнопки: ни `disabled`, ни
          // `pointer-events-none` он не ставит (`ui/components/button.tsx`), и второй клик
          // проходит насквозь. Здесь он стоил бы второго прохода по всем цветам с созданием
          // продуктов, поэтому гасим явно; гонку двух вкладок закрывает сервер.
          disabled={apply.isPending}
          onClick={() => apply.mutate()}
        >
          import colourways
        </Button>
      </div>
      <Text size='micro' variant='label'>
        Drafts include recipes but no SKUs or prices. Existing colours stay unchanged. Fix missing
        colours and invalid rows first.
      </Text>
    </div>
  );
}

export function ImportReportTable({ lines }: { lines: TechCardImportReportLine[] }) {
  return (
    <div className='min-w-0 divide-y divide-hairline [overflow-wrap:anywhere]'>
      {lines.length === 0 && <Text variant='uppercase'>No issues found</Text>}
      {lines.map((line, i) => {
        const { entity, ref, status, reason, detail, action } = line;
        const known = reason && Object.hasOwn(REASON_TEXT, reason);
        return (
          <details className='group' key={`${entity}-${ref}-${reason}-${i}`}>
            <summary className='list-none space-y-1 py-2'>
              <span className='flex items-center gap-2'>
                <span className='min-w-0 flex-1 truncate uppercase'>
                  {entityLabel(entity) || <EmptyCell />}
                </span>
                {status && <Pill tone={statusTone(status)}>{status}</Pill>}
                <FoldCaret open='details' />
              </span>
              {ref && (
                <span className='block truncate text-labelColor group-open:hidden'>{ref}</span>
              )}
              {reason && (
                <span className={known ? 'block' : 'block truncate group-open:whitespace-normal'}>
                  {known ? REASON_TEXT[reason] : reason}
                </span>
              )}
            </summary>
            <div className='select-text space-y-1 pb-2'>
              {ref && <div>{ref}</div>}
              {detail && <div>{detail}</div>}
              {action && <Text size='control'>{action}</Text>}
              <Text size='micro' variant='label' className='font-mono'>
                {[entity, known && reason].filter(Boolean).join(' · ')}
              </Text>
            </div>
          </details>
        );
      })}
    </div>
  );
}
