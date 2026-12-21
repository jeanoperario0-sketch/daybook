import { Repeat } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const habitsModule: FeatureModule = {
  id: 'habits',
  path: '/habits',
  title: 'Habits',
  summary: 'Routines you want to keep, and your streaks.',
  icon: Repeat,
  group: 'tracking',
  mobileTab: false,
  loadPage: () => import('./HabitsPage'),
  pages: [
    { path: 'new', loadPage: () => import('./HabitEditorPage') },
    { path: ':habitId', loadPage: () => import('./HabitDetailPage') },
    { path: ':habitId/edit', loadPage: () => import('./HabitEditorPage') },
  ],
};
