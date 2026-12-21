import { Flag } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const goalsModule: FeatureModule = {
  id: 'goals',
  path: '/goals',
  title: 'Goals',
  summary: 'Longer aims, broken into steps you can see progress on.',
  icon: Flag,
  group: 'tracking',
  mobileTab: false,
  loadPage: () => import('./GoalsPage'),
};
