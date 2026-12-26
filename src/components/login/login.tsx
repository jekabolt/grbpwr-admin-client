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
    <div className='h-screen flex items-center justify-center'>
      <Formik
        initialValues={{ username: '', password: '' }}
        validationSchema={LoginSchema}
        onSubmit={handleLoginSubmit}
      >
        {({ isSubmitting, handleSubmit }) => (
          <form onSubmit={handleSubmit} className='items-center flex flex-col gap-4 w-64'>
            <div className='flex w-20 justify-center'>
              <GrbpwrMark className='w-full text-textColor' />
            </div>
            <div className='w-full space-y-3'>
              <Field as={Input} name='username' placeholder='username' className='h-10' />

              <Field
                as={Input}
                name='password'
                placeholder='password'
                className='h-10 text-reading'
                type='password'
              />
            </div>

            {generalError && (
              <Text variant='error' size='small' className='text-center'>
                {generalError}
              </Text>
            )}

            <div className='w-full flex justify-center'>
              <Button size='lg' type='submit' className='uppercase' disabled={isSubmitting}>
                Login
              </Button>
            </div>
          </form>
        )}
      </Formik>
    </div>
  );
};
