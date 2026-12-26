import { useId, useState, type Ref } from 'react';
import {
  Select,
  ArrowRightIcon,
  Button,
  CheckboxCommon,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
} from 'ui';
import { InspectorIcon, pieceActionGrid, pieceActionRow } from './piece-inspector';

export function ShirtSymmetryPanel({
  partner,
  candidates,
  disabled,
  blocked,
  feedback,
  summaryRef,
  layers,
  onDetachLayer,
  onCopy,
  onCreate,
  onLink,
  onSelect,
  onSewing,
  onUnlink,
}: {
  partner?: { id: string; name: string; sewing: boolean };
  candidates: readonly { id: string; name: string }[];
  disabled: boolean;
  blocked?: string;
  feedback?: { text: string; error?: true };
  summaryRef: Ref<HTMLElement>;
  layers: readonly { id: string; name: string; current: boolean }[];
  onDetachLayer: (id: string) => void;
  onCopy: () => void;
  onCreate: (sewing: boolean) => void;
  onLink: (id: string, sewing: boolean) => void;
  onSelect: () => void;
  onSewing: (sewing: boolean) => void;
  onUnlink: () => void;
}) {
  const sewingId = useId();
  const [sewing, setSewing] = useState(true);
  const [selected, setSelected] = useState('');
  const existing = candidates.find(({ id }) => id === selected);
  const checked = partner?.sewing ?? sewing;
  const sewingOption = (
    <label
      htmlFor={sewingId}
      className={
        pieceActionGrid +
        ' cursor-pointer hover:bg-pageBg has-[:disabled]:cursor-default has-[:disabled]:text-labelColor'
      }
    >
      <span className='col-start-2'>Sync sewing</span>
      <span className='relative col-start-3 block size-4 shrink-0'>
        <CheckboxCommon
          name={sewingId}
          checked={checked}
          disabled={disabled}
          aria-label='Sync sewing'
          aria-describedby={sewingId + '-hint'}
          className='size-4 border-labelColor enabled:hover:border-textColor disabled:opacity-40'
          onChange={partner ? onSewing : setSewing}
        />
        {checked && (
          <CheckIcon
            width={12}
            height={12}
            aria-hidden
            className='pointer-events-none absolute inset-0 m-auto text-bgColor'
          />
        )}
      </span>
      <span id={sewingId + '-hint'} className='sr-only'>
        Mirrors sewing operations when their pieces have linked partners.
      </span>
    </label>
  );

  return (
    <details className='group/mirror min-w-0' open={partner || feedback ? true : undefined}>
      <summary
        ref={summaryRef}
        className={
          pieceActionGrid +
          ' cursor-pointer list-none text-control hover:bg-pageBg group-open/mirror:bg-pageBg focus:outline-none [&::-webkit-details-marker]:hidden'
        }
      >
        <InspectorIcon kind='mirror' />
        <span className='flex min-w-0 items-center gap-2'>
          <span className='shrink-0'>Mirror</span>
          {partner && (
            <span
              className='truncate text-micro text-labelColor'
              title={'Linked to ' + partner.name}
            >
              Linked to {partner.name}
            </span>
          )}
          {!partner && blocked && (
            <span className='truncate text-micro text-labelColor'>
              {layers.length > 1
                ? layers.length + ' linked layers'
                : layers.length === 1
                  ? 'Linked layer'
                  : 'Copy only'}
            </span>
          )}
        </span>
        <ChevronDownIcon
          width={14}
          height={14}
          aria-hidden
          className='shrink-0 justify-self-end -rotate-90 text-labelColor transition-transform group-open/mirror:rotate-0 motion-reduce:transition-none'
        />
      </summary>

      <div className='grid border-b border-hairline py-1 text-control'>
        {partner ? (
          <>
            <Button
              type='button'
              size='xs'
              variant='default'
              onClick={onSelect}
              disabled={disabled}
              aria-label={'Select partner ' + partner.name}
              className={pieceActionRow}
            >
              <InspectorIcon kind='mirror' />
              <span className='min-w-0 truncate'>{partner.name}</span>
              <ArrowRightIcon width={14} height={14} aria-hidden className='shrink-0' />
            </Button>
            {sewingOption}
            <Button
              type='button'
              size='xs'
              variant='default'
              disabled={disabled}
              onClick={onUnlink}
              className={pieceActionRow}
              title='Keeps both pieces and their existing seams'
            >
              <span className='col-start-2'>Unlink pair</span>
            </Button>
          </>
        ) : (
          <>
            <Button
              type='button'
              size='xs'
              variant='default'
              disabled={disabled}
              onClick={onCopy}
              className={pieceActionRow}
              title='Creates an independent piece'
            >
              <InspectorIcon kind='copy' />
              <span>Create mirrored copy</span>
            </Button>
            {blocked ? (
              <>
                {layers.map(({ id, name, current }) => (
                  <Button
                    key={id}
                    type='button'
                    size='xs'
                    variant='default'
                    disabled={disabled}
                    className={pieceActionRow}
                    onClick={() => onDetachLayer(id)}
                    title='Detach the layer and keep its piece and seams'
                  >
                    <InspectorIcon kind='lining' />
                    <span className='min-w-0 truncate'>
                      {current ? 'Detach layer' : 'Detach ' + name}
                    </span>
                  </Button>
                ))}
                <p className='py-1 pl-7 pr-1 text-micro leading-relaxed text-labelColor'>
                  {layers.length ? 'Detach to enable linked mirroring.' : blocked}
                </p>
              </>
            ) : (
              <>
                <Button
                  type='button'
                  size='xs'
                  variant='default'
                  disabled={disabled}
                  onClick={() => onCreate(sewing)}
                  className={pieceActionRow}
                  title='Syncs outline, grain, and seam allowance'
                >
                  <PlusIcon width={16} height={16} aria-hidden className='shrink-0' />
                  <span>Create linked mirror</span>
                </Button>
                {sewingOption}
                {candidates.length > 0 && (
                  <div className='grid'>
                    <label className={pieceActionGrid + ' py-1 text-micro text-labelColor'}>
                      <span className='col-start-2 col-span-2 grid min-w-0 gap-1'>
                        Link existing piece
                        <Select
                          native
                          className='text-control'
                          disabled={disabled}
                          value={existing?.id ?? ''}
                          onChange={(event) => setSelected(event.currentTarget.value)}
                        >
                          <option value=''>Choose matching piece</option>
                          {candidates.map(({ id, name }) => (
                            <option key={id} value={id}>
                              {name}
                            </option>
                          ))}
                        </Select>
                      </span>
                    </label>
                    <Button
                      type='button'
                      size='xs'
                      variant='default'
                      disabled={disabled || !existing}
                      className={pieceActionRow}
                      onClick={() => existing && onLink(existing.id, sewing)}
                    >
                      <span className='col-start-2'>Link selected piece</span>
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {feedback && (
          <p
            role={feedback.error ? 'alert' : 'status'}
            className={
              feedback.error
                ? 'border-t border-hairline pt-2 leading-relaxed text-highlightColor'
                : 'sr-only'
            }
          >
            {feedback.text}
          </p>
        )}
      </div>
    </details>
  );
}
