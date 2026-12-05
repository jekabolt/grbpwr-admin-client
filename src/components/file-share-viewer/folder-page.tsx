import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { formatBytes } from 'components/managers/files/utils/format';
import { Button, CalloutBox, Section, SectionStack, Text } from 'ui';
import {
  fetchFolderShare,
  folderItemEndpoint,
  type FolderShareItem,
  type FolderShareState,
} from './components/meta';
import { Shell } from './page';

/**
 * ПУБЛИЧНАЯ СТРАНИЦА ПАПКИ `/fd/{token}` — без логина. Те же примитивы, что у страницы файла:
 * шапка с именем папки, затем по блоку на подпапку (путь — заголовок блока), в блоке строки
 * «имя · размер · open · download». Каждая строка ведёт на те же байты, что и ссылка на файл.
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
          <div className='space-y-1'>
            <Text component='h1' className='break-all font-bold'>
              {name || 'folder'}
            </Text>
            <Text variant='label' component='p' className='tabular-nums'>
              {count} {count === 1 ? 'file' : 'files'}
            </Text>
          </div>
        </Section>
        {groups.map(([path, items]) => (
          <Section key={path || '.'} title={path || undefined}>
            <div className='flex flex-col'>
              {items.map((item) => {
                const size = Number(item.size_bytes ?? 0);
                return (
                  <div
                    key={`${item.source}-${item.id}`}
                    className='flex flex-wrap items-center gap-2 border-b border-hairline py-1.5 last:border-b-0'
                  >
                    <div className='min-w-0 flex-1'>
                      <Text component='p' className='break-all'>
                        {item.file_name || 'file'}
                      </Text>
                      {size > 0 && (
                        <Text size='micro' variant='label' component='p'>
                          {formatBytes(size)}
                        </Text>
                      )}
                    </div>
                    <Button asChild variant='secondary' size='xs' className='min-h-11 lg:min-h-0'>
                      <a
                        href={folderItemEndpoint(token, item, false)}
                        target='_blank'
                        rel='noopener noreferrer'
                      >
                        open
                      </a>
                    </Button>
                    <Button asChild variant='main' size='xs' className='min-h-11 lg:min-h-0'>
                      <a href={folderItemEndpoint(token, item, true)} rel='noopener'>
                        download
                      </a>
                    </Button>
                  </div>
                );
              })}
            </div>
          </Section>
        ))}
      </SectionStack>
    </Shell>
  );
}
