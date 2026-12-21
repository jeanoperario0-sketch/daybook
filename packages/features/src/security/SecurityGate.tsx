import { createContext, useContext, useState, type ReactNode } from 'react';
import { useLockSnapshot } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { LockScreen } from './LockScreen';
import { RecoveryKeyFlow } from './RecoveryKeyFlow';
import { SetupFlow } from './SetupFlow';
import { useAutoLock } from './use-auto-lock';

const RecoveryRequestContext = createContext<() => void>(() => undefined);

/** Starts the "create a new recovery key" flow from anywhere in the unlocked app. */
// eslint-disable-next-line react-refresh/only-export-components
export const useRequestNewRecoveryKey = () => useContext(RecoveryRequestContext);

/**
 * Renders the app only while it is unlocked and the recovery key has been
 * checked. Every other state shows a cover screen, so no page content is in
 * the document while Daybook is locked.
 */
export function SecurityGate({ children }: { children: ReactNode }) {
  const snapshot = useLockSnapshot();
  const [setupKey, setSetupKey] = useState<string | null>(null);
  const [recoveryRequested, setRecoveryRequested] = useState(false);
  // True from PIN confirmation until the recovery key is in hand. The service reports
  // "unlocked" before setupPin() returns, and the setup screen must stay up meanwhile.
  const [settingUp, setSettingUp] = useState(false);
  useAutoLock(snapshot.status === 'unlocked');

  if (snapshot.status === 'needs-setup' || (settingUp && snapshot.status === 'unlocked')) {
    return (
      <SetupFlow
        onStart={() => setSettingUp(true)}
        onRecoveryKey={(key) => {
          setSetupKey(key);
          setSettingUp(false);
        }}
        onRestored={() => setSettingUp(false)}
        onFailed={() => setSettingUp(false)}
      />
    );
  }

  switch (snapshot.status) {
    case 'starting':
      return (
        <CoverLayout title="Opening Daybook">
          <p role="status" className="text-sidebar-muted-foreground">
            One moment…
          </p>
        </CoverLayout>
      );
    case 'unavailable':
      return (
        <CoverLayout title="Daybook cannot open" description={snapshot.unavailableReason}>
          <p className="text-sm text-sidebar-muted-foreground">
            Daybook keeps your data encrypted and will not store it any other way.
          </p>
        </CoverLayout>
      );
    case 'locked':
      return <LockScreen />;
    case 'unlocked':
      if (!snapshot.recoveryKeyVerified || recoveryRequested) {
        return (
          <RecoveryKeyFlow
            key={setupKey ?? 'new-key'}
            initialKey={setupKey}
            onDone={() => {
              setSetupKey(null);
              setRecoveryRequested(false);
            }}
            {...(recoveryRequested && snapshot.recoveryKeyVerified
              ? { onCancel: () => setRecoveryRequested(false) }
              : {})}
          />
        );
      }
      return (
        <RecoveryRequestContext.Provider value={() => setRecoveryRequested(true)}>
          {children}
        </RecoveryRequestContext.Provider>
      );
  }
}
