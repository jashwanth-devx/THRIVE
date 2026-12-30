import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastApi {
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
  warning: (title: string, message?: string) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const STYLES: Record<ToastKind, { icon: typeof Info; color: string; bg: string; border: string }> = {
  success: { icon: CheckCircle2, color: 'var(--green)', bg: 'rgba(255,255,255,0.12)', border: 'rgba(255,255,255,0.3)' },
  error: { icon: AlertCircle, color: 'var(--red)', bg: 'rgba(255,255,255,0.12)', border: 'rgba(255,255,255,0.3)' },
  info: { icon: Info, color: 'var(--blue)', bg: 'rgba(255,255,255,0.12)', border: 'rgba(255,255,255,0.3)' },
  warning: { icon: TriangleAlert, color: 'var(--amber)', bg: 'rgba(255,255,255,0.12)', border: 'rgba(255,255,255,0.3)' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      const id = nextId.current++;
      setItems((list) => [...list.slice(-3), { id, kind, title, message }]);
      window.setTimeout(() => dismiss(id), kind === 'error' ? 9000 : 4800);
    },
    [dismiss]
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, message) => push('success', title, message),
      error: (title, message) => push('error', title, message),
      info: (title, message) => push('info', title, message),
      warning: (title, message) => push('warning', title, message),
      dismiss,
    }),
    [push, dismiss]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {typeof document !== 'undefined'
        ? createPortal(
            <div className="pointer-events-none fixed inset-x-0 top-3 z-[120] flex flex-col items-center gap-2 px-3 sm:items-end sm:px-5" aria-live="polite">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const style = STYLES[item.kind];
                  const Icon = style.icon;
                  return (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, x: 28, scale: 0.97 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: 28, scale: 0.96 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl"
                      style={{ background: 'var(--glass)', borderColor: style.border, boxShadow: `0 18px 50px -20px rgba(0,0,0,.65), 0 0 0 1px ${style.border}` }}
                      role="status"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl" style={{ background: style.bg, color: style.color }}>
                        <Icon size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{item.title}</p>
                        {item.message && <p className="mt-0.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{item.message}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => dismiss(item.id)}
                        className="rounded-lg p-1 transition hover:bg-white/5"
                        style={{ color: 'var(--muted)' }}
                        aria-label="Dismiss notification"
                      >
                        <X size={15} />
                      </button>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>,
            document.body
          )
        : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
