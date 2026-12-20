import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { clearAuthToken } from 'api/auth-headers';
import ProtectedRoute from 'components/login/protectedRoute';
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { Button, Loader, Text } from 'ui';
import { usd } from 'components/console/model';
import { useConsoleData } from 'components/console/use-console';
import { CONSOLE_AI_PROVIDERS, ConsoleNav, ConsoleSpend } from 'components/console/console-nav';
import { SnackBar } from './snackbar';

// The console host (console.<base>): the operator's shell. A guarded frame, a sign-out, the teams
// page at `/` and the AI providers panel (keys, routes, spend) beside it — its only door.

function ConsoleLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { total, loading, error } = useConsoleData();
  const signOut = () => {
    authService.SignOut({ device: undefined }).catch(() => undefined);
    clearAuthToken();
    queryClient.clear();
    navigate('/', { replace: true });
  };
  return (
    <div className='min-h-screen bg-pageBg'>
      <div className='flex h-12 items-center justify-between border-borderColor bg-bgColor px-4 md:border-b md:px-gutter'>
        <div className='flex items-center gap-8'>
          <Text component='span'>
            <b>lekalo</b> · <b>console</b>
          </Text>
          <ConsoleNav className='hidden md:flex' />
        </div>
        <div className='flex items-baseline gap-4'>
          {!loading && !error && (
            <span className='hidden whitespace-nowrap tabular-nums md:inline'>
              <Text variant='label' component='span'>
                ai spend
              </Text>{' '}
              {usd(total)}
            </span>
          )}
          <Button variant='underline' onClick={signOut}>
            log out
          </Button>
        </div>
      </div>
      {/* a phone: the two words and the spend on a second line (mockup a, 375) */}
      <div className='flex items-center justify-between gap-2 border-b border-borderColor bg-bgColor px-4 pb-3 md:hidden'>
        <ConsoleNav />
        <ConsoleSpend />
      </div>
      <main className='p-4 md:p-gutter'>
        <Suspense fallback={<Loader />}>
          <Outlet />
        </Suspense>
      </main>
      <SnackBar />
    </div>
  );
}

export default function ConsoleApp({
  home,
  aiProviders,
}: {
  home?: React.ReactNode;
  aiProviders?: React.ReactNode;
}) {
  return (
    <Routes>
      <Route
        path='/'
        element={
          <ProtectedRoute>
            <ConsoleLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={home ?? null} />
        <Route path={CONSOLE_AI_PROVIDERS.slice(1)} element={aiProviders ?? null} />
      </Route>
      <Route path='*' element={<Navigate to='/' replace />} />
    </Routes>
  );
}
