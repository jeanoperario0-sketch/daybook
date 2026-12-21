import { cn } from '@daybook/ui';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { InkSeal } from './delight';

export interface ToastOptions {
  readonly message: string;
  /** One follow-up action, such as Undo. */
  readonly action?: { readonly label: string; readonly run: () => void };
  /** Stamps an ink seal beside the message, for a milestone. */
  readonly seal?: boolean;
  readonly durationMs?: number;
}

interface Toast extends ToastOptions {
  readonly id: number;
}

const ToastContext = createContext<(toast: ToastOptions) => void>(() => undefined);

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);

/** One short message at a time, announced politely, with an optional action. */
export function Toaster({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const counter = useRef(0);

  const show = useCallback((options: ToastOptions) => {
    counter.current += 1;
    setToast({ ...options, id: counter.current });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => setToast(null),
      toast.durationMs ?? (toast.action ? 8000 : 4000),
    );
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className={cn(
          'pointer-events-none fixed inset-x-0 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+0.75rem)] z-50 flex justify-center px-4 md:bottom-6 md:pl-[var(--spacing-sidebar)]',
          // Full-screen pages keep their own tools at the bottom, so notices go to the top there.
          'in-data-immersive:top-[calc(env(safe-area-inset-top)+0.75rem)] in-data-immersive:bottom-auto in-data-immersive:md:top-6 in-data-immersive:md:bottom-auto',
        )}
      >
        {toast && (
          <div
            key={toast.id}
            className={cn(
              'pointer-events-auto flex max-w-md items-center gap-4 rounded-lg bg-sidebar py-2.5 pr-2.5 pl-4 text-sm text-sidebar-foreground shadow-lg',
              !toast.action && 'pr-4',
            )}
          >
            {toast.seal && <InkSeal />}
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
                className="rounded-md px-3 py-1.5 font-bold text-sidebar-ribbon hover:bg-sidebar-accent"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
