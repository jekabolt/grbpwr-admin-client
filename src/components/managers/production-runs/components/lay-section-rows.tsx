import { common_ProductionLayMode, common_TechCardMarkerSummary } from 'api/proto-http/admin';
import { AddDoor, Button, DataTable, EmptyCell, Input, Text, Close } from 'ui';
import { ulid } from 'utils/ulid';
import { MarkerPicker } from './marker-picker';

// Черновик одной секции. `position` ЗДЕСЬ НЕТ намеренно: порядок — это индекс в массиве, и он
// пересчитывается в 1..N ровно один раз, при сборке payload. Держать позицию в состоянии значило
// бы завести второй источник правды о порядке, который рано или поздно разойдётся с массивом.
//
// `sectionKey` минтится клиентом при добавлении строки и НИКОГДА не переминчивается: по нему
// сервер диффит секции, а на её id будущий факт расхода (Ф5б.2) и приёмка кроя (Ф5б.5) повесят
// настоящий FK. Строка обязана быть долговечной ДО того, как на неё что-то показало.
export type SectionDraft = { sectionKey: string; markerId: number; plies: string };

export function newSectionDraft(): SectionDraft {
  return { sectionKey: ulid(), markerId: 0, plies: '' };
}

export function sectionPlies(s: SectionDraft): number {
  const n = Number(s.plies);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

// Строки секций настила. Полностью УПРАВЛЯЕМЫЕ: собственного состояния не держат, каждое
// изменение уходит наверх целым массивом. Порядок меняется кнопками ↑↓, а не перетаскиванием —
// секций у настила единицы, а drag'n'drop здесь стоил бы библиотеки и клавиатурной доступности.
export function LaySectionRows({
  sections,
  onChange,
  mode,
  runMarkers,
  copySources,
  bomLineKey,
  colorwayId,
  onCopyMarker,
  copying,
  disabled,
}: {
  sections: SectionDraft[];
  onChange: (next: SectionDraft[]) => void;
  mode: common_ProductionLayMode;
  runMarkers: common_TechCardMarkerSummary[];
  copySources: common_TechCardMarkerSummary[];
  bomLineKey: string;
  colorwayId: number;
  onCopyMarker: (sourceMarkerId: number) => void;
  copying: boolean;
  disabled: boolean;
}) {
  const faceToFace = mode === 'PRODUCTION_LAY_MODE_FACE_TO_FACE';

  const patch = (i: number, next: Partial<SectionDraft>) =>
    onChange(sections.map((s, idx) => (idx === i ? { ...s, ...next } : s)));

  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const markerOf = (id: number) => runMarkers.find((m) => (m.id ?? 0) === id);

  return (
    <div className='@container flex min-w-0 flex-col gap-1'>
      <DataTable className='@max-xl:block @max-xl:[&_tbody]:block @max-xl:[&_td]:min-w-0 @max-xl:[&_td]:border-0 @max-xl:[&_td]:p-0'>
        <thead className='@max-xl:sr-only'>
          <tr>
            <th>#</th>
            <th data-align='left'>marker</th>
            <th>plies</th>
            <th>section length</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sections.map((s, i) => {
            const plies = sectionPlies(s);
            const marker = markerOf(s.markerId);
            const len = Number(marker?.usedLengthCm?.value);
            const sectionLen = Number.isFinite(len) && plies > 0 ? len * plies : null;
            // Лицом к лицу слои складываются ПАРАМИ, поэтому нечётное число слоёв в такой секции
            // физически неисполнимо — сервер отказывает в сохранении (`lay_mode_parity`), и поле
            // краснеет здесь же, а не после круга к серверу.
            const oddInFaceToFace = faceToFace && plies > 0 && plies % 2 !== 0;
            return (
              <tr
                key={s.sectionKey}
                className='@max-xl:grid @max-xl:grid-cols-[auto_minmax(0,1fr)_auto] @max-xl:items-center @max-xl:gap-2 @max-xl:border-b @max-xl:border-hairline @max-xl:py-2'
              >
                <td>
                  <span className='hidden @max-xl:inline'>#</span>
                  {i + 1}
                </td>
                <td data-align='left' className='@max-xl:col-span-2 @max-xl:row-start-2'>
                  <MarkerPicker
                    value={s.markerId}
                    runMarkers={runMarkers}
                    bomLineKey={bomLineKey}
                    colorwayId={colorwayId}
                    copySources={copySources}
                    onChange={(markerId) => patch(i, { markerId })}
                    onCopy={onCopyMarker}
                    copying={copying}
                    disabled={disabled}
                  />
                </td>
                <td className='@max-xl:col-start-3 @max-xl:row-start-2 @max-xl:grid @max-xl:grid-cols-[auto_4rem] @max-xl:items-center @max-xl:gap-x-1'>
                  <span className='hidden text-micro text-labelColor @max-xl:inline'>plies</span>
                  <Input
                    name={`plies-${s.sectionKey}`}
                    className='w-16 text-right'
                    inputMode='numeric'
                    aria-invalid={oddInFaceToFace || undefined}
                    aria-label={`plies in section ${i + 1}`}
                    disabled={disabled}
                    value={s.plies}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      patch(i, { plies: e.target.value.replace(/[^0-9]/g, '') })
                    }
                  />
                  {oddInFaceToFace ? (
                    <Text size='micro' className='text-error @max-xl:col-span-full'>
                      odd
                    </Text>
                  ) : null}
                </td>
                <td className='@max-xl:col-start-2 @max-xl:row-start-1 @max-xl:wrap-anywhere'>
                  <span className='sr-only'>section length </span>
                  {sectionLen == null ? <EmptyCell /> : `${sectionLen.toFixed(1)} cm`}
                </td>
                <td className='@max-xl:col-start-3 @max-xl:row-start-1'>
                  <div className='flex items-center justify-end gap-1'>
                    <Button
                      type='button'
                      variant='secondary'
                      size='xs'
                      className='size-8 p-0'
                      disabled={disabled || i === 0}
                      aria-label={`move section ${i + 1} up`}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      type='button'
                      variant='secondary'
                      size='xs'
                      className='size-8 p-0'
                      disabled={disabled || i === sections.length - 1}
                      aria-label={`move section ${i + 1} down`}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </Button>
                    <Close
                      disabled={disabled}
                      aria-label={`delete section ${i + 1}`}
                      onClick={() => onChange(sections.filter((_, idx) => idx !== i))}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </DataTable>

      {sections.length === 0 ? (
        <Text size='small' variant='inactive'>
          the lay has no sections at all — add at least one, otherwise there is nothing to cut
        </Text>
      ) : null}

      <AddDoor disabled={disabled} onClick={() => onChange([...sections, newSectionDraft()])}>
        section
      </AddDoor>
    </div>
  );
}
