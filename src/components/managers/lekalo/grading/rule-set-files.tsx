import { useRef, useState } from 'react';
import { Button, Select } from 'ui';
import { downloadFile } from 'lib/pattern-export/download';
import { exportRuleSet, reviewRuleSet, type RuleCatalog } from './rule-catalog';

export function RuleSetFiles({
  library,
  edit,
  accept,
}: {
  library: RuleCatalog;
  edit: boolean;
  accept: (catalog: RuleCatalog) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const garments = [
    ...new Map(library.rules.map((r) => [r.garment.toLowerCase(), r.garment])).values(),
  ];
  const [garment, choose] = useState(garments[0] ?? '');
  const [busy, reading] = useState(false);
  const [error, warn] = useState('');
  const [review, show] = useState<ReturnType<typeof reviewRuleSet>>();
  async function load(file: File) {
    reading(true);
    warn('');
    show(undefined);
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('Choose a rule set up to 8 MB.');
      show(reviewRuleSet(library, await file.text()));
    } catch (e) {
      warn(
        e instanceof Error && !(e instanceof SyntaxError)
          ? e.message
          : 'Choose a Lekalo rule set (.json).',
      );
    } finally {
      reading(false);
    }
  }
  return (
    <div className='min-h-0 overflow-auto overscroll-contain px-2 pb-2'>
      {garments.length > 0 && (
        <div className='flex flex-wrap items-center gap-1 border-b border-hairline py-1'>
          <Select
            native
            className='min-w-0 flex-1'
            aria-label='Garment set'
            value={garment}
            onChange={(e) => choose(e.target.value)}
          >
            {garments.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
          <Button
            size='xs'
            type='button'
            variant='secondary'
            onClick={(event) =>
              downloadFile(
                exportRuleSet(library, garment),
                'lekalo-rules-' + garment.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.json',
                'application/json',
                event.currentTarget.parentElement ?? undefined,
              )
            }
          >
            EXPORT SET
          </Button>
        </div>
      )}
      <p className='py-2 text-labelColor'>
        One garment type · all versions · mm. Point assignments stay in the project.
      </p>
      {edit && (
        <>
          <input
            hidden
            ref={input}
            type='file'
            accept='.json'
            aria-label='Grading rule set'
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void load(file);
            }}
          />
          <Button
            type='button'
            size='xs'
            variant='secondary'
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? 'READING…' : 'IMPORT SET'}
          </Button>
          {error && (
            <div role='alert' className='py-1 text-error'>
              {error}
            </div>
          )}
          {review && (
            <div className='py-2'>
              <b>{review.garment}</b> ·{' '}
              {review.changes.length
                ? 'Existing links keep their versions.'
                : 'Already up to date.'}
              {review.changes.map((c) => (
                <div key={c.name} className='py-1'>
                  {c.name} · {c.from ? 'v' + c.from + ' → ' : 'NEW '}v{c.to}
                </div>
              ))}
              {!!review.changes.length && (
                <Button size='xs' type='button' onClick={() => accept(review.catalog)}>
                  ADD TO LIBRARY
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
