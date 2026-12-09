import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { getDb } from '@/database/client';
import { useImprovementPanel, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { createProject } from '@/repositories/projects.repo';
import { todayISO } from '@/utils/dates';
import { ProjectEditSchema, type ProjectEdit } from '@/validators/improvement.schema';
import { ProjectForm } from './ProjectSheet';

export function blankProject(owner: string | null): ProjectEdit {
  return {
    name: '',
    description: null,
    objective: null,
    sponsor: null,
    ownerName: owner,
    team: [],
    departmentName: null,
    priority: 'medium',
    status: 'planned',
    methodology: 'pdca',
    phase: 'Plan',
    startDate: todayISO(),
    targetDate: null,
    progress: 0,
    baselineValue: null,
    targetValue: null,
    actualValue: null,
    metricUnit: null,
    risks: null,
    lessonsLearned: null,
  };
}

export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = typeof localStorage !== 'undefined' ? localStorage.getItem('wms.author') : null;
  const [form, setForm] = useState<ProjectEdit>(() => blankProject(me));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const panel = useImprovementPanel();
  const refresh = useRefreshImprovement();
  const toast = useToast();

  const close = () => {
    setForm(blankProject(me));
    setError(null);
    onClose();
  };
  const submit = async () => {
    const parsed = ProjectEditSchema.safeParse(form);
    if (!parsed.success) {
      setError([...new Set(parsed.error.issues.map((i) => i.message))].join('. '));
      return;
    }
    setSaving(true);
    try {
      const created = await createProject(await getDb(), parsed.data);
      await refresh();
      toast.success(`${created.code} created`, 'Add milestones, actions and savings in its detail panel.');
      close();
      panel.openProject(created.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="New improvement project"
      description="Name, owner and dates are enough to start. Everything else can be filled in later."
      className="w-[640px]"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving || form.name.trim().length < 3} onClick={() => void submit()}>
            {saving ? 'Creating…' : 'Create project'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ProjectForm form={form} patch={(p) => setForm((f) => ({ ...f, ...p }))} compact />
        {error ? <p className="mt-3 text-xs text-bad-ink">{error}</p> : null}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
