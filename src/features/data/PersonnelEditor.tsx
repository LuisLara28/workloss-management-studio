import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getDb } from '@/database/client';
import { PersonnelAssignments } from './PersonnelAssignments';
import { activeNames, applyReplacement, listSchedule, planReplacement, type PersonnelRole, type Replacement, type ScheduleChange } from '@/repositories/personnel-changes';

const control='w-full min-w-0 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink';
function today() { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
export function PersonnelEditor() {
  const client=useQueryClient();
  const schedule=useQuery({queryKey:['personnel-schedule-editor'],queryFn:async()=>listSchedule(await getDb())});
  const rows=schedule.data ?? [];
  const [role,setRole]=useState<PersonnelRole>('leader');
  const [shift,setShift]=useState<'Day'|'Night'>('Day');
  const [machine,setMachine]=useState('SLF01');
  const [effective,setEffective]=useState(today);
  const [next,setNext]=useState('');
  const [includeFuture,setIncludeFuture]=useState(false);
  const [preview,setPreview]=useState<{change:Replacement;plan:ScheduleChange[]}|null>(null);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const [search,setSearch]=useState('');
  const names=activeNames(rows,{role,shift,machine,effective});
  const reset=()=>{setPreview(null);setMessage('');};
  const visible=rows.filter(r=>[r.start,r.end,r.shift,r.machine,r.crew,r.supervisor,r.leader].some(v=>String(v??'').toLowerCase().includes(search.toLowerCase())));
  return <Card><CardHeader title="Personnel changes" description="Replace a leader or supervisor without overwriting earlier assignments."/>
    <div className="space-y-4 p-4 text-sm">
      <PersonnelAssignments rows={rows} loading={schedule.isPending || schedule.isError || saving}/>
      <p className="text-ink-3">Choose the effective shift date. The existing assignment ends the day before, and the new name takes effect from the chosen date until the original end date (or open-ended). Supervisors cover the entire shift; leaders cover one machine.</p>
      {schedule.isError?<p role="alert">{String(schedule.error)}</p>:null}
      <fieldset disabled={saving || schedule.isPending} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1"><span>Role</span><select className={control} value={role} onChange={e=>{setRole(e.target.value as PersonnelRole);reset();}}><option value="leader">Leader</option><option value="supervisor">Supervisor</option></select></label>
        <label className="space-y-1"><span>Effective shift date</span><input className={control} type="date" value={effective} onChange={e=>{setEffective(e.target.value);reset();}}/></label>
        <label className="space-y-1"><span>Shift</span><select className={control} value={shift} onChange={e=>{setShift(e.target.value as 'Day'|'Night');reset();}}><option>Day</option><option>Night</option></select></label>
        <label className="space-y-1"><span>Machine</span>{role==='leader'?<select className={control} value={machine} onChange={e=>{setMachine(e.target.value);reset();}}><option value="SLF01">Flame 1 (SLF01)</option><option value="SLF02">Flame 2 (SLF02)</option></select>:<div className={control}>All machines in shift</div>}</label>
        <div className="space-y-1 sm:col-span-2"><span>Current assignment on effective date</span><div className={control}>{names.length===1?names[0]:names.length>1?`Conflict: ${names.join(' / ')}`:'No assignment found'}</div></div>
        <label className="space-y-1 sm:col-span-2"><span>New {role} name</span><input className={control} value={next} placeholder="Enter full name" onChange={e=>{setNext(e.target.value);reset();}}/></label>
        <label className="flex items-center gap-2 sm:col-span-2 xl:col-span-4"><input type="checkbox" checked={includeFuture} onChange={e=>{setIncludeFuture(e.target.checked);reset();}}/> Also replace future scheduled periods with the same previous name in this scope</label>
      </fieldset>
      <Button disabled={saving||schedule.isPending||names.length!==1||!next.trim()} onClick={()=>{try{const change:Replacement={role,shift,machine,effective,previous:names[0]??'',next,includeFuture};setPreview({change,plan:planReplacement(rows,change)});setMessage('');}catch(e){setPreview(null);setMessage(String(e));}}}>Preview personnel change</Button>
      {preview?<div className="space-y-3 rounded-2xl border border-line bg-surface-2 p-3">
        <p className="font-medium break-words">{preview.change.previous} → {preview.change.next.trim()} · Effective {preview.change.effective}</p>
        <p className="text-ink-3">{preview.plan.length} schedule row(s) affected. Review all periods below. Dates before the effective shift date are unchanged.</p>
        <div className="max-h-72 overflow-auto"><table className="w-full text-left text-xs"><thead><tr>{['Machine','Old period ends','New start','New end','New name'].map(v=><th key={v} className="p-2">{v}</th>)}</tr></thead><tbody>{preview.plan.map(p=><tr key={p.original.id} className="border-t border-line">{[p.original.machine||'All',p.beforeEnd??'Replaced from start',p.replacement.start,p.replacement.end??'Open',p.replacement[preview.change.role]].map((v,i)=><td key={i} className="p-2 whitespace-normal break-words">{v}</td>)}</tr>)}</tbody></table></div>
        <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={saving} onClick={async()=>{setSaving(true);try{await applyReplacement(await getDb(),preview.change,preview.plan);setPreview(null);setNext('');setMessage('Personnel change saved. Historical assignments before the effective date are preserved.');await client.invalidateQueries();}catch(e){setMessage(String(e));setPreview(null);}finally{setSaving(false);}}}>Confirm replacement</Button><Button disabled={saving} onClick={()=>setPreview(null)}>Cancel</Button></div>
      </div>:null}
      {message?<p role="status" className="break-words">{message}</p>:null}
      <div className="flex flex-wrap items-center gap-3"><h3 className="font-medium">Assignment history</h3><input aria-label="Search assignment history" className={`${control} max-w-xs`} value={search} placeholder="Search name, machine or date" onChange={e=>setSearch(e.target.value)}/><span className="text-ink-3">{visible.length} rows</span></div>
      <div className="max-h-80 overflow-auto rounded-xl border border-line"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-surface-2"><tr>{['Start','End','Shift','Machine','Crew','Supervisor','Leader'].map(v=><th key={v} className="p-2">{v}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id} className="border-t border-line">{[r.start,r.end??'Open',r.shift,r.machine||'All',r.crew??'—',r.supervisor??'—',r.leader??'—'].map((v,i)=><td key={i} className="p-2 whitespace-normal break-words">{v}</td>)}</tr>)}</tbody></table>{!visible.length?<p className="p-3 text-ink-3">No matching schedule rows. Import the master schedule first if empty.</p>:null}</div>
    </div></Card>;
}
