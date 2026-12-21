import { NotebookPen } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const journalModule: FeatureModule = {
  id: 'journal',
  path: '/journal',
  title: 'Journal',
  summary: 'Write about your day, one entry per page.',
  icon: NotebookPen,
  group: 'days',
  mobileTab: true,
  loadPage: () => import('./JournalPage'),
};
