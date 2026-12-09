import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDb } from '@/database/client';
import { activeNames, addAssignment, planNewAssignment, type NewAssignment, type PersonnelRole, type StoredScheduleRow } from '@/repositories/personnel-changes';

const control = 'w-full min-w-0 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink';
function localToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

export function PersonnelAssignments({ rows, loading }: { rows: StoredScheduleRow[]; loading: boolean }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(localToday);
  const [form, setForm] = useState<NewAssignment>(() => ({ role:'leader', shift:'Day', machine:'SLF01', start:localToday(), end:null, name:'', crew:null }));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const update = (p: Partial<NewAssignment>) => { setForm(f => ({...f,...p})); setMessage(''); };
  const display = (names: string[]) => names.length === 1 ? names[0] : names.length ? `Conflict: ${names.join(' / ')}` : 'Unassigned';
  const knownNames = Array.from(new Set(rows.map(r => r[form.role]).filter((n): n is string => Boolean(n?.trim())))).sort();
  const save = async () => {
    setSaving(true); setMessage('');
    try {
      planNewAssignment(rows, form);
      await addAssignment(await getDb(), form);
      setDate(form.start); setOpen(false); setForm(f => ({...f,name:''}));
      setMessage('Assignment added. Existing history is unchanged.');
      await client.invalidateQueries();
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };
  return <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-semibold">Shift assignment matrix</h3><p className="text-xs text-ink-3">Supervisor for the whole shift, leader for each flame machine.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs">As of <input className="rounded-md border border-line bg-surface px-2 py-1 text-xs" type="date" value={date} onChange={e=>setDate(e.target.value)} /></label>
        <Button variant="primary" disabled={loading || saving} onClick={()=>{setOpen(v=>!v);setMessage('');}}><Plus size={15}/> {open ? 'Close form' : 'Add person / assignment'}</Button>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {(['Day','Night'] as const).map(shift => {
        const supervisor = activeNames(rows,{role:'supervisor',shift,machine:'',effective:date});
        return <div key={shift} className="rounded-xl border border-line bg-surface-2 p-3">
          <h4 className="text-sm font-semibold">{shift} shift</h4>
          <p className="mt-2 text-xs text-ink-3">Supervisor</p><p className="break-words font-medium">{display(supervisor)}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-2">
            {['SLF01','SLF02'].map(machine => <div className="min-w-0" key={machine}><p className="text-xs text-ink-3">{machine} · Leader</p><p className="break-words text-sm">{display(activeNames(rows,{role:'leader',shift,machine,effective:date}))}</p></div>)}
          </div>
        </div>;
      })}
    </div>
    {open && <div className="space-y-3 rounded-xl border border-line bg-surface-2 p-3">
      <p className="text-xs text-ink-3">Add a name to a vacant position for the selected date range. For an occupied position use Personnel changes below.</p>
      <fieldset disabled={saving || loading} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1"><span>Role</span><select className={control} value={form.role} onChange={e=>update({role:e.target.value as PersonnelRole})}><option value="leader">Leader</option><option value="supervisor">Supervisor</option></select></label>
        <label className="space-y-1"><span>Shift</span><select className={control} value={form.shift} onChange={e=>update({shift:e.target.value as NewAssignment['shift']})}><option>Day</option><option>Night</option></select></label>
        <label className="space-y-1"><span>Machine</span>{form.role==='leader'?<select className={control} value={form.machine} onChange={e=>update({machine:e.target.value})}><option value="SLF01">Flame 1</option><option value="SLF02">Flame 2</option></select>:<div className={control}>All machines</div>}</label>
        <label className="space-y-1"><span>Crew (optional)</span><input className={control} value={form.crew??''} onChange={e=>update({crew:e.target.value || null})}/></label>
        <label className="space-y-1 sm:col-span-2"><span>Full name</span><input className={control} list="known-personnel-names" value={form.name} onChange={e=>update({name:e.target.value})} placeholder="New or existing name"/><datalist id="known-personnel-names">{knownNames.map(n=><option key={n} value={n}/>)}</datalist></label>
        <label className="space-y-1"><span>Start date</span><input type="date" className={control} value={form.start} onChange={e=>update({start:e.target.value})}/></label>
        <label className="space-y-1"><span>End date (optional)</span><input type="date" className={control} value={form.end??''} onChange={e=>update({end:e.target.value || null})}/></label>
      </fieldset>
      <div className="flex gap-2"><Button variant="primary" disabled={saving || loading || !form.name.trim() || !form.start} onClick={()=>void save()}>{saving?'Saving…':'Save new assignment'}</Button><Button disabled={saving} onClick={()=>{setOpen(false);setMessage('');}}>Cancel</Button></div>
    </div>}
    {message && <p className="break-words text-xs" role="status">{message}</p>}
  </div>;
}
