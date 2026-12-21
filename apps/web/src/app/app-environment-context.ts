import type { ApplicationServices } from '@daybook/application';
import type { PlatformAdapters } from '@daybook/platform';
import { createContext, useContext } from 'react';

export interface AppEnvironment {
  readonly services: ApplicationServices;
  readonly adapters: PlatformAdapters;
}

export const AppEnvironmentContext = createContext<AppEnvironment | null>(null);

/** Application services and platform adapters, built once at start-up. */
export function useAppEnvironment(): AppEnvironment {
  const value = useContext(AppEnvironmentContext);
  if (!value) throw new Error('useAppEnvironment must be used inside <AppProvider>.');
  return value;
}
