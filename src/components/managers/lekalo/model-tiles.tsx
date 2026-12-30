import type { common_Model } from 'api/proto-http/admin';
import { modelPreviewInputFromSavedModelV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-workbench-mannequin-model-picker-v1';
import { resolveModelOpenReferencePreviewInputV1 } from 'components/managers/model/components/model-open-reference-preview-input-v1';
import { mediaThumb } from 'components/managers/tech-card/components/design/render/model';
import {
  modelFacts,
  modelName,
} from 'components/managers/tech-card/components/design/render/model-picker';
import { LoadError } from 'components/shared/load-error';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { AddDoor, Button, Close, Input, Placeholder, Text, Tile, Tiles } from 'ui';

export type ModelSizesState = 'complete' | 'missing' | 'wrong';

/** Whether a model's own measurements make a body, or what keeps them from it. */
export function modelSizesState(model: common_Model): ModelSizesState {
  const body = resolveModelOpenReferencePreviewInputV1(modelPreviewInputFromSavedModelV1(model));
  if (body.ok) return 'complete';
  return body.diagnostics.some(({ code }) => code === 'missing-required') ? 'missing' : 'wrong';
}

const sizesCaption = { missing: 'missing measurements', wrong: 'check measurements' } as const;

const modelPhoto = (model: common_Model) =>
  mediaThumb(model.thumbnail) || mediaThumb(model.media?.[0]);

export const modelsNamed = (models: readonly common_Model[], text: string) => {
  const wanted = text.trim().toLowerCase();
  return wanted
    ? models.filter((entry) => modelName(entry).toLowerCase().includes(wanted))
    : models;
};

const noSize = () => '';

/** The picked model over the 3D view; pressing it brings the tiles back. */
export function ModelBar({
  model,
  disabled,
  onChange,
  children,
}: {
  model: common_Model;
  disabled?: boolean;
  onChange: () => void;
  children?: ReactNode;
}) {
  const photo = modelPhoto(model);
  const facts = modelFacts(model, noSize);
  return (
    <>
      <Button
        type='button'
        variant='secondary'
        size='sm'
        disabled={disabled}
        data-body-picker=''
        className='flex min-w-0 flex-1 items-center gap-2 bg-bgColor text-left'
        onClick={onChange}
      >
        {photo && (
          <img
            src={photo}
            alt=''
            className='h-6 w-4.5 shrink-0 border border-borderColor object-cover'
          />
        )}
        <span className='min-w-0 flex-1 truncate'>
          {modelName(model)}
          {facts && ` · ${facts}`}
        </span>
        <span className='shrink-0 underline underline-offset-2'>change</span>
      </Button>
      {children}
    </>
  );
}

/** The models to put in the 3D view, over the whole of it. */
export function ModelTiles({
  models,
  modelId,
  loading,
  failed,
  disabled,
  onRetry,
  onPick,
  onCreate,
  onEdit,
  onClose,
}: {
  models: readonly common_Model[];
  modelId: number;
  loading: boolean;
  failed: boolean;
  disabled?: boolean;
  onRetry: () => void;
  onPick: (id: number) => void;
  onCreate: () => void;
  onEdit: (id: number) => void;
  /** Present when a model already stands in the view. */
  onClose?: () => void;
}) {
  const [text, setText] = useState('');
  const section = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const reopened = Boolean(onClose);
  // The bar that opened the tiles is under them now, so the keyboard comes along.
  useEffect(() => {
    if (!reopened) return;
    const field = window.matchMedia('(pointer: fine)').matches ? search.current : null;
    (field ?? section.current)?.focus({ preventScroll: true });
  }, [reopened]);
  const found = useMemo(
    () => modelsNamed(models, text).map((model) => ({ model, sizes: modelSizesState(model) })),
    [models, text],
  );
  const empty = !loading && !failed && !models.length;

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label='Models'
      data-lekalo-model-tiles={loading ? 'loading' : failed ? 'error' : empty ? 'empty' : 'ready'}
      className='absolute inset-0 z-40 flex flex-col bg-bgColor outline-none'
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !onClose) return;
        event.stopPropagation();
        onClose();
      }}
    >
      {!empty && (
        <div className='flex shrink-0 items-center gap-2 border-b border-borderColor p-2'>
          <Input
            ref={search}
            value={text}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setText(event.target.value)}
            inputMode='search'
            placeholder='search by name'
            aria-label='search by name'
          />
          {onClose && <Close aria-label='keep model' onClick={onClose} />}
        </div>
      )}
      {empty ? (
        <AddDoor shape='tile' disabled={disabled} onClick={onCreate} className='min-h-0 flex-1'>
          add model
        </AddDoor>
      ) : (
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-2 pb-16'>
          {failed ? (
            <LoadError subject='models' retry={onRetry} />
          ) : (
            <Tiles min={132} loading={loading}>
              <AddDoor
                shape='tile'
                disabled={disabled}
                onClick={onCreate}
                className='h-full min-h-48 w-full'
              >
                add model
              </AddDoor>
              {found.map(({ model, sizes }) => {
                const id = model.id ?? 0;
                const name = modelName(model);
                const photo = modelPhoto(model);
                const caption = sizes === 'complete' ? undefined : sizesCaption[sizes];
                return (
                  <div
                    key={id}
                    className='group relative'
                    data-model-id={id}
                    data-model-sizes={sizes}
                  >
                    <Tile
                      media={
                        photo ? (
                          <img
                            src={photo}
                            alt=''
                            loading='lazy'
                            className='aspect-[3/4] w-full border border-borderColor object-cover'
                          />
                        ) : (
                          <Placeholder aspect='3/4' label='no photo' />
                        )
                      }
                      name={name}
                      title={name}
                      sub={modelFacts(model, noSize)}
                      selected={id === modelId}
                      className={caption && 'opacity-40'}
                      onClick={caption || disabled ? undefined : () => onPick(id)}
                    />
                    {caption && (
                      <div className='absolute inset-0 flex items-center justify-center p-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100'>
                        <Button
                          type='button'
                          size='sm'
                          variant='underline'
                          disabled={disabled}
                          aria-label={`${caption} ${name}`}
                          className='bg-bgColor text-center'
                          onClick={() => onEdit(id)}
                        >
                          {caption}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </Tiles>
          )}
          {!loading && !failed && !found.length && (
            <Text component='p' size='micro' variant='label' className='mt-2' role='status'>
              no matches
            </Text>
          )}
        </div>
      )}
    </section>
  );
}
