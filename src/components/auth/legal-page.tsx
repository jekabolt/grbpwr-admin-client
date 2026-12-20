import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Section, Text } from 'ui';

import privacy from './legal/privacy.md?raw';
import terms from './legal/terms.md?raw';

const DOCS = { terms, privacy } as const;

type Block =
  | { kind: 'title'; text: string }
  | { kind: 'head'; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; items: string[] };

/** The small markdown the legal drafts use: `#`, `##`, `- ` lists, paragraphs, `code`. */
export function parseLegal(md: string): Block[] {
  const out: Block[] = [];
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) out.push({ kind: 'head', text: line.slice(3) });
    else if (line.startsWith('# ')) out.push({ kind: 'title', text: line.slice(2) });
    else if (line.startsWith('- ')) {
      const last = out[out.length - 1];
      if (last?.kind === 'list') last.items.push(line.slice(2));
      else out.push({ kind: 'list', items: [line.slice(2)] });
    } else out.push({ kind: 'para', text: line });
  }
  return out;
}

const plain = (s: string) => s.replace(/`([^`]+)`/g, '$1');

function Para({ children }: { children: ReactNode }) {
  return (
    <Text size='reading' component='p' className='max-w-[42rem]'>
      {children}
    </Text>
  );
}

/** `/terms` and `/privacy` on the root host: the draft text as it stands. */
export function LegalPage({ doc }: { doc: keyof typeof DOCS }) {
  const compact = useMediaQuery('(max-width: 760px)');
  const blocks = parseLegal(DOCS[doc]);
  const title = blocks.find((b) => b.kind === 'title');
  const headings = blocks.flatMap((block, index) =>
    block.kind === 'head' ? [{ id: `${doc}-${index}`, text: block.text }] : [],
  );
  return (
    <main className='lk-article lk-legal'>
      <header className='lk-page-heading'>
        <h1>{title?.kind === 'title' ? title.text : doc}</h1>
        <Link to={doc === 'terms' ? '/privacy' : '/terms'}>
          {doc === 'terms' ? 'Read the privacy notice' : 'Read the terms of use'}
        </Link>
      </header>
      <div className='lk-reading-layout'>
        <nav className='lk-reading-index' aria-label='Document contents'>
          <details open={!compact}>
            <summary>On this page</summary>
            <ul>
              {headings.map(({ id, text }) => (
                <li key={id}>
                  <Link to={`#${id}`}>{text}</Link>
                </li>
              ))}
            </ul>
          </details>
        </nav>
        <Section className='lk-legal-document'>
          {blocks.map((b, i) => {
            if (b.kind === 'title') return null;
            if (b.kind === 'head')
              return (
                <h2 key={i} id={`${doc}-${i}`}>
                  {b.text}
                </h2>
              );
            if (b.kind === 'list')
              return (
                <ul key={i} className='list-disc pl-5'>
                  {b.items.map((it) => (
                    <li key={it}>
                      <Text size='reading' component='span'>
                        {plain(it)}
                      </Text>
                    </li>
                  ))}
                </ul>
              );
            return <Para key={i}>{plain(b.text)}</Para>;
          })}
        </Section>
      </div>
    </main>
  );
}
