import { ROUTES } from 'constants/routes';
import { Link } from 'react-router-dom';
import { Toolbar, Button, SectionStack, Text } from 'ui';
import { HackerAccounts } from './components/accounts';
import { HackerInvites } from './components/invites';

export function HackerManager() {
  return (
    <div className='flex flex-col w-full gap-4 pb-16'>
      <Toolbar layout='page'>
        <Text variant='uppercase' size='large'>
          grbpwr hacker
        </Text>
        <Button variant='secondary' size='sm' className='ui-menu-row' asChild>
          <Link to={ROUTES.members}>back to members</Link>
        </Button>
      </Toolbar>

      <SectionStack>
        <HackerInvites />
        <HackerAccounts />
      </SectionStack>
    </div>
  );
}
