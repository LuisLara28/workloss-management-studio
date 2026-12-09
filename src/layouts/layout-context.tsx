import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useAppearance } from '@/features/appearance/appearance';
import { immersiveWorkspace } from '@/features/appearance/theme-identities';
interface LayoutCtx { collapsed: boolean; immersive: boolean; toggle: () => void; }
const Ctx = createContext<LayoutCtx | null>(null);
const KEY = 'wms.sidebar.collapsed';
const IMMERSIVE_KEY = 'wms.sidebar.immersive.collapsed';
function read(key: string, fallback: boolean) {
  try { const value = localStorage.getItem(key); return value === null ? fallback : value === '1'; }
  catch { return fallback; }
}
function save(key: string, value: boolean) { try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* session only */ } }
export function LayoutProvider({ children }: { children: ReactNode }) {
  const { appearance } = useAppearance();
  const immersive = immersiveWorkspace(appearance.style, appearance.workspaceLayout);
  const [classicCollapsed, setClassic] = useState(() => read(KEY, false));
  const [immersiveCollapsed, setImmersive] = useState(() => read(IMMERSIVE_KEY, true));
  const collapsed = immersive ? immersiveCollapsed : classicCollapsed;
  const toggle = useCallback(() => {
    const next = !collapsed;
    if (immersive) { setImmersive(next); save(IMMERSIVE_KEY, next); }
    else { setClassic(next); save(KEY, next); }
  }, [collapsed, immersive]);
  const value = useMemo(() => ({ collapsed, immersive, toggle }), [collapsed, immersive]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useLayout(): LayoutCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLayout outside LayoutProvider');
  return ctx;
}
