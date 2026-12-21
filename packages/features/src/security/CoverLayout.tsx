import { useEffect, type ReactNode } from 'react';
import { useServices } from '../shared/services-context';

interface CoverLayoutProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}

/**
 * The closed daybook: a full-screen bookcloth cover with the ribbon showing at
 * its foot. Used for every screen shown while the app is locked or being set up.
 * Screenshots are blocked while it is visible (Android).
 */
export function CoverLayout({ title, description, children }: CoverLayoutProps) {
  const { setSecureScreen } = useServices();
  useEffect(() => {
    void setSecureScreen(true);
    return () => void setSecureScreen(false);
  }, [setSecureScreen]);

  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-x-hidden bg-sidebar px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-sidebar-foreground">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-3 rounded-2xl border border-white/10 md:inset-5"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute right-[18%] bottom-0 h-14 w-5 bg-sidebar-ribbon ribbon-notch"
      />
      <p className="font-display text-2xl text-white">Daybook</p>
      <main className="relative mt-10 flex w-full max-w-sm flex-1 flex-col items-center text-center">
        <h1 className="font-display text-3xl leading-tight text-white">{title}</h1>
        {description && <div className="mt-3 text-sidebar-muted-foreground">{description}</div>}
        <div className="mt-8 flex w-full flex-col items-center">{children}</div>
      </main>
    </div>
  );
}
