import { LayoutGrid } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const dashboardModule: FeatureModule = {
  id: 'dashboard',
  path: '/',
  title: 'Dashboard',
  summary: 'Today at a glance, and the way into every part of your daybook.',
  icon: LayoutGrid,
  group: 'days',
  mobileTab: true,
  loadPage: () => import('./DashboardPage'),
};
