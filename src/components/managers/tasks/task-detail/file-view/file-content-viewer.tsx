import type { LibraryFile } from 'api/proto-http/admin';
import { useMemo, type ReactNode } from 'react';
import { MarkdownView } from 'components/managers/files/note/markdown-view';
import { isMarkdownNote } from 'components/managers/files/utils/reader-find';
import { Button } from 'ui';
import { Centered } from './sheet-table';
import { bytesFromBase64, decodeText, sandboxedHtml, taskFileViewOf } from './file-view';

/** Non-table previews only. Library and task spreadsheets both render through SheetView. */
export function FileContentViewer({
  file,
  content,
  tooLarge,
  isLoading,
  isError,
  isFetching,
  onRetry,
  controls,
  bodyClassName,
}: {
  file: LibraryFile;
  content?: string;
  tooLarge?: boolean;
  isLoading: boolean;
  isError: boolean;
  isFetching?: boolean;
  onRetry: () => void;
  controls?: ReactNode;
  bodyClassName?: string;
}) {
  const parsed = useMemo(() => {
    if (content === undefined || tooLarge) return null;
    try {
      return renderable(file, decodeText(bytesFromBase64(content)));
    } catch {
      return null;
    }
  }, [content, file, tooLarge]);

  let body: ReactNode;
  if (isLoading) {
    body = <Centered label='loading…' />;
  } else if (tooLarge) {
    body = <Centered label='file too large to preview' />;
  } else if (isError) {
    body = (
      <Centered label={isFetching ? 'loading…' : 'file unavailable'}>
        <Button size='xs' variant='secondary' disabled={isFetching} onClick={onRetry}>
          retry
        </Button>
      </Centered>
    );
  } else {
    body = parsed ?? <Centered label='could not read this file' />;
  }

  return (
    <>
      {controls}
      <div className={bodyClassName}>{body}</div>
    </>
  );
}

function renderable(file: LibraryFile, text: string): ReactNode {
  const view = taskFileViewOf(file.fileName, file.contentType);
  if (view === 'html') {
    return (
      <iframe
        title={file.fileName ?? 'file'}
        sandbox=''
        referrerPolicy='no-referrer'
        srcDoc={sandboxedHtml(text)}
        className='block h-full w-full border-0 bg-bgColor'
      />
    );
  }
  // Markdown reads as markdown, the same renderer as the task description.
  const name = (file.fileName ?? '').toLowerCase();
  if (isMarkdownNote(name, file.contentType ?? undefined) || name.endsWith('.markdown')) {
    return <MarkdownView source={text} linksInNewTab className='p-3' />;
  }
  return (
    <pre className='m-0 max-w-[90ch] whitespace-pre-wrap p-3 font-mono text-textBaseSize [overflow-wrap:anywhere]'>
      {text}
    </pre>
  );
}
