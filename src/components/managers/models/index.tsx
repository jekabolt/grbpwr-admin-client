import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { Link } from 'react-router-dom';
import { Button, Text } from 'ui';
import { ModelCardList } from './components/model-card-list';

export function Models() {
  const { canWrite } = usePermissions();
  return (
    <div className='flex flex-col gap-gutter pb-16'>
      <div className='-mx-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-borderColor bg-bgColor px-stack py-3'>
        <Text variant='uppercase' size='large'>
          models
        </Text>
        {canWrite(SECTION.models) && (
          <Button
            size='lg'
            variant='main'
            className='[@media(pointer:coarse)]:min-h-11 uppercase'
            asChild
          >
            <Link to={ROUTES.addModel}>create new</Link>
          </Button>
        )}
      </div>

      <ModelCardList />
    </div>
  );
}
