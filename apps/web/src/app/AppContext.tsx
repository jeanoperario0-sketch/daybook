import { ServicesProvider } from '@daybook/features';
import type { ReactNode } from 'react';
import { AppEnvironmentContext, type AppEnvironment } from './app-environment-context';

export function AppProvider({ value, children }: { value: AppEnvironment; children: ReactNode }) {
  return (
    <AppEnvironmentContext.Provider value={value}>
      <ServicesProvider value={value.features}>{children}</ServicesProvider>
    </AppEnvironmentContext.Provider>
  );
}
