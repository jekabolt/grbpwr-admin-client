import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { Suspense, lazy, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, ViewSwitch, Text, Toolbar, ToolbarSpacer } from 'ui';
import commands from './commands.module.css';
import { AttentionBadge } from './components/attention-badge';
import { FabricDirectionReport } from './components/fabric-direction-report';
import { PipelineBoard } from './components/pipeline-board';
import { TechCardList } from './components/tech-card-list';
import { openLines, useFabricDirectionGapCounts } from './components/useFabricDirectionGaps';

type View = 'list' | 'board' | 'direction';

// PLT → PDF (1:1 print of a plotter file): a tool, not a card action — lazy, so the list pays
// nothing until somebody opens it.
const PltToPdfDialog = lazy(() =>
  import('./components/plt-to-pdf-dialog').then((m) => ({ default: m.PltToPdfDialog })),
);

export function TechCards() {
  const { canRead, canWrite } = usePermissions();
  const paused = useWorkspace().readOnly;
  const [pltOpen, setPltOpen] = useState(false);
  // The view lives in the URL (R-1) so a board link is shareable and the spine's "see all" hand-off
  // can target the list. Each view is its own read of the same population, not a re-layout of one:
  // list = ListTechCards, board = GetStylePipeline (W2.9), direction =
  // ListTechCardFabricDirectionGaps (Ф1.8) — the кампания Д1 worklist.
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('view');
  const view: View = viewParam === 'board' || viewParam === 'direction' ? viewParam : 'list';
  const setView = (v: View) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (v === 'list') p.delete('view');
        else p.set('view', v);
        // The direction worklist's own filter is meaningless on the other two views, and a stale
        // ?inactive= left behind would silently re-arm on the way back.
        if (v !== 'direction') p.delete('inactive');
        return p;
      },
      { replace: true },
    );

  // The campaign's remaining count, on the chip that opens it: the ONE bounded call
  // (counts_only + include_inactive), so the room states how much of Д1 is left without anybody
  // opening the worklist. Zero prints nothing — a `0` badge would read as a broken counter rather
  // than as a finished campaign, and the chip is still there to say so when clicked.
  const gapCounts = useFabricDirectionGapCounts(canRead(SECTION.techCards));
  const openDirectionLines = openLines(gapCounts.data);

  return (
    <div className={`${commands.compact} flex flex-col gap-gutter pb-16`}>
      {/* 6.3 — title, view toggle, the attention counter and the page actions on one bar. */}
      <Toolbar
        layout='page'
        className='max-md:gap-2 max-md:[&_:is(button,a)]:px-1! [&_:is(button,a,[role=radio],.ui-menu-row)]:min-h-8! max-md:[&_:is(button,a,[role=radio],.ui-menu-row)]:min-h-7! md:[@media(pointer:coarse)]:[&_:is(button,a)]:min-w-11 [&_a]:inline-flex [&_a]:items-center [&_a]:justify-center'
      >
        <Text component='h1' variant='uppercase' size='large'>
          tech cards
        </Text>
        <ViewSwitch<View>
          label='tech cards view'
          className='max-w-full flex-wrap max-md:flex-auto max-md:[&>*]:flex-auto max-md:[&>*]:justify-center max-md:[&>*]:px-1'
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: 'list' },
            { value: 'board', label: 'board' },
            {
              value: 'direction',
              label: openDirectionLines > 0 ? 'direction ' + openDirectionLines : 'direction',
              hint: 'BOM lines missing fabric direction',
            },
          ]}
        />
        <div className='hidden md:contents'>
          <ToolbarSpacer />
        </div>
        <div className='flex flex-wrap gap-1 max-md:w-full max-md:[&>*]:flex-auto'>
          <AttentionBadge />
          <Button
            size='sm'
            variant='secondary'
            onClick={() => setPltOpen(true)}
            className='min-w-11'
            aria-label='plt → pdf'
            title='print PLT / HP-GL to PDF at 1:1'
          >
            plt<span className='hidden sm:inline'> → pdf</span>
          </Button>
          {paused ? (
            // A suspended team: the create buttons stay where they are, off (the server refuses).
            <>
              <Button size='sm' variant='secondary' disabled>
                + idea
              </Button>
              <Button size='sm' variant='secondary' disabled>
                import
              </Button>
              <Button size='sm' variant='main' disabled>
                + card
              </Button>
            </>
          ) : (
            canWrite(SECTION.techCards) && (
              <>
                <Button size='sm' variant='secondary' asChild>
                  <Link to={`${ROUTES.addTechCard}?stage=TECH_CARD_STAGE_IDEA`}>+ idea</Link>
                </Button>
                <Button size='sm' variant='secondary' asChild>
                  <Link to={ROUTES.techCardImport}>import</Link>
                </Button>
                <Button size='sm' variant='main' asChild>
                  {/* The guided create (onboarding S4): created by its four fields, then the studio's guide. */}
                  <Link to={`${ROUTES.addTechCard}?guided=1`}>+ card</Link>
                </Button>
              </>
            )
          )}
        </div>
      </Toolbar>

      {view === 'board' ? (
        <PipelineBoard />
      ) : view === 'direction' ? (
        <FabricDirectionReport />
      ) : (
        <TechCardList />
      )}

      {pltOpen && (
        <Suspense fallback={null}>
          <PltToPdfDialog open={pltOpen} onOpenChange={setPltOpen} />
        </Suspense>
      )}
    </div>
  );
}
