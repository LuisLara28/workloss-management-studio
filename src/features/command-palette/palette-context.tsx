import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface PaletteCtx {
  open: boolean;
  setOpen: (v: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (v: boolean) => void;
}

const Ctx = createContext<PaletteCtx | null>(null);

export function PaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const value = useMemo(() => ({ open, setOpen, shortcutsOpen, setShortcutsOpen }), [open, shortcutsOpen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePalette(): PaletteCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePalette outside PaletteProvider');
  return ctx;
}
