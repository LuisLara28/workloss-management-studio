import { isTauri } from '@tauri-apps/api/core';

/** Explicit development-browser session only. Never opens the normal persisted preview DB or desktop DB. */
export const isProductivityDemoPreview = import.meta.env.DEV && typeof window !== 'undefined' && !isTauri()
  && new URLSearchParams(window.location.search).get('productivityDemo') === '1';
