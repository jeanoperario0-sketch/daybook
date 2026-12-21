import type { Migration } from '../migration';
import { initialSchema } from './001-initial';
import { journalSchema } from './002-journal';
import { productivitySchema } from './003-productivity';
import { trackingSchema } from './004-tracking';
import { mediaSchema } from './005-media';

/** Every schema migration, in order. Append new migrations; never edit shipped ones. */
export const schemaMigrations: readonly Migration[] = [
  initialSchema,
  journalSchema,
  productivitySchema,
  trackingSchema,
  mediaSchema,
];

/** Application tables created by the schema (excluding bookkeeping). */
export const applicationTables = [
  'app_settings',
  'security_settings',
  'journal_entries',
  'journal_tags',
  'journal_entry_tags',
  'journal_categories',
  'todos',
  'todo_categories',
  'todo_completions',
  'grocery_lists',
  'grocery_items',
  'grocery_categories',
  'mood_entries',
  'mood_observations',
  'habits',
  'habit_logs',
  'goals',
  'goal_milestones',
  'goal_updates',
  'attachments',
  'calendar_events',
  'reminders',
  'backup_history',
] as const;

export type ApplicationTable = (typeof applicationTables)[number];
