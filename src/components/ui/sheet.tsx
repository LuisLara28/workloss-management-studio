import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Maximize2, Minimize2, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const MIN_WIDTH = 380;
const widthKey = (id: string) => `wms.sheet.width.${id}`;

function storedWidth(id: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(widthKey(id)));
    return Number.isFinite(v) && v >= MIN_WIDTH ? v : fallback;
  } catch {
    return fallback;
  }
}

const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, MIN_WIDTH), window.innerWidth * 0.96));

/** Copies text, with a fallback for webviews without the asynchronous clipboard. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('Copy is not available here');
  }
}

/** Small "copy" button with a confirmation tick. */
export function CopyButton({ text, label = 'Copy name' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      onClick={() => void copyText(text).then(() => setDone(true), () => setDone(false))}
      aria-label={`${label}: ${text}`}
      title={done ? 'Copied' : `${label}: ${text}`}
      className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
    >
      {done ? <Check size={14} className="text-good-ink" /> : <Copy size={14} />}
    </button>
  );
}

/**
 * Right-hand side panel for details and editing. Its width can be dragged from the left edge (or changed with the
 * arrow keys on that edge) and is remembered per kind of panel; it can also fill the window. Long titles wrap and can
 * be copied whole.
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  actions,
  children,
  width = 560,
  label,
  panelId,
  copy,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** Default width in px (the user's dragged width wins). */
  width?: number;
  /** Accessible name when the title is not plain text. */
  label?: string;
  /** Kind of panel, so each kind remembers its own width (orders, investigations…). */
  panelId?: string;
  /** Full name offered by the copy button (program, investigation…); the plain-text title when omitted. */
  copy?: string | null;
}) {
  const id = panelId ?? 'details';
  const [w, setW] = useState(() => storedWidth(id, width));
  const [full, setFull] = useState(false);
  const drag = useRef<{ startX: number; startW: number } | null>(null);
  const copyValue = copy ?? (typeof title === 'string' ? title : null);

  useEffect(() => setW(storedWidth(id, width)), [id, width]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  useEffect(() => {
    if (!open) setFull(false);
  }, [open]);

  const save = (value: number) => {
    try {
      localStorage.setItem(widthKey(id), String(value));
    } catch {
      /* the width still applies until the panel closes */
    }
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (full) return;
    e.preventDefault();
    drag.current = { startX: e.clientX, startW: w };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setW(clampWidth(drag.current.startW + (drag.current.startX - e.clientX)));
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    save(w);
  };
  const onHandleKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = clampWidth(w + (e.key === 'ArrowLeft' ? 40 : -40));
    setW(next);
    save(next);
  };

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-40">
          <motion.div className="absolute inset-0 bg-black/25" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            data-surface="dialog"
            role="dialog"
            aria-label={label ?? (typeof title === 'string' ? title : 'Details')}
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}
            style={{ width: full ? '100vw' : w }}
            className={full ? 'absolute inset-0 flex flex-col bg-surface shadow-pop' : 'absolute top-0 right-0 flex h-full max-w-[96vw] flex-col border-l border-line bg-surface shadow-pop'}
          >
            {!full ? (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Panel width"
                aria-valuemin={MIN_WIDTH}
                aria-valuenow={w}
                tabIndex={0}
                title="Drag to resize · arrow keys change the width"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onDoubleClick={() => {
                  setW(width);
                  save(width);
                }}
                onKeyDown={onHandleKey}
                className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-accent/25 focus-visible:bg-accent/40"
              />
            ) : null}
            <header className="flex items-start gap-2 border-b border-line px-5 py-3.5">
              <div className="min-w-0 flex-1" title={copyValue ?? undefined}>
                <h2 className="whitespace-normal break-words text-sm font-medium leading-snug">{title}</h2>
                {subtitle ? <div className="mt-0.5 text-xs text-ink-3">{subtitle}</div> : null}
              </div>
              {actions}
              {copyValue ? <CopyButton text={copyValue} /> : null}
              <button
                type="button"
                onClick={() => setFull((v) => !v)}
                aria-label={full ? 'Exit full screen' : 'Full screen'}
                title={full ? 'Exit full screen' : 'Full screen'}
                className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
              >
                {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button type="button" onClick={onClose} aria-label="Close panel" className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
                <X size={15} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
