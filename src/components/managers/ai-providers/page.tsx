import { useSearchParams } from 'react-router-dom';
import { CalloutBox, SectionStack, Text, ViewSwitch, type ViewSwitchOption } from 'ui';
import { useAiConfig } from './utils/hooks';
import { ProvidersView } from './views/providers';
import { RoutesView } from './views/routes';
import { SpendView } from './views/spend';

// The operator console → AI providers: which services may spend money, which model answers which
// job, and what it cost. Mounted on the console host only (console-layout.tsx); no team host draws
// it, and the server answers these RPCs to the console's operator alone (console_only), so the page
// has no gate of its own: the console's sign-in is it. Two views in ?view= (accounting reports pattern: the selection lives in searchParams,
// so a view is a link); `providers` is the default and is not written into the address.
type AiView = 'providers' | 'spend';

const VIEWS: readonly ViewSwitchOption<AiView>[] = [
  { value: 'providers', label: 'providers', hint: 'switches, keys and routes' },
  { value: 'spend', label: 'spend', hint: 'what the calls cost, by provider and by account' },
];

export function AiProviders() {
  const [params, setParams] = useSearchParams();
  const view: AiView = params.get('view') === 'spend' ? 'spend' : 'providers';
  const setView = (next: AiView) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'providers') p.delete('view');
        else p.set('view', next);
        return p;
      },
      { replace: true },
    );

  const config = useAiConfig();
  const data = config.data;

  return (
    <div className='flex w-full flex-col gap-4 pb-16'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <Text component='h1' variant='uppercase' size='large'>
          ai providers
        </Text>
        <ViewSwitch label='ai providers view' value={view} options={VIEWS} onChange={setView} />
      </div>

      <SectionStack>
        {config.isError && (
          <CalloutBox tone='error'>
            <Text size='micro'>
              couldn't read the AI config
              {config.error instanceof Error && config.error.message
                ? `: ${config.error.message}`
                : ''}
            </Text>
          </CalloutBox>
        )}

        {view === 'providers' && (
          <>
            <ProvidersView config={data} loading={config.isPending} />
            <RoutesView config={data} loading={config.isPending} />
          </>
        )}

        {view === 'spend' && <SpendView config={data} />}
      </SectionStack>
    </div>
  );
}
