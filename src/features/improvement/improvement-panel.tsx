import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useMasterData } from '@/app/queries';
import { getDb } from '@/database/client';
import { listLookups } from '@/repositories/actions.repo';
import { listPriorities } from '@/repositories/investigations.repo';
import { listDefects } from '@/repositories/masterdata.repo';
import { ActionSheet } from '@/features/actions/ActionSheet';
import { InvestigationSheet } from '@/features/investigations/InvestigationSheet';
import { ProjectSheet } from '@/features/projects/ProjectSheet';

type Target = { kind: 'investigation' | 'action' | 'project'; id: number } | null;

interface Ctx {
  openInvestigation: (id: number) => void;
  openAction: (id: number) => void;
  openProject: (id: number) => void;
  close: () => void;
}

const PanelCtx = createContext<Ctx | null>(null);

/** Opens investigation, action and project details from anywhere (tables, Kanban, alerts, other sheets). */
export function ImprovementPanelProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target>(null);
  const close = useCallback(() => setTarget(null), []);
  const value = useMemo<Ctx>(
    () => ({
      openInvestigation: (id) => setTarget({ kind: 'investigation', id }),
      openAction: (id) => setTarget({ kind: 'action', id }),
      openProject: (id) => setTarget({ kind: 'project', id }),
      close,
    }),
    [close],
  );
  return (
    <PanelCtx.Provider value={value}>
      {children}
      <InvestigationSheet id={target?.kind === 'investigation' ? target.id : null} onClose={close} />
      <ActionSheet id={target?.kind === 'action' ? target.id : null} onClose={close} />
      <ProjectSheet id={target?.kind === 'project' ? target.id : null} onClose={close} />
    </PanelCtx.Provider>
  );
}

export function useImprovementPanel(): Ctx {
  const ctx = useContext(PanelCtx);
  if (!ctx) throw new Error('useImprovementPanel outside its provider');
  return ctx;
}

/** Shared lookups for improvement forms. */
export function useImprovementLookups() {
  const master = useMasterData();
  const q = useQuery({
    queryKey: ['improvement-lookups'],
    queryFn: async () => {
      const db = await getDb();
      const [priorities, lookups, defects] = await Promise.all([listPriorities(db), listLookups(db), listDefects(db)]);
      return { priorities, defects, ...lookups };
    },
  });
  return { master: master.data, ...q.data };
}

/** Invalidates every query that shows improvement data. */
export function useRefreshImprovement() {
  const qc = useQueryClient();
  return useCallback(async () => {
    await Promise.all(
      ['investigations', 'investigation', 'actions', 'action', 'history', 'overview', 'alerts', 'improvement-lookups', 'subtasks', 'dependencies', 'investigation-orders', 'projects', 'project', 'milestones', 'savings', 'project-investigations'].map((k) =>
        qc.invalidateQueries({ queryKey: [k] }),
      ),
    );
  }, [qc]);
}
