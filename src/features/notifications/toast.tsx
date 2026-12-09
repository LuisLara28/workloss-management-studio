import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

type Tone = 'info' | 'success' | 'warning' | 'error';
interface Toast {
  id: number;
  title: string;
  description?: string;
  tone: Tone;
}

const Ctx = createContext<((t: Omit<Toast, 'id'>) => void) | null>(null);

const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: XCircle };
const iconTone = { info: 'text-ink-2', success: 'text-good', warning: 'text-warn', error: 'text-bad' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      window.setTimeout(() => dismiss(id), t.tone === 'error' ? 8000 : 4500);
    },
    [dismiss],
  );

  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[340px] flex-col gap-2">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const Icon = icons[t.tone];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24 }}
                transition={{ duration: 0.18 }}
                className="pointer-events-auto flex gap-2.5 rounded-lg border border-line bg-surface p-3 shadow-pop"
              >
                <Icon size={16} className={cn('mt-0.5 shrink-0', iconTone[t.tone])} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{t.title}</p>
                  {t.description ? <p className="mt-0.5 text-xs break-words text-ink-3">{t.description}</p> : null}
                </div>
                <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="self-start rounded p-0.5 text-ink-3 hover:text-ink">
                  <X size={14} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const push = useContext(Ctx);
  if (!push) throw new Error('useToast outside ToastProvider');
  return useMemo(
    () => ({
      info: (title: string, description?: string) => push({ title, description, tone: 'info' }),
      success: (title: string, description?: string) => push({ title, description, tone: 'success' }),
      warning: (title: string, description?: string) => push({ title, description, tone: 'warning' }),
      error: (title: string, description?: string) => push({ title, description, tone: 'error' }),
    }),
    [push],
  );
}
