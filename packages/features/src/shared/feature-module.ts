import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

export type FeatureId =
  | 'dashboard'
  | 'journal'
  | 'todo'
  | 'groceries'
  | 'calendar'
  | 'mood'
  | 'habits'
  | 'goals'
  | 'settings';

/**
 * Navigation groups. They encode how the areas relate, and drive both the
 * desktop sidebar sections and which areas get a mobile tab.
 */
export type FeatureGroup = 'days' | 'lists' | 'tracking' | 'system';

export const featureGroupLabels: Record<FeatureGroup, string> = {
  days: 'Days',
  lists: 'Lists',
  tracking: 'Tracking',
  system: 'App',
};

/**
 * A feature module: one product area. The shell builds routes and navigation
 * from these descriptors and never imports a feature's internals.
 */
export interface FeatureModule {
  readonly id: FeatureId;
  /** Route path. The dashboard owns `/`. */
  readonly path: string;
  /** Name shown in navigation and as the page heading. */
  readonly title: string;
  /** One sentence on what the area is for, in the user's terms. */
  readonly summary: string;
  readonly icon: LucideIcon;
  readonly group: FeatureGroup;
  /** Shown as a tab in the mobile bottom bar; the rest sit under "More". */
  readonly mobileTab: boolean;
  /** Lazy page loader, so each area is its own bundle chunk. */
  readonly loadPage: () => Promise<{ default: ComponentType }>;
  /** Further pages under the area's path, such as `entries` or `:entryId`. */
  readonly pages?: readonly FeaturePage[];
}

export interface FeaturePage {
  /** Path relative to the module path. */
  readonly path: string;
  readonly loadPage: () => Promise<{ default: ComponentType }>;
  /** Full-screen on phones: the bottom tab bar and top bar step aside (used by the editor). */
  readonly immersive?: boolean;
}
