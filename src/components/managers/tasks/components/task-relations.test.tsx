import { renderToStaticMarkup } from 'react-dom/server';
import { AddDoor, BoardEmpty, HATCH, placeholderClass } from 'ui';
import { expect, it, vi } from 'vitest';
import { emptyTaskInsert, type Task } from '../api/types';
import { TaskRelations } from './task-relations';

vi.mock('../hooks/useTasks', () => ({
  useTasks: () => ({ data: { tasks: [] } }),
  useTask: () => ({}),
  useCreateTask: vi.fn(),
  useSetTaskParent: vi.fn(),
  useAddTaskRelation: vi.fn(),
  useDeleteTaskRelation: vi.fn(),
}));

const task: Task = {
  id: 1,
  boardId: 2,
  task: emptyTaskInsert(),
  ticker: 'ST-1',
  status: 'TASK_STATUS_TODO',
  statusSince: '',
  statusSinceApprox: false,
  position: 0,
  media: [],
  files: [],
  folders: [],
  statusHistory: [],
  checklist: [],
  createdBy: '',
  createdAt: '',
  updatedAt: '',
  startedAt: '',
  archivedAt: '',
  parentTaskId: 0,
  relations: [],
  subtaskTotal: 0,
  subtaskDone: 0,
};

it('uses the kit hatch and label plate for both task slots', () => {
  const html = renderToStaticMarkup(<TaskRelations task={task} canWrite />);
  expect(html.split(HATCH)).toHaveLength(3);
  for (const noun of ['subtask', 'blocker']) {
    expect(html).toContain(`class="${placeholderClass({ part: 'plate' })}">+ ${noun}</span>`);
  }
  expect(renderToStaticMarkup(<TaskRelations task={task} canWrite={false} />)).toBe('');
});

it('hatches empty tiles and lanes, leaving inline controls plain', () => {
  expect(renderToStaticMarkup(<BoardEmpty>empty</BoardEmpty>)).toContain(HATCH);
  expect(renderToStaticMarkup(<AddDoor shape='tile'>photo</AddDoor>)).toContain(HATCH);
  expect(renderToStaticMarkup(<AddDoor shape='inline'>task</AddDoor>)).not.toContain(HATCH);
});
