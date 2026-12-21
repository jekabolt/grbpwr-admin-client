// СТЕНД РЯДА ЛИЦ: настоящий `FiltersBar` раздела задач и настоящий `AvatarPicker` из кита.
// Люди приходят из настоящего `assigneePiles` по настоящей доске — то есть проверяется вся
// цепочка «карточки → кучки → ряд → сужение», а не одна её половина.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  applyFilters,
  assigneePiles,
  emptyFilters,
  FiltersBar,
  PhoneFilterGroups,
} from '../src/components/managers/tasks/components/filters-bar';

const card = (id: number, assignees: string[]) =>
  ({
    id,
    task: { assignees, assignee: assignees[0] ?? '', priority: 'TASK_PRIORITY_UNKNOWN' },
  }) as any;

// «Я» — x. Карточка 5 держит меня ВТОРЫМ: витрина показывает y.
const BOARD = [
  card(1, ['x']),
  card(2, ['x', 'y']),
  card(3, ['y']),
  card(4, []),
  card(5, ['y', 'x']),
];

const client = new QueryClient();
client.setQueryData(['admins'], {
  admins: [
    { username: 'x', publicUsername: 'yauhen', name: 'Yauhen' },
    { username: 'y', publicUsername: 'a_long_public_username', name: 'Yauhen' },
  ],
});

function Harness() {
  const [filters, setFilters] = useState(emptyFilters);
  const people = assigneePiles(BOARD);
  const visible = applyFilters(BOARD, filters, 'x');
  const phone = window.innerWidth < 640;
  const Filters = phone ? PhoneFilterGroups : FiltersBar;
  return (
    <div style={{ padding: 12 }}>
      <Filters
        projects={[]}
        projectId={0}
        onProjectChange={() => {}}
        filters={filters}
        onChange={setFilters}
        showMine
        people={people}
        showArchived={false}
        onToggleArchived={() => {}}
        onClear={() => setFilters(emptyFilters)}
      />
      <div id='visible'>{visible.map((t) => t.id).join(',')}</div>
      <div id='filters'>{JSON.stringify(filters)}</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <Harness />
  </QueryClientProvider>,
);
