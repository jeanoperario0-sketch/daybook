import { Smile } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const moodModule: FeatureModule = {
  id: 'mood',
  path: '/mood',
  title: 'Mood Tracker',
  summary: 'A quick daily record of how you feel.',
  icon: Smile,
  group: 'tracking',
  mobileTab: false,
  loadPage: () => import('./MoodPage'),
};
