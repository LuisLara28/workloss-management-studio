import { useCallback, useState } from 'react';
import { isValidLayout, PRESET_LAYOUTS, type DashboardPreset, type LayoutItem } from './layout';

const KEY = 'wms.dashboard.layout';

export function readLayout(fallback: DashboardPreset): LayoutItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return isValidLayout(raw) ? raw : PRESET_LAYOUTS[fallback];
  } catch {
    return PRESET_LAYOUTS[fallback];
  }
}

export function writeLayout(layout: LayoutItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    /* layout still applies for this session */
  }
}

/** Overview layout saved on this computer (local storage), starting from the default preset. */
export function useDashboardLayout(preset: DashboardPreset): [LayoutItem[], (next: LayoutItem[]) => void] {
  const [layout, setLayout] = useState<LayoutItem[]>(() => readLayout(preset));
  const set = useCallback((next: LayoutItem[]) => {
    setLayout(next);
    writeLayout(next);
  }, []);
  return [layout, set];
}
