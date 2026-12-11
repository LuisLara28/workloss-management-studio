import { useEffect, useRef } from 'react';
import { useToast } from '@/features/notifications/toast';
import { checkForUpdates, loadUpdateSettings, updatesAvailable } from '@/services/updates';

/** Once per launch: if a newer release is in the updates folder, say so. Silent when nothing is set up or found. */
export function UpdateWatcher() {
  const toast = useToast();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !updatesAvailable()) return;
    done.current = true;
    const t = window.setTimeout(() => {
      void (async () => {
        try {
          const s = await loadUpdateSettings();
          if (!s.checkOnStart || !s.folder) return;
          const r = await checkForUpdates(s);
          const next = r.available[0];
          if (next) toast.info(`Version ${next.version} is ready to install`, 'Open Settings, Updates to see what changed and install it.');
        } catch {
          // A missing or unreachable folder (shared drive offline) is not worth interrupting the start for.
        }
      })();
    }, 4000);
    return () => window.clearTimeout(t);
  }, [toast]);
  return null;
}
