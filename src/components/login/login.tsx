import { authService } from 'api/api';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import { ROUTES } from 'constants/routes';
import { Field, Formik } from 'formik';
import { FC, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Input, Text, GrbpwrMark } from 'ui';
import * as Yup from 'yup';
import { isTokenExpired } from './protectedRoute';

interface LoginFormValues {
  username: string;
  password: string;
}

// `onSignedIn`: the guard shows this in place of a page whose session died; signing in reopens it.
export const LoginBlock: FC<{ onSignedIn?: () => void }> = ({ onSignedIn }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    const authToken = readAuthToken();
    if (authToken && !isTokenExpired(authToken)) {
      navigate(ROUTES.main, { replace: true });
    }
  }, [navigate]);

  const handleLoginSubmit = async (values: LoginFormValues, { setSubmitting }: any) => {
    try {
      const gen = deviceGeneration();
      const response = await authService.Login(values);
      if (!response.authToken) throw new Error('Invalid credentials');
      writeAuthToken(response.authToken, gen);
      if (onSignedIn && pathname !== ROUTES.login) onSignedIn();
      else navigate(ROUTES.main, { replace: true });
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : 'Invalid username or password. Please try again.';
      setGeneralError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const LoginSchema = Yup.object({
    username: Yup.string().required('Username is required'),
    password: Yup.string().required('Password is required'),
  });

  return (
    <div className='flex min-h-dvh items-center justify-center p-4'>
      <Formik
        initialValues={{ username: '', password: '' }}
        validationSchema={LoginSchema}
        onSubmit={handleLoginSubmit}
      >
        {({ isSubmitting, handleSubmit }) => (
          <form
            onSubmit={handleSubmit}
            className='flex w-full max-w-64 flex-col items-center gap-4'
          >
            <div className='flex w-20 justify-center'>
              <GrbpwrMark className='w-full text-textColor' />
            </div>
            <div className='w-full space-y-3'>
              <Field
                as={Input}
                name='username'
                aria-label='username'
                autoComplete='username'
                placeholder='username'
              />

              <Field
                as={Input}
                name='password'
                aria-label='password'
                autoComplete='current-password'
                placeholder='password'
                className='text-reading'
                type='password'
              />
            </div>

            {generalError && (
              <Text
                variant='error'
                size='small'
                className='max-w-full text-center [overflow-wrap:anywhere]'
              >
                {generalError}
              </Text>
            )}

            <div className='w-full flex justify-center'>
              <Button
                variant='main'
                size='lg'
                type='submit'
                className='w-full uppercase'
                loading={isSubmitting}
                disabled={isSubmitting}
              >
                LOGIN
              </Button>
            </div>
          </form>
        )}
      </Formik>
    </div>
  );
};
