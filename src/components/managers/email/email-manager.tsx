// Unified Email screen: one page with Campaigns | Segments tabs. The active tab
// lives in the ?tab query param (default = campaigns) so it survives refresh and
// deep links, and the segment editor's "back" (-> /email-segments, redirected to
// ?tab=segments) lands here on the segments tab. Each tab renders the existing
// full list screen (heading + "new" + cards), so there is no redundant chrome.

import { useSearchParams } from 'react-router-dom';
import { ViewSwitch } from 'ui';
import { EmailCampaigns } from '.';
import { EmailSegments } from './segments';

type EmailTab = 'campaigns' | 'segments';

const TABS: { id: EmailTab; label: string }[] = [
  { id: 'campaigns', label: 'campaigns' },
  { id: 'segments', label: 'segments' },
];

export function EmailManager() {
  const [params, setParams] = useSearchParams();
  const tab: EmailTab = params.get('tab') === 'segments' ? 'segments' : 'campaigns';

  const setTab = (next: EmailTab) => {
    const p = new URLSearchParams(params);
    if (next === 'campaigns') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };

  return (
    <div className='flex flex-col gap-2'>
      <ViewSwitch
        label='email view'
        value={tab}
        options={TABS.map(({ id, label }) => ({ value: id, label }))}
        onChange={setTab}
        className='w-full [&>*]:flex-1 [&>*]:justify-center md:w-auto md:self-start'
      />

      {tab === 'campaigns' ? <EmailCampaigns /> : <EmailSegments />}
    </div>
  );
}

export default EmailManager;
