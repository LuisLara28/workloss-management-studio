import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getDb } from '@/database/client';
import { PersonnelEditor } from './PersonnelEditor';
import { PersonnelRotation } from './PersonnelRotation';
import { parseSchedule, replaceSchedule, type ScheduleRow } from '@/repositories/personnel.repo';

// Actual historical dates confirmed by the master schedule. January 31 is the planned end
// of the current two-calendar-month rotation; review before saving.
const CONFIRMED_SCHEDULE = [
  ["Start Date", "End Date", "Shift", "Crew", "Supervisor", "Machine", "Leader"],
  ["2026-08-03", "2026-10-04", "Day", "Crew A", "Pepe", "SLF01", "Juleysis"],
  ["2026-08-03", "2026-10-04", "Day", "Crew A", "Pepe", "SLF02", "Filiberto"],
  ["2026-08-03", "2026-10-04", "Night", "Crew B", "Carlos", "SLF01", "Juan"],
  ["2026-08-03", "2026-10-04", "Night", "Crew B", "Carlos", "SLF02", "Erik"],
  ["2026-10-05", "2026-11-30", "Day", "Crew B", "Carlos", "SLF01", "Juan"],
  ["2026-10-05", "2026-11-30", "Day", "Crew B", "Carlos", "SLF02", "Erik"],
  ["2026-10-05", "2026-11-30", "Night", "Crew A", "Pepe", "SLF01", "Juleysis"],
  ["2026-10-05", "2026-11-30", "Night", "Crew A", "Pepe", "SLF02", "Filiberto"],
  ["2026-12-01", "2027-01-31", "Day", "Crew A", "Pepe", "SLF01", "Juleysis"],
  ["2026-12-01", "2027-01-31", "Day", "Crew A", "Pepe", "SLF02", "Filiberto"],
  ["2026-12-01", "2027-01-31", "Night", "Crew B", "Carlos", "SLF01", "Juan"],
  ["2026-12-01", "2027-01-31", "Night", "Crew B", "Carlos", "SLF02", "Erik"],
].map(row=>row.join('\t')).join('\n');

export function PersonnelSchedule() {
  const client=useQueryClient();
  const [text,setText]=useState(''); const [preview,setPreview]=useState<ScheduleRow[]|null>(null); const [message,setMessage]=useState(''); const [saving,setSaving]=useState(false); const [confirmed,setConfirmed]=useState(false);
  const current=useQuery({queryKey:['personnel-schedule'],queryFn:async()=> (await getDb()).select<{n:number}>('SELECT COUNT(*) AS n FROM shift_crew_schedule')});
  return <div className="space-y-4"><PersonnelRotation/><PersonnelEditor/><Card><CardHeader title="Shift crew schedule" description="Import the complete tbl_Shift_Crew_Schedule from the master workbook." />
    <div className="space-y-3 p-4 text-sm">
      <p className="text-ink-3">Copy the complete Excel table including headers, using ISO dates (YYYY-MM-DD) or US M/D/YYYY. Blank End Date follows the original open schedule rule. Existing orders are recalculated automatically. No costs are modified.</p>
      <p>Stored schedule rows: {current.data?.[0]?.n ?? '—'}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={saving||current.isPending||current.isError} onClick={()=>{setText(CONFIRMED_SCHEDULE);setPreview(null);setConfirmed(false);setMessage('Calendar confirmed through December 1; January 31 is the planned end of the current rotation. Review any manual changes before replacing the schedule. Nothing has been saved.');}}>Load corrected schedule draft</Button>
        <span className="text-xs text-ink-3">12 rows. Loading a draft does not change the database. Saving replaces the entire schedule; preserve any later manual changes first.</span>
      </div>
      <textarea aria-label="Schedule rows" className="min-h-48 w-full rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs" placeholder={'Start Date\tEnd Date\tShift\tCrew\tSupervisor\tMachine\tLeader'} value={text} onChange={e=>{setText(e.target.value);setPreview(null);setConfirmed(false);setMessage('');}} />
      <Button disabled={saving||!text.trim()} onClick={()=>{try{setPreview(parseSchedule(text));setConfirmed(false);setMessage('');}catch(e){setMessage(String(e));setPreview(null);}}}>Validate schedule</Button>
      {preview?<div className="space-y-3"><p>{preview.length} rows ready. Showing all rows.</p><div className="overflow-auto"><table className="w-full text-left text-xs"><thead><tr>{['Start','End','Shift','Machine','Supervisor','Leader'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{preview.map((r,i)=><tr key={i} className="border-t border-line">{[r.start,r.end??'Open',r.shift,r.machine,r.supervisor??'—',r.leader??'—'].map((v,j)=><td key={j} className="p-2">{v}</td>)}</tr>)}</tbody></table></div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I am replacing the complete existing schedule.</label>
        <Button disabled={!confirmed||saving} onClick={async()=>{setSaving(true);try{await replaceSchedule(await getDb(),preview);setPreview(null);setText('');setConfirmed(false);setMessage('Schedule saved. Orders now reflect the updated assignments.');await client.invalidateQueries();}catch(e){setMessage(String(e));}finally{setSaving(false);}}}>Save complete schedule</Button></div>:null}
      {message?<p role="status" className="break-words">{message}</p>:null}
    </div></Card></div>;
}
