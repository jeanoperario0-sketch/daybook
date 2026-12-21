import { Settings } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const settingsModule: FeatureModule = {
  id: 'settings',
  path: '/settings',
  title: 'Settings',
  summary: 'Preferences for how Daybook looks and keeps your data.',
  icon: Settings,
  group: 'system',
  mobileTab: false,
  loadPage: () => import('./SettingsPage'),
};
