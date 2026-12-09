import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useHasDemo } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { loadDemoData, removeDemoData } from '@/repositories/demo.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { shiftISO, todayISO } from '@/utils/dates';

interface DemoCtx {
  hasDemo: boolean;
  busy: boolean;
  load: () => void;
  requestRemove: () => void;
}

const Ctx = createContext<DemoCtx | null>(null);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function DemoProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const hasDemo = useHasDemo();
  const [confirming, setConfirming] = useState(false);

  const load = useMutation({
    mutationFn: async () => loadDemoData(await getDb(), generateDemoDataset(shiftISO(todayISO(), -1))),
    onSuccess: async () => {
      await qc.invalidateQueries();
      toast.success('Demo data loaded', '90 days of fictional production on Flame 1, Flame 2 and Bake.');
    },
    onError: (e) => toast.error('Demo data was not loaded', message(e)),
  });

  const remove = useMutation({
    mutationFn: async () => removeDemoData(await getDb()),
    onSuccess: async () => {
      setConfirming(false);
      await qc.invalidateQueries();
      toast.success('Demo data removed', 'Only your own records remain.');
    },
    onError: (e) => toast.error('Demo data was not removed', message(e)),
  });

  const value = useMemo<DemoCtx>(
    () => ({
      hasDemo: Boolean(hasDemo.data),
      busy: load.isPending || remove.isPending,
      load: () => load.mutate(),
      requestRemove: () => setConfirming(true),
    }),
    [hasDemo.data, load, remove.isPending],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Remove demo data?"
        description="Deletes every demo order, investigation, action and project. Records you created or imported are kept, including any machine or program they use."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep demo data
            </Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {remove.isPending ? 'Removing…' : 'Remove demo data'}
            </Button>
          </>
        }
      />
    </Ctx.Provider>
  );
}

export function useDemo(): DemoCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDemo outside DemoProvider');
  return ctx;
}
