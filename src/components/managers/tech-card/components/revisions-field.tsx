import { common_TechCardRevision } from 'api/proto-http/admin';
import { formatTechCardDate } from 'components/managers/tech-cards/components/utils';
import { FoldCaret, Pill, Row, Section, Text } from 'ui';

// Auto-journal (Q1/§2.1): who / what / when across the card's significant transitions. This is a
// READ-ONLY server-stamped log now — the old free-text "add revision" editor is gone. Entries are
// appended by the backend (create / update / approved / released / role_assigned / reverted …) and
// arrive on common_TechCard.revisions. This is NOT fit history — fitting verdicts live in fittings.
//
// Deliberately a FLAT newest-first list of rows: grouping by day and filtering with diffs were the
// two options this pick did not take. Do not add them here.

// action / section arrive as lower_snake enum strings; render them as readable chips.
function humanize(v?: string): string {
  return (v || '').replace(/_/g, ' ').trim();
}

// green = a gate was passed · red = something was undone · grey = a routine edit.
function actionTone(action?: string): 'ok' | 'warn' | 'mut' {
  const a = (action || '').toLowerCase();
  if (a.includes('approve') || a.includes('release')) return 'ok';
  if (a.includes('revert') || a.includes('reject') || a.includes('delete')) return 'warn';
  return 'mut';
}

export function RevisionsField({ revisions }: { revisions?: common_TechCardRevision[] }) {
  const rows = revisions ?? [];

  // Newest first — the server appends chronologically; a changelog reads best most-recent-on-top.
  const ordered = [...rows].reverse();

  return (
    <Section title='change log'>
      {ordered.length === 0 ? (
        <Text size='micro' variant='label'>
          no changes yet
        </Text>
      ) : (
        ordered.map((r, i) => {
          const section = r.section && humanize(r.section) !== 'other' ? humanize(r.section) : '';
          const author = [section, r.author || '—'].filter(Boolean).join(' · ');
          const summary = (
            <span className='flex min-w-0 flex-1 items-center gap-2'>
              <Pill tone={actionTone(r.action)}>{humanize(r.action) || 'updated'}</Pill>
              <Text size='micro' component='span' className='min-w-0 truncate' title={author}>
                {author}
              </Text>
            </span>
          );
          const date = (
            <Text size='micro' variant='label' component='span' className='shrink-0'>
              {formatTechCardDate(r.createdAt)}
            </Text>
          );
          return (
            <div key={i} className='min-w-0 border-b border-hairline last:border-b-0'>
              {r.changeNote || author.length > 16 ? (
                <details className='group'>
                  <summary className='flex list-none items-center gap-2'>
                    {summary}
                    {date}
                    <FoldCaret open='details' />
                  </summary>
                  <div className='select-text pb-2 whitespace-pre-wrap [overflow-wrap:anywhere]'>
                    <Text size='micro' variant='label'>
                      {author}
                    </Text>
                    {r.changeNote && <Text>{r.changeNote}</Text>}
                  </div>
                </details>
              ) : (
                <Row label={summary} value={date} />
              )}
            </div>
          );
        })
      )}
    </Section>
  );
}
