import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { MobileBottomBar } from 'components/managers/media/components/media-mobile';
import { ROUTES, SECTION } from 'constants/routes';
import { Link } from 'react-router-dom';
import { Toolbar, Button, Text } from 'ui';
import { FittingCardList } from './components/fitting-card-list';

export function Fittings() {
  const { canWrite } = usePermissions();
  const canCreate = canWrite(SECTION.fittings);
  return (
    <div className='flex flex-col gap-gutter pb-24 lg:pb-16'>
      <Toolbar layout='page'>
        <Text variant='uppercase' size='large'>
          fittings
        </Text>
        {canCreate && (
          <Button
            size='lg'
            variant='main'
            className='[@media(pointer:coarse)]:min-h-11 uppercase max-lg:hidden'
            asChild
          >
            <Link to={ROUTES.addFitting}>+ create</Link>
          </Button>
        )}
      </Toolbar>

      <FittingCardList />

      {/* Phone: the create action sits at the thumb, as upload does in media. */}
      {canCreate && (
        <div className='lg:hidden'>
          <MobileBottomBar>
            <Button variant='main' size='lg' className='min-h-11 w-full' asChild>
              <Link to={ROUTES.addFitting}>+ new fitting</Link>
            </Button>
          </MobileBottomBar>
        </div>
      )}
    </div>
  );
}
