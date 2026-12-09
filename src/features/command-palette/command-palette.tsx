import { AnimatePresence, motion } from 'motion/react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Kbd } from '@/components/ui/kbd';
import { cn } from '@/utils/cn';
import { useAppCommands, type Command } from './commands';
import { usePalette } from './palette-context';

function score(c: Command, q: string): number {
  if (!q) return 1;
  const label = c.label.toLowerCase();
  const hay = `${label} ${c.group.toLowerCase()} ${(c.keywords ?? '').toLowerCase()}`;
  if (label.startsWith(q)) return 3;
  if (label.includes(q)) return 2;
  return q.split(/\s+/).every((t) => hay.includes(t)) ? 1 : 0;
}

export function CommandPalette() {
  const { open, setOpen } = usePalette();
  const commands = useAppCommands();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return commands
      .map((c) => ({ c, s: score(c, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c);
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    setOpen(false);
    window.setTimeout(c.run, 10);
  };

  const groups = useMemo(() => {
    const map = new Map<string, { c: Command; i: number }[]>();
    results.forEach((c, i) => map.set(c.group, [...(map.get(c.group) ?? []), { c, i }]));
    return [...map.entries()];
  }, [results]);

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]">
          <motion.div className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} onClick={() => setOpen(false)} />
          <motion.div
            role="dialog"
            aria-label="Command palette"
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.14, ease: [0.2, 0.7, 0.2, 1] }}
            className="relative w-[600px] max-w-[92vw] overflow-hidden rounded-xl border border-line bg-surface shadow-pop"
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search size={15} className="text-ink-3" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActive((a) => Math.min(a + 1, results.length - 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActive((a) => Math.max(a - 1, 0));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    run(results[active]);
                  } else if (e.key === 'Escape') {
                    setOpen(false);
                  }
                }}
                placeholder="Type a command or search…"
                aria-label="Command"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
              />
              <Kbd>Esc</Kbd>
            </div>
            <div ref={listRef} className="max-h-[380px] overflow-y-auto p-1.5">
              {results.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-ink-3">No commands match “{query}”.</p>
              ) : (
                groups.map(([group, items]) => (
                  <div key={group} className="mb-1">
                    <p className="px-2.5 pt-2 pb-1 text-2xs font-medium text-ink-3">{group}</p>
                    {items.map(({ c, i }) => (
                      <button
                        key={c.id}
                        type="button"
                        data-index={i}
                        onMouseMove={() => setActive(i)}
                        onClick={() => run(c)}
                        className={cn(
                          'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px]',
                          i === active ? 'bg-surface-3 text-ink' : 'text-ink-2',
                        )}
                      >
                        <c.icon size={15} className="shrink-0 text-ink-3" />
                        <span className="flex-1 truncate">{c.label}</span>
                        {c.hint ? <span className="text-2xs text-ink-3">{c.hint}</span> : null}
                        {i === active ? <CornerDownLeft size={13} className="text-ink-3" /> : null}
                      </button>
                    ))}
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
