import { common_MediaFull } from 'api/proto-http/admin';
import { moveItem } from 'components/managers/media/components/gallery-order';
import { MediaSlot } from 'components/managers/media/components/media-slot';
import { Button, Close, Media, Text } from 'ui';
import { rememberMedia, resolveMedia } from '../api/tasksService';
import type { TaskMediaAnnotations } from '../api/types';
import { annotationsOf, NotesMark, useTaskMediaViewer } from './task-media-viewer';

/** Та же кнопка-глиф, что в подвале плитки галереи: компактная с мышью, на сенсорном экране занимает половину плитки. */
const ARROW =
  'flex min-h-11 w-full shrink-0 items-center justify-center text-micro leading-none text-labelColor hover:text-textColor disabled:text-borderColor disabled:hover:text-borderColor sm:[@media(pointer:fine)]:size-4 sm:[@media(pointer:fine)]:min-h-0';

/**
 * Picked library media → the new id list. Remembers each picked item for the thumbnail cache,
 * drops ids already attached. Shared by the add slot here and the task form's «+ add».
 */
export function mergePickedMedia(value: number[], picked: common_MediaFull[]): number[] {
  const media = picked
    .filter((m) => m.id != null)
    .map((m) => ({
      id: m.id as number,
      thumbnail: m.media?.thumbnail?.mediaUrl,
      fullSize: m.media?.fullSize?.mediaUrl,
      pixelPreview: m.media?.pixelPreview,
      blurhash: m.media?.blurhash,
    }));
  rememberMedia(media);
  const next = media.map((m) => m.id).filter((id) => !value.includes(id));
  return next.length ? [...value, ...next] : value;
}

// Attach reference images/files from the existing media bucket. Stores media ids
// on the task; the MediaSelector (same one tech cards use) handles the gallery.
// The first attachment also becomes the card cover (tskCard v3).
export function MediaAttachments({
  value,
  onChange,
  annotations = [],
  onAnnotationsChange,
  hideSlot,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  /** Указания на этих вложениях — часть содержимого карточки, редактируются той же формой. */
  annotations?: TaskMediaAnnotations[];
  onAnnotationsChange?: (next: TaskMediaAnnotations[]) => void;
  /** No add slot: the caller has its own «+ add» (the task form). */
  hideSlot?: boolean;
}) {
  const resolved = resolveMedia(value);

  // Дверь та же, что у ссылок `[[media:…]]` в тексте (`task-media-viewer`).
  const viewer = useTaskMediaViewer({
    media: value.map((id) => resolved.find((x) => x.id === id) ?? { id }),
  });

  function handleAdd(picked: common_MediaFull[]) {
    const next = mergePickedMedia(value, picked);
    if (next !== value) onChange(next);
  }

  return (
    <div className='flex flex-col gap-2'>
      {/* ПРАВИЛО ОБЛОЖКИ СКАЗАНО ВСЛУХ. `task-card.tsx` берёт обложкой `task.media[0]`, но знали
          об этом только комментарий в коде и тот, кто его писал: на экране первая плитка ничем не
          отличалась от остальных. */}
      {value.length > 0 && (
        <Text size='nano' variant='label' component='span'>
          the first attachment becomes the card cover
        </Text>
      )}
      <div className='flex flex-wrap items-start gap-2'>
        {value.map((id, index) => {
          const m = resolved.find((x) => x.id === id);
          const notes = annotationsOf(annotations, id).length;
          return (
            // КЛЮЧ С ПОЗИЦИЕЙ: один и тот же файл может оказаться в списке дважды (через пикер не
            // пройдёт, а с провода — да), и одинаковые ключи React'а перепутали бы плитки местами.
            <div key={`${id}:${index}`} className='w-24 sm:[@media(pointer:fine)]:w-16'>
              <div className='relative h-24 w-24 border border-borderColor sm:[@media(pointer:fine)]:h-16 sm:[@media(pointer:fine)]:w-16'>
                {m?.thumbnail ? (
                  <Button
                    type='button'
                    variant='default'
                    aria-label='view attachment'
                    onClick={() => viewer.openIndex(index)}
                    className='block h-full w-full cursor-zoom-in'
                  >
                    <Media
                      src={m.thumbnail}
                      alt=''
                      pixelPreview={m.pixelPreview}
                      blurhash={m.blurhash}
                      aspectRatio='auto'
                    />
                  </Button>
                ) : (
                  <div className='flex h-full w-full items-center justify-center'>
                    <Text size='nano' variant='label' component='span'>
                      #{id}
                    </Text>
                  </div>
                )}
                <Close
                  size='sm'
                  aria-label='remove attachment'
                  onClick={() => onChange(value.filter((v) => v !== id))}
                  className='absolute -right-1 -top-1 z-10 bg-textColor text-bgColor hover:no-underline'
                />
              </div>
              {/* ПРАВИЛО ОБЛОЖКИ ТЕПЕРЬ МОЖНО ВЫПОЛНИТЬ. Строка выше называла первое вложение
                  обложкой, а переставить вложения было НЕЧЕМ: чтобы сделать обложкой второй
                  снимок, приходилось снять оба и приложить заново в нужном порядке. Плитка в 64
                  пикселя не вмещает ни ручки перетаскивания, ни подписей — стрелок хватает, и
                  они, в отличие от мыши, работают с клавиатуры. */}
              {/* ОТМЕТКА ЧИСЛА УКАЗАНИЙ — тем же словом и той же типографикой, что «used N» в
                  библиотеке: по самой миниатюре в 64 пикселя не видно, нарисовано на ней
                  что-нибудь или нет. */}
              {notes > 0 && (
                <div className='flex items-center border-t border-hairline px-0.5'>
                  <NotesMark count={notes} size='nano' />
                </div>
              )}
              {value.length > 1 && (
                <div className='grid grid-cols-2 items-center border-t border-hairline px-0.5 sm:[@media(pointer:fine)]:flex sm:[@media(pointer:fine)]:gap-1'>
                  <Button
                    type='button'
                    aria-label={`move attachment ${index + 1} earlier`}
                    title='earlier in the order; the first becomes the cover'
                    disabled={index === 0}
                    onClick={() => onChange(moveItem(value, index, index - 1))}
                    className={`${ARROW} order-2 sm:[@media(pointer:fine)]:order-none`}
                  >
                    ←
                  </Button>
                  <Text
                    size='nano'
                    variant='label'
                    component='span'
                    className='order-1 col-span-2 text-center tabular-nums sm:[@media(pointer:fine)]:order-none sm:[@media(pointer:fine)]:col-span-1'
                  >
                    {index + 1}
                  </Text>
                  <Button
                    type='button'
                    aria-label={`move attachment ${index + 1} later`}
                    title='later in the order'
                    disabled={index === value.length - 1}
                    onClick={() => onChange(moveItem(value, index, index + 1))}
                    className={`${ARROW} order-3 sm:[@media(pointer:fine)]:order-none`}
                  >
                    →
                  </Button>
                </div>
              )}
            </div>
          );
        })}

        {/* Слот той же клеткой, что и вложения: 64 пикселя не вмещают ни глифа, ни подсказки,
            поэтому `compact` — но клик, ⌘V и бросок работают ровно так же. */}
        {!hideSlot && (
          <MediaSlot
            aspectRatio={['Custom']}
            frameAspect='1/1'
            heightPx={64}
            compact
            label='+ media'
            purpose='attachment'
            allowMultiple
            showVideos
            onSelect={handleAdd}
          />
        )}
      </div>

      {viewer.node}
    </div>
  );
}
