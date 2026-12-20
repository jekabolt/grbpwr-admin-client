// STAND FOR «what came in the address signs in only where this browser started it». The real
// ConfirmLink, OAuthReturn, MyTeams, ConsoleLogin and the team Layout with their real hooks, the real `api/api`
// and the real generated client; only the network is the probe's (https://stub.invalid answers,
// everything else is aborted). The host is the page's own: the probe serves this bundle at
// https://beta.lekalo.studio (the root) and https://acc-switch-a.beta.lekalo.studio (a team).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { clearAuthToken } from '../src/api/auth-headers';
import { postProviderForm, startProvider } from '../src/components/auth/oauth';
import { ConsoleLogin } from '../src/components/auth/console-login';
import { ConfirmLink } from '../src/components/auth/signup';
import { MyTeams, OAuthReturn } from '../src/components/auth/teams';
import { Layout } from '../src/components/shell/layout';
import { currentHost } from '../src/lib/host';

declare global {
  interface Window {
    __loc: string;
    __start: typeof startProvider;
    __link: typeof postProviderForm;
  }
}

window.__start = startProvider;
window.__link = postProviderForm;

const qc = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

function Spy() {
  const loc = useLocation();
  window.__loc = loc.pathname;
  return null;
}

function Root() {
  const navigate = useNavigate();
  const onSignedIn = () => navigate('/', { replace: true });
  const session = {
    out: (to: '/' | '/login') => {
      clearAuthToken();
      navigate(to, { replace: true });
    },
  };
  return (
    <Routes>
      <Route path='/confirm' element={<ConfirmLink onSignedIn={onSignedIn} />} />
      <Route path='/auth/oauth' element={<OAuthReturn onSignedIn={onSignedIn} />} />
      <Route path='/teams' element={<MyTeams session={session} />} />
      <Route path='/console' element={<ConsoleLogin onSignedIn={onSignedIn} />} />
      <Route path='/login' element={<div id='at-login'>login</div>} />
      <Route path='/' element={<div id='at-home'>home</div>} />
    </Routes>
  );
}

function Team() {
  return (
    <Routes>
      <Route
        path='/main'
        element={
          <Layout>
            <div id='at-main'>main</div>
          </Layout>
        }
      />
      <Route path='/' element={<div id='at-login'>login</div>} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <BrowserRouter>
      <Spy />
      {currentHost().kind === 'team' ? <Team /> : <Root />}
    </BrowserRouter>
  </QueryClientProvider>,
);
