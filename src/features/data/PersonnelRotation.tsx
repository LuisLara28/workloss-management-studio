import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getDb } from '@/database/client';
import { listSchedule } from '@/repositories/personnel-changes';
import { appendRotation, nextRotationStart, planRotation, type RotationPeriod, type RotationRequest } from '@/repositories/personnel-rotation';

const control='w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink';
export function PersonnelRotation() {
  const client=useQueryClient();
  const schedule=useQuery({queryKey:['personnel-schedule-editor'],queryFn:async()=>listSchedule(await getDb())});
  const [startOverride,setFirstStart]=useState<string|null>(null);
  const latestEnd=(schedule.data??[]).reduce((latest,r)=>r.end&&r.end>latest?r.end:latest,'');
  const nextDay=latestEnd?new Date(Date.parse(latestEnd+'T00:00:00Z')+86400000):null;
  const suggestedStart=nextDay&&Number.isFinite(nextDay.getTime())&&nextDay.getUTCDate()===1?nextDay.toISOString().slice(0,10):'2027-02-01';
  const firstStart=startOverride??suggestedStart;
  const [periods,setPeriods]=useState(3);
  const [preview,setPreview]=useState<{request:RotationRequest;plan:RotationPeriod[]}|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const reset=()=>{setPreview(null);setConfirmed(false);setMessage('');};
  return <Card><CardHeader title="Two-month crew rotation" description="Generate upcoming Day / Night assignments from the roster already stored in the calendar."/>
    <div className="space-y-4 p-4 text-sm">
      <p className="text-ink-3">Crews exchange shifts on the selected start date and every two calendar months thereafter. The roster on the preceding shift date is the starting point, including any recorded replacements. Previewed assignments are planned, not evidence of attendance. Existing dates, manual exceptions and financial records are never overwritten.</p>
      <fieldset disabled={saving||schedule.isPending||schedule.isError} className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1"><span>First rotation start (first of month)</span><input className={control} type="date" value={firstStart} onChange={e=>{setFirstStart(e.target.value);reset();}}/></label>
        <label className="space-y-1"><span>Two-month periods to generate</span><select className={control} value={periods} onChange={e=>{setPeriods(Number(e.target.value));reset();}}>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} · {n*2} months</option>)}</select></label>
      </fieldset>
      {schedule.isError?<p role="alert">{String(schedule.error)}</p>:null}
      <Button disabled={saving||schedule.isPending||schedule.isError||!firstStart} onClick={async()=>{reset();try{const request={firstStart,periods};setPreview({request,plan:planRotation(await listSchedule(await getDb()),request)});}catch(e){setMessage(String(e));}}}>Preview crew rotations</Button>
      {preview?<div className="space-y-3">
        <p className="font-medium">{preview.plan.length} planned periods · {preview.plan.length*4} new machine assignments</p>
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">{preview.plan.map(p=><div key={p.start} className="rounded-2xl border border-line bg-surface-2 p-3 space-y-3 min-w-0">
          <div className="font-semibold">{p.start} → {p.end}</div>
          {(['Day','Night'] as const).map(shift=>{const crew=p.rows.filter(r=>r.shift===shift);return <div key={shift} className="rounded-xl border border-line p-3 space-y-1" style={{borderLeftWidth:3,borderLeftColor:shift==='Day'?'var(--chart-line)':'var(--series-1)'}}><div className="flex flex-wrap justify-between gap-1"><span className="font-medium">{shift} shift</span><span className="text-ink-3">{crew[0]?.crew}</span></div><div>Supervisor: <strong>{crew[0]?.supervisor}</strong></div>{crew.map(r=><div key={r.machine} className="flex justify-between gap-2"><span className="text-ink-3">{r.machine}</span><span className="break-words">{r.leader}</span></div>)}</div>;})}
        </div>)}</div>
        <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/><span>I reviewed the dates and names. Append these planned assignments without replacing existing rows.</span></label>
        <div className="flex flex-wrap gap-2"><Button variant="primary" disabled={saving||!confirmed} onClick={async()=>{setSaving(true);try{await appendRotation(await getDb(),preview.request,preview.plan);setFirstStart(nextRotationStart(preview.plan));setPreview(null);setConfirmed(false);setMessage('Rotations appended. Existing assignments are unchanged. Review any future personnel changes in Personnel changes.');await client.invalidateQueries();}catch(e){setMessage(String(e));setPreview(null);setConfirmed(false);}finally{setSaving(false);}}}>Save planned rotations</Button><Button disabled={saving} onClick={reset}>Cancel</Button></div>
      </div>:null}
      {message?<p role="status" className="break-words">{message}</p>:null}
    </div></Card>;
}
