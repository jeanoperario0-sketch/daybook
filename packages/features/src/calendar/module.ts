import { CalendarDays } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const calendarModule: FeatureModule = {
  id: 'calendar',
  path: '/calendar',
  title: 'Calendar',
  summary: 'Your days by week and month, with everything dated in one view.',
  icon: CalendarDays,
  group: 'days',
  mobileTab: true,
  loadPage: () => import('./CalendarPage'),
};
