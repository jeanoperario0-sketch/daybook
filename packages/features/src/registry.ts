import { calendarModule } from './calendar/module';
import { dashboardModule } from './dashboard/module';
import { goalsModule } from './goals/module';
import { groceriesModule } from './groceries/module';
import { habitsModule } from './habits/module';
import { journalModule } from './journal/module';
import { moodModule } from './mood/module';
import { settingsModule } from './settings/module';
import { todoModule } from './todo/module';
import type { FeatureGroup, FeatureId, FeatureModule } from './shared/feature-module';

/** Every feature module, in navigation order. */
export const featureModules: readonly FeatureModule[] = [
  dashboardModule,
  journalModule,
  calendarModule,
  todoModule,
  groceriesModule,
  moodModule,
  habitsModule,
  goalsModule,
  settingsModule,
];

export const findFeature = (id: FeatureId): FeatureModule => {
  const module = featureModules.find((candidate) => candidate.id === id);
  if (!module) throw new Error(`Unknown feature: ${id}`);
  return module;
};

/** The feature whose route matches a URL path, or undefined. */
export const featureForPath = (pathname: string): FeatureModule | undefined =>
  featureModules.find((module) =>
    module.path === '/'
      ? pathname === '/'
      : pathname === module.path || pathname.startsWith(`${module.path}/`),
  );

export const featuresInGroup = (group: FeatureGroup): readonly FeatureModule[] =>
  featureModules.filter((module) => module.group === group);
