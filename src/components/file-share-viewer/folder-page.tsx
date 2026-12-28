import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { extensionOf } from 'components/managers/files/utils/format';
import {
  BlurhashImage,
  Button,
  CalloutBox,
  DownloadIcon,
  Placeholder,
  Section,
  SectionStack,
  Text,
  Tile,
  Tiles,
} from 'ui';
import {
  fetchFolderShare,
  folderItemEndpoint,
  folderItemPicture,
  folderZipEndpoint,
  type FolderShareItem,
  type FolderShareState,
} from './components/meta';
import { Shell } from './page';

/** The tile frame of the library grid. */
const FRAME_RATIO = '4/5';

/** A tile picture: the photo thumbnail / file preview, else (none or failed) the extension plate. */
function FolderTilePicture({ token, item }: { token: string; item: FolderShareItem }) {
  const src = folderItemPicture(token, item);
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <Placeholder
        label={extensionOf(item.file_name ?? '')}
        className='w-full'
        style={{ aspectRatio: FRAME_RATIO }}
      />
    );
  }
  return (
    <span className='relative block w-full bg-pageBg' style={{ aspectRatio: FRAME_RATIO }}>
      <BlurhashImage
        src={src}
        alt={item.file_name ?? ''}
        onError={() => setFailed(true)}
        className='absolute inset-0 block h-full w-full object-contain object-center'
      />
    </span>
  );
}

/**
 * ПУБЛИЧНАЯ СТРАНИЦА ПАПКИ `/fd/{token}` — без логина (вариант «a · grid», выбор владельца 05.12).
 * Шапка: имя папки, «N files», «download all» (один ZIP всего списка). Затем по блоку на путь
 * (корень без заголовка, подпапка — путь заголовком), в блоке сетка плиток как в библиотеке:
 * картинка (миниатюра фото / превью файла / плашка расширения) и имя в одну строку. Плитка
 * открывает файл как ссылка на файл, значок — скачивает.
 */
export function FolderShareViewerPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [state, setState] = useState<FolderShareState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let dead = false;
    setState({ phase: 'loading' });
    if (!token) {
      setState({ phase: 'invalid' });
      return;
    }
    fetchFolderShare(token).then((next) => {
      if (!dead) setState(next);
    });
    return () => {
      dead = true;
    };
  }, [token, attempt]);

  const name = state.phase === 'ready' ? state.meta.folder_name ?? '' : '';
  useEffect(() => {
    document.title = name || 'folder';
  }, [name]);

  useEffect(() => {
    const tag = document.querySelector('meta[name="viewport"]');
    if (!tag) return;
    const before = tag.getAttribute('content') ?? '';
    tag.setAttribute('content', 'width=device-width, initial-scale=1');
    return () => {
      tag.setAttribute('content', before);
    };
  }, []);

  const groups = useMemo(() => {
    const items = state.phase === 'ready' ? state.meta.items ?? [] : [];
    const byPath = new Map<string, FolderShareItem[]>();
    items.forEach((item) => {
      const path = item.path ?? '';
      byPath.set(path, [...(byPath.get(path) ?? []), item]);
    });
    return [...byPath.entries()];
  }, [state]);

  if (state.phase === 'loading') {
    return (
      <Shell>
        <Section>
          <Text size='micro' variant='label' component='p'>
            loading…
          </Text>
        </Section>
      </Shell>
    );
  }

  if (state.phase === 'invalid' || state.phase === 'broken') {
    return (
      <Shell>
        <CalloutBox tone='error'>
          <Text component='p'>
            <b>{"the link doesn't work"}</b>
          </Text>
        </CalloutBox>
      </Shell>
    );
  }

  if (state.phase === 'offline') {
    return (
      <Shell>
        <Section>
          <div className='space-y-2.5'>
            <Text component='p'>no connection</Text>
            <Button
              type='button'
              variant='main'
              size='lg'
              className='min-h-11'
              onClick={() => setAttempt((n) => n + 1)}
            >
              retry
            </Button>
          </div>
        </Section>
      </Shell>
    );
  }

  const count = state.meta.items?.length ?? 0;

  return (
    <Shell>
      <SectionStack>
        <Section>
          <div className='flex flex-wrap items-end justify-between gap-2.5'>
            <div className='min-w-0 space-y-1'>
              <Text component='h1' className='break-all font-bold'>
                {name || 'folder'}
              </Text>
              <Text variant='label' component='p' className='tabular-nums'>
                {count} {count === 1 ? 'file' : 'files'}
              </Text>
            </div>
            {count > 0 && (
              <Button asChild variant='main' size='lg' className='min-h-11'>
                <a href={folderZipEndpoint(token)} rel='noopener'>
                  download all
                </a>
              </Button>
            )}
          </div>
        </Section>
        {groups.map(([path, items]) => (
          <Section key={path || '.'} title={path || undefined}>
            <Tiles min={120}>
              {items.map((item) => {
                const fileName = item.file_name || 'file';
                return (
                  <div key={`${item.source}-${item.id}`} className='relative'>
                    <a
                      href={folderItemEndpoint(token, item, false)}
                      target='_blank'
                      rel='noopener noreferrer'
                      className='group block h-full'
                    >
                      <Tile
                        media={<FolderTilePicture token={token} item={item} />}
                        name={
                          <span className='flex min-h-8 items-center pr-8'>
                            <span className='truncate'>{fileName}</span>
                          </span>
                        }
                        title={fileName}
                        lowercase
                        className='group-hover:border-textColor'
                      />
                    </a>
                    <Button
                      asChild
                      className='ui-menu-row absolute bottom-1 right-1 inline-flex size-8 items-center justify-center p-0 hover:bg-pageBg'
                    >
                      <a
                        href={folderItemEndpoint(token, item, true)}
                        rel='noopener'
                        aria-label={`download ${fileName}`}
                        title='download'
                      >
                        <DownloadIcon />
                      </a>
                    </Button>
                  </div>
                );
              })}
            </Tiles>
          </Section>
        ))}
      </SectionStack>
    </Shell>
  );
}
