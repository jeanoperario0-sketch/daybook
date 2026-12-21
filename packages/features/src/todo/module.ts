import { ListTodo } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const todoModule: FeatureModule = {
  id: 'todo',
  path: '/todo',
  title: 'To-Do',
  summary: 'Tasks you mean to get done, today or soon.',
  icon: ListTodo,
  group: 'lists',
  mobileTab: true,
  loadPage: () => import('./TodoHomePage'),
  pages: [
    { path: 'tasks', loadPage: () => import('./TodoTasksPage') },
    { path: 'new', loadPage: () => import('./TaskEditorPage') },
    { path: ':taskId', loadPage: () => import('./TaskEditorPage') },
  ],
};
